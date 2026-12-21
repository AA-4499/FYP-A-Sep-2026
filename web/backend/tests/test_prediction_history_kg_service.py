"""Tests for prediction history + SHAP subgraph composition and patient KG RBAC."""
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
from services import knowledge_graph_analysis_service as kg_analysis
from services import knowledge_graph_service as kg_service
from services import prediction_history_kg_service as history_kg

SECRET = "prediction-history-kg-test-secret-32chars"


def _auth_headers(role="patient", patient_id="record-a"):
    claims = {"role": role}
    if patient_id is not None:
        claims["patient_id"] = patient_id
    token = jwt.encode(
        {
            "sub": "kg-shap-user",
            "exp": time.time() + 600,
            "aud": "authenticated",
            "role": "authenticated",
            "app_metadata": claims,
        },
        SECRET,
        algorithm="HS256",
    )
    return {"Authorization": f"Bearer {token}"}


def _shap_row(slot_num: int, patient_id: str = "record-a"):
    return {
        "id": f"pred-uuid-{slot_num}",
        "patient_id": patient_id,
        "created_at": f"2026-12-03T10:0{slot_num}:00Z",
        "event_summary": f"Meal 45g at +30m (slot {slot_num})",
        "engine": "gru",
        "model_sha256": "a" * 64,
        "output": {
            "patient_id": patient_id,
            "horizons_minutes": [15, 30, 60, 240],
            "scenario_end": 160.0 + slot_num,
            "baseline_end": 135.0,
            "shap_explanation": {
                "method": "exact_grouped_shapley",
                "target_horizon_min": 240,
                "base_value_mg_dl": 134.2,
                "predicted_value_mg_dl": 160.0 + slot_num,
                "additivity_error_mg_dl": 0.0,
                "features": [
                    {
                        "rank": 1,
                        "feature_key": "planned_carbohydrates",
                        "label": "Planned Carbohydrates",
                        "shap_value": 28.4,
                        "abs_shap_value": 28.4,
                        "direction": "positive",
                        "impact_summary": "Raises predicted glucose by +28.4 mg/dL",
                    },
                    {
                        "rank": 2,
                        "feature_key": "planned_bolus_insulin",
                        "label": "Planned Bolus Insulin",
                        "shap_value": -11.2,
                        "abs_shap_value": 11.2,
                        "direction": "negative",
                        "impact_summary": "Lowers predicted glucose by -11.2 mg/dL",
                    },
                    {
                        "rank": 3,
                        "feature_key": "recent_glucose",
                        "label": "Recent Glucose Trend",
                        "shap_value": 6.5,
                        "abs_shap_value": 6.5,
                        "direction": "positive",
                        "impact_summary": "Raises predicted glucose by +6.5 mg/dL",
                    },
                    {
                        "rank": 4,
                        "feature_key": "historical_bolus_iob",
                        "label": "Historical Insulin (IOB)",
                        "shap_value": -3.1,
                        "abs_shap_value": 3.1,
                        "direction": "negative",
                        "impact_summary": "Lowers predicted glucose by -3.1 mg/dL",
                    },
                    {
                        "rank": 5,
                        "feature_key": "time_of_day",
                        "label": "Time of Day",
                        "shap_value": 1.2,
                        "abs_shap_value": 1.2,
                        "direction": "positive",
                        "impact_summary": "Raises predicted glucose by +1.2 mg/dL",
                    },
                ],
            },
        },
    }


def _legacy_row(patient_id: str = "record-a"):
    return {
        "id": "legacy-uuid-1",
        "patient_id": patient_id,
        "created_at": "2026-12-01T08:00:00Z",
        "event_summary": "Legacy run",
        "engine": "gru",
        "model_sha256": "b" * 64,
        "output": {
            "patient_id": patient_id,
            "horizon_hours": 4,
            "scenario_end": 152.0,
            "baseline_end": 140.0,
            "explanations": [
                {"name": "Recent glucose", "change": 9.4},
                {"name": "Planned bolus (removed; IOB recalculated)", "change": -12.6},
                {"name": "Time of day", "change": 0.01},
            ],
        },
    }


