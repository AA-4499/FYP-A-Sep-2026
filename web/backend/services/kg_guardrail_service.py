"""Evidence-gated What-If guardrails for saved conditional GRU predictions.

The service reads an authorised patient's record, an immutable saved prediction,
the read-only Aura clinical ontology and the checked-in bibliography. It never
writes patient, prediction or guardrail data to Neo4j.
"""
from __future__ import annotations

import json
import logging
import math
import re
import uuid
from collections.abc import Mapping, Sequence
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

import requests

from models.training.supabase_io import SupabaseStorageError, supabase_config, supabase_headers
from services.clinical_knowledge_graph_service import get_clinical_knowledge_graph
from services.clinical_knowledge_sources_service import get_clinical_knowledge_sources
from services.knowledge_graph_service import extract_patient_conditions, extract_patient_signals
from services.patient_service import get_patient

logger = logging.getLogger(__name__)

CONTRACT_VERSION = "1.0"
LOW_GLUCOSE_THRESHOLD_MG_DL = 70.0
HIGH_GLUCOSE_THRESHOLD_MG_DL = 180.0
SUPPORTED_ENGINE = "gru"
_HEX_SHA256 = re.compile(r"^[0-9a-f]{64}$")


class KGGuardrailUnavailableError(RuntimeError):
    """The authoritative prediction, patient, bibliography or graph is unavailable."""


class GuardrailPredictionValidationError(ValueError):
    """The saved prediction cannot be safely evaluated."""


def _finite_number(value: Any) -> Optional[float]:
    if value is None or isinstance(value, bool):
        return None
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return number if math.isfinite(number) else None


def _json_object(value: Any, field_name: str) -> Dict[str, Any]:
    if isinstance(value, Mapping):
        return dict(value)
    if isinstance(value, str) and value.strip():
        try:
            parsed = json.loads(value)
        except ValueError:
            parsed = None
        if isinstance(parsed, Mapping):
            return dict(parsed)
    raise GuardrailPredictionValidationError(
        f"The saved prediction contains an invalid {field_name} object."
    )


def _normalise_refs(value: Any) -> List[str]:
    if isinstance(value, str):
        return [value.strip()] if value.strip() else []
    if isinstance(value, Sequence) and not isinstance(value, (str, bytes)):
        return [str(item).strip() for item in value if str(item).strip()]
    return []


def _fetch_saved_prediction(patient_id: str, prediction_id: str) -> Dict[str, Any]:
    """Fetch exactly one snapshot for the assigned patient using server credentials."""
    try:
        url, key = supabase_config()
    except SupabaseStorageError as exc:
        raise KGGuardrailUnavailableError(str(exc)) from None

    try:
        response = requests.get(
            f"{url}/rest/v1/patient_prediction_results",
            headers=supabase_headers(key),
            params={
                "select": "id,patient_id,created_at,event_summary,engine,output,model_sha256,submission_origin",
                "id": f"eq.{prediction_id}",
                "patient_id": f"eq.{patient_id}",
                "limit": "2",
            },
            timeout=15,
        )
    except requests.RequestException:
        raise KGGuardrailUnavailableError(
            "The saved prediction could not be reached in Supabase."
        ) from None

    if response.status_code in (401, 403) or not response.ok:
        logger.warning("Guardrail prediction lookup returned HTTP %s", response.status_code)
        raise KGGuardrailUnavailableError(
            "The saved prediction could not be verified using the API's server credentials."
        )
    try:
        rows = response.json()
    except ValueError:
        raise KGGuardrailUnavailableError(
            "Supabase returned an invalid saved-prediction response."
        ) from None
    if not isinstance(rows, list):
        raise KGGuardrailUnavailableError(
            "Supabase returned an invalid saved-prediction collection."
        )
    if not rows:
        raise LookupError("No saved prediction matches this patient and prediction ID.")
    if len(rows) != 1 or not isinstance(rows[0], Mapping):
        raise KGGuardrailUnavailableError(
            "The saved-prediction lookup returned an inconsistent result."
        )
    return dict(rows[0])


