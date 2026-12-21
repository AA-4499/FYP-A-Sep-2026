"""Tests for KG-grounded What-If guardrails and the Doctor-only API."""
from __future__ import annotations

import json
import os
import sys
import time
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

import jwt

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "web/backend"))

import app as dashboard
import auth as auth_module
from services import kg_guardrail_service as guardrails
from services import clinical_knowledge_graph_service as clinical_graph_service

SECRET = "kg-guardrails-test-secret-at-least-32-characters"
PATIENT_ID = "P-01"
PREDICTION_ID = "b3c3e2c0-9b59-4d7e-a1e3-4f72a2a71d4a"
MODEL_SHA = "a" * 64


def _edge(
    source,
    predicate,
    target,
    status="reviewed",
    refs=None,
    note="Reviewed evidence note.",
    scope="Type 2 Diabetes",
    evidence_type="literature",
    schema_version="t2dm-medical-kg-v1",
):
    return {
        "sourceName": source,
        "predicate": predicate,
        "targetName": target,
        "evidenceStatus": status,
        "sourceRefs": refs if refs is not None else ["[10]", "[20]"],
        "evidenceNote": note,
        "evidenceType": evidence_type,
        "scope": scope,
        "schemaVersion": schema_version,
    }


def _row(
    patient_id=PATIENT_ID,
    prediction_id=PREDICTION_ID,
    scenario=None,
    engine="gru",
    model_sha=MODEL_SHA,
    submission_origin="authenticated_client",
):
    if scenario is None:
        scenario = [120.0, 86.0, 65.0]
    output = {
        "patient_id": patient_id,
        "model_sha256": model_sha,
        "model_family": "conditional-v3",
        "delivery": "browser",
        "scenario_enabled": True,
        "horizons_minutes": [15, 30],
        "baseline": [
            {"timestamp": "2026-12-11T00:00:00Z", "value": 120.0},
            {"timestamp": "2026-12-11T00:15:00Z", "value": 125.0},
            {"timestamp": "2026-12-11T00:30:00Z", "value": 130.0},
        ],
        "scenario": [
            {"timestamp": "2026-12-11T00:00:00Z", "value": 120.0},
            {"timestamp": "2026-12-11T00:15:00Z", "value": float(scenario[1])},
            {"timestamp": "2026-12-11T00:30:00Z", "value": float(scenario[2])},
        ],
        "plans": {
            "scenario": {
                "events": [
                    {"kind": "bolus", "minutesAhead": 15, "amount": 2.0, "formulation": "rapid"},
                    {"kind": "activity", "minutesAhead": 30, "amount": 20, "met": 3.8},
                ]
            }
        },
        "shap_explanation": {
            "method": "exact_grouped_shapley",
            "target_horizon_min": 30,
            "predicted_value_mg_dl": float(scenario[-1]),
            "additivity_error_mg_dl": 0.01,
            "features": [
                {"feature_key": "planned_carbohydrates", "shap_value": -3.0},
                {"feature_key": "planned_bolus_insulin", "shap_value": 4.0},
            ],
        },
    }
    return {
        "id": prediction_id,
        "patient_id": patient_id,
        "engine": engine,
        "model_sha256": model_sha,
        "submission_origin": submission_origin,
        "created_at": "2026-12-11T00:00:00Z",
        "event_summary": "Synthetic test scenario",
        "output": output,
    }


def _sources():
    return {
        "references": [
            {"ref": "[10]", "title": "Hypoglycemia", "authors": "Source authors", "year": 2018, "doi": "10.0000/test10", "url": "https://example.test/10", "v1_usage": "used"},
            {"ref": "[20]", "title": "Glycemic goals and hypoglycemia", "authors": "Guideline body", "year": 2026, "doi": "10.0000/test20", "url": "https://example.test/20", "v1_usage": "used"},
            {"ref": "[22]", "title": "Time in range consensus", "authors": "Consensus group", "year": 2019, "doi": "10.0000/test22", "url": "https://example.test/22", "v1_usage": "used"},
        ]
    }


