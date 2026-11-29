"""Controlled Neo4j Aura synchronization service for clinical :MedicalConcept curation.

Strictly enforces:
- Only :MedicalConcept nodes and allowlisted clinical relationship types may be written.
- Zero patient PII (names, emails, NRIC) is ever written to Neo4j Aura.
"""
from __future__ import annotations

import logging
import os
from typing import Any, Dict, List, Optional

from services.clinical_knowledge_graph_service import (
    ClinicalKnowledgeGraphUnavailableError,
    _driver,
)

logger = logging.getLogger(__name__)

ALLOWED_PREDICATES = frozenset({
    "ALTERNATIVE_MARKER_FOR",
    "ASSESSES",
    "ASSOCIATED_WITH",
    "CONTRIBUTES_TO",
    "INFORMS_MANAGEMENT_OF",
    "IS_A",
    "MEASURES",
    "MONITORS",
    "REGULATES",
    "RISK_FACTOR_FOR",
    "SUPPORTS_ASSESSMENT_OF",
    "SUPPORTS_CALCULATION_OF",
    "USED_FOR_DIAGNOSIS_OF",
    "USED_IN_TREATMENT_OF",
    "USED_TO_ASSESS",
})


def _database() -> str:
    return (
        os.getenv("CLINICAL_KG_NEO4J_DATABASE")
        or os.getenv("NEO4J_DATABASE")
        or "neo4j"
    ).strip()


def _clean_refs(refs: Any) -> List[str]:
    if not refs:
        return []
    if isinstance(refs, str):
        return [item.strip() for item in refs.split(",") if item.strip()]
    if isinstance(refs, (list, tuple, set)):
        return [str(item).strip() for item in refs if str(item).strip()]
    return []


def upsert_clinical_concept(
    name: str,
    category: str = "Clinical Concept",
    description: str = "",
    source_refs: Any = None,
    scope: str = "Type 2 Diabetes",
) -> Dict[str, Any]:
    clean_name = (name or "").strip()
    if not clean_name:
        raise ValueError("Concept name is required.")
    clean_category = (category or "Clinical Concept").strip()
    clean_desc = (description or "").strip()
    refs = _clean_refs(source_refs)

    query = """
    MERGE (c:MedicalConcept {name: $name})
    SET c.category = $category,
        c.description = $description,
        c.sourceRefs = $sourceRefs,
        c.scope = $scope,
        c.schemaVersion = coalesce(c.schemaVersion, 't2dm-medical-kg-v1')
    RETURN c.name AS name, c.category AS category, c.description AS description, c.sourceRefs AS sourceRefs
    """
    driver = _driver()
    try:
        with driver.session(database=_database()) as session:
            record = session.execute_write(
                lambda tx: tx.run(
                    query,
                    name=clean_name,
                    category=clean_category,
                    description=clean_desc,
                    sourceRefs=refs,
                    scope=scope,
                ).single()
            )
            return dict(record) if record else {"name": clean_name, "category": clean_category}
    except ClinicalKnowledgeGraphUnavailableError:
        raise
    except Exception as exc:
        logger.warning("Neo4j concept upsert failed: %s", type(exc).__name__)
        raise ClinicalKnowledgeGraphUnavailableError("Failed to save clinical concept in Neo4j Aura.") from exc