def _forecast_timestamp(value: Any) -> datetime:
    """Parse a timezone-aware ISO timestamp from a saved forecast point."""
    if not isinstance(value, str) or not value.strip():
        raise GuardrailPredictionValidationError(
            "The saved forecast contains a missing or invalid timestamp."
        )
    try:
        parsed = datetime.fromisoformat(value.strip().replace("Z", "+00:00"))
    except ValueError:
        raise GuardrailPredictionValidationError(
            "The saved forecast contains a timestamp that is not valid ISO 8601."
        ) from None
    if parsed.tzinfo is None or parsed.utcoffset() is None:
        raise GuardrailPredictionValidationError(
            "Forecast timestamps must include an explicit timezone."
        )
    return parsed


def _validated_points(output: Mapping[str, Any]) -> Tuple[List[float], List[float], List[int]]:
    baseline_raw = output.get("baseline")
    scenario_raw = output.get("scenario")
    if (
        not isinstance(baseline_raw, list)
        or not isinstance(scenario_raw, list)
        or len(baseline_raw) < 2
        or len(baseline_raw) != len(scenario_raw)
    ):
        raise GuardrailPredictionValidationError(
            "The saved prediction must contain aligned baseline and scenario trajectories."
        )

    baseline: List[float] = []
    scenario: List[float] = []
    timestamps: List[datetime] = []
    for raw_base, raw_scenario in zip(baseline_raw, scenario_raw):
        base_point = _json_object(raw_base, "baseline point")
        scenario_point = _json_object(raw_scenario, "scenario point")
        base_value = _finite_number(base_point.get("value"))
        scenario_value = _finite_number(scenario_point.get("value"))
        if (
            base_value is None or scenario_value is None
            or base_value <= 0 or scenario_value <= 0
        ):
            raise GuardrailPredictionValidationError(
                "The saved forecast contains a non-finite or non-positive glucose value."
            )
        base_timestamp = _forecast_timestamp(base_point.get("timestamp"))
        scenario_timestamp = _forecast_timestamp(scenario_point.get("timestamp"))
        if base_timestamp != scenario_timestamp:
            raise GuardrailPredictionValidationError(
                "Baseline and scenario timestamps must align at every forecast point."
            )
        if timestamps and base_timestamp <= timestamps[-1]:
            raise GuardrailPredictionValidationError(
                "Forecast timestamps must be strictly increasing."
            )
        baseline.append(base_value)
        scenario.append(scenario_value)
        timestamps.append(base_timestamp)

    # Derive the sampled horizons from the actual saved timestamps. Do not
    # silently assume a 15-minute cadence when timestamps or model metadata
    # disagree with that assumption.
    derived_horizons: List[int] = []
    anchor = timestamps[0]
    for timestamp in timestamps[1:]:
        minutes = (timestamp - anchor).total_seconds() / 60.0
        rounded = int(round(minutes))
        if minutes <= 0 or abs(minutes - rounded) > 1e-6:
            raise GuardrailPredictionValidationError(
                "Forecast timestamps must define positive whole-minute horizons."
            )
        derived_horizons.append(rounded)

    raw_horizons = output.get("horizons_minutes")
    if raw_horizons is not None:
        if not isinstance(raw_horizons, list) or len(raw_horizons) != len(derived_horizons):
            raise GuardrailPredictionValidationError(
                "The saved forecast horizons do not match its sampled points."
            )
        for raw_horizon, derived in zip(raw_horizons, derived_horizons):
            horizon = _finite_number(raw_horizon)
            if horizon is None or horizon <= 0 or abs(horizon - derived) > 1e-6:
                raise GuardrailPredictionValidationError(
                    "The saved forecast horizons disagree with the point timestamps."
                )

    return baseline, scenario, derived_horizons

