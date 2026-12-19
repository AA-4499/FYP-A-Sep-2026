"""Authoritative CGM quality summary for Doctor-facing KG analysis.

Reads only the selected patient's own patient_detail rows using server-side
Supabase credentials. No interpolation is performed. CGM-derived metrics are
exposed only when a full 14-day window meets the 70% active-data threshold.
"""
from __future__ import annotations

import math
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple

import requests

from models.training.supabase_io import (
    SupabaseStorageError,
    supabase_config,
    supabase_headers,
)

_PAGE_SIZE = 1000
_MAX_PAGES = 50
_WINDOW = timedelta(days=14)
_SAMPLE_INTERVAL = timedelta(minutes=15)
_EXPECTED_SAMPLES = int(_WINDOW / _SAMPLE_INTERVAL)
_MINIMUM_COVERAGE_PCT = 70.0


def _timestamp(value: Any) -> Optional[datetime]:
    if not isinstance(value, str) or not value.strip():
        return None
    try:
        parsed = datetime.fromisoformat(value.strip().replace("Z", "+00:00"))
    except ValueError:
        return None
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed.astimezone(timezone.utc)


def _glucose(value: Any) -> Optional[float]:
    if value is None or isinstance(value, bool) or not str(value).strip():
        return None
    try:
        parsed = float(value)
    except (TypeError, ValueError):
        return None
    return parsed if math.isfinite(parsed) and parsed > 0 else None


def _no_data() -> Dict[str, Any]:
    return {
        "status": "no_data",
        "window_days": 14,
        "minimum_coverage_pct": _MINIMUM_COVERAGE_PCT,
        "observation_count": 0,
        "active_intervals": 0,
        "expected_intervals": _EXPECTED_SAMPLES,
        "coverage_pct": 0.0,
        "window_start": None,
        "window_end": None,
        "latest_age_days": None,
        "freshness": "unknown",
        "signals": {},
        "limitations": ["No valid dated CGM observations were available in the selected patient record."],
    }


def _summarise_window(
    observations: List[Tuple[datetime, float]],
    now: datetime,
) -> Dict[str, Any]:
    if not observations:
        return _no_data()

    # Observations arrive newest-first. Keep the first row for each timestamp,
    # which is deterministic because the query orders by Date DESC, id DESC.
    unique: Dict[datetime, float] = {}
    for stamp, glucose in observations:
        unique.setdefault(stamp, glucose)

    latest = max(unique)
    start = latest - _WINDOW
    window_rows = sorted(
        ((stamp, value) for stamp, value in unique.items() if start <= stamp <= latest),
        key=lambda row: row[0],
    )
    if not window_rows:
        return _no_data()

    values = [value for _, value in window_rows]
    count = len(values)
    # Estimate active CGM time by distinct occupied 15-minute intervals, not
    # raw row count. High-frequency or duplicate samples inside one interval
    # must not inflate sensor coverage when many other intervals are missing.
    occupied_intervals = {
        min(
            _EXPECTED_SAMPLES - 1,
            max(0, int(math.ceil((stamp - start).total_seconds() / _SAMPLE_INTERVAL.total_seconds())) - 1),
        )
        for stamp, _ in window_rows
    }
    active_intervals = len(occupied_intervals)
    coverage = min(100.0, active_intervals / _EXPECTED_SAMPLES * 100.0)
    span = window_rows[-1][0] - window_rows[0][0]
    complete_window = span >= (_WINDOW - _SAMPLE_INTERVAL)
    adequate = complete_window and coverage >= _MINIMUM_COVERAGE_PCT

    age_days = max(0.0, (now - latest).total_seconds() / 86400.0)
    freshness = "recent" if age_days <= 14.0 else "stale"

    result: Dict[str, Any] = {
        "status": "adequate_coverage" if adequate else "insufficient_coverage",
        "window_days": 14,
        "minimum_coverage_pct": _MINIMUM_COVERAGE_PCT,
        "observation_count": count,
        "active_intervals": active_intervals,
        "expected_intervals": _EXPECTED_SAMPLES,
        "coverage_pct": round(coverage, 1),
        "window_start": window_rows[0][0].isoformat(),
        "window_end": window_rows[-1][0].isoformat(),
        "latest_age_days": round(age_days, 1),
        "freshness": freshness,
        "signals": {},
        "limitations": [],
    }

    if not complete_window:
        result["limitations"].append(
            "The available readings do not span a complete 14-day window; CGM summary metrics were withheld."
        )
    if coverage < _MINIMUM_COVERAGE_PCT:
        result["limitations"].append(
            f"CGM coverage was {coverage:.1f}%, below the { _MINIMUM_COVERAGE_PCT:.0f}% minimum; summary metrics were withheld."
        )
    if freshness == "stale":
        result["limitations"].append(
            "The latest CGM observation is more than 14 days old; this is historical context, not a current glucose status."
        )

    if not adequate:
        return result

    mean = sum(values) / count
    variance = sum((value - mean) ** 2 for value in values) / count
    cv = math.sqrt(variance) / mean * 100.0 if mean > 0 else None
    in_range = sum(1 for value in values if 70.0 <= value <= 180.0)
    below = sum(1 for value in values if value < 70.0)
    above = sum(1 for value in values if value > 180.0)

    result["signals"] = {
        "time_in_range_pct": round(in_range / count * 100.0, 1),
        "time_below_range_pct": round(below / count * 100.0, 1),
        "time_above_range_pct": round(above / count * 100.0, 1),
        "mean_glucose": round(mean, 1),
        "cv_pct": round(cv, 1) if cv is not None else None,
    }
    if result["signals"]["cv_pct"] is None:
        result["signals"].pop("cv_pct")
    return result


