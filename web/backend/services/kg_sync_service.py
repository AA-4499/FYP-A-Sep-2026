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
from services.kg_concept_normalization import ALLOWED_PREDICATES, parse_relationship_target_key

logger = logging.getLogger(__name__)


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
    category: Optional[str] = "Clinical Concept",
    description: Optional[str] = "",
    source_refs: Any = None,
    scope: Optional[str] = "Type 2 Diabetes",
    *,
    preserve_unset: bool = False,
) -> Dict[str, Any]:
    clean_name = (name or "").strip()
    if not clean_name:
        raise ValueError("Concept name is required.")
    clean_category = None if (preserve_unset and category is None) else (category or "Clinical Concept").strip()
    clean_desc = None if (preserve_unset and description is None) else (description or "").strip()
    refs = None if (preserve_unset and source_refs is None) else _clean_refs(source_refs)
    clean_scope = None if (preserve_unset and scope is None) else (scope or "Type 2 Diabetes").strip()

    query = """
    MERGE (c:MedicalConcept {name: $name})
    SET c.category = coalesce($category, c.category, 'Clinical Concept'),
        c.description = coalesce($description, c.description, ''),
        c.sourceRefs = CASE WHEN $sourceRefs IS NULL THEN coalesce(c.sourceRefs, []) ELSE $sourceRefs END,
        c.scope = coalesce($scope, c.scope, 'Type 2 Diabetes'),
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
                    scope=clean_scope,
                ).single()
            )
            return dict(record) if record else {"name": clean_name, "category": clean_category or "Clinical Concept"}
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
    if src.casefold() == tgt.casefold():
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


def delete_clinical_relationship(source_name: str, predicate: str, target_name: str) -> Dict[str, Any]:
    src = (source_name or "").strip()
    tgt = (target_name or "").strip()
    pred = (predicate or "").strip().upper()
    if not src or not tgt:
        raise ValueError("Both source and target concept names are required.")
    if pred not in ALLOWED_PREDICATES:
        raise ValueError(f"Unsupported relationship type '{pred}'.")
    query = f"""
    MATCH (s:MedicalConcept {{name: $sourceName}})-[r:{pred}]->(t:MedicalConcept {{name: $targetName}})
    WITH r, type(r) AS deletedPredicate
    DELETE r
    RETURN deletedPredicate
    """
    driver = _driver()
    try:
        with driver.session(database=_database()) as session:
            record = session.execute_write(
                lambda tx: tx.run(query, sourceName=src, targetName=tgt).single()
            )
            return {"deleted": bool(record), "sourceName": src, "predicate": pred, "targetName": tgt}
    except ClinicalKnowledgeGraphUnavailableError:
        raise
    except Exception as exc:
        logger.warning("Neo4j relationship delete failed: %s", type(exc).__name__)
        raise ClinicalKnowledgeGraphUnavailableError("Failed to delete clinical relationship in Neo4j Aura.") from exc


def sync_approved_proposal_to_neo4j(proposal: Optional[Dict[str, Any]]) -> bool:
    """Best-effort sync of an approved Supabase KG change proposal into Neo4j Aura."""
    if not isinstance(proposal, dict):
        return False
    target_type = str(proposal.get("target_type") or proposal.get("targetType") or "").strip().lower()
    operation = str(
        proposal.get("operation")
        or proposal.get("action")
        or proposal.get("change_type")
        or ""
    ).strip().lower()
    target_key = str(proposal.get("target_key") or proposal.get("targetKey") or proposal.get("target_label") or "").strip()
    raw_payload = proposal.get("proposed_payload")
    if raw_payload is None:
        raw_payload = proposal.get("payload")
    payload = raw_payload if isinstance(raw_payload, dict) else {}
    if raw_payload is not None and not isinstance(raw_payload, dict):
        return False

    try:
        if target_type == "source":
            ref = str(payload.get("ref") or target_key).strip()
            if not ref:
                return False
            logger.info(
                "Approved bibliography source proposal %s (%s) recorded; Neo4j Aura stores :MedicalConcept nodes only.",
                ref,
                operation or "update",
            )
            return True

        if target_type == "concept":
            name = str(payload.get("name") or target_key).strip()
            if not name:
                return False
            if operation == "retire":
                delete_clinical_concept(name)
                return True
            is_update = operation == "update"
            has_refs = "sourceRefs" in payload or "source_refs" in payload
            raw_refs = payload.get("sourceRefs") if "sourceRefs" in payload else payload.get("source_refs")
            if is_update and isinstance(raw_refs, list) and len(raw_refs) == 0:
                has_refs = False
                raw_refs = None
            upsert_clinical_concept(
                name=name,
                category=str(payload["category"]) if "category" in payload and payload["category"] is not None else (None if is_update else "Clinical Concept"),
                description=str(payload["description"]) if "description" in payload and payload["description"] is not None else (None if is_update else ""),
                source_refs=raw_refs if has_refs else (None if is_update else []),
                scope=str(payload["scope"]) if "scope" in payload and payload["scope"] is not None else (None if is_update else "Type 2 Diabetes"),
                preserve_unset=is_update,
            )
            return True

        if target_type == "relationship":
            key_src, key_pred, key_tgt = parse_relationship_target_key(target_key)
            src = str(payload.get("from") or payload.get("sourceName") or payload.get("source") or key_src).strip()
            pred = str(payload.get("relationship") or payload.get("predicate") or key_pred).strip().upper()
            tgt = str(payload.get("to") or payload.get("targetName") or payload.get("target") or key_tgt).strip()
            if not src or pred not in ALLOWED_PREDICATES or not tgt:
                return False
            if operation == "retire":
                delete_clinical_relationship(src, pred, tgt)
                return True
            upsert_clinical_relationship(
                source_name=src,
                predicate=pred,
                target_name=tgt,
                evidence_note=str(payload.get("evidenceNote") or payload.get("evidence_note") or ""),
                evidence_status="reviewed",
                source_refs=payload.get("sourceRefs") if "sourceRefs" in payload else payload.get("source_refs"),
                scope=str(payload.get("scope") or "Type 2 Diabetes"),
            )
            return True
    except Exception as exc:
        logger.warning("Skipping Neo4j sync for approved proposal: %s", type(exc).__name__)
    return False
