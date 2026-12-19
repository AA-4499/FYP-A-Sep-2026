"""Server-side, coverage-gated CGM summary tests."""
from __future__ import annotations

import sys
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import Mock, patch

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "web/backend"))

from models.training.supabase_io import SupabaseStorageError
from services import patient_cgm_summary_service as cgm_service


NOW = datetime(2026, 12, 19, 12, 0, tzinfo=timezone.utc)
_EXPECTED_SAMPLES_TEST = 14 * 24 * 4
PATIENT_ID = "record-a"


def _rows(count: int, interval_minutes: int = 15):
    first = NOW - timedelta(minutes=interval_minutes * (count - 1))
    values = []
    for index in range(count):
        stamp = first + timedelta(minutes=interval_minutes * index)
        # Deterministic values straddle both TIR boundaries without simulating
        # or interpolating any missing observations.
        glucose = 60 if index % 10 == 0 else 200 if index % 5 == 0 else 120
        values.append({
            "id": index + 1,
            "Patient Number": PATIENT_ID,
            "Date": stamp.isoformat(),
            "CGM (mg / dl)": glucose,
        })
    return sorted(values, key=lambda row: (row["Date"], row["id"]), reverse=True)


class PatientCgmSummaryTests(unittest.TestCase):
    def _mock_pages(self, rows):
        pages = [rows[index:index + 1000] for index in range(0, len(rows), 1000)] or [[]]
        if rows and len(rows) % 1000 == 0:
            pages.append([])
        responses = []
        for page in pages:
            response = Mock()
            response.json.return_value = page
            response.raise_for_status.return_value = None
            responses.append(response)
        get_patcher = patch.object(cgm_service.requests, "get", side_effect=responses)
        get = get_patcher.start()
        self.addCleanup(get_patcher.stop)
        patcher = patch.object(
            cgm_service, "supabase_config",
            return_value=("https://example.supabase.co", "server-secret"),
        )
        patcher.start()
        self.addCleanup(patcher.stop)
        headers_patcher = patch.object(
            cgm_service, "supabase_headers", return_value={"apikey": "server-secret"}
        )
        headers_patcher.start()
        self.addCleanup(headers_patcher.stop)
        return get

    def test_14_day_window_at_70_percent_coverage_derives_metrics_and_uses_server_key(self):
        rows = _rows(1344)
        get = self._mock_pages(rows)

        summary = cgm_service.get_patient_cgm_summary(PATIENT_ID, now=NOW)

        self.assertEqual("adequate_coverage", summary["status"])
        self.assertEqual(1344, summary["observation_count"])
        self.assertEqual(1344, summary["active_intervals"])
        self.assertEqual(1344, summary["expected_intervals"])
        self.assertEqual(100.0, summary["coverage_pct"])
        self.assertEqual("recent", summary["freshness"])
        self.assertIn("time_in_range_pct", summary["signals"])
        self.assertIn("time_below_range_pct", summary["signals"])
        self.assertIn("time_above_range_pct", summary["signals"])
        self.assertIn("mean_glucose", summary["signals"])
        self.assertIn("cv_pct", summary["signals"])
        self.assertEqual(2, get.call_count)
        self.assertEqual("eq.record-a", get.call_args_list[0].kwargs["params"]["Patient Number"])
        self.assertEqual('id,"Patient Number","Date","CGM (mg / dl)"', get.call_args_list[0].kwargs["params"]["select"])
        self.assertEqual("Date.desc,id.desc", get.call_args_list[0].kwargs["params"]["order"])
        self.assertEqual("server-secret", get.call_args_list[0].kwargs["headers"]["apikey"])
        self.assertEqual("0-999", get.call_args_list[0].kwargs["headers"]["Range"])
        self.assertEqual("1000-1999", get.call_args_list[1].kwargs["headers"]["Range"])

    def test_70_percent_coverage_threshold_is_inclusive(self):
        all_rows = _rows(1344)
        selected = [
            all_rows[round(index * (len(all_rows) - 1) / 940)]
            for index in range(941)
        ]
        self._mock_pages(selected)

        summary = cgm_service.get_patient_cgm_summary(PATIENT_ID, now=NOW)

        self.assertEqual("adequate_coverage", summary["status"])
        self.assertGreaterEqual(summary["coverage_pct"], 70.0)
        self.assertTrue(summary["signals"])

    def test_just_below_70_percent_coverage_withholds_signals(self):
        all_rows = _rows(1344)
        selected = [
            all_rows[round(index * (len(all_rows) - 1) / 939)]
            for index in range(940)
        ]
        self._mock_pages(selected)

        summary = cgm_service.get_patient_cgm_summary(PATIENT_ID, now=NOW)

        self.assertEqual("insufficient_coverage", summary["status"])
        self.assertLess(summary["coverage_pct"], 70.0)
        self.assertEqual({}, summary["signals"])

    def test_inadequate_coverage_withholds_all_cgm_derived_signals(self):
        get = self._mock_pages(_rows(900))

        summary = cgm_service.get_patient_cgm_summary(PATIENT_ID, now=NOW)

        self.assertEqual("insufficient_coverage", summary["status"])
        self.assertLess(summary["coverage_pct"], 70.0)
        self.assertEqual({}, summary["signals"])
        self.assertTrue(summary["limitations"])

    def test_many_readings_in_a_short_span_do_not_pass_14_day_requirement(self):
        get = self._mock_pages(_rows(2000, interval_minutes=5))

        summary = cgm_service.get_patient_cgm_summary(PATIENT_ID, now=NOW)

        self.assertEqual("insufficient_coverage", summary["status"])
        self.assertLess(summary["coverage_pct"], 70.0)
        self.assertLess(summary["active_intervals"], summary["expected_intervals"])
        self.assertIn("complete 14-day window", " ".join(summary["limitations"]))
        self.assertEqual({}, summary["signals"])

    def test_dense_samples_inside_sparse_intervals_do_not_inflate_active_time(self):
        rows = []
        start = NOW - timedelta(days=14)
        occupied_slots = [
            round(index * (_EXPECTED_SAMPLES_TEST - 1) / 805)
            for index in range(806)
        ]
        for slot in occupied_slots:
            for minute in (5, 10, 15):
                stamp = start + timedelta(minutes=15 * slot + minute)
                rows.append({
                    "id": len(rows) + 1,
                    "Patient Number": PATIENT_ID,
                    "Date": stamp.isoformat(),
                    "CGM (mg / dl)": 120,
                })
        rows.sort(key=lambda row: (row["Date"], row["id"]), reverse=True)
        self._mock_pages(rows)

        summary = cgm_service.get_patient_cgm_summary(PATIENT_ID, now=NOW)

        self.assertEqual(2418, summary["observation_count"])
        self.assertEqual(806, summary["active_intervals"])
        self.assertEqual(1344, summary["expected_intervals"])
        self.assertEqual(60.0, summary["coverage_pct"])
        self.assertEqual("insufficient_coverage", summary["status"])
        self.assertEqual({}, summary["signals"])

    def test_duplicate_timestamps_are_deduplicated_before_coverage_and_metrics(self):
        rows = _rows(1344)
        duplicate = dict(rows[0])
        duplicate["id"] = 999999
        duplicate["CGM (mg / dl)"] = 250
        rows.insert(0, duplicate)
        get = self._mock_pages(rows)

        summary = cgm_service.get_patient_cgm_summary(PATIENT_ID, now=NOW)

        self.assertEqual(1344, summary["observation_count"])
        self.assertEqual(100.0, summary["coverage_pct"])
        expected_above = sum(1 for row in rows[1:] if row["CGM (mg / dl)"] > 180) + 1
        self.assertEqual(round(expected_above / 1344 * 100.0, 1), summary["signals"]["time_above_range_pct"])

    def test_stale_window_is_explicitly_marked_historical(self):
        old_now = NOW + timedelta(days=45)
        get = self._mock_pages(_rows(1344))

        summary = cgm_service.get_patient_cgm_summary(PATIENT_ID, now=old_now)

        self.assertEqual("adequate_coverage", summary["status"])
        self.assertEqual("stale", summary["freshness"])
        self.assertTrue(any("historical context" in item for item in summary["limitations"]))

    def test_mismatched_patient_rows_fail_closed(self):
        row = _rows(1)[0]
        row["Patient Number"] = "record-b"
        get = self._mock_pages([row])

        with self.assertRaises(SupabaseStorageError):
            cgm_service.get_patient_cgm_summary(PATIENT_ID, now=NOW)

    def test_supabase_outage_fails_closed(self):
        config = patch.object(
            cgm_service, "supabase_config",
            return_value=("https://example.supabase.co", "server-secret"),
        )
        headers = patch.object(cgm_service, "supabase_headers", return_value={"apikey": "server-secret"})
        request = patch.object(
            cgm_service.requests, "get",
            side_effect=cgm_service.requests.RequestException("private detail"),
        )
        config.start(); self.addCleanup(config.stop)
        headers.start(); self.addCleanup(headers.stop)
        request.start(); self.addCleanup(request.stop)

        with self.assertRaisesRegex(SupabaseStorageError, "CGM records could not be retrieved"):
            cgm_service.get_patient_cgm_summary(PATIENT_ID, now=NOW)

    def test_empty_dataset_reports_no_data_without_fabricating_metrics(self):
        self._mock_pages([])

        summary = cgm_service.get_patient_cgm_summary(PATIENT_ID, now=NOW)

        self.assertEqual("no_data", summary["status"])
        self.assertEqual({}, summary["signals"])
        self.assertEqual(0, summary["observation_count"])


if __name__ == "__main__":
    unittest.main()