def _scenario_event_kinds(output: Mapping[str, Any]) -> Tuple[set[str], List[Dict[str, Any]]]:
    plans = output.get("plans")
    if not isinstance(plans, Mapping):
        return set(), []
    scenario_plan = plans.get("scenario")
    if not isinstance(scenario_plan, Mapping):
        return set(), []

    events = scenario_plan.get("events")
    normalised: List[Dict[str, Any]] = []
    kinds: set[str] = set()
    if isinstance(events, list):
        for raw in events:
            if not isinstance(raw, Mapping):
                continue
            kind = str(raw.get("kind") or "").strip().casefold()
            amount = _finite_number(raw.get("amount"))
            if kind in {"meal", "bolus", "insulin", "activity"} and amount is not None and amount > 0:
                canonical = "bolus" if kind == "insulin" else kind
                kinds.add(canonical)
                normalised.append({
                    "kind": canonical,
                    "amount": amount,
                    "minutes_ahead": _finite_number(raw.get("minutesAhead")),
                    "met": _finite_number(raw.get("met")),
                    "duration_minutes": amount if canonical == "activity" else None,
                })
    else:
        # Backward-compatible plan form used by older saved conditional scenarios.
        carbs = _finite_number(scenario_plan.get("carbs"))
        bolus = _finite_number(scenario_plan.get("bolus"))
        if carbs is not None and carbs > 0:
            kinds.add("meal")
            normalised.append({"kind": "meal", "amount": carbs, "minutes_ahead": _finite_number(scenario_plan.get("mealAt"))})
        if bolus is not None and bolus > 0:
            kinds.add("bolus")
            normalised.append({"kind": "bolus", "amount": bolus, "minutes_ahead": _finite_number(scenario_plan.get("bolusAt"))})
    return kinds, normalised


def _load_validated_saved_prediction(patient_id: str, raw_prediction_id: Any) -> Dict[str, Any]:
    """Load and validate one patient-bound GRU What-If snapshot from Supabase."""
    try:
        prediction_id = str(uuid.UUID(str(raw_prediction_id)))
    except (ValueError, TypeError, AttributeError):
        raise GuardrailPredictionValidationError("prediction_id must be a valid UUID.") from None

    row = _fetch_saved_prediction(str(patient_id), prediction_id)
    if str(row.get("id") or "") != prediction_id or str(row.get("patient_id") or "") != str(patient_id):
        raise LookupError("No saved prediction matches this patient and prediction ID.")
    if str(row.get("engine") or "") != SUPPORTED_ENGINE:
        raise GuardrailPredictionValidationError("Only saved GRU What-If predictions are supported.")
    submission_origin = str(row.get("submission_origin") or "").strip()
    if submission_origin not in {"authenticated_client", "service_role", "legacy_unknown"}:
        raise GuardrailPredictionValidationError(
            "The saved prediction does not have a recognised Supabase submission-origin stamp."
        )

    model_sha = str(row.get("model_sha256") or "").casefold()
    output = _json_object(row.get("output"), "forecast")
    if (
        str(output.get("patient_id") or "") != str(patient_id)
        or str(output.get("model_sha256") or "").casefold() != model_sha
        or not _HEX_SHA256.fullmatch(model_sha)
    ):
        raise GuardrailPredictionValidationError(
            "The saved prediction's patient ID or model digest is inconsistent."
        )
    if output.get("scenario_enabled") is not True:
        raise GuardrailPredictionValidationError("The saved prediction does not contain an applied What-If scenario.")

    baseline, scenario, horizons = _validated_points(output)
    if not horizons:
        raise GuardrailPredictionValidationError("The saved prediction contains no future forecast horizons.")
    event_kinds, scenario_events = _scenario_event_kinds(output)
    return {
        "prediction_id": prediction_id,
        "model_sha256": model_sha,
        "submission_origin": submission_origin,
        "row": row,
        "output": output,
        "baseline": baseline,
        "scenario": scenario,
        "horizons": horizons,
        "event_kinds": event_kinds,
        "scenario_events": scenario_events,
    }