class KGGuardrailServiceTests(unittest.TestCase):
    def setUp(self):
        self.row = _row()
        self.patient = {"id": PATIENT_ID, "condition": "T2DM", "egfr": 92.0, "recorded_fields": {}}
        self.graph = {
            "source": "neo4j-aura",
            "readOnly": True,
            "nodes": [],
            "edges": [
                _edge("Blood Glucose", "SUPPORTS_ASSESSMENT_OF", "Hypoglycemia"),
                _edge("Blood Glucose", "SUPPORTS_ASSESSMENT_OF", "Hyperglycemia", refs=["[20]", "[22]"]),
            ],
        }
        self.patches = [
            patch.object(guardrails, "_fetch_saved_prediction", return_value=self.row),
            patch.object(guardrails, "get_patient", return_value=self.patient),
            patch.object(guardrails, "get_clinical_knowledge_graph", return_value=self.graph),
            patch.object(guardrails, "get_clinical_knowledge_sources", return_value=_sources()),
        ]
        for p in self.patches:
            p.start()
            self.addCleanup(p.stop)

    def _evaluate(self):
        return guardrails.evaluate_whatif_guardrails(
            PATIENT_ID, {"contract_version": "1.0", "prediction_id": PREDICTION_ID}
        )

    def test_reviewed_low_glucose_edge_triggers_review_required_alert(self):
        result = self._evaluate()
        self.assertEqual("evaluated", result["status"])
        self.assertEqual("PREDICTED_LOW_GLUCOSE", result["alerts"][0]["rule_id"])
        self.assertEqual(30, result["alerts"][0]["trigger"]["horizon_minutes"])
        self.assertAlmostEqual(65.0, result["alerts"][0]["trigger"]["predicted_glucose_mg_dl"])
        self.assertTrue(result["alerts"][0]["source_refs"])
        self.assertEqual(1, result["evidence_summary"]["relationships_used"])
        self.assertTrue(any(n["rule_id"] == "COMBINED_INSULIN_ACTIVITY_COVERAGE" for n in result["notices"]))
        self.assertTrue(any(n["rule_id"] == "OBSERVATIONAL_SIGN_REVIEW" for n in result["notices"]))

    def test_saved_whatif_context_returns_only_a_compact_validated_model_summary(self):
        context = guardrails.get_saved_whatif_context(PATIENT_ID, PREDICTION_ID)

        self.assertEqual(PREDICTION_ID, context["predictionId"])
        self.assertEqual("gru", context["engine"])
        self.assertEqual("authenticated_client", context["submissionOrigin"])
        self.assertIn("did not independently rerun inference", context["submissionCaveat"])
        self.assertEqual(30, context["horizonMinutes"])
        self.assertEqual(2, context["sampleCount"])
        self.assertEqual(["activity", "bolus"], context["eventKinds"])
        self.assertEqual(2, context["eventCount"])
        self.assertEqual(130.0, context["baseline"]["endMgDl"])
        self.assertEqual(65.0, context["scenario"]["endMgDl"])
        self.assertEqual(-65.0, context["scenarioMinusBaselineEndMgDl"])
        serialised = json.dumps(context)
        for forbidden in ("timestamp", "formulation", "model_sha256", "shap_explanation", '"amount"', "predicted_value"):
            self.assertNotIn(forbidden, serialised)
        self.assertIn("not an observed clinical response", context["interpretation"])

    def test_saved_whatif_context_preserves_service_role_and_legacy_unknown(self):
        for origin in ("service_role", "legacy_unknown"):
            with patch.object(guardrails, "_fetch_saved_prediction", return_value=_row(submission_origin=origin)):
                context = guardrails.get_saved_whatif_context(PATIENT_ID, PREDICTION_ID)
            self.assertEqual(origin, context["submissionOrigin"])
            self.assertIn("did not independently rerun inference", context["submissionCaveat"])
            if origin == "legacy_unknown":
                self.assertIn("original JWT role is unknown", context["submissionCaveat"])

    def test_saved_whatif_context_is_patient_bound(self):
        with patch.object(guardrails, "_fetch_saved_prediction", return_value=_row(patient_id="P-02")):
            with self.assertRaises(LookupError):
                guardrails.get_saved_whatif_context(PATIENT_ID, PREDICTION_ID)

    def test_saved_whatif_context_rejects_invalid_uuid_and_unsupported_engine(self):
        with patch.object(guardrails, "_fetch_saved_prediction", return_value=_row(submission_origin="forged")):
            with self.assertRaises(guardrails.GuardrailPredictionValidationError):
                guardrails.get_saved_whatif_context(PATIENT_ID, PREDICTION_ID)
        with self.assertRaises(guardrails.GuardrailPredictionValidationError):
            guardrails.get_saved_whatif_context(PATIENT_ID, "not-a-uuid")
        with patch.object(guardrails, "_fetch_saved_prediction", return_value=_row(engine="physiology")):
            with self.assertRaises(guardrails.GuardrailPredictionValidationError):
                guardrails.get_saved_whatif_context(PATIENT_ID, PREDICTION_ID)

    def test_prediction_lookup_is_bound_to_id_and_patient(self):
        # This test exercises the real REST lookup, unlike other service tests
        # that intentionally replace _fetch_saved_prediction in setUp.
        self.patches[0].stop()
        response = Mock(ok=True)
        response.json.return_value = [self.row]
        with patch.object(guardrails, "supabase_config", return_value=("https://example.test", "server-secret")), \
             patch.object(guardrails, "supabase_headers", return_value={"apikey": "server-secret"}), \
             patch.object(guardrails.requests, "get", return_value=response) as get:
            result = guardrails._fetch_saved_prediction(PATIENT_ID, PREDICTION_ID)
        self.assertEqual(PREDICTION_ID, result["id"])
        self.assertEqual(f"eq.{PREDICTION_ID}", get.call_args.kwargs["params"]["id"])
        self.assertEqual(f"eq.{PATIENT_ID}", get.call_args.kwargs["params"]["patient_id"])
        self.assertIn("submission_origin", get.call_args.kwargs["params"]["select"])

    def test_high_glucose_signal_requires_reviewed_hyperglycemia_edge(self):
        self.row["output"]["scenario"][1]["value"] = 190.0
        self.row["output"]["scenario"][2]["value"] = 210.0
        self.row["output"]["shap_explanation"]["predicted_value_mg_dl"] = 210.0
        result = self._evaluate()
        rule_ids = [item["rule_id"] for item in result["alerts"]]
        self.assertIn("PREDICTED_ABOVE_RANGE_GLUCOSE", rule_ids)
        alert = next(item for item in result["alerts"] if item["rule_id"] == "PREDICTED_ABOVE_RANGE_GLUCOSE")
        self.assertEqual(180.0, alert["trigger"]["threshold_mg_dl"])
        self.assertEqual(30, alert["trigger"]["horizon_minutes"])

    def test_candidate_edges_never_trigger_alert(self):
        self.graph["edges"][0]["evidenceStatus"] = "candidate_for_review"
        self.graph["edges"][1]["evidenceStatus"] = "candidate_for_review"
        result = self._evaluate()
        self.assertEqual("insufficient_reviewed_evidence", result["status"])
        self.assertEqual([], result["alerts"])
        self.assertTrue(any(item["rule_id"] == "PREDICTED_LOW_GLUCOSE" for item in result["evidence_gaps"]))
        self.assertEqual(2, result["evidence_summary"]["candidate_edges_excluded"])

    def test_missing_status_source_note_and_unresolved_ref_are_excluded(self):
        invalid_edges = [
            _edge("Blood Glucose", "SUPPORTS_ASSESSMENT_OF", "Hypoglycemia", status=None),
            _edge("Blood Glucose", "SUPPORTS_ASSESSMENT_OF", "Hypoglycemia", refs=[]),
            _edge("Blood Glucose", "SUPPORTS_ASSESSMENT_OF", "Hypoglycemia", refs=["[999]"]),
            _edge("Blood Glucose", "SUPPORTS_ASSESSMENT_OF", "Hypoglycemia", note=""),
        ]
        for edge in invalid_edges:
            self.graph["edges"] = [edge]
            self.assertEqual([], self._evaluate()["alerts"])

    def test_wrong_direction_or_scope_is_not_a_match(self):
        self.graph["edges"] = [
            _edge("Hypoglycemia", "SUPPORTS_ASSESSMENT_OF", "Blood Glucose"),
            _edge("Blood Glucose", "SUPPORTS_ASSESSMENT_OF", "Hypoglycemia", refs=["[10]", "[20]"]),
        ]
        self.graph["edges"][1]["scope"] = "Type 1 Diabetes"
        self.assertEqual([], self._evaluate()["alerts"])

        self.graph["edges"] = [
            _edge("Blood Glucose", "SUPPORTS_ASSESSMENT_OF", "Hypoglycemia")
        ]
        self.graph["edges"][0]["scope"] = ""
        self.assertEqual([], self._evaluate()["alerts"])

    def test_reviewed_edge_requires_exact_scope_and_explicit_provenance_metadata(self):
        invalid_edges = [
            _edge(
                "Blood Glucose", "SUPPORTS_ASSESSMENT_OF", "Hypoglycemia",
                scope="Type 2 Diabetes; Type 1 Diabetes",
            ),
            _edge(
                "Blood Glucose", "SUPPORTS_ASSESSMENT_OF", "Hypoglycemia",
                scope="Not Type 2 Diabetes",
            ),
            _edge(
                "Blood Glucose", "SUPPORTS_ASSESSMENT_OF", "Hypoglycemia",
                evidence_type="",
            ),
            _edge(
                "Blood Glucose", "SUPPORTS_ASSESSMENT_OF", "Hypoglycemia",
                evidence_type="expert_opinion",
            ),
            _edge(
                "Blood Glucose", "SUPPORTS_ASSESSMENT_OF", "Hypoglycemia",
                schema_version="",
            ),
            _edge(
                "Blood Glucose", "SUPPORTS_ASSESSMENT_OF", "Hypoglycemia",
                schema_version="legacy-v0",
            ),
        ]
        for edge in invalid_edges:
            with self.subTest(edge=edge):
                self.graph["edges"] = [edge]
                result = self._evaluate()
                self.assertEqual([], result["alerts"])
                self.assertTrue(result["evidence_gaps"])

    def test_missing_aura_relationship_metadata_is_not_filled_with_defaults(self):
        class FakeTransaction:
            def run(self, query):
                if "MATCH (n:MedicalConcept)" in query:
                    return [{
                        "name": "Blood Glucose",
                        "category": "measurement",
                        "description": "Blood glucose",
                        "sourceRefs": [],
                        "scope": "Type 2 Diabetes",
                        "schemaVersion": "t2dm-medical-kg-v1",
                    }]
                return [{
                    "sourceName": "Blood Glucose",
                    "predicate": "SUPPORTS_ASSESSMENT_OF",
                    "targetName": "Blood Glucose",
                    "sourceRefs": ["[20]"],
                    "evidenceNote": "A note",
                    "evidenceStatus": "reviewed",
                    "evidenceType": "",
                    "scope": "Type 2 Diabetes",
                    "schemaVersion": "",
                }]

        graph = clinical_graph_service._read_graph(FakeTransaction())
        self.assertEqual("", graph["edges"][0]["evidenceType"])
        self.assertEqual("", graph["edges"][0]["schemaVersion"])

    def test_large_negative_shap_additivity_error_is_rejected(self):
        self.row["output"]["shap_explanation"]["additivity_error_mg_dl"] = -1.1
        result = self._evaluate()
        self.assertTrue(any(
            item["rule_id"] == "SHAP_NOT_AVAILABLE_OR_UNVERIFIED"
            for item in result["notices"]
        ))
        self.assertFalse(any(
            item["rule_id"] == "OBSERVATIONAL_SIGN_REVIEW"
            for item in result["notices"]
        ))

    def test_renal_context_and_bolus_returns_gap_not_dose_advice(self):
        self.patient["egfr"] = 44.0
        result = self._evaluate()
        self.assertTrue(any(item["rule_id"] == "RENAL_CONTEXT_WITH_PLANNED_BOLUS" for item in result["evidence_gaps"]))
        rendered = str(result).casefold()
        self.assertNotIn("dose recommendation", rendered)
        self.assertNotIn("reduce insulin", rendered)

    def test_unresolved_or_mismatched_shap_is_not_used(self):
        self.row["output"]["shap_explanation"]["additivity_error_mg_dl"] = 1.1
        result = self._evaluate()
        self.assertTrue(any(item["rule_id"] == "SHAP_NOT_AVAILABLE_OR_UNVERIFIED" for item in result["notices"]))
        self.assertFalse(any(item["rule_id"] == "OBSERVATIONAL_SIGN_REVIEW" for item in result["notices"]))

    def test_invalid_forecast_and_baseline_only_scenarios_are_rejected(self):
        self.row["output"]["scenario"][1]["value"] = float("nan")
        with self.assertRaises(guardrails.GuardrailPredictionValidationError):
            self._evaluate()
        self.row["output"]["scenario"][1]["value"] = 86.0
        self.row["output"]["scenario_enabled"] = False
        with self.assertRaises(guardrails.GuardrailPredictionValidationError):
            self._evaluate()

    def test_unknown_request_fields_are_rejected(self):
        with self.assertRaises(guardrails.GuardrailPredictionValidationError):
            guardrails.evaluate_whatif_guardrails(
                PATIENT_ID,
                {"contract_version": "1.0", "prediction_id": PREDICTION_ID, "scenario": {"glucose": 10}},
            )

    def test_prediction_id_is_bound_to_patient(self):
        with patch.object(guardrails, "_fetch_saved_prediction", return_value=_row(patient_id="P-02")):
            with self.assertRaises(LookupError):
                self._evaluate()

    def test_forecast_horizons_are_derived_from_saved_timestamps(self):
        output = _row()["output"]
        output.pop("horizons_minutes")
        _, _, horizons = guardrails._validated_points(output)
        self.assertEqual([15, 30], horizons)

    def test_forecast_horizons_must_match_timestamps(self):
        output = _row()["output"]
        output["horizons_minutes"] = [10, 30]
        with self.assertRaises(guardrails.GuardrailPredictionValidationError):
            guardrails._validated_points(output)

    def test_baseline_and_scenario_timestamps_must_align(self):
        output = _row()["output"]
        output["scenario"][1]["timestamp"] = "2026-12-11T00:20:00Z"
        with self.assertRaises(guardrails.GuardrailPredictionValidationError):
            guardrails._validated_points(output)

    def test_forecast_timestamps_must_be_timezone_aware_and_increasing(self):
        output = _row()["output"]
        output["baseline"][1]["timestamp"] = "2026-12-11T00:15:00"
        output["scenario"][1]["timestamp"] = "2026-12-11T00:15:00"
        with self.assertRaises(guardrails.GuardrailPredictionValidationError):
            guardrails._validated_points(output)
        output = _row()["output"]
        output["baseline"][2]["timestamp"] = "2026-12-11T00:10:00Z"
        output["scenario"][2]["timestamp"] = "2026-12-11T00:10:00Z"
        with self.assertRaises(guardrails.GuardrailPredictionValidationError):
            guardrails._validated_points(output)