class PredictionHistoryKgServiceTests(unittest.TestCase):
    def test_prediction_history_rows_require_explicit_matching_patient_id(self):
        valid = _shap_row(1, patient_id="record-a")
        missing_patient = _shap_row(2)
        missing_patient.pop("patient_id")
        blank_patient = _shap_row(3)
        blank_patient["patient_id"] = "  "
        other_patient = _shap_row(4, patient_id="record-b")
        mismatched_payload = _shap_row(5)
        mismatched_payload["output"]["patient_id"] = "record-b"
        missing_payload_identity = _shap_row(6)
        missing_payload_identity["output"].pop("patient_id")

        response = Mock(ok=True)
        response.json.return_value = [
            valid, missing_patient, blank_patient, other_patient,
            mismatched_payload, missing_payload_identity,
        ]
        with (
            patch.object(history_kg, "supabase_config", return_value=("https://example.test", "secret-key")),
            patch.object(history_kg, "supabase_headers", return_value={"apikey": "secret-key"}),
            patch.object(history_kg.requests, "get", return_value=response) as get_mock,
        ):
            rows = history_kg.fetch_recent_prediction_results("record-a")

        self.assertEqual([valid], rows)
        self.assertEqual("eq.record-a", get_mock.call_args.kwargs["params"]["patient_id"])
        self.assertIn("patient_id", get_mock.call_args.kwargs["params"]["select"])

    def test_prediction_history_builder_rechecks_row_and_payload_patient_identity(self):
        valid = _shap_row(1, patient_id="record-a")
        mismatched_payload = _shap_row(2, patient_id="record-a")
        mismatched_payload["output"]["patient_id"] = "record-b"
        other_patient = _shap_row(3, patient_id="record-b")
        missing_payload_identity = _shap_row(4, patient_id="record-a")
        missing_payload_identity["output"].pop("patient_id")

        result = history_kg.build_prediction_history_shap_elements(
            "record-a",
            rows=[valid, mismatched_payload, other_patient, missing_payload_identity],
        )
        prediction_nodes = [
            node["data"] for node in result["nodes"]
            if node["data"].get("kind") == "PredictionResult"
        ]
        self.assertEqual(1, result["prediction_history_count"])
        self.assertEqual(["pred-uuid-1"], [node["predictionId"] for node in prediction_nodes])

    def test_zero_rows_returns_empty_elements_and_zero_counts(self):
        with patch.object(history_kg, "fetch_recent_prediction_results", return_value=[]):
            res = history_kg.build_prediction_history_shap_elements("record-a")
        self.assertEqual([], res["nodes"])
        self.assertEqual([], res["edges"])
        self.assertEqual(0, res["prediction_history_count"])
        self.assertEqual(0, res["shap_feature_count"])

    def test_two_rows_build_hub_slots_and_top4_shap_nodes(self):
        rows = [_shap_row(1), _shap_row(2)]
        with patch.object(history_kg, "fetch_recent_prediction_results", return_value=rows):
            res = history_kg.build_prediction_history_shap_elements("record-a")

        self.assertEqual(2, res["prediction_history_count"])
        self.assertEqual(8, res["shap_feature_count"])

        nodes_by_id = {n["data"]["id"]: n["data"] for n in res["nodes"]}
        edges_by_id = {e["data"]["id"]: e["data"] for e in res["edges"]}

        self.assertIn("prediction-history", nodes_by_id)
        self.assertEqual("PredictionHistory", nodes_by_id["prediction-history"]["kind"])
        self.assertEqual("prediction_history", nodes_by_id["prediction-history"]["category"])
        self.assertIn("patient-prediction-history", edges_by_id)
        self.assertEqual("patient", edges_by_id["patient-prediction-history"]["source"])
        self.assertEqual("prediction-history", edges_by_id["patient-prediction-history"]["target"])

        self.assertIn("predict_result_1", nodes_by_id)
        self.assertIn("predict_result_2", nodes_by_id)
        self.assertNotIn("predict_result_3", nodes_by_id)

        p1 = nodes_by_id["predict_result_1"]
        self.assertEqual("PredictionResult", p1["kind"])
        self.assertEqual("prediction", p1["category"])
        self.assertEqual(1, p1["predictionSlot"])
        self.assertEqual("pred-uuid-1", p1["predictionId"])
        self.assertFalse(p1["isLegacyAblation"])
        self.assertEqual(5, len(p1["rankedFeatures"]))
        exact_shap_nodes = [
            node["data"] for node in res["nodes"] if node["data"].get("kind") == "ShapFeature"
        ]
        self.assertTrue(all(node["source"] == "Exact grouped SHAP explanation" for node in exact_shap_nodes))

        # Only top 4 appear as child SHAP nodes (5th feature time_of_day is excluded from graph nodes)
        self.assertIn("predict_result_1::shap::planned_carbohydrates", nodes_by_id)
        self.assertIn("predict_result_1::shap::planned_bolus_insulin", nodes_by_id)
        self.assertNotIn("predict_result_1::shap::time_of_day", nodes_by_id)

        pos_node = nodes_by_id["predict_result_1::shap::planned_carbohydrates"]
        self.assertEqual("shap_positive", pos_node["category"])
        self.assertEqual("positive", pos_node["direction"])
        self.assertEqual("predict_result_1", pos_node["parentPredictionId"])
        pos_edge = edges_by_id["shap-predict_result_1-planned_carbohydrates"]
        self.assertEqual("positive", pos_edge["polarity"])
        self.assertEqual("shap_positive", pos_edge["status"])

        neg_node = nodes_by_id["predict_result_1::shap::planned_bolus_insulin"]
        self.assertEqual("shap_negative", neg_node["category"])
        self.assertEqual("negative", neg_node["direction"])
        neg_edge = edges_by_id["shap-predict_result_1-planned_bolus_insulin"]
        self.assertEqual("negative", neg_edge["polarity"])
        self.assertEqual("shap_negative", neg_edge["status"])

    def test_shap_context_links_use_exact_feature_allowlist_and_existing_concepts_only(self):
        history = history_kg.build_prediction_history_shap_elements("record-a", rows=[_shap_row(1)])
        concepts = [
            {"id": "concept-diet", "name": "Dietary Intake"},
            {"id": "concept-insulin", "name": "Insulin"},
            {"id": "concept-glucose", "name": "Blood Glucose"},
        ]

        linked = history_kg.add_model_attribution_context_edges(history, concepts)
        context_edges = [
            edge["data"] for edge in linked["edges"]
            if edge["data"].get("status") == "model_attribution"
        ]
        self.assertEqual(4, linked["shap_concept_link_count"])
        self.assertEqual(4, len(context_edges))
        self.assertEqual(
            {
                ("planned_carbohydrates", "concept-diet"),
                ("planned_bolus_insulin", "concept-insulin"),
                ("recent_glucose", "concept-glucose"),
                ("historical_bolus_iob", "concept-insulin"),
            },
            {(edge["featureKey"], edge["target"]) for edge in context_edges},
        )
        self.assertNotIn("time_of_day", {edge["featureKey"] for edge in context_edges})
        for edge in context_edges:
            self.assertEqual("model_attribution", edge["evidenceStatus"])
            self.assertTrue(edge["modelAttributionOnly"])
            self.assertEqual([], edge["sourceRefs"])
            self.assertIn("not a reviewed clinical relationship", edge["evidenceNote"])

        original_node_ids = {node["data"]["id"] for node in history["nodes"]}
        linked_node_ids = {node["data"]["id"] for node in linked["nodes"]}
        self.assertEqual(original_node_ids, linked_node_ids, "Context linking must never invent ontology nodes")

        relinked = history_kg.add_model_attribution_context_edges(linked, concepts)
        self.assertEqual(4, relinked["shap_concept_link_count"])
        self.assertEqual(len(linked["edges"]), len(relinked["edges"]), "Repeated composition must not duplicate model-context links")

    def test_shap_context_links_require_an_existing_concept_and_saved_nonlegacy_gru_parent(self):
        history = history_kg.build_prediction_history_shap_elements("record-a", rows=[_shap_row(1)])
        no_match = history_kg.add_model_attribution_context_edges(
            history, [{"id": "concept-hba1c", "name": "HbA1c"}]
        )
        self.assertEqual(0, no_match["shap_concept_link_count"])

        legacy = history_kg.build_prediction_history_shap_elements("record-a", rows=[_legacy_row()])
        legacy_linked = history_kg.add_model_attribution_context_edges(
            legacy,
            [
                {"id": "concept-insulin", "name": "Insulin"},
                {"id": "concept-glucose", "name": "Blood Glucose"},
            ],
        )
        self.assertEqual(0, legacy_linked["shap_concept_link_count"])

        non_gru_row = _shap_row(1)
        non_gru_row["engine"] = "lstm"
        non_gru = history_kg.build_prediction_history_shap_elements("record-a", rows=[non_gru_row])
        non_gru_linked = history_kg.add_model_attribution_context_edges(
            non_gru,
            [
                {"id": "concept-diet", "name": "Dietary Intake"},
                {"id": "concept-insulin", "name": "Insulin"},
                {"id": "concept-glucose", "name": "Blood Glucose"},
            ],
        )
        self.assertEqual(0, non_gru_linked["shap_concept_link_count"])

    def test_six_rows_caps_at_four_prediction_slots(self):
        rows = [_shap_row(i) for i in range(1, 7)]
        mock_response = Mock(ok=True)
        mock_response.json.return_value = rows
        with patch.object(history_kg, "supabase_config", return_value=("https://example.test", "secret-key")), \
             patch.object(history_kg.requests, "get", return_value=mock_response) as get_mock:
            res = history_kg.build_prediction_history_shap_elements("record-a")

        self.assertEqual("eq.record-a", get_mock.call_args.kwargs["params"]["patient_id"])
        self.assertEqual("created_at.desc", get_mock.call_args.kwargs["params"]["order"])
        self.assertEqual("4", get_mock.call_args.kwargs["params"]["limit"])

        self.assertEqual(4, res["prediction_history_count"])
        self.assertEqual(16, res["shap_feature_count"])
        node_ids = {n["data"]["id"] for n in res["nodes"]}
        for k in range(1, 5):
            self.assertIn(f"predict_result_{k}", node_ids)
        self.assertNotIn("predict_result_5", node_ids)
        self.assertNotIn("predict_result_6", node_ids)

    def test_small_shap_values_keeps_top_one_node(self):
        row = _shap_row(1)
        row["output"]["shap_explanation"]["features"] = [
            {"rank": 1, "feature_key": "recent_glucose", "label": "Recent Glucose Trend", "shap_value": 0.02, "abs_shap_value": 0.02, "direction": "positive", "impact_summary": "Small"},
            {"rank": 2, "feature_key": "time_of_day", "label": "Time of Day", "shap_value": -0.01, "abs_shap_value": 0.01, "direction": "negative", "impact_summary": "Tiny"},
        ]
        res = history_kg.build_prediction_history_shap_elements("record-a", rows=[row])
        self.assertEqual(1, res["shap_feature_count"])
        shap_nodes = [n["data"] for n in res["nodes"] if n["data"]["kind"] == "ShapFeature"]
        self.assertEqual("recent_glucose", shap_nodes[0]["featureKey"])

    def test_legacy_ablation_fallback_sets_is_legacy_and_ranks_descending(self):
        res = history_kg.build_prediction_history_shap_elements("record-a", rows=[_legacy_row()])
        self.assertEqual(1, res["prediction_history_count"])
        self.assertEqual(2, res["shap_feature_count"])  # 0.01 is below 0.05 threshold

        nodes_by_id = {n["data"]["id"]: n["data"] for n in res["nodes"]}
        pred_node = nodes_by_id["predict_result_1"]
        self.assertTrue(pred_node["isLegacyAblation"])
        self.assertEqual(1, pred_node["rankedFeatures"][0]["rank"])
        self.assertAlmostEqual(-12.6, pred_node["rankedFeatures"][0]["shapValue"], places=4)
        self.assertEqual("negative", pred_node["rankedFeatures"][0]["direction"])

        shap_nodes = [d for d in nodes_by_id.values() if d["kind"] == "ShapFeature"]
        self.assertTrue(all(d["isLegacyAblation"] for d in shap_nodes))
        self.assertTrue(all(d["source"] == "Legacy ablation sensitivity" for d in shap_nodes))

    def test_missing_engine_metadata_is_not_defaulted_to_gru(self):
        row = _shap_row(1)
        row.pop("engine")
        res = history_kg.build_prediction_history_shap_elements("record-a", rows=[row])
        pred_node = {n["data"]["id"]: n["data"] for n in res["nodes"]}["predict_result_1"]

        self.assertNotIn("engine", pred_node)
        self.assertIn("Saved forecast:", pred_node["description"])
        self.assertNotIn("Saved GRU forecast:", pred_node["description"])

    def test_non_gru_engine_is_preserved_for_doctor_ui_eligibility(self):
        row = _shap_row(1)
        row["engine"] = "physiology"
        res = history_kg.build_prediction_history_shap_elements("record-a", rows=[row])
        pred_node = {n["data"]["id"]: n["data"] for n in res["nodes"]}["predict_result_1"]

        self.assertEqual("physiology", pred_node["engine"])

    def test_pre_shap_prediction_passes_telemetry_without_fabricating_shap(self):
        pre_shap_row = {
            "id": "pre-shap-uuid-1",
            "patient_id": "record-a",
            "created_at": "2026-11-28T07:30:00Z",
            "event_summary": "Pre-SHAP meal scenario: 40 g carbs",
            "engine": "gru",
            "model_sha256": "c" * 64,
            "output": {
                "patient_id": "record-a",
                "horizon_hours": 4,
                "latest_glucose": 118.4,
                "baseline_end": 132.5,
                "scenario_end": 158.9,
                "scenario_enabled": True,
                "exposure": {"iob_units": 0.0},
            },
        }
        res = history_kg.build_prediction_history_shap_elements("record-a", rows=[pre_shap_row])
        self.assertEqual(1, res["prediction_history_count"])
        self.assertEqual(0, res["shap_feature_count"])

        nodes_by_id = {n["data"]["id"]: n["data"] for n in res["nodes"]}
        pred_node = nodes_by_id["predict_result_1"]
        self.assertEqual([], pred_node["rankedFeatures"])
        self.assertFalse(pred_node["isLegacyAblation"])
        self.assertAlmostEqual(118.4, pred_node["latestGlucoseMgDl"], places=4)
        self.assertAlmostEqual(132.5, pred_node["baselineEndMgDl"], places=4)
        self.assertAlmostEqual(158.9, pred_node["scenarioEndMgDl"], places=4)
        self.assertIs(True, pred_node["scenarioEnabled"])
        self.assertEqual(0.0, pred_node["iobUnits"])

        # Absent telemetry fields on a minimal row must stay omitted rather than fabricated.
        minimal_row = _shap_row(1)
        minimal_res = history_kg.build_prediction_history_shap_elements("record-a", rows=[minimal_row])
        minimal_pred = {n["data"]["id"]: n["data"] for n in minimal_res["nodes"]}["predict_result_1"]
        self.assertNotIn("latestGlucoseMgDl", minimal_pred)
        self.assertNotIn("iobUnits", minimal_pred)
        self.assertNotIn("scenarioEnabled", minimal_pred)
        self.assertAlmostEqual(135.0, minimal_pred["baselineEndMgDl"], places=4)
        self.assertAlmostEqual(161.0, minimal_pred["scenarioEndMgDl"], places=4)

    def test_fail_soft_when_supabase_unconfigured_or_unavailable(self):
        with patch.object(history_kg, "supabase_config", side_effect=history_kg.SupabaseStorageError("not configured")):
            res = history_kg.build_prediction_history_shap_elements("record-a")
        self.assertEqual(0, res["prediction_history_count"])
        self.assertEqual([], res["nodes"])

        with patch.object(history_kg, "supabase_config", return_value=("https://example.test", "secret-key")), \
             patch.object(history_kg.requests, "get", side_effect=history_kg.requests.RequestException("down")):
            res2 = history_kg.build_prediction_history_shap_elements("record-a")
        self.assertEqual(0, res2["prediction_history_count"])
        self.assertEqual([], res2["nodes"])

    def test_knowledge_graph_merge_zero_aura_writes_and_analysis_unaffected(self):
        concepts = {
            "nodes": [
                {"id": "concept-t2dm", "name": "Type 2 Diabetes", "category": "Disease", "description": "T2D", "sourceRefs": ["[17]"]},
                {"id": "concept-diet", "name": "Dietary Intake", "category": "Lifestyle", "description": "Diet", "sourceRefs": ["[25]"]},
                {"id": "concept-insulin", "name": "Insulin", "category": "Medication", "description": "Insulin", "sourceRefs": ["[25]"]},
                {"id": "concept-glucose", "name": "Blood Glucose", "category": "Biomarker", "description": "Glucose", "sourceRefs": ["[25]"]},
            ],
            "edges": [
                {"id": "edge-diet", "source": "concept-t2dm", "target": "concept-diet", "predicate": "INFORMS_MANAGEMENT_OF", "label": "informs management of", "evidenceStatus": "candidate_for_review", "sourceRefs": ["[25]"]},
                {"id": "edge-insulin", "source": "concept-t2dm", "target": "concept-insulin", "predicate": "USED_IN_TREATMENT_OF", "label": "used in treatment of", "evidenceStatus": "candidate_for_review", "sourceRefs": ["[25]"]},
                {"id": "edge-glucose", "source": "concept-glucose", "target": "concept-t2dm", "predicate": "MONITORS", "label": "monitors", "evidenceStatus": "candidate_for_review", "sourceRefs": ["[25]"]},
            ],
        }
        rows = [_shap_row(1)]
        with patch.object(kg_service, "get_patient", return_value={"condition": "T2DM"}), \
             patch("services.clinical_knowledge_graph_service.get_clinical_knowledge_graph", return_value=concepts), \
             patch("services.prediction_history_kg_service.fetch_recent_prediction_results", return_value=rows):
            graph = kg_service.get_patient_knowledge_graph("record-a")

        self.assertEqual(1, graph["stats"]["prediction_history_count"])
        self.assertEqual(4, graph["stats"]["shap_feature_count"])
        self.assertEqual(4, graph["stats"]["shap_concept_link_count"])
        model_context_edges = [
            edge["data"] for edge in graph["elements"]["edges"]
            if edge["data"].get("evidenceStatus") == "model_attribution"
        ]
        self.assertEqual(4, len(model_context_edges))
        self.assertTrue(all(edge["sourceRefs"] == [] for edge in model_context_edges))
        self.assertTrue(all(edge["modelAttributionOnly"] is True for edge in model_context_edges))
        self.assertEqual(len(graph["elements"]["nodes"]), graph["stats"]["total_nodes"])
        self.assertEqual(len(graph["elements"]["edges"]), graph["stats"]["total_edges"])
        self.assertFalse(hasattr(history_kg, "GraphDatabase"))

        # Compare with the same composed graph after removing only the model-context
        # edges. Existing ontology nodes may already carry citations, so the invariant
        # is that the SHAP annotations do not change ranked clinical concepts or refs.
        without_model_context = {
            **graph,
            "elements": {
                **graph["elements"],
                "edges": [
                    edge for edge in graph["elements"]["edges"]
                    if (edge.get("data") or {}).get("evidenceStatus") != "model_attribution"
                ],
            },
        }
        with patch("services.knowledge_graph_analysis_service.get_clinical_knowledge_graph", return_value=concepts):
            analysis = kg_analysis.analyze_patient_knowledge_graph(graph)
            baseline_analysis = kg_analysis.analyze_patient_knowledge_graph(without_model_context)
        self.assertEqual(1, analysis["contextStats"]["recordedConditions"])
        self.assertEqual(["Type 2 Diabetes"], [c["name"] for c in analysis["rankedConcepts"]])
        self.assertEqual(baseline_analysis["citedSourceRefs"], analysis["citedSourceRefs"])
        self.assertEqual(baseline_analysis["rankedConcepts"], analysis["rankedConcepts"])