def get_patient_cgm_summary(
    patient_id: str,
    *,
    now: Optional[datetime] = None,
) -> Dict[str, Any]:
    """Return a 14-day CGM summary only when span and sensor coverage are adequate."""
    record_id = str(patient_id or "").strip()
    if not record_id:
        raise ValueError("A patient record ID is required.")

    url, key = supabase_config()
    headers = {**supabase_headers(key), "Range-Unit": "items"}
    params = {
        "select": 'id,"Patient Number","Date","CGM (mg / dl)"',
        "Patient Number": "eq." + record_id,
        "order": "Date.desc,id.desc",
    }
    observations: List[Tuple[datetime, float]] = []
    offset = 0
    window_cutoff: Optional[datetime] = None
    retrieval_complete = False

    for _ in range(_MAX_PAGES):
        request_headers = {**headers, "Range": f"{offset}-{offset + _PAGE_SIZE - 1}"}
        try:
            response = requests.get(
                url + "/rest/v1/patient_detail",
                headers=request_headers,
                params=params,
                timeout=30,
            )
            response.raise_for_status()
            batch = response.json()
        except (requests.RequestException, ValueError):
            raise SupabaseStorageError(
                "CGM records could not be retrieved from Supabase."
            ) from None

        if not isinstance(batch, list):
            raise SupabaseStorageError(
                "Supabase returned an invalid CGM response."
            )
        if any(
            not isinstance(row, dict)
            or str(row.get("Patient Number") or "") != record_id
            for row in batch
        ):
            raise SupabaseStorageError(
                "Supabase returned CGM records for an inconsistent patient identity."
            )

        for row in batch:
            stamp = _timestamp(row.get("Date"))
            glucose = _glucose(row.get("CGM (mg / dl)"))
            if stamp is not None and glucose is not None:
                observations.append((stamp, glucose))

        if observations and window_cutoff is None:
            latest_seen = max(stamp for stamp, _ in observations)
            window_cutoff = latest_seen - _WINDOW

        oldest_in_page = min(
            (_timestamp(row.get("Date")) for row in batch if _timestamp(row.get("Date")) is not None),
            default=None,
        )
        reached_window = bool(window_cutoff and oldest_in_page and oldest_in_page <= window_cutoff)
        if len(batch) < _PAGE_SIZE or reached_window:
            retrieval_complete = True
            break
        offset += _PAGE_SIZE

    if not retrieval_complete:
        # Do not calculate metrics from a truncated retrieval window.
        if not observations:
            return _no_data()
        current_time = now or datetime.now(timezone.utc)
        if current_time.tzinfo is None:
            current_time = current_time.replace(tzinfo=timezone.utc)
        else:
            current_time = current_time.astimezone(timezone.utc)
        result = _summarise_window(observations, current_time)
        result["status"] = "insufficient_coverage"
        result["signals"] = {}
        result["limitations"] = list(result.get("limitations") or []) + [
            "CGM retrieval reached its safety page limit before the full 14-day window could be verified."
        ]
        return result

    current_time = now or datetime.now(timezone.utc)
    if current_time.tzinfo is None:
        current_time = current_time.replace(tzinfo=timezone.utc)
    else:
        current_time = current_time.astimezone(timezone.utc)
    return _summarise_window(observations, current_time)
