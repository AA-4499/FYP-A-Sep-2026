"""Tests for the read-only clinical KG bibliography service and Doctor endpoint."""
from __future__ import annotations

import csv
import json
import os
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import patch

import jwt

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "web/backend"))

import app as dashboard
import auth as auth_module
from services import clinical_knowledge_sources_service as source_service

SECRET = "clinical-sources-test-secret-at-least-32-characters"


def auth_headers():
    token = jwt.encode(
        {
            "sub": "doctor-test",
            "exp": time.time() + 600,
            "aud": "authenticated",
            "role": "authenticated",
            "app_metadata": {"role": "doctor"},
        },
        SECRET,
        algorithm="HS256",
    )
    return {"Authorization": f"Bearer {token}"}


class ClinicalKnowledgeSourcesServiceTests(unittest.TestCase):
    def test_reads_checked_in_bibliography_and_calculates_digest(self):
        result = source_service.get_clinical_knowledge_sources()
        self.assertEqual("repository-bibliography", result["source"])
        self.assertEqual(35, result["totalReferences"])
        self.assertEqual(35, len(result["references"]))
        self.assertRegex(result["sha256"], r"^[a-f0-9]{64}$")
        self.assertEqual("[1]", result["references"][0]["ref"])
        current_activity_guideline = next(item for item in result["references"] if item["ref"] == "[31]")
        self.assertEqual(2027, current_activity_guideline["year"])
        self.assertEqual("10.2337/dc27-S005", current_activity_guideline["doi"])
        self.assertTrue(result["references"][0]["title"])
        self.assertTrue(result["references"][0]["url"].startswith("https://"))

    def test_t2dm_evidence_matrix_and_bibliography_are_structurally_consistent(self):
        package = (
            ROOT / "knowledge_graph" / "clinical_t2dm_kg_pack_reconciled_clean"
            / "knowledge_graph" / "clinical_t2dm"
        )
        references = json.loads((package / "references.json").read_text(encoding="utf-8-sig"))
        concepts = json.loads((package / "concept_catalog.json").read_text(encoding="utf-8-sig"))
        relationships = json.loads((package / "relationship_catalog.json").read_text(encoding="utf-8-sig"))
        with (package / "relationship_evidence_matrix.csv").open(encoding="utf-8-sig", newline="") as handle:
            matrix = list(csv.DictReader(handle))

        bibliography = {entry["ref"]: entry for entry in references["references"]}
        reference_ids = set(bibliography)
        concept_names = {entry["name"] for entry in concepts["concepts"]}
        catalog = relationships["relationships"]

        self.assertEqual("t2dm-medical-kg-v1", concepts["schemaVersion"])
        self.assertEqual(concepts["schemaVersion"], relationships["schemaVersion"])
        self.assertEqual(35, len(bibliography))
        self.assertEqual("used", bibliography["[31]"]["v1_usage"])
        self.assertEqual("catalogued_not_mapped_in_v1", bibliography["[32]"]["v1_usage"])
        self.assertEqual("10.1016/j.bjpt.2024.101146", bibliography["[32]"]["doi"])
        self.assertEqual("catalogued_not_mapped_in_v1", bibliography["[33]"]["v1_usage"])
        self.assertEqual("10.17632/yf9kpds2ny.1", bibliography["[33]"]["doi"])
        self.assertEqual("CC BY 4.0", bibliography["[33]"]["license"])
        self.assertEqual("catalogued_not_mapped_in_v1", bibliography["[34]"]["v1_usage"])
        self.assertEqual("10.13026/hv8f-3w60", bibliography["[34]"]["doi"])
        self.assertEqual("CC BY 4.0", bibliography["[34]"]["license"])
        self.assertIn("healthy, predominantly physically active sporting population", bibliography["[34]"]["note"])
        self.assertIn("participant ID", bibliography["[34]"]["note"])
        self.assertEqual("catalogued_not_mapped_in_v1", bibliography["[35]"]["v1_usage"])
        self.assertEqual("10.5281/zenodo.15194775", bibliography["[35]"]["doi"])
        self.assertEqual("CC BY 4.0", bibliography["[35]"]["license"])
        self.assertIn("13 people with T2DM", bibliography["[35]"]["note"])
        self.assertIn("four diabetic and one pre-diabetic", bibliography["[33]"]["note"])
        self.assertIn("five Type 2 diabetic and prediabetic participants", bibliography["[33]"]["note"])
        self.assertEqual(37, len(concept_names))
        self.assertEqual(42, len(matrix))
        self.assertEqual(42, len(catalog))

        def triple(item):
            return (
                str(item.get("from") or "").strip(),
                str(item.get("relationship") or "").strip(),
                str(item.get("to") or "").strip(),
            )

        physical_activity_rows = [
            row for row in matrix
            if triple(row) == ("Physical Activity", "INFORMS_MANAGEMENT_OF", "Type 2 Diabetes")
        ]
        self.assertEqual(1, len(physical_activity_rows))
        activity_source_refs = {
            part.strip() for part in physical_activity_rows[0]["sourceRefs"].split(";") if part.strip()
        }
        self.assertIn("[30]", activity_source_refs)
        self.assertIn("[31]", activity_source_refs)
        self.assertNotIn("[32]", activity_source_refs, "Publisher-restricted source must remain outside v1 AI evidence pending permission review")
        self.assertNotIn("[33]", activity_source_refs, "Five-person repeated-measures dataset must remain outside v1 clinical evidence pending cohort/file review")
        self.assertNotIn("[34]", activity_source_refs, "Healthy-cohort CGM/activity dataset must remain outside T2DM clinical evidence")
        self.assertNotIn("[35]", activity_source_refs, "Small metabolomics/lipidomics intervention dataset must remain outside v1 clinical evidence pending file-level review")
        self.assertEqual("candidate_for_review", physical_activity_rows[0]["reviewStatus"])
        matrix_triples = [triple(row) for row in matrix]
        catalog_triples = [triple(row) for row in catalog]
        self.assertEqual(len(matrix_triples), len(set(matrix_triples)), "Relationship triples must be unique")
        self.assertCountEqual(matrix_triples, catalog_triples, "Review matrix and seed catalogue must describe the same 42 relationships")

        catalog_by_triple = {triple(row): row for row in catalog}
        for row in matrix:
            catalog_row = catalog_by_triple[triple(row)]
            matrix_refs = sorted(part.strip() for part in row["sourceRefs"].split(";") if part.strip())
            catalog_refs = sorted(catalog_row.get("sourceRefs") or [])
            self.assertEqual(catalog_refs, matrix_refs, f"{triple(row)} source IDs must match the seed catalogue")
            self.assertEqual(catalog_row.get("evidenceNote"), row["evidenceNote"], f"{triple(row)} evidence note must match the seed catalogue")

        attached_refs = set()
        for row in matrix:
            self.assertEqual("candidate_for_review", row["reviewStatus"])
            self.assertTrue(row["evidenceNote"].strip())
            source_refs = [part.strip() for part in row["sourceRefs"].split(";") if part.strip()]
            self.assertTrue(source_refs, f"{triple(row)} must retain at least one source")
            self.assertEqual(len(source_refs), len(set(source_refs)), f"{triple(row)} contains duplicate source IDs")
            for source_ref in source_refs:
                self.assertIn(source_ref, reference_ids, f"{triple(row)} points to missing {source_ref}")
                self.assertEqual("used", bibliography[source_ref]["v1_usage"], f"Mapped {source_ref} must be marked used")
                attached_refs.add(source_ref)
            self.assertIn(row["from"], concept_names)
            self.assertIn(row["to"], concept_names)

        used_refs = {
            entry["ref"] for entry in references["references"]
            if entry.get("v1_usage") == "used"
        }
        self.assertEqual(used_refs, attached_refs, "Every bibliography entry marked used must be mapped, and every mapped source must be used")
        self.assertNotIn("[8]", attached_refs, "Type 1 CGM review must not support the Type 2-only graph")
        self.assertNotIn("[16]", attached_refs, "Type 1 diabetes review must not support the Type 2-only graph")
        self.assertEqual("catalogued_not_mapped_in_v1", bibliography["[14]"]["v1_usage"])
        self.assertEqual("catalogued_not_mapped_in_v1", bibliography["[32]"]["v1_usage"])
        self.assertIsNone(bibliography["[21]"].get("doi"), "WHO fact sheet is an online source without a DOI")
        self.assertTrue(bibliography["[21]"].get("url", "").startswith("https://"))

    def test_duplicate_reference_ids_are_rejected(self):
        payload = {
            "version": "test",
            "references": [
                {"ref": "[1]", "authors": "Author", "title": "Title", "publication": "Journal"},
                {"ref": "[1]", "authors": "Author", "title": "Title 2", "publication": "Journal"},
            ],
        }
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "references.json"
            path.write_text(__import__("json").dumps(payload), encoding="utf-8")
            with patch.object(source_service, "REFERENCES_PATH", path):
                with self.assertRaises(source_service.ClinicalKnowledgeSourcesUnavailableError):
                    source_service.get_clinical_knowledge_sources()

    def test_non_http_publisher_url_is_rejected(self):
        payload = {
            "version": "test",
            "references": [
                {"ref": "[1]", "authors": "Author", "title": "Title", "publication": "Journal",
                 "url": "javascript:alert(1)"},
            ],
        }
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "references.json"
            path.write_text(__import__("json").dumps(payload), encoding="utf-8")
            with patch.object(source_service, "REFERENCES_PATH", path):
                with self.assertRaises(source_service.ClinicalKnowledgeSourcesUnavailableError):
                    source_service.get_clinical_knowledge_sources()