def get_saved_whatif_context(patient_id: str, prediction_id: str) -> Dict[str, Any]:
    """Return compact model-only context from one validated saved prediction.

    Raw forecast points, event amounts, insulin details, SHAP values and model
    digests are deliberately excluded. This is not clinical evidence or a causal
    treatment-effect estimate.
    """
    saved = _load_validated_saved_prediction(patient_id, prediction_id)
    baseline = saved["baseline"][1:]
    scenario = saved["scenario"][1:]
    row = saved["row"]

    def _trajectory_summary(values: List[float]) -> Dict[str, float]:
        return {
            "minimumMgDl": round(min(values), 1),
            "maximumMgDl": round(max(values), 1),
            "endMgDl": round(values[-1], 1),
        }

    saved_at = row.get("created_at")
    return {
        "predictionId": saved["prediction_id"],
        "savedAt": str(saved_at)[:64] if isinstance(saved_at, str) and saved_at.strip() else None,
        "engine": SUPPORTED_ENGINE,
        "submissionOrigin": saved["submission_origin"],
        "submissionCaveat": (
            "This legacy snapshot predates the Supabase insertion-origin stamp, so its original "
            "JWT role is unknown. The API checked patient binding and forecast structure but "
            "did not independently rerun inference; do not infer a server execution route."
            if saved["submission_origin"] == "legacy_unknown"
            else (
                "Supabase records the insertion role only. The API checked patient binding and "
                "forecast structure but did not independently rerun inference; this stamp is not "
                "proof that the model was executed by a trusted server."
            )
        ),
        "horizonMinutes": int(saved["horizons"][-1]),
        "sampleCount": len(saved["horizons"]),
        "eventKinds": sorted(str(kind) for kind in saved["event_kinds"] if kind in {"meal", "bolus", "activity"}),
        "eventCount": len(saved["scenario_events"]),
        "baseline": _trajectory_summary(baseline),
        "scenario": _trajectory_summary(scenario),
        "scenarioMinusBaselineEndMgDl": round(scenario[-1] - baseline[-1], 1),
        "interpretation": (
            "Saved model comparison only. It is not an observed clinical response, "
            "proof that a planned event caused the difference, or treatment advice."
        ),
    }


def _resolve_references() -> Dict[str, Dict[str, Any]]:
    payload = get_clinical_knowledge_sources()
    raw = payload.get("references") if isinstance(payload, Mapping) else None
    if not isinstance(raw, list):
        raise KGGuardrailUnavailableError("The checked-in clinical bibliography is invalid.")
    references: Dict[str, Dict[str, Any]] = {}
    for item in raw:
        if isinstance(item, Mapping) and isinstance(item.get("ref"), str):
            references[item["ref"]] = dict(item)
    if not references:
        raise KGGuardrailUnavailableError("The checked-in clinical bibliography contains no references.")
    return references


def _reviewed_relationship(
    graph: Mapping[str, Any],
    references: Mapping[str, Mapping[str, Any]],
    source_name: str,
    predicate: str,
    target_name: str,
) -> Optional[Dict[str, Any]]:
    """Return a relationship only when its status, note, scope and all citations pass."""
    for edge in graph.get("edges") or []:
        if not isinstance(edge, Mapping):
            continue
        if str(edge.get("evidenceStatus") or "").strip().casefold() != "reviewed":
            continue
        if str(edge.get("sourceName") or "").strip().casefold() != source_name.casefold():
            continue
        if str(edge.get("predicate") or "").strip().upper() != predicate.upper():
            continue
        if str(edge.get("targetName") or "").strip().casefold() != target_name.casefold():
            continue
        scope = str(edge.get("scope") or "").strip().casefold()
        if scope != "type 2 diabetes":
            continue
        if str(edge.get("evidenceType") or "").strip().casefold() != "literature":
            continue
        if str(edge.get("schemaVersion") or "").strip() != "t2dm-medical-kg-v1":
            continue
        evidence_note = str(edge.get("evidenceNote") or "").strip()
        source_refs = _normalise_refs(edge.get("sourceRefs"))
        if not evidence_note or not source_refs:
            continue
        resolved = [ref for ref in source_refs if ref in references]
        if len(resolved) != len(source_refs):
            continue
        # The catalogue's v1 usage marker records whether this reference was
        # mapped into the T2D package. It is not a substitute for curator review
        # of publisher permissions; that check must be completed before setting
        # the relationship's evidenceStatus to reviewed.
        if any(str(references[ref].get("v1_usage") or "") != "used" for ref in resolved):
            continue
        return {
            "source": source_name,
            "predicate": predicate,
            "target": target_name,
            "evidence_note": evidence_note,
            "source_refs": resolved,
        }
    return None