def upsert_clinical_relationship(
    source_name: str,
    predicate: str,
    target_name: str,
    evidence_note: str = "",
    evidence_status: str = "reviewed",
    source_refs: Any = None,
    scope: str = "Type 2 Diabetes",
) -> Dict[str, Any]:
    src = (source_name or "").strip()
    tgt = (target_name or "").strip()
    pred = (predicate or "").strip().upper()
    if not src or not tgt:
        raise ValueError("Both source and target concept names are required.")
    if src == tgt:
        raise ValueError("Source and target concepts must be different.")
    if pred not in ALLOWED_PREDICATES:
        raise ValueError(f"Unsupported relationship type '{pred}'.")

    refs = _clean_refs(source_refs)
    status = "reviewed" if evidence_status not in {"reviewed", "candidate_for_review"} else evidence_status
    # Predicate is strictly validated against ALLOWED_PREDICATES before interpolation.
    query = f"""
    MERGE (s:MedicalConcept {{name: $sourceName}})
    ON CREATE SET s.category = 'Clinical Concept', s.scope = $scope, s.schemaVersion = 't2dm-medical-kg-v1'
    MERGE (t:MedicalConcept {{name: $targetName}})
    ON CREATE SET t.category = 'Clinical Concept', t.scope = $scope, t.schemaVersion = 't2dm-medical-kg-v1'
    MERGE (s)-[r:{pred}]->(t)
    SET r.evidenceNote = $evidenceNote,
        r.evidenceStatus = $evidenceStatus,
        r.evidenceType = coalesce(r.evidenceType, 'clinician_curated'),
        r.sourceRefs = $sourceRefs,
        r.scope = $scope,
        r.schemaVersion = coalesce(r.schemaVersion, 't2dm-medical-kg-v1')
    RETURN s.name AS sourceName, type(r) AS predicate, t.name AS targetName, r.evidenceStatus AS evidenceStatus
    """
    driver = _driver()
    try:
        with driver.session(database=_database()) as session:
            record = session.execute_write(
                lambda tx: tx.run(
                    query,
                    sourceName=src,
                    targetName=tgt,
                    evidenceNote=(evidence_note or "").strip(),
                    evidenceStatus=status,
                    sourceRefs=refs,
                    scope=scope,
                ).single()
            )
            return dict(record) if record else {"sourceName": src, "predicate": pred, "targetName": tgt}
    except ClinicalKnowledgeGraphUnavailableError:
        raise
    except Exception as exc:
        logger.warning("Neo4j relationship upsert failed: %s", type(exc).__name__)
        raise ClinicalKnowledgeGraphUnavailableError("Failed to save clinical relationship in Neo4j Aura.") from exc


def delete_clinical_concept(name: str) -> Dict[str, Any]:
    clean_name = (name or "").strip()
    if not clean_name:
        raise ValueError("Concept name is required.")
    query = """
    MATCH (c:MedicalConcept {name: $name})
    WITH c, c.name AS deletedName
    DETACH DELETE c
    RETURN deletedName
    """
    driver = _driver()
    try:
        with driver.session(database=_database()) as session:
            record = session.execute_write(lambda tx: tx.run(query, name=clean_name).single())
            return {"deleted": bool(record), "name": clean_name}
    except ClinicalKnowledgeGraphUnavailableError:
        raise
    except Exception as exc:
        logger.warning("Neo4j concept delete failed: %s", type(exc).__name__)
        raise ClinicalKnowledgeGraphUnavailableError("Failed to delete clinical concept in Neo4j Aura.") from exc


def sync_approved_proposal_to_neo4j(proposal: Optional[Dict[str, Any]]) -> bool:
    """Best-effort sync of an approved Supabase KG change proposal into Neo4j Aura."""
    if not isinstance(proposal, dict):
        return False
    target_type = str(proposal.get("target_type") or proposal.get("targetType") or "").lower()
    action = str(proposal.get("action") or proposal.get("change_type") or "").lower()
    payload = proposal.get("payload") or {}
    if not isinstance(payload, dict):
        return False

    try:
        if target_type == "concept":
            name = str(payload.get("name") or proposal.get("target_label") or "").strip()
            if not name:
                return False
            if action == "retire":
                delete_clinical_concept(name)
                return True
            upsert_clinical_concept(
                name=name,
                category=str(payload.get("category") or "Clinical Concept"),
                description=str(payload.get("description") or ""),
                source_refs=payload.get("sourceRefs") or payload.get("source_refs"),
            )
            return True
        if target_type == "relationship":
            src = str(payload.get("sourceName") or payload.get("source") or "").strip()
            pred = str(payload.get("predicate") or payload.get("relationship") or "").strip().upper()
            tgt = str(payload.get("targetName") or payload.get("target") or "").strip()
            if src and pred in ALLOWED_PREDICATES and tgt and action != "retire":
                upsert_clinical_relationship(
                    source_name=src,
                    predicate=pred,
                    target_name=tgt,
                    evidence_note=str(payload.get("evidenceNote") or payload.get("evidence_note") or ""),
                    evidence_status="reviewed",
                    source_refs=payload.get("sourceRefs") or payload.get("source_refs"),
                )
                return True
    except Exception as exc:
        logger.warning("Skipping Neo4j sync for approved proposal: %s", type(exc).__name__)
    return False
