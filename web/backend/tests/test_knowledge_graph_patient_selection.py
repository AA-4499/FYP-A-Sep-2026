"""Tests for doctor patient assignment and graph-grounded KG analysis."""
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
from services import knowledge_graph_analysis_service as analysis_service
from services import patient_assignment_service as assignment_service
from models.training.supabase_io import SupabaseStorageError

SECRET = "knowledge-graph-test-secret-at-least-32-characters"


class AssignmentServiceTests(unittest.TestCase):
    def test_reads_assignments_using_callers_token_and_deduplicates(self):
        response = Mock()
        response.json.return_value = [{"patient_id": "P-02"}, {"patient_id": "P-01"}, {"patient_id": "P-01"}]
        response.raise_for_status.return_value = None
        with patch.object(assignment_service, "supabase_config", return_value=("https://example.supabase.co", "public-key")), \
             patch.object(assignment_service, "supabase_headers", return_value={"apikey": "public-key"}), \
             patch.object(assignment_service.requests, "get", return_value=response) as get:
            result = assignment_service.get_doctor_assigned_patient_ids("doctor-1", "caller-token")
        self.assertEqual(["P-01", "P-02"], result)
        self.assertEqual("Bearer caller-token", get.call_args.kwargs["headers"]["Authorization"])
        self.assertEqual("eq.doctor-1", get.call_args.kwargs["params"]["clinician_id"])

    def test_missing_supabase_config_fails_closed(self):
        from models.training.supabase_io import SupabaseStorageError
        with patch.object(assignment_service, "supabase_config", side_effect=SupabaseStorageError("config missing")):
            with self.assertRaises(assignment_service.PatientAssignmentUnavailableError):
                assignment_service.get_doctor_assigned_patient_ids("doctor-1", "caller-token")




def _bibliography(refs):
    return {
        "references": [
            {"ref": ref, "v1_usage": usage}
            for ref, usage in refs
        ]
    }


def _reviewed_edge(source, target, refs, **overrides):
    edge = {
        "source": source,
        "target": target,
        "sourceName": source.removeprefix("concept-").replace("-", " "),
        "targetName": target.removeprefix("concept-").replace("-", " "),
        "predicate": "ASSESSES",
        "sourceRefs": refs,
        "evidenceNote": "Reviewed literature supports this assessment relationship.",
        "evidenceStatus": "reviewed",
        "evidenceType": "literature",
        "scope": "Type 2 Diabetes",
        "schemaVersion": "t2dm-medical-kg-v1",
    }
    edge.update(overrides)
    return edge


