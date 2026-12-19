"""Patient-scoped Aura subgraph retrieval tests (no live Neo4j connection)."""
import sys
import unittest
from pathlib import Path
from unittest.mock import Mock

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "web/backend"))

from services import clinical_knowledge_graph_service as kg


def node(name, category="Clinical concept"):
    return {
        "name": name,
        "category": category,
        "description": f"{name} description",
        "sourceRefs": ["[17]"],
        "scope": "Type 2 Diabetes",
        "schemaVersion": "t2dm-medical-kg-v1",
    }


def relationship(source, target, predicate="ASSOCIATED_WITH", **properties):
    return {
        "sourceName": source["name"],
        "sourceProperties": source,
        "predicate": predicate,
        "targetName": target["name"],
        "targetProperties": target,
        "sourceRefs": properties.get("sourceRefs", ["[17]"]),
        "evidenceNote": properties.get("evidenceNote", "Reviewed evidence note."),
        "evidenceStatus": properties.get("evidenceStatus", "reviewed"),
        "evidenceType": properties.get("evidenceType", "literature"),
        "scope": properties.get("scope", "Type 2 Diabetes"),
        "schemaVersion": properties.get("schemaVersion", "t2dm-medical-kg-v1"),
    }


class PatientSubgraphReadTests(unittest.TestCase):
    def test_reads_only_edges_touching_alias_matched_concepts(self):
        t2dm = node("Type 2 Diabetes", "Disease")
        hba1c = node("HbA1c", "Health Indicator")
        complication = node("Diabetic Nephropathy", "Complication")
        unrelated = node("Type 1 Diabetes", "Disease")
        gc = node("Glycaemic Control")
        tx = Mock()
        tx.run.side_effect = [
            [t2dm, hba1c, complication, unrelated, gc],
            [
                relationship(t2dm, complication, "RISK_FACTOR_FOR"),
                relationship(hba1c, gc, "ASSESSES"),
            ],
        ]

        result = kg._read_patient_subgraph(tx, ["T2DM", "glycated haemoglobin"])

        self.assertEqual(2, tx.run.call_count)
        self.assertEqual(kg._NODES_QUERY, tx.run.call_args_list[0].args[0])
        query, = tx.run.call_args_list[1].args
        params = tx.run.call_args_list[1].kwargs
        self.assertEqual(kg._PATIENT_RELATIONSHIPS_QUERY, query)
        self.assertEqual(["HbA1c", "Type 2 Diabetes"], params["concept_names"])

        labels = {item["name"] for item in result["nodes"]}
        self.assertEqual(
            {"Type 2 Diabetes", "HbA1c", "Diabetic Nephropathy", "Glycaemic Control"},
            labels,
        )
        self.assertNotIn("Type 1 Diabetes", labels)
        self.assertEqual(2, result["stats"]["totalEdges"])
        self.assertEqual(2, result["stats"]["reviewedEdges"])
        self.assertIn("one-hop", result["scope"])

    def test_candidate_relationship_metadata_is_preserved_and_missing_status_fails_closed(self):
        matched = node("Type 2 Diabetes", "Disease")
        neighbor = node("Diabetic Ketoacidosis", "Complication")
        candidate = relationship(matched, neighbor, "ASSOCIATED_WITH")
        candidate["evidenceStatus"] = None
        tx = Mock()
        tx.run.side_effect = [
            [matched],
            [candidate],
        ]

        result = kg._read_patient_subgraph(tx, ["Type 2 Diabetes"])
        self.assertEqual(1, result["stats"]["candidateEdges"])
        self.assertEqual("candidate_for_review", result["edges"][0]["evidenceStatus"])
        self.assertEqual("literature", result["edges"][0]["evidenceType"])

    def test_unmatched_concepts_do_not_issue_relationship_query(self):
        tx = Mock()
        tx.run.return_value = [node("Type 1 Diabetes", "Disease")]

        result = kg._read_patient_subgraph(tx, ["Type 2 Diabetes"])

        tx.run.assert_called_once_with(kg._NODES_QUERY)
        self.assertEqual([], result["nodes"])
        self.assertEqual([], result["edges"])
        self.assertEqual(0, result["stats"]["totalEdges"])

    def test_empty_concept_list_returns_empty_graph_without_opening_a_session(self):
        result = kg.get_clinical_knowledge_graph(concept_names=[])
        self.assertEqual([], result["nodes"])
        self.assertEqual([], result["edges"])
        self.assertIn("No patient concepts", result["scope"])


if __name__ == "__main__":
    unittest.main()