class PredictionHistoryKgRbacTests(unittest.TestCase):
    def setUp(self):
        self.env = patch.dict(os.environ, {"SUPABASE_JWT_SECRET": SECRET})
        self.env.start()
        self.addCleanup(self.env.stop)
        self.client = dashboard.app.test_client()

    def test_patient_rbac_self_only_access_on_knowledge_graph(self):
        url_a = "/api/patients/record-a/knowledge-graph"
        url_b = "/api/patients/record-b/knowledge-graph"
        concepts = {"nodes": [], "edges": []}

        self.assertEqual(401, self.client.get(url_a).status_code)
        self.assertEqual(403, self.client.get(url_b, headers=_auth_headers("patient", "record-a")).status_code)

        with patch.object(kg_service, "get_patient", return_value={"condition": "T2DM"}), \
             patch("services.clinical_knowledge_graph_service.get_clinical_knowledge_graph", return_value=concepts), \
             patch("services.prediction_history_kg_service.fetch_recent_prediction_results", return_value=[_shap_row(1)]):
            resp = self.client.get(url_a, headers=_auth_headers("patient", "record-a"))

        self.assertEqual(200, resp.status_code)
        body = resp.get_json()
        self.assertEqual(1, body["stats"]["prediction_history_count"])
        self.assertEqual(4, body["stats"]["shap_feature_count"])
        node_ids = {n["data"]["id"] for n in body["elements"]["nodes"]}
        self.assertIn("prediction-history", node_ids)
        self.assertIn("predict_result_1", node_ids)


if __name__ == "__main__":
    unittest.main()
