"""Validation tests for the controlled Knowledge Graph change service."""
from __future__ import annotations

import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "web/backend"))

from services import kg_change_management_service as kg_changes


class KGProposalValidationTests(unittest.TestCase):
    def test_accepts_a_well_formed_relationship_proposal(self):
        payload = {
            "from": "Obesity", "relationship": "RISK_FACTOR_FOR", "to": "Type 2 Diabetes",
            "sourceRefs": ["[1]", "[17]"], "evidenceNote": "Proposed population-level risk association.",
        }
        result = kg_changes.validate_proposal(
            "relationship", "create", "Obesity|RISK_FACTOR_FOR|Type 2 Diabetes", payload, "Add a sourced risk relationship."
        )
        self.assertEqual(payload, result)

    def test_rejects_review_state_and_database_command_fields(self):
        for invalid in (
            {"from": "A", "relationship": "ASSOCIATED_WITH", "to": "B", "evidenceStatus": "reviewed"},
            {"cypher": "MATCH (n) DETACH DELETE n"},
            {"from": "A", "relationship": "associated with", "to": "B"},
        ):
            with self.subTest(invalid=invalid):
                with self.assertRaises(kg_changes.KGProposalValidationError):
                    kg_changes.validate_proposal("relationship", "update", "edge-key", invalid, "Reason.")

    def test_relationship_changes_require_sources_and_an_evidence_note(self):
        base = {"from": "Obesity", "relationship": "RISK_FACTOR_FOR", "to": "Type 2 Diabetes"}
        for payload in (
            {**base, "sourceRefs": [], "evidenceNote": "A note without a citation."},
            {**base, "sourceRefs": ["[17]"], "evidenceNote": ""},
            {**base, "sourceRefs": ["17"], "evidenceNote": "A note."},
        ):
            with self.subTest(payload=payload):
                with self.assertRaises(kg_changes.KGProposalValidationError):
                    kg_changes.validate_proposal("relationship", "create", "edge-key", payload, "Reason.")

    def test_retirement_is_soft_and_cannot_carry_deletion_payload(self):
        self.assertEqual({}, kg_changes.validate_proposal("concept", "retire", "Obsolete Concept", {}, "No longer in scope."))
        with self.assertRaises(kg_changes.KGProposalValidationError):
            kg_changes.validate_proposal("concept", "retire", "Obsolete Concept", {"delete": True}, "Reason.")

    def test_source_reference_ids_and_publisher_urls_are_validated(self):
        valid = {"ref": "[17]", "authors": "A. Author", "title": "A study", "publication": "Journal", "year": 2024, "url": "https://doi.org/10.1234/example"}
        kg_changes.validate_proposal("source", "create", "[17]", valid, "Add reference.")
        with self.assertRaises(kg_changes.KGProposalValidationError):
            kg_changes.validate_proposal("concept", "update", "Obesity", {"sourceRefs": ["17"]}, "Reason.")
        with self.assertRaises(kg_changes.KGProposalValidationError):
            kg_changes.validate_proposal("source", "update", "[17]", {"url": "javascript:alert(1)"}, "Reason.")

    def test_only_known_permission_names_can_be_granted(self):
        self.assertEqual({"kg_reviewer", "kg_curator"}, kg_changes.PERMISSIONS)
        with self.assertRaises(kg_changes.KGProposalValidationError):
            kg_changes.set_permission("admin", "user", "admin", True, "Reason.")

    def test_rejects_unallowlisted_predicates_self_loops_and_unresolvable_relationship_keys(self):
        # Unsupported predicate outside ALLOWED_PREDICATES must be rejected at proposal submission
        with self.assertRaises(kg_changes.KGProposalValidationError):
            kg_changes.validate_proposal(
                "relationship",
                "create",
                "Metformin|TREATS|Type 2 Diabetes",
                {
                    "from": "Metformin",
                    "relationship": "TREATS",
                    "to": "Type 2 Diabetes",
                    "sourceRefs": ["[17]"],
                    "evidenceNote": "Unsupported predicate.",
                },
                "Add treatment edge.",
            )
        # Case-insensitive self-loop must be rejected
        with self.assertRaises(kg_changes.KGProposalValidationError):
            kg_changes.validate_proposal(
                "relationship",
                "create",
                "Obesity|ASSOCIATED_WITH|obesity",
                {
                    "from": "Obesity",
                    "relationship": "ASSOCIATED_WITH",
                    "to": "obesity",
                    "sourceRefs": ["[17]"],
                    "evidenceNote": "Self loop.",
                },
                "Invalid self loop.",
            )
        # Relationship retirement with free-text target_key cannot resolve Aura endpoints and must fail validation
        with self.assertRaises(kg_changes.KGProposalValidationError):
            kg_changes.validate_proposal("relationship", "retire", "arbitrary-edge-key", {}, "Retire edge.")
        self.assertEqual(
            {},
            kg_changes.validate_proposal(
                "relationship",
                "retire",
                "Obesity|RISK_FACTOR_FOR|Type 2 Diabetes",
                {},
                "Retire superseded relationship.",
            ),
        )
        # Relationship partial update with valid From|PREDICATE|To target_key succeeds
        updated = kg_changes.validate_proposal(
            "relationship",
            "update",
            "Obesity|RISK_FACTOR_FOR|Type 2 Diabetes",
            {"sourceRefs": ["[1]", "[17]"], "evidenceNote": "Expanded citation list."},
            "Add second citation.",
        )
        self.assertEqual(["[1]", "[17]"], updated["sourceRefs"])


if __name__ == "__main__":
    unittest.main()