class KnowledgeGraphAnalysisTests(unittest.TestCase):
    def test_saved_whatif_context_is_exposed_as_model_context_not_graph_evidence(self):
        whatif_context = {
            "predictionId": "b3c3e2c0-9b59-4d7e-a1e3-4f72a2a71d4a",
            "savedAt": "2026-12-11T00:00:00Z",
            "engine": "gru",
            "submissionOrigin": "authenticated_client",
            "horizonMinutes": 30,
            "sampleCount": 2,
            "eventKinds": ["activity", "meal"],
            "eventCount": 2,
            "baseline": {"minimumMgDl": 125.0, "maximumMgDl": 130.0, "endMgDl": 130.0},
            "scenario": {"minimumMgDl": 65.0, "maximumMgDl": 86.0, "endMgDl": 65.0},
            "scenarioMinusBaselineEndMgDl": -65.0,
            "interpretation": "Saved model comparison only.",
        }
        context = analysis_service._graph_context(
            {"elements": {"nodes": [], "edges": []}},
            {"nodes": [], "edges": []},
            {},
            whatif_context=whatif_context,
        )
        self.assertEqual(whatif_context["predictionId"], context["whatIfScenario"]["predictionId"])
        self.assertEqual("authenticated_client", context["whatIfScenario"]["submissionOrigin"])
        self.assertIn("did not independently rerun inference", context["whatIfScenario"]["submissionCaveat"])
        self.assertEqual(0, context["matchedConceptCount"])
        self.assertEqual([], context["reviewedRelationshipSourceRefs"])

        local = analysis_service._local_analysis(context)
        self.assertEqual(whatif_context["predictionId"], local["whatIfScenario"]["predictionId"])
        self.assertTrue(any("Saved What-If model comparison" in item for item in local["observations"]))

    def test_legacy_whatif_submission_origin_remains_unknown(self):
        value = {
            "predictionId": "b3c3e2c0-9b59-4d7e-a1e3-4f72a2a71d4a",
            "engine": "gru",
            "submissionOrigin": "legacy_unknown",
            "horizonMinutes": 30,
            "sampleCount": 2,
            "eventKinds": [],
            "eventCount": 0,
            "baseline": {"minimumMgDl": 120.0, "maximumMgDl": 130.0, "endMgDl": 125.0},
            "scenario": {"minimumMgDl": 118.0, "maximumMgDl": 128.0, "endMgDl": 123.0},
            "scenarioMinusBaselineEndMgDl": -2.0,
            "interpretation": "Saved model comparison only.",
        }
        normalised = analysis_service._whatif_scenario_context(value)
        self.assertEqual("legacy_unknown", normalised["submissionOrigin"])
        self.assertIn("original JWT role is unknown", normalised["submissionCaveat"])
        self.assertNotIn("authenticated_client", normalised["submissionCaveat"])
        self.assertNotIn("service_role", normalised["submissionCaveat"])

    def test_candidate_relationships_are_excluded_from_analysis(self):
        patient_graph = {"elements": {"nodes": [
            {"data": {"id": "patient", "label": "Patient", "kind": "Patient"}},
            {"data": {"id": "disease", "label": "Type 2 Diabetes", "kind": "Condition"}},
        ], "edges": []}}
        clinical_graph = {
            "nodes": [
                {"id": "concept-t2dm", "name": "Type 2 Diabetes", "category": "Disease",
                 "description": "T2D", "sourceRefs": ["[17]"]},
                {"id": "concept-diabetes", "name": "Diabetes", "category": "Disease",
                 "description": "Parent", "sourceRefs": ["[17]"]},
            ],
            "edges": [{
                "source": "concept-t2dm", "target": "concept-diabetes",
                "sourceName": "Type 2 Diabetes", "targetName": "Diabetes", "predicate": "IS_A",
                "sourceRefs": ["[17]"], "evidenceNote": "Candidate edge",
                "evidenceStatus": "candidate_for_review",
            }],
        }
        with patch.object(analysis_service, "get_clinical_knowledge_graph", return_value=clinical_graph), \
             patch.object(analysis_service, "get_clinical_knowledge_sources", return_value=_bibliography([("[17]", "used")])), \
             patch.dict(os.environ, {"KG_AI_PROVIDER": "rules"}, clear=False):
            result = analysis_service.analyze_patient_knowledge_graph(patient_graph)
        self.assertEqual("rules", result["provider"])
        self.assertEqual(1, result["contextStats"]["matchedConcepts"])
        self.assertEqual(0, result["contextStats"]["reviewedRelationships"])
        self.assertEqual(1, result["contextStats"]["candidateRelationshipsExcluded"])
        self.assertIsNone(result["recommendationDraft"])
        self.assertFalse(any("Candidate edge" in item for item in result["observations"]))

    def test_glycemic_signals_enrich_concept_ranking_citations_and_recommendation_draft(self):
        patient_graph = {
            "elements": {
                "nodes": [
                    {"data": {"id": "patient", "label": "Patient", "kind": "Patient"}},
                    {"data": {"id": "disease", "label": "T2DM", "kind": "Condition"}},
                ],
                "edges": [],
            },
            "signals": {"hba1c": 8.2, "fasting_glucose": 8.4},
        }
        clinical_graph = {
            "nodes": [
                {"id": "concept-t2dm", "name": "Type 2 Diabetes", "category": "Disease", "description": "T2D", "sourceRefs": ["[17]"]},
                {"id": "concept-hba1c", "name": "HbA1c", "category": "Health Indicator", "description": "Glycated Hb", "sourceRefs": ["[9]", "[20]"]},
                {"id": "concept-tir", "name": "Time in Range", "category": "CGM Metric", "description": "CGM TIR", "sourceRefs": ["[20]", "[22]"]},
                {"id": "concept-hypo", "name": "Hypoglycemia", "category": "Glycaemic Event", "description": "Low glucose", "sourceRefs": ["[10]", "[20]"]},
                {"id": "concept-gc", "name": "Glycaemic Control", "category": "Clinical Concept", "description": "Control", "sourceRefs": ["[20]"]},
            ],
            "edges": [
                _reviewed_edge(
                    "concept-tir", "concept-gc", ["[20]", "[22]"],
                    sourceName="Time in Range", targetName="Glycaemic Control",
                ),
                _reviewed_edge(
                    "concept-hba1c", "concept-gc", ["[9]", "[20]"],
                    sourceName="HbA1c", targetName="Glycaemic Control",
                ),
            ],
        }
        with patch.object(analysis_service, "get_clinical_knowledge_graph", return_value=clinical_graph), \
             patch.object(analysis_service, "get_clinical_knowledge_sources", return_value=_bibliography([
                 ("[9]", "used"), ("[10]", "used"), ("[17]", "used"),
                 ("[20]", "used"), ("[22]", "used"),
             ])), \
             patch.dict(os.environ, {"KG_AI_PROVIDER": "rules"}, clear=False):
            result = analysis_service.analyze_patient_knowledge_graph(
                patient_graph,
                patient_signals={"timeInRangePct": 54, "timeBelowRangePct": 5.2},
            )
        self.assertGreaterEqual(result["contextStats"]["activeSignals"], 3)
        self.assertEqual(5, result["contextStats"]["matchedConcepts"])
        self.assertEqual(2, result["contextStats"]["reviewedRelationships"])
        self.assertIn("[20]", result["citedSourceRefs"])
        self.assertEqual("[20]", result["citedSourceRefs"][0])
        draft = result["recommendationDraft"]
        self.assertEqual("Urgent", draft["priority"])
        self.assertIn("[20]", draft["rationale"])
        self.assertIn("[20]", draft["sourceRefs"])
        self.assertNotIn(
            "[17]",
            draft["sourceRefs"],
            "Draft citations must come from reviewed relationships, not concept-only metadata",
        )


    def test_reviewed_status_without_complete_provenance_cannot_drive_analysis_or_draft(self):
        patient_graph = {"elements": {"nodes": [
            {"data": {"id": "patient", "label": "Patient", "kind": "Patient"}},
            {"data": {"id": "disease", "label": "Type 2 Diabetes", "kind": "Condition"}},
        ], "edges": []}}
        nodes = [
            {"id": "concept-t2dm", "name": "Type 2 Diabetes", "category": "Disease",
             "description": "T2D", "sourceRefs": ["[17]"]},
            {"id": "concept-other", "name": "Diabetes", "category": "Disease",
             "description": "Diabetes", "sourceRefs": ["[17]"]},
        ]
        base = _reviewed_edge("concept-t2dm", "concept-other", ["[17]"])
        invalid_edges = [
            {**base, "evidenceType": ""},
            {**base, "scope": "Type 1 Diabetes"},
            {**base, "schemaVersion": "legacy-v0"},
            {**base, "evidenceNote": ""},
            {**base, "sourceRefs": ["[999]"]},
            {**base, "sourceRefs": ["[23]"]},
        ]
        with patch.object(
            analysis_service, "get_clinical_knowledge_graph",
            return_value={"nodes": nodes, "edges": invalid_edges},
        ), patch.object(
            analysis_service, "get_clinical_knowledge_sources",
            return_value=_bibliography([("[17]", "used"), ("[23]", "not_used")]),
        ), patch.dict(os.environ, {"KG_AI_PROVIDER": "rules"}, clear=False):
            result = analysis_service.analyze_patient_knowledge_graph(patient_graph)

        self.assertEqual(0, result["contextStats"]["reviewedRelationships"])
        self.assertEqual(6, result["contextStats"]["incompleteReviewedRelationshipsExcluded"])
        self.assertIsNone(result["recommendationDraft"])
        self.assertFalse(any("Reviewed links:" in item for item in result["observations"]))
        self.assertTrue(any("provenance" in item for item in result["observations"]))

    def test_analysis_fails_closed_when_bibliography_cannot_be_verified(self):
        patient_graph = {"elements": {"nodes": [
            {"data": {"id": "disease", "label": "Type 2 Diabetes", "kind": "Condition"}},
        ], "edges": []}}
        with patch.object(
            analysis_service, "get_clinical_knowledge_graph",
            return_value={"nodes": [], "edges": []},
        ), patch.object(
            analysis_service, "get_clinical_knowledge_sources",
            side_effect=OSError("private file detail"),
        ):
            with self.assertRaises(analysis_service.KnowledgeGraphAnalysisUnavailableError):
                analysis_service.analyze_patient_knowledge_graph(patient_graph)

    def test_openai_can_generate_a_draft_citing_only_reviewed_relationship_sources(self):
        patient_graph = {
            "elements": {"nodes": [
                {"data": {"id": "patient", "label": "Patient", "kind": "Patient"}},
                {"data": {"id": "disease", "label": "Type 2 Diabetes", "kind": "Condition"}},
            ], "edges": []},
            "signals": {"hba1c": 8.2},
        }
        clinical_graph = {
            "nodes": [
                {"id": "concept-t2dm", "name": "Type 2 Diabetes", "category": "Disease",
                 "description": "T2D", "sourceRefs": ["[17]"]},
                {"id": "concept-hba1c", "name": "HbA1c", "category": "Health Indicator",
                 "description": "Glycated haemoglobin", "sourceRefs": ["[9]", "[20]"]},
                {"id": "concept-control", "name": "Glycaemic Control", "category": "Clinical Concept",
                 "description": "Glycaemic control", "sourceRefs": ["[20]"]},
            ],
            "edges": [
                _reviewed_edge(
                    "concept-hba1c", "concept-control", ["[20]"],
                    sourceName="HbA1c", targetName="Glycaemic Control",
                ),
            ],
        }
        model_output = {
            "summary": "The recorded HbA1c signal maps to reviewed glycaemic-control evidence.",
            "observations": ["The record includes an elevated HbA1c signal."],
            "followUpQuestions": ["Confirm that the laboratory result is current."],
            "recommendationDraft": {
                "title": "Review the latest glycaemic-control result",
                "patientMessage": "Please review the latest laboratory result with your care team and confirm whether the monitoring plan remains appropriate.",
                "rationale": "The recorded HbA1c signal is connected to reviewed HbA1c to glycaemic-control evidence.",
                "category": "Monitoring",
                "priority": "For review",
                "sourceRefs": ["[20]"],
            },
        }
        response = Mock()
        response.json.return_value = {"output_text": json.dumps(model_output)}
        whatif_context = {
            "predictionId": "b3c3e2c0-9b59-4d7e-a1e3-4f72a2a71d4a",
            "savedAt": "2026-12-20T10:15:00+00:00",
            "engine": "gru",
            "submissionOrigin": "authenticated_client",
            "submissionCaveat": "Supabase records insertion role only; the API did not independently rerun inference.",
            "horizonMinutes": 30,
            "sampleCount": 2,
            "eventKinds": ["activity"],
            "eventCount": 1,
            "baseline": {"minimumMgDl": 120.0, "maximumMgDl": 140.0, "endMgDl": 130.0},
            "scenario": {"minimumMgDl": 110.0, "maximumMgDl": 135.0, "endMgDl": 115.0},
            "scenarioMinusBaselineEndMgDl": -15.0,
            "interpretation": "Saved model comparison only.",
        }
        with patch.object(analysis_service, "get_clinical_knowledge_graph", return_value=clinical_graph), \
             patch.object(analysis_service, "get_clinical_knowledge_sources", return_value=_bibliography([
                 ("[9]", "used"), ("[17]", "used"), ("[20]", "used"),
             ])), \
             patch.object(analysis_service.requests, "post", return_value=response) as post, \
             patch.dict(os.environ, {
                 "KG_AI_PROVIDER": "openai",
                 "OPENAI_API_KEY": "test-api-key",
                 "OPENAI_MODEL": "gpt-test",
             }, clear=False):
            result = analysis_service.analyze_patient_knowledge_graph(
                patient_graph,
                cgm_summary={
                    "status": "adequate_coverage",
                    "window_days": 14,
                    "observation_count": 1180,
                    "expected_observations": 1344,
                    "coverage_pct": 87.8,
                    "minimum_coverage_pct": 70.0,
                    "window_start": "2026-12-05T12:00:00+00:00",
                    "window_end": "2026-12-19T11:45:00+00:00",
                    "latest_age_days": 0.0,
                    "freshness": "recent",
                    "signals": {"time_in_range_pct": 72.0},
                    "limitations": [],
                },
                whatif_context=whatif_context,
            )

        draft = result["recommendationDraft"]
        self.assertEqual("openai", result["provider"])
        self.assertEqual("generated", result["recommendationDraftStatus"])
        self.assertEqual("openai", result["recommendationDraftProvider"])
        self.assertEqual("Review the latest glycaemic-control result", draft["title"])
        self.assertEqual(["[20]"], draft["sourceRefs"])
        self.assertNotIn("[17]", draft["sourceRefs"], "Concept-only citations must not be accepted for AI drafts")
        returned_whatif = result["whatIfScenario"]
        self.assertEqual(whatif_context["predictionId"], returned_whatif["predictionId"])
        self.assertEqual(whatif_context["savedAt"], returned_whatif["savedAt"])
        self.assertEqual(whatif_context["baseline"], returned_whatif["baseline"])
        self.assertEqual(whatif_context["scenario"], returned_whatif["scenario"])
        self.assertEqual(whatif_context["scenarioMinusBaselineEndMgDl"], returned_whatif["scenarioMinusBaselineEndMgDl"])
        self.assertIn("not an observed clinical response", returned_whatif["interpretation"])
        self.assertIn("not clinical evidence", draft["rationale"])
        self.assertIn("-15.0 mg/dL", draft["rationale"])
        self.assertIn("does not establish a causal event effect", draft["rationale"])

        request_payload = post.call_args.kwargs["json"]
        self.assertFalse(request_payload["store"])
        self.assertEqual("json_schema", request_payload["text"]["format"]["type"])
        self.assertTrue(request_payload["text"]["format"]["strict"])
        user_context = request_payload["input"][1]["content"][0]["text"]
        self.assertNotIn("record-a", user_context)
        self.assertNotIn("cgmReadings", user_context)
        self.assertIn('"coveragePct":87.8', user_context)
        self.assertIn('"freshness":"recent"', user_context)
        self.assertNotIn("windowStart", user_context)
        self.assertNotIn("windowEnd", user_context)
        self.assertNotIn("observationCount", user_context)
        self.assertNotIn("2026-12-19T11:45:00", user_context)
        self.assertIn('"whatIfScenario":{', user_context)
        self.assertIn('"scenarioMinusBaselineEndMgDl":-15.0', user_context)
        self.assertIn('"eventKinds":["activity"]', user_context)
        self.assertIn('"submissionOrigin":"authenticated_client"', user_context)
        self.assertIn("did not independently rerun inference", user_context)
        self.assertNotIn(whatif_context["predictionId"], user_context)
        self.assertNotIn(whatif_context["savedAt"], user_context)
        self.assertNotIn("model_sha256", user_context)
        system_context = request_payload["input"][0]["content"][0]["text"]
        self.assertIn("not clinical evidence", system_context)
        self.assertIn("does not prove that model inference was independently executed", system_context)
        self.assertIn("Do not infer execution authenticity", system_context)
        self.assertIn("Do not claim that a planned meal, insulin or activity event caused", system_context)
        self.assertEqual("2026-12-19T11:45:00+00:00", result["recordedCgmWindow"]["windowEnd"])

    def test_openai_draft_is_rejected_when_it_invents_a_reference(self):
        patient_graph = {
            "elements": {"nodes": [
                {"data": {"id": "disease", "label": "Type 2 Diabetes", "kind": "Condition"}},
            ], "edges": []},
            "signals": {"hba1c": 8.1},
        }
        clinical_graph = {
            "nodes": [
                {"id": "concept-t2dm", "name": "Type 2 Diabetes", "category": "Disease", "description": "T2D"},
                {"id": "concept-hba1c", "name": "HbA1c", "category": "Health Indicator", "description": "Glycated Hb"},
                {"id": "concept-gc", "name": "Glycaemic Control", "category": "Clinical Concept", "description": "Control"},
            ],
            "edges": [
                _reviewed_edge(
                    "concept-hba1c", "concept-gc", ["[20]"],
                    sourceName="HbA1c", targetName="Glycaemic Control",
                ),
            ],
        }
        model_output = {
            "summary": "Reviewed glycaemic context is available.",
            "observations": [],
            "followUpQuestions": [],
            "recommendationDraft": {
                "title": "Unsupported reference draft",
                "patientMessage": "Discuss the pattern with your care team.",
                "rationale": "This text is not sufficient to validate citations.",
                "category": "Monitoring",
                "priority": "For review",
                "sourceRefs": ["[20]", "[999]"],
            },
        }
        response = Mock()
        response.json.return_value = {"output_text": json.dumps(model_output)}
        with patch.object(analysis_service, "get_clinical_knowledge_graph", return_value=clinical_graph), \
             patch.object(analysis_service, "get_clinical_knowledge_sources", return_value=_bibliography([("[20]", "used")])), \
             patch.object(analysis_service.requests, "post", return_value=response), \
             patch.dict(os.environ, {
                 "KG_AI_PROVIDER": "openai",
                 "OPENAI_API_KEY": "test-api-key",
                 "OPENAI_MODEL": "gpt-test",
             }, clear=False):
            result = analysis_service.analyze_patient_knowledge_graph(patient_graph)

        self.assertIsNone(result["recommendationDraft"])
        self.assertEqual("rejected_unverified_output", result["recommendationDraftStatus"])
        self.assertIsNone(result["recommendationDraftProvider"])

    def test_openai_cannot_generate_draft_without_reviewed_relationships(self):
        patient_graph = {
            "elements": {"nodes": [
                {"data": {"id": "disease", "label": "Type 2 Diabetes", "kind": "Condition"}},
            ], "edges": []},
        }
        clinical_graph = {
            "nodes": [
                {"id": "concept-t2dm", "name": "Type 2 Diabetes", "category": "Disease"},
                {"id": "concept-other", "name": "Diabetes", "category": "Disease"},
            ],
            "edges": [{
                "source": "concept-t2dm", "target": "concept-other",
                "sourceName": "Type 2 Diabetes", "targetName": "Diabetes", "predicate": "IS_A",
                "sourceRefs": ["[17]"], "evidenceNote": "Candidate relationship",
                "evidenceStatus": "candidate_for_review",
            }],
        }
        model_output = {
            "summary": "The candidate relationship is excluded.",
            "observations": [],
            "followUpQuestions": [],
            "recommendationDraft": {
                "title": "Candidate-based draft",
                "patientMessage": "Discuss the pattern with your care team.",
                "rationale": "Candidate links cannot support this draft.",
                "category": "Monitoring",
                "priority": "For review",
                "sourceRefs": ["[17]"],
            },
        }
        response = Mock()
        response.json.return_value = {"output_text": json.dumps(model_output)}
        with patch.object(analysis_service, "get_clinical_knowledge_graph", return_value=clinical_graph), \
             patch.object(analysis_service, "get_clinical_knowledge_sources", return_value=_bibliography([("[17]", "used")])), \
             patch.object(analysis_service.requests, "post", return_value=response), \
             patch.dict(os.environ, {
                 "KG_AI_PROVIDER": "openai",
                 "OPENAI_API_KEY": "test-api-key",
                 "OPENAI_MODEL": "gpt-test",
             }, clear=False):
            result = analysis_service.analyze_patient_knowledge_graph(patient_graph)

        self.assertEqual(0, result["contextStats"]["reviewedRelationships"])
        self.assertIsNone(result["recommendationDraft"])
        self.assertEqual("rejected_unverified_output", result["recommendationDraftStatus"])

    def test_openai_draft_rejects_medication_category_and_urgent_priority(self):
        context = {
            "reviewedRelationships": [{"source": "HbA1c", "predicate": "ASSESSES", "target": "Glycaemic Control"}],
            "reviewedRelationshipSourceRefs": ["[20]"],
        }
        candidate = {
            "title": "Change medication",
            "patientMessage": "Change the current medication.",
            "rationale": "Not allowed.",
            "category": "Medication",
            "priority": "Urgent",
            "sourceRefs": ["[20]"],
        }
        self.assertIsNone(analysis_service._validated_ai_recommendation_draft(candidate, context))

        safe_category_but_unsafe_text = {
            "title": "Review the monitoring plan",
            "patientMessage": "Please change your insulin dose after reviewing this pattern.",
            "rationale": "This is an unapproved treatment instruction.",
            "category": "Monitoring",
            "priority": "For review",
            "sourceRefs": ["[20]"],
        }
        self.assertIsNone(
            analysis_service._validated_ai_recommendation_draft(safe_category_but_unsafe_text, context)
        )


    def test_adequate_server_cgm_summary_overrides_legacy_patient_summary_tir(self):
        patient_graph = {
            "elements": {"nodes": [
                {"data": {"id": "disease", "label": "Type 2 Diabetes", "kind": "Condition"}},
            ], "edges": []},
            "signals": {
                "hba1c": 8.2,
                "time_in_range_pct": 25.0,
                "time_above_range_pct": 55.0,
                "mean_glucose": 230.0,
            },
        }
        cgm_summary = {
            "status": "adequate_coverage",
            "window_days": 14,
            "observation_count": 1100,
            "expected_observations": 1344,
            "coverage_pct": 81.8,
            "minimum_coverage_pct": 70.0,
            "window_start": "2026-12-05T12:00:00+00:00",
            "window_end": "2026-12-19T11:45:00+00:00",
            "latest_age_days": 0.0,
            "freshness": "recent",
            "signals": {
                "time_in_range_pct": 78.0,
                "time_below_range_pct": 1.0,
                "time_above_range_pct": 21.0,
                "mean_glucose": 145.0,
                "cv_pct": 29.0,
            },
            "limitations": [],
        }

        context = analysis_service._graph_context(
            patient_graph, {"nodes": [], "edges": []}, {}, cgm_summary=cgm_summary
        )
        codes = {signal["code"] for signal in context["activeSignals"]}

        self.assertIn("target_tir", codes)
        self.assertNotIn("suboptimal_tir", codes)
        self.assertNotIn("hyperglycemia_signal", codes)
        self.assertIn("elevated_hba1c", codes)
        self.assertEqual(81.8, context["cgmWindow"]["coveragePct"])
        self.assertEqual("recent", context["cgmWindow"]["freshness"])

    def test_inadequate_server_cgm_coverage_withholds_legacy_cgm_metrics(self):
        patient_graph = {
            "elements": {"nodes": [
                {"data": {"id": "disease", "label": "Type 2 Diabetes", "kind": "Condition"}},
            ], "edges": []},
            "signals": {
                "hba1c": 8.2,
                "time_in_range_pct": 20.0,
                "time_below_range_pct": 5.0,
                "time_above_range_pct": 60.0,
                "mean_glucose": 240.0,
                "cv_pct": 48.0,
                "hasHyperglycemia": True,
            },
        }
        cgm_summary = {
            "status": "insufficient_coverage",
            "window_days": 14,
            "observation_count": 800,
            "expected_observations": 1344,
            "coverage_pct": 59.5,
            "minimum_coverage_pct": 70.0,
            "window_start": "2026-12-07T12:00:00+00:00",
            "window_end": "2026-12-19T11:45:00+00:00",
            "latest_age_days": 0.0,
            "freshness": "recent",
            "signals": {},
            "limitations": ["CGM coverage was below 70%; metrics withheld."],
        }

        context = analysis_service._graph_context(
            patient_graph, {"nodes": [], "edges": []}, {}, cgm_summary=cgm_summary
        )
        codes = {signal["code"] for signal in context["activeSignals"]}

        self.assertEqual({"elevated_hba1c"}, codes)
        self.assertEqual({}, context["cgmWindow"]["signals"])
        self.assertEqual("insufficient_coverage", context["cgmWindow"]["status"])

    def test_invalid_or_boolean_glycemic_signals_are_rejected_without_false_flags(self):
        signals = analysis_service.extract_glycemic_signals({
            "hba1c": True,
            "timeInRangePct": -10,
            "timeBelowRangePct": False,
            "fastingGlucose": "not-a-number",
            "bmi": float("nan"),
            "egfr": 0,
        })
        self.assertEqual([], signals)