class ClinicalKnowledgeSourcesApiTests(unittest.TestCase):
    def setUp(self):
        self.env = patch.dict(os.environ, {"SUPABASE_JWT_SECRET": SECRET})
        self.env.start()
        self.addCleanup(self.env.stop)
        self.client = dashboard.app.test_client()

    def test_endpoint_requires_doctor_authentication(self):
        with patch.object(dashboard, "get_clinical_knowledge_sources") as service:
            response = self.client.get("/api/doctor/knowledge-graph/sources")
            self.assertEqual(401, response.status_code)
            service.assert_not_called()

        with patch.object(auth_module, "_decode_token", return_value={
            "sub": "patient-user", "app_metadata": {"role": "patient"}
        }), patch.object(dashboard, "get_clinical_knowledge_sources") as service:
            response = self.client.get("/api/doctor/knowledge-graph/sources", headers=auth_headers())
            self.assertEqual(403, response.status_code)
            service.assert_not_called()

    def test_doctor_receives_bibliography(self):
        payload = {
            "source": "repository-bibliography",
            "version": "1.0",
            "sha256": "a" * 64,
            "totalReferences": 1,
            "references": [{"ref": "[1]", "title": "Test reference"}],
        }
        with patch.object(auth_module, "_decode_token", return_value={
            "sub": "doctor-user", "app_metadata": {"role": "doctor"}
        }), patch.object(dashboard, "get_clinical_knowledge_sources", return_value=payload):
            response = self.client.get("/api/doctor/knowledge-graph/sources", headers=auth_headers())
        self.assertEqual(200, response.status_code)
        self.assertEqual(payload, response.json)

    def test_invalid_bibliography_returns_503(self):
        with patch.object(auth_module, "_decode_token", return_value={
            "sub": "doctor-user", "app_metadata": {"role": "doctor"}
        }), patch.object(dashboard, "get_clinical_knowledge_sources",
                         side_effect=source_service.ClinicalKnowledgeSourcesUnavailableError("Bibliography invalid")):
            response = self.client.get("/api/doctor/knowledge-graph/sources", headers=auth_headers())
        self.assertEqual(503, response.status_code)
        self.assertEqual("repository-bibliography", response.json["source"])


if __name__ == "__main__":
    unittest.main()