def _source_payload(
    refs: Sequence[str],
    references: Mapping[str, Mapping[str, Any]],
) -> List[Dict[str, Any]]:
    result = []
    for ref in refs:
        item = references.get(ref)
        if not item:
            continue
        result.append({
            "ref": ref,
            "title": str(item.get("title") or ""),
            "authors": str(item.get("authors") or ""),
            "year": item.get("year"),
            "doi": item.get("doi"),
            "url": item.get("url"),
        })
    return result


def _validated_shap(
    row: Mapping[str, Any],
    output: Mapping[str, Any],
    scenario_end: float,
    horizons: Sequence[int],
) -> Optional[Dict[str, Any]]:
    raw = output.get("shap_explanation")
    if not isinstance(raw, Mapping):
        return None
    if raw.get("method") != "exact_grouped_shapley":
        return None
    if str(output.get("model_sha256") or "") != str(row.get("model_sha256") or ""):
        return None
    predicted = _finite_number(raw.get("predicted_value_mg_dl"))
    additivity = _finite_number(raw.get("additivity_error_mg_dl"))
    if predicted is None or additivity is None or abs(additivity) > 0.5:
        return None
    horizon = _finite_number(raw.get("target_horizon_min"))
    if horizon is None or not horizons or int(round(horizon)) != int(horizons[-1]):
        return None
    if abs(predicted - scenario_end) > 0.5:
        return None
    features = raw.get("features")
    if not isinstance(features, list):
        return None
    cleaned = []
    for item in features:
        if not isinstance(item, Mapping):
            return None
        value = _finite_number(item.get("shap_value"))
        key = str(item.get("feature_key") or "").strip()
        if value is None or not key:
            return None
        cleaned.append({"feature_key": key, "shap_value": value})
    return {"features": cleaned, "target_horizon_min": int(round(horizon))}


def _candidate_count(graph: Mapping[str, Any]) -> Tuple[int, int, int]:
    edges = graph.get("edges") or []
    reviewed = candidate = excluded_other = 0
    for edge in edges:
        if not isinstance(edge, Mapping):
            continue
        status = str(edge.get("evidenceStatus") or "").strip().casefold()
        if status == "reviewed":
            reviewed += 1
        elif status == "candidate_for_review":
            candidate += 1
        else:
            excluded_other += 1
    return reviewed, candidate, excluded_other