class DoctorKnowledgeGraphApiTests(unittest.TestCase):
    def setUp(self):
        self.env = patch.dict(os.environ, {"SUPABASE_JWT_SECRET": SECRET})
        self.env.start()
        self.addCleanup(self.env.stop)
        self.client = dashboard.app.test_client()

    def headers(self):
        token = jwt.encode(
            {"sub": "doctor-1", "exp": time.time() + 600, "aud": "authenticated",
             "role": "authenticated", "app_metadata": {"role": "doctor"}},
            SECRET, algorithm="HS256",
        )
        return {"Authorization": "Bearer " + token}

    def test_patient_graph_rejects_unassigned_patient_before_graph_access(self):
        with patch.object(auth_module, "_decode_token", return_value={
            "sub": "doctor-1", "app_metadata": {"role": "doctor"}
        }), patch.object(dashboard, "get_doctor_assigned_patient_ids", return_value=["P-01"]), \
             patch.object(dashboard, "get_patient_knowledge_graph") as graph:
            response = self.client.get("/api/doctor/patients/P-02/knowledge-graph", headers=self.headers())
        self.assertEqual(403, response.status_code)
        graph.assert_not_called()

    def test_assigned_patient_graph_is_returned(self):
        payload = {"patient_id": "P-01", "elements": {"nodes": [], "edges": []}, "stats": {}}
        with patch.object(auth_module, "_decode_token", return_value={
            "sub": "doctor-1", "app_metadata": {"role": "doctor"}
        }), patch.object(dashboard, "get_doctor_assigned_patient_ids", return_value=["P-01"]), \
             patch.object(dashboard, "get_patient_knowledge_graph", return_value=payload):
            response = self.client.get("/api/doctor/patients/P-01/knowledge-graph", headers=self.headers())
        self.assertEqual(200, response.status_code)
        self.assertEqual(payload, response.json)

    def test_analysis_requires_contract_version_before_data_queries(self):
        for body in ({}, {"contract_version": "2.0"}):
            with patch.object(auth_module, "_decode_token", return_value={
                "sub": "doctor-1", "app_metadata": {"role": "doctor"}
            }), patch.object(dashboard, "get_doctor_assigned_patient_ids", return_value=["P-01"]), \
                 patch.object(dashboard, "get_patient_cgm_summary") as cgm_summary, \
                 patch.object(dashboard, "get_patient_knowledge_graph") as graph, \
                 patch.object(dashboard, "analyze_patient_knowledge_graph") as analyse:
                response = self.client.post(
                    "/api/doctor/patients/P-01/knowledge-graph/analysis",
                    json=body,
                    headers=self.headers(),
                )

            self.assertEqual(400, response.status_code)
            self.assertIn("contract_version", response.json["error"])
            cgm_summary.assert_not_called()
            graph.assert_not_called()
            analyse.assert_not_called()

    def test_analysis_rejects_client_supplied_clinical_signals_before_data_queries(self):
        with patch.object(auth_module, "_decode_token", return_value={
            "sub": "doctor-1", "app_metadata": {"role": "doctor"}
        }), patch.object(dashboard, "get_doctor_assigned_patient_ids", return_value=["P-01"]), \
             patch.object(dashboard, "get_patient_cgm_summary") as cgm_summary, \
             patch.object(dashboard, "get_patient_knowledge_graph") as graph, \
             patch.object(dashboard, "analyze_patient_knowledge_graph") as analyse:
            response = self.client.post(
                "/api/doctor/patients/P-01/knowledge-graph/analysis",
                json={"signals": {"hba1c": 18.0, "timeInRangePct": 0}},
                headers=self.headers(),
            )

        self.assertEqual(400, response.status_code)
        self.assertIn("Client-supplied clinical signals are not accepted", response.json["error"])
        cgm_summary.assert_not_called()
        graph.assert_not_called()
        analyse.assert_not_called()

    def test_analysis_uses_server_cgm_summary_after_assignment_verification(self):
        graph_payload = {
            "patient_id": "P-01",
            "elements": {"nodes": [], "edges": []},
            "signals": {"hba1c": 8.2},
        }
        cgm_summary = {
            "status": "adequate_coverage",
            "coverage_pct": 75.0,
            "signals": {"time_in_range_pct": 62.0, "time_below_range_pct": 2.0},
        }
        analysis = {"provider": "rules", "summary": "Server-derived patient context."}
        with patch.object(auth_module, "_decode_token", return_value={
            "sub": "doctor-1", "app_metadata": {"role": "doctor"}
        }), patch.object(dashboard, "get_doctor_assigned_patient_ids", return_value=["P-01"]), \
             patch.object(dashboard, "get_patient_cgm_summary", return_value=cgm_summary) as cgm, \
             patch.object(dashboard, "get_patient_knowledge_graph", return_value=graph_payload) as graph, \
             patch.object(dashboard, "analyze_patient_knowledge_graph", return_value=analysis) as analyse:
            response = self.client.post(
                "/api/doctor/patients/P-01/knowledge-graph/analysis",
                json={"contract_version": "1.0"},
                headers=self.headers(),
            )

        self.assertEqual(200, response.status_code)
        self.assertEqual("P-01", response.json["patientId"])
        cgm.assert_called_once_with("P-01")
        graph.assert_called_once_with("P-01")
        analyse.assert_called_once_with(graph_payload, cgm_summary=cgm_summary)

    def test_analysis_uses_only_server_validated_saved_whatif_context(self):
        prediction_id = "b3c3e2c0-9b59-4d7e-a1e3-4f72a2a71d4a"
        graph_payload = {"patient_id": "P-01", "elements": {"nodes": [], "edges": []}, "signals": {}}
        cgm_summary = {"status": "no_data", "signals": {}, "limitations": []}
        context = {"predictionId": prediction_id, "engine": "gru", "horizonMinutes": 30}
        analysis_result = {"provider": "rules", "summary": "Combined model and KG context.", "whatIfScenario": context}
        with patch.object(auth_module, "_decode_token", return_value={
            "sub": "doctor-1", "app_metadata": {"role": "doctor"}
        }), patch.object(dashboard, "get_doctor_assigned_patient_ids", return_value=["P-01"]), \
             patch.object(dashboard, "get_saved_whatif_context", return_value=context) as saved_context, \
             patch.object(dashboard, "get_patient_cgm_summary", return_value=cgm_summary), \
             patch.object(dashboard, "get_patient_knowledge_graph", return_value=graph_payload) as graph, \
             patch.object(dashboard, "analyze_patient_knowledge_graph", return_value=analysis_result) as analyse:
            response = self.client.post(
                "/api/doctor/patients/P-01/knowledge-graph/analysis",
                json={"contract_version": "1.0", "prediction_id": prediction_id},
                headers=self.headers(),
            )

        self.assertEqual(200, response.status_code)
        self.assertEqual(context, response.json["whatIfScenario"])
        saved_context.assert_called_once_with("P-01", prediction_id)
        graph.assert_called_once_with("P-01")
        analyse.assert_called_once_with(graph_payload, cgm_summary=cgm_summary, whatif_context=context)

    def test_analysis_rejects_client_forecast_points_and_shap_before_data_queries(self):
        prediction_id = "b3c3e2c0-9b59-4d7e-a1e3-4f72a2a71d4a"
        body = {
            "contract_version": "1.0",
            "prediction_id": prediction_id,
            "baseline": [{"timestamp": "2026-12-11T00:15:00Z", "value": 100}],
            "scenario": [{"timestamp": "2026-12-11T00:15:00Z", "value": 90}],
            "shap_values": [{"feature": "activity", "value": -10}],
        }
        with patch.object(auth_module, "_decode_token", return_value={
            "sub": "doctor-1", "app_metadata": {"role": "doctor"}
        }), patch.object(dashboard, "get_doctor_assigned_patient_ids", return_value=["P-01"]), \
             patch.object(dashboard, "get_saved_whatif_context") as saved_context, \
             patch.object(dashboard, "get_patient_cgm_summary") as cgm, \
             patch.object(dashboard, "get_patient_knowledge_graph") as graph, \
             patch.object(dashboard, "analyze_patient_knowledge_graph") as analyse:
            response = self.client.post(
                "/api/doctor/patients/P-01/knowledge-graph/analysis",
                json=body,
                headers=self.headers(),
            )

        self.assertEqual(400, response.status_code)
        saved_context.assert_not_called()
        cgm.assert_not_called()
        graph.assert_not_called()
        analyse.assert_not_called()

    def test_analysis_saved_prediction_missing_or_unavailable_fails_before_graph_access(self):
        prediction_id = "b3c3e2c0-9b59-4d7e-a1e3-4f72a2a71d4a"
        for exception, expected_status in (
            (LookupError("not found"), 404),
            (dashboard.KGGuardrailUnavailableError("private Supabase detail"), 503),
        ):
            with self.subTest(status=expected_status):
                with patch.object(auth_module, "_decode_token", return_value={
                    "sub": "doctor-1", "app_metadata": {"role": "doctor"}
                }), patch.object(dashboard, "get_doctor_assigned_patient_ids", return_value=["P-01"]), \
                     patch.object(dashboard, "get_saved_whatif_context", side_effect=exception), \
                     patch.object(dashboard, "get_patient_cgm_summary") as cgm, \
                     patch.object(dashboard, "get_patient_knowledge_graph") as graph, \
                     patch.object(dashboard, "analyze_patient_knowledge_graph") as analyse:
                    response = self.client.post(
                        "/api/doctor/patients/P-01/knowledge-graph/analysis",
                        json={"contract_version": "1.0", "prediction_id": prediction_id},
                        headers=self.headers(),
                    )
                self.assertEqual(expected_status, response.status_code)
                cgm.assert_not_called()
                graph.assert_not_called()
                analyse.assert_not_called()

    def test_analysis_cgm_store_outage_fails_closed_before_aura_query(self):
        with patch.object(auth_module, "_decode_token", return_value={
            "sub": "doctor-1", "app_metadata": {"role": "doctor"}
        }), patch.object(dashboard, "get_doctor_assigned_patient_ids", return_value=["P-01"]), \
             patch.object(
                 dashboard,
                 "get_patient_cgm_summary",
                 side_effect=SupabaseStorageError("private Supabase detail"),
             ) as cgm, \
             patch.object(dashboard, "get_patient_knowledge_graph") as graph, \
             patch.object(dashboard, "analyze_patient_knowledge_graph") as analyse:
            response = self.client.post(
                "/api/doctor/patients/P-01/knowledge-graph/analysis",
                json={"contract_version": "1.0"},
                headers=self.headers(),
            )

        self.assertEqual(503, response.status_code)
        self.assertNotIn("private Supabase detail", response.get_data(as_text=True))
        cgm.assert_called_once_with("P-01")
        graph.assert_not_called()
        analyse.assert_not_called()

    def test_assigned_patient_list_requires_doctor_role(self):
        with patch.object(auth_module, "_decode_token", return_value={"sub": "patient-1", "app_metadata": {"role": "patient"}}), \
             patch.object(dashboard, "get_doctor_assigned_patient_ids") as assignments:
            response = self.client.get("/api/doctor/assigned-patients", headers=self.headers())
        self.assertEqual(403, response.status_code)
        assignments.assert_not_called()


if __name__ == "__main__":
    unittest.main()