class KGGuardrailApiTests(unittest.TestCase):
    def setUp(self):
        self.env = patch.dict(os.environ, {"SUPABASE_JWT_SECRET": SECRET})
        self.env.start()
        self.addCleanup(self.env.stop)
        self.client = dashboard.app.test_client()

    def _headers(self, role="doctor"):
        token = jwt.encode(
            {
                "sub": "doctor-1",
                "exp": time.time() + 600,
                "aud": "authenticated",
                "role": "authenticated",
                "app_metadata": {"role": role},
            },
            SECRET,
            algorithm="HS256",
        )
        return {"Authorization": "Bearer " + token}

    def test_endpoint_requires_doctor_role(self):
        with patch.object(dashboard, "evaluate_whatif_guardrails") as service:
            response = self.client.post(
                f"/api/doctor/patients/{PATIENT_ID}/whatif-guardrails",
                json={"contract_version": "1.0", "prediction_id": PREDICTION_ID},
                headers=self._headers("patient"),
            )
        self.assertEqual(403, response.status_code)
        service.assert_not_called()

    def test_endpoint_requires_patient_assignment_before_service_call(self):
        with patch.object(auth_module, "_decode_token", return_value={
            "sub": "doctor-1", "app_metadata": {"role": "doctor"}
        }), patch.object(dashboard, "get_doctor_assigned_patient_ids", return_value=[]), \
             patch.object(dashboard, "evaluate_whatif_guardrails") as service:
            response = self.client.post(
                f"/api/doctor/patients/{PATIENT_ID}/whatif-guardrails",
                json={"contract_version": "1.0", "prediction_id": PREDICTION_ID},
                headers=self._headers(),
            )
        self.assertEqual(403, response.status_code)
        service.assert_not_called()

    def test_assigned_doctor_receives_guardrail_result(self):
        expected = {"contract_version": "1.0", "status": "no_applicable_signal", "alerts": []}
        with patch.object(auth_module, "_decode_token", return_value={
            "sub": "doctor-1", "app_metadata": {"role": "doctor"}
        }), patch.object(dashboard, "get_doctor_assigned_patient_ids", return_value=[PATIENT_ID]), \
             patch.object(dashboard, "evaluate_whatif_guardrails", return_value=expected) as service:
            response = self.client.post(
                f"/api/doctor/patients/{PATIENT_ID}/whatif-guardrails",
                json={"contract_version": "1.0", "prediction_id": PREDICTION_ID},
                headers=self._headers(),
            )
        self.assertEqual(200, response.status_code)
        self.assertEqual(expected, response.get_json())
        service.assert_called_once_with(
            PATIENT_ID, {"contract_version": "1.0", "prediction_id": PREDICTION_ID}
        )

    def test_bad_body_is_rejected(self):
        with patch.object(auth_module, "_decode_token", return_value={
            "sub": "doctor-1", "app_metadata": {"role": "doctor"}
        }), patch.object(dashboard, "get_doctor_assigned_patient_ids", return_value=[PATIENT_ID]):
            response = self.client.post(
                f"/api/doctor/patients/{PATIENT_ID}/whatif-guardrails",
                data="[]",
                content_type="application/json",
                headers=self._headers(),
            )
        self.assertEqual(400, response.status_code)


if __name__ == "__main__":
    unittest.main()