def evaluate_whatif_guardrails(patient_id: str, payload: Mapping[str, Any]) -> Dict[str, Any]:
    """Evaluate one saved What-If scenario; never write to Aura or generate treatment advice."""
    if not isinstance(payload, Mapping):
        raise GuardrailPredictionValidationError("Provide a JSON object.")
    if payload.get("contract_version") != CONTRACT_VERSION:
        raise GuardrailPredictionValidationError("Unsupported guardrail contract version.")
    unexpected = set(payload.keys()) - {"contract_version", "prediction_id"}
    if unexpected:
        raise GuardrailPredictionValidationError(
            "v1 accepts only contract_version and prediction_id; forecast and SHAP values must come from the saved snapshot."
        )

    saved = _load_validated_saved_prediction(str(patient_id), payload.get("prediction_id"))
    prediction_id = saved["prediction_id"]
    row = saved["row"]
    output = saved["output"]
    model_sha = saved["model_sha256"]
    baseline = saved["baseline"]
    scenario = saved["scenario"]
    horizons = saved["horizons"]
    event_kinds = saved["event_kinds"]
    scenario_events = saved["scenario_events"]

    patient = get_patient(str(patient_id))
    if not patient:
        raise LookupError("The authoritative patient record was not found.")
    clinical_graph = get_clinical_knowledge_graph()
    references = _resolve_references()
    future_values = scenario[1:]
    minimum = min(future_values)
    maximum = max(future_values)
    min_index = future_values.index(minimum)
    max_index = future_values.index(maximum)
    min_horizon = horizons[min_index]
    max_horizon = horizons[max_index]

    alerts: List[Dict[str, Any]] = []
    evidence_gaps: List[Dict[str, Any]] = []
    notices: List[Dict[str, Any]] = []
    threshold_refs = ["[20]", "[22]"]

    signal_rules = [
        {
            "rule_id": "PREDICTED_LOW_GLUCOSE",
            "triggered": minimum < LOW_GLUCOSE_THRESHOLD_MG_DL,
            "source": "Blood Glucose",
            "predicate": "SUPPORTS_ASSESSMENT_OF",
            "target": "Hypoglycemia",
            "threshold": LOW_GLUCOSE_THRESHOLD_MG_DL,
            "observed_value": minimum,
            "horizon": min_horizon,
            "description": "The scenario contains a sampled model estimate below the 70 mg/dL low-glucose threshold.",
        },
        {
            "rule_id": "PREDICTED_ABOVE_RANGE_GLUCOSE",
            "triggered": maximum > HIGH_GLUCOSE_THRESHOLD_MG_DL,
            "source": "Blood Glucose",
            "predicate": "SUPPORTS_ASSESSMENT_OF",
            "target": "Hyperglycemia",
            "threshold": HIGH_GLUCOSE_THRESHOLD_MG_DL,
            "observed_value": maximum,
            "horizon": max_horizon,
            "description": "The scenario contains a sampled model estimate above the 180 mg/dL upper boundary of the common adult CGM target range.",
        },
    ]

    used_relationships: List[Dict[str, Any]] = []
    used_refs: List[str] = []
    candidate_signal_count = 0
    for rule in signal_rules:
        if not rule["triggered"]:
            continue
        candidate_signal_count += 1
        relationship = _reviewed_relationship(
            clinical_graph, references, rule["source"], rule["predicate"], rule["target"]
        )
        if relationship is None:
            evidence_gaps.append({
                "rule_id": rule["rule_id"],
                "reason": (
                    "No matching reviewed Type 2 Diabetes relationship with a non-empty evidence note "
                    "and fully resolvable source references is available. Candidate or incomplete edges were excluded."
                ),
            })
            continue

        used_relationships.append(relationship)
        refs = list(relationship["source_refs"])
        for ref in threshold_refs:
            if ref in references and ref not in refs:
                refs.append(ref)
        used_refs.extend(refs)
        alerts.append({
            "rule_id": rule["rule_id"],
            "severity": "review_required",
            "title": "Predicted glucose signal for clinician review",
            "message": (
                rule["description"] + " This is a model prediction, not an observed clinical event, "
                "diagnosis or treatment instruction."
            ),
            "trigger": {
                "horizon_minutes": int(rule["horizon"]),
                "predicted_glucose_mg_dl": round(float(rule["observed_value"]), 2),
                "threshold_mg_dl": float(rule["threshold"]),
            },
            "reviewed_relationships": [relationship],
            "source_refs": refs,
            "sources": _source_payload(refs, references),
        })

    # Renal context + bolus is intentionally NOT a clinical alert in v1. The
    # current catalogue does not contain a reviewed CKD-specific insulin-caution
    # relationship; eGFR->CKD assessment plus insulin->glucose regulation is not
    # enough evidence to imply altered clearance or dose advice.
    if "bolus" in event_kinds:
        conditions = extract_patient_conditions(patient)
        signals = extract_patient_signals(patient)
        condition_names = {str(item.get("name") or "").casefold() for item in conditions}
        renal_conditions = {
            "chronic kidney disease", "diabetic nephropathy", "kidney disease"
        }
        egfr = _finite_number(signals.get("egfr"))
        renal_context = bool(condition_names & renal_conditions) or (egfr is not None and egfr < 60.0)
        if renal_context:
            evidence_gaps.append({
                "rule_id": "RENAL_CONTEXT_WITH_PLANNED_BOLUS",
                "reason": (
                    "Renal context and a planned bolus are both present, but the current reviewed ontology "
                    "does not contain a sufficiently specific CKD-insulin caution relationship. No insulin "
                    "dose or treatment advice was generated. A single eGFR value is not a CKD diagnosis."
                ),
            })

    shap = _validated_shap(row, output, scenario[-1], horizons)
    if shap is None:
        notices.append({
            "rule_id": "SHAP_NOT_AVAILABLE_OR_UNVERIFIED",
            "type": "model_provenance",
            "message": "No provenance-valid Exact Grouped SHAP explanation was available for this saved forecast; no SHAP-based diagnostic was evaluated.",
        })
    else:
        feature_values = {item["feature_key"]: item["shap_value"] for item in shap["features"]}
        carb = feature_values.get("planned_carbohydrates")
        bolus = feature_values.get("planned_bolus_insulin")
        unexpected = []
        if carb is not None and carb < -0.01:
            unexpected.append("planned_carbohydrates")
        if bolus is not None and bolus > 0.01:
            unexpected.append("planned_bolus_insulin")
        if unexpected:
            notices.append({
                "rule_id": "OBSERVATIONAL_SIGN_REVIEW",
                "type": "model_diagnostic",
                "features": unexpected,
                "message": (
                    "The Exact Grouped SHAP sign differs from a simple expected direction for one or more planned "
                    "inputs. This is a model-attribution diagnostic and may reflect observational confounding; "
                    "it does not establish a causal treatment effect."
                ),
            })

    if "bolus" in event_kinds and "activity" in event_kinds:
        notices.append({
            "rule_id": "COMBINED_INSULIN_ACTIVITY_COVERAGE",
            "type": "model_coverage",
            "message": (
                "This scenario combines planned bolus insulin and physical activity. The project's current "
                "training evidence does not establish a validated joint insulin/activity intervention effect. "
                "Treat the forecast as exploratory; do not interpret it as a treatment response."
            ),
        })

    reviewed_count, candidate_count, other_unreviewed_count = _candidate_count(clinical_graph)
    status = (
        "evaluated" if alerts
        else "insufficient_reviewed_evidence" if candidate_signal_count or evidence_gaps
        else "no_applicable_signal"
    )
    return {
        "contract_version": CONTRACT_VERSION,
        "status": status,
        "prediction_id": prediction_id,
        "evaluated_at": datetime.now(timezone.utc).isoformat(),
        "model": {
            "engine": str(row.get("engine") or ""),
            "model_family": str(output.get("model_family") or ""),
            "model_sha256": model_sha,
            "delivery": str(output.get("delivery") or ""),
        },
        "scenario": {
            "scenario_enabled": True,
            "event_kinds": sorted(event_kinds),
            "event_count": len(scenario_events),
            "minimum_sampled_glucose_mg_dl": round(minimum, 2),
            "maximum_sampled_glucose_mg_dl": round(maximum, 2),
        },
        "evidence_summary": {
            "total_edges_read": len(clinical_graph.get("edges") or []),
            "reviewed_edges": reviewed_count,
            "candidate_edges_excluded": candidate_count,
            "other_unreviewed_edges_excluded": other_unreviewed_count,
            "relationships_used": len(used_relationships),
        },
        "alerts": alerts,
        "evidence_gaps": evidence_gaps,
        "notices": notices,
        "limitations": [
            "A sampled model prediction is not an observed clinical event or diagnosis.",
            "Model attributions and scenario differences do not establish causal treatment effects.",
            "No medication dose, treatment or exercise prescription is generated.",
            "No alert does not establish that the scenario is safe.",
            "Only relationships explicitly marked reviewed and supported by resolvable bibliography entries can support clinical alerts.",
        ],
    }
