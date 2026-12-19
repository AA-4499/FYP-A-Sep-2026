"""HTTP-boundary regression tests for the Doctor What-If guardrail endpoint."""
from __future__ import annotations

import os
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "web/backend"))

import app as dashboard
import auth as auth_module

PATIENT_ID = "patient-test-01"
PREDICTION_ID = "b3c3e2c0-9b59-4d7e-a1e3-4f72a2a71d4a"
REQUEST_BODY = {"contract_version": "1.0", "prediction_id": PREDICTION_ID}
SECRET = "kg-guardrail-api-test-secret-at-least-32-characters"
ENDPOINT = f"/api/doctor/patients/{PATIENT_ID}/whatif-guardrails"


class KGGuardrailApiBoundaryTests(unittest.TestCase):
    """Exercise auth, assignment and error translation without live services."""

    def setUp(self):
        self.env = patch.dict(os.environ, {"SUPABASE_JWT_SECRET": SECRET})
        self.env.start()
        self.addCleanup(self.env.stop)
        self.client = dashboard.app.test_client()

    @staticmethod
    def claims(role="doctor", user_id="doctor-test"):
        return {"sub": user_id, "app_metadata": {"role": role}}

    def request_as(self, claims, body=REQUEST_BODY):
        # The route still receives a Bearer token. Only JWT decoding is stubbed;
        # this keeps the assignment helper's caller-token handoff observable.
        with patch.object(auth_module, "_decode_token", return_value=claims):
            return self.client.post(
                ENDPOINT,
                json=body,
                headers={"Authorization": "Bearer test-access-token"},
            )

    def test_missing_bearer_token_is_rejected_before_assignment_or_evaluation(self):
        with patch.object(dashboard, "get_doctor_assigned_patient_ids") as assignments, \
             patch.object(dashboard, "evaluate_whatif_guardrails") as evaluate:
            response = self.client.post(ENDPOINT, json=REQUEST_BODY)

        self.assertEqual(401, response.status_code)
        assignments.assert_not_called()
        evaluate.assert_not_called()

    def test_non_doctor_role_is_rejected_before_assignment_or_evaluation(self):
        with patch.object(dashboard, "get_doctor_assigned_patient_ids") as assignments, \
             patch.object(dashboard, "evaluate_whatif_guardrails") as evaluate:
            response = self.request_as(self.claims("patient"))

        self.assertEqual(403, response.status_code)
        assignments.assert_not_called()
        evaluate.assert_not_called()

    def test_unassigned_doctor_is_denied_before_guardrail_evaluation(self):
        with patch.object(dashboard, "get_doctor_assigned_patient_ids", return_value=[]), \
             patch.object(dashboard, "evaluate_whatif_guardrails") as evaluate:
            response = self.request_as(self.claims())

        self.assertEqual(403, response.status_code)
        evaluate.assert_not_called()

    def test_assignment_lookup_outage_fails_closed(self):
        with patch.object(
            dashboard,
            "get_doctor_assigned_patient_ids",
            side_effect=dashboard.PatientAssignmentUnavailableError("private upstream detail"),
        ), patch.object(dashboard, "evaluate_whatif_guardrails") as evaluate:
            response = self.request_as(self.claims())

        self.assertEqual(503, response.status_code)
        self.assertNotIn("private upstream detail", response.get_data(as_text=True))
        evaluate.assert_not_called()

    def test_assigned_doctor_passes_only_patient_and_validated_request_to_service(self):
        result = {
            "contract_version": "1.0",
            "status": "insufficient_reviewed_evidence",
            "alerts": [],
            "evidence_gaps": [],
        }
        with patch.object(
            dashboard, "get_doctor_assigned_patient_ids", return_value=[PATIENT_ID]
        ) as assignments, patch.object(
            dashboard, "evaluate_whatif_guardrails", return_value=result
        ) as evaluate:
            response = self.request_as(self.claims())

        self.assertEqual(200, response.status_code)
        self.assertEqual(result, response.get_json())
        assignments.assert_called_once_with("doctor-test", "test-access-token")
        evaluate.assert_called_once_with(PATIENT_ID, REQUEST_BODY)

    def test_non_object_body_is_rejected_after_assignment_check(self):
        with patch.object(
            dashboard, "get_doctor_assigned_patient_ids", return_value=[PATIENT_ID]
        ), patch.object(dashboard, "evaluate_whatif_guardrails") as evaluate, \
             patch.object(auth_module, "_decode_token", return_value=self.claims()):
            response = self.client.post(
                ENDPOINT,
                data="[]",
                content_type="application/json",
                headers={"Authorization": "Bearer test-access-token"},
            )

        self.assertEqual(400, response.status_code)
        evaluate.assert_not_called()

    def test_service_validation_error_maps_to_bad_request(self):
        with patch.object(
            dashboard, "get_doctor_assigned_patient_ids", return_value=[PATIENT_ID]
        ), patch.object(
            dashboard,
            "evaluate_whatif_guardrails",
            side_effect=dashboard.GuardrailPredictionValidationError("invalid saved snapshot"),
        ):
            response = self.request_as(self.claims())

        self.assertEqual(400, response.status_code)
        self.assertIn("invalid saved snapshot", response.get_json()["error"])

    def test_missing_patient_prediction_pair_maps_to_not_found(self):
        with patch.object(
            dashboard, "get_doctor_assigned_patient_ids", return_value=[PATIENT_ID]
        ), patch.object(
            dashboard, "evaluate_whatif_guardrails",
            side_effect=LookupError("No saved prediction matches this patient and prediction ID."),
        ):
            response = self.request_as(self.claims())

        self.assertEqual(404, response.status_code)

    def test_upstream_guardrail_failure_is_sanitised_as_unavailable(self):
        with patch.object(
            dashboard, "get_doctor_assigned_patient_ids", return_value=[PATIENT_ID]
        ), patch.object(
            dashboard,
            "evaluate_whatif_guardrails",
            side_effect=dashboard.KGGuardrailUnavailableError("private database connection detail"),
        ):
            response = self.request_as(self.claims())

        self.assertEqual(503, response.status_code)
        self.assertEqual("unavailable", response.get_json()["status"])
        self.assertNotIn("private database connection detail", response.get_data(as_text=True))


if __name__ == "__main__":
    unittest.main()
