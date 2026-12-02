"""API authorization tests for controlled Knowledge Graph changes."""
from __future__ import annotations

import os
import sys
import time
import unittest
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "web/backend"))

import app as dashboard
import auth as auth_module
from services import kg_change_management_service as changes

SECRET = "kg-change-management-test-secret-at-least-32-characters"


class KGChangeManagementApiTests(unittest.TestCase):
    def setUp(self):
        self.env = patch.dict(os.environ, {"SUPABASE_JWT_SECRET": SECRET})
        self.env.start()
        self.addCleanup(self.env.stop)
        self.client = dashboard.app.test_client()

    def request_as(self, claims, method, path, **kwargs):
        with patch.object(auth_module, "_decode_token", return_value=claims):
            return getattr(self.client, method)(path, headers={"Authorization": "Bearer test-token"}, **kwargs)

    def claims(self, role, user_id="user-1"):
        return {"sub": user_id, "app_metadata": {"role": role}}

    def test_only_doctors_can_submit_and_read_proposals(self):
        with patch.object(dashboard, "submit_kg_change_proposal") as submit:
            denied = self.request_as(self.claims("patient"), "post", "/api/doctor/knowledge-graph/proposals", json={})
            self.assertEqual(403, denied.status_code)
            submit.assert_not_called()

            with patch.object(dashboard, "get_kg_user_permissions", return_value=[]), \
                 patch.object(dashboard, "list_kg_change_proposals", return_value=[]):
                allowed = self.request_as(self.claims("doctor"), "get", "/api/doctor/knowledge-graph/proposals")
            self.assertEqual(200, allowed.status_code)
            self.assertFalse(allowed.json["canReview"])

    def test_doctor_proposal_is_saved_as_unpublished(self):
        saved = {"id": "proposal-1", "status": "submitted"}
        with patch.object(dashboard, "submit_kg_change_proposal", return_value=saved) as submit:
            response = self.request_as(
                self.claims("doctor"), "post", "/api/doctor/knowledge-graph/proposals",
                json={
                    "targetType": "concept", "operation": "create", "targetKey": "New concept",
                    "proposedPayload": {"name": "New concept"}, "reason": "Add missing vocabulary.",
                },
            )
        self.assertEqual(201, response.status_code)
        self.assertFalse(response.json["published"])
        self.assertEqual("user-1", submit.call_args.args[0])

    def test_doctor_without_reviewer_permission_cannot_review(self):
        with patch.object(dashboard, "review_kg_change_proposal",
                          side_effect=PermissionError("A KG reviewer permission is required.")):
            response = self.request_as(
                self.claims("doctor"), "post",
                "/api/doctor/knowledge-graph/proposals/proposal-1/review",
                json={"decision": "approved", "note": "Reviewed."},
            )
        self.assertEqual(403, response.status_code)

    def test_only_platform_admin_can_manage_kg_permissions(self):
        with patch.object(dashboard, "list_kg_permissions") as list_permissions:
            denied = self.request_as(self.claims("doctor"), "get", "/api/admin/knowledge-graph/permissions")
            self.assertEqual(403, denied.status_code)
            list_permissions.assert_not_called()

        with patch.object(dashboard, "list_kg_permissions", return_value=[]) as list_permissions:
            allowed = self.request_as(self.claims("admin", "admin-1"), "get", "/api/admin/knowledge-graph/permissions")
            self.assertEqual(200, allowed.status_code)
            self.assertEqual([], allowed.json["permissions"])

    def test_admin_permission_grant_records_the_admin_identity(self):
        result = {"success": True, "affected": 1, "enabled": True}
        with patch.object(dashboard, "set_kg_permission", return_value=result) as set_permission:
            response = self.request_as(
                self.claims("admin", "admin-1"), "post", "/api/admin/knowledge-graph/permissions",
                json={"userId": "doctor-2", "permission": "kg_reviewer", "enabled": True, "reason": "Clinical reviewer appointment."},
            )
        self.assertEqual(200, response.status_code)
        self.assertEqual("admin-1", set_permission.call_args.args[0])
        self.assertEqual("doctor-2", set_permission.call_args.args[1])

    def test_approved_proposal_triggers_neo4j_sync_and_reports_sync_status(self):
        approved_rel = {
            "id": "proposal-rel-1",
            "status": "approved",
            "target_type": "relationship",
            "operation": "create",
            "target_key": "Obesity|RISK_FACTOR_FOR|Type 2 Diabetes",
            "proposed_payload": {
                "from": "Obesity",
                "relationship": "RISK_FACTOR_FOR",
                "to": "Type 2 Diabetes",
                "sourceRefs": ["[1]", "[17]"],
                "evidenceNote": "Population-level risk factor.",
            },
        }
        with patch.object(dashboard, "review_kg_change_proposal", return_value=approved_rel), \
             patch.object(dashboard, "sync_approved_proposal_to_neo4j", return_value=True) as sync_fn:
            response = self.request_as(
                self.claims("doctor", "reviewer-1"),
                "post",
                "/api/doctor/knowledge-graph/proposals/proposal-rel-1/review",
                json={"decision": "approved", "note": "Verified citations [1] and [17]."},
            )
        self.assertEqual(200, response.status_code)
        sync_fn.assert_called_once_with(approved_rel)
        self.assertTrue(response.json["published"])
        self.assertTrue(response.json["neo4jSynced"])

    def test_approved_source_proposal_completes_without_claiming_aura_node_write(self):
        approved_source = {
            "id": "proposal-src-1",
            "status": "approved",
            "target_type": "source",
            "operation": "create",
            "target_key": "[30]",
            "proposed_payload": {"ref": "[30]", "authors": "Lim et al.", "title": "CGM review", "publication": "Diabetes Care"},
        }
        with patch.object(dashboard, "review_kg_change_proposal", return_value=approved_source):
            response = self.request_as(
                self.claims("doctor", "reviewer-1"),
                "post",
                "/api/doctor/knowledge-graph/proposals/proposal-src-1/review",
                json={"decision": "approved", "note": "Bibliography verified."},
            )
        self.assertEqual(200, response.status_code)
        self.assertTrue(response.json["published"])
        self.assertFalse(response.json["neo4jSynced"])

    def test_direct_aura_mutations_require_kg_curator_permission(self):
        from services import kg_sync_service

        # Regular doctor without kg_curator must be denied on all 3 direct Aura endpoints
        for perms in ([], ["kg_reviewer"]):
            with patch.object(dashboard, "get_kg_user_permissions", return_value=perms), \
                 patch.object(dashboard, "upsert_clinical_concept") as upsert_concept, \
                 patch.object(dashboard, "delete_clinical_concept") as delete_concept, \
                 patch.object(dashboard, "upsert_clinical_relationship") as upsert_rel:
                r1 = self.request_as(self.claims("doctor"), "post", "/api/doctor/knowledge-graph/concepts", json={"name": "Test"})
                r2 = self.request_as(self.claims("doctor"), "delete", "/api/doctor/knowledge-graph/concepts/Test")
                r3 = self.request_as(self.claims("doctor"), "post", "/api/doctor/knowledge-graph/relationships", json={})
                self.assertEqual(403, r1.status_code)
                self.assertEqual(403, r2.status_code)
                self.assertEqual(403, r3.status_code)
                upsert_concept.assert_not_called()
                delete_concept.assert_not_called()
                upsert_rel.assert_not_called()

        # Doctor with explicit kg_curator permission is allowed
        with patch.object(dashboard, "get_kg_user_permissions", return_value=["kg_curator"]), \
             patch.object(dashboard, "upsert_clinical_concept", return_value={"name": "HbA1c", "category": "Health Indicator"}) as upsert_concept:
            allowed = self.request_as(
                self.claims("doctor", "curator-1"),
                "post",
                "/api/doctor/knowledge-graph/concepts",
                json={"name": "HbA1c", "category": "Health Indicator"},
            )
        self.assertEqual(201, allowed.status_code)
        upsert_concept.assert_called_once()

        # Verify kg_sync_service maps kg_change_management_service schema accurately
        with patch.object(kg_sync_service, "upsert_clinical_concept") as uc, \
             patch.object(kg_sync_service, "delete_clinical_concept") as dc, \
             patch.object(kg_sync_service, "upsert_clinical_relationship") as ur, \
             patch.object(kg_sync_service, "delete_clinical_relationship") as dr:
            self.assertTrue(kg_sync_service.sync_approved_proposal_to_neo4j({
                "target_type": "concept",
                "operation": "update",
                "target_key": "Obesity",
                "proposed_payload": {"description": "Updated note"},
            }))
            uc.assert_called_once_with(
                name="Obesity",
                category=None,
                description="Updated note",
                source_refs=None,
                scope=None,
                preserve_unset=True,
            )
            uc.reset_mock()

            # Empty sourceRefs list in an update payload must NOT wipe existing citations
            self.assertTrue(kg_sync_service.sync_approved_proposal_to_neo4j({
                "target_type": "concept",
                "operation": "update",
                "target_key": "Obesity",
                "proposed_payload": {"description": "Updated note", "sourceRefs": []},
            }))
            uc.assert_called_once_with(
                name="Obesity",
                category=None,
                description="Updated note",
                source_refs=None,
                scope=None,
                preserve_unset=True,
            )

            self.assertTrue(kg_sync_service.sync_approved_proposal_to_neo4j({
                "target_type": "concept",
                "operation": "retire",
                "target_key": "Obsolete Concept",
                "proposed_payload": {},
            }))
            dc.assert_called_once_with("Obsolete Concept")

            self.assertTrue(kg_sync_service.sync_approved_proposal_to_neo4j({
                "target_type": "relationship",
                "operation": "create",
                "target_key": "Obesity|RISK_FACTOR_FOR|Type 2 Diabetes",
                "proposed_payload": {
                    "from": "Obesity",
                    "relationship": "RISK_FACTOR_FOR",
                    "to": "Type 2 Diabetes",
                    "sourceRefs": ["[1]", "[17]"],
                    "evidenceNote": "Curated evidence.",
                },
            }))
            ur.assert_called_once_with(
                source_name="Obesity",
                predicate="RISK_FACTOR_FOR",
                target_name="Type 2 Diabetes",
                evidence_note="Curated evidence.",
                evidence_status="reviewed",
                source_refs=["[1]", "[17]"],
                scope="Type 2 Diabetes",
            )

            self.assertTrue(kg_sync_service.sync_approved_proposal_to_neo4j({
                "target_type": "relationship",
                "operation": "retire",
                "target_key": "Obesity|RISK_FACTOR_FOR|Type 2 Diabetes",
                "proposed_payload": {},
            }))
            dr.assert_called_once_with("Obesity", "RISK_FACTOR_FOR", "Type 2 Diabetes")

            self.assertTrue(kg_sync_service.sync_approved_proposal_to_neo4j({
                "target_type": "source",
                "operation": "update",
                "target_key": "[17]",
                "proposed_payload": {"note": "Reviewed"},
            }))

    def test_curator_permission_outage_and_malformed_json_bodies_fail_closed(self):
        with patch.object(
            dashboard,
            "get_kg_user_permissions",
            side_effect=changes.KGChangeManagementUnavailableError("Supabase down"),
        ), patch.object(dashboard, "upsert_clinical_concept") as upsert_concept:
            r = self.request_as(
                self.claims("doctor", "curator-1"),
                "post",
                "/api/doctor/knowledge-graph/concepts",
                json={"name": "HbA1c"},
            )
            self.assertEqual(503, r.status_code)
            upsert_concept.assert_not_called()

        for path in (
            "/api/doctor/knowledge-graph/proposals",
            "/api/doctor/knowledge-graph/proposals/proposal-1/review",
        ):
            bad = self.request_as(self.claims("doctor"), "post", path, json=["not-an-object"])
            self.assertEqual(400, bad.status_code)


if __name__ == "__main__":
    unittest.main()
