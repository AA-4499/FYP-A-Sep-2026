"""Read-only clinical concept graph service backed by Neo4j Aura.

This service only reads :MedicalConcept nodes and relationships between them.
Patient-specific records remain in Supabase and are never written to this graph.
"""
from __future__ import annotations

import logging
import os
import re
from typing import Any, Dict, List, Optional

from neo4j import GraphDatabase

from .kg_concept_normalization import concept_lookup_key

logger = logging.getLogger(__name__)

class ClinicalKnowledgeGraphUnavailableError(RuntimeError):
    """The shared clinical concept graph cannot be reached or queried."""


_DRIVER = None

_NODES_QUERY = """
MATCH (n:MedicalConcept)
RETURN
    n.name AS name,
    coalesce(n.category, 'Uncategorised') AS category,
    coalesce(n.description, '') AS description,
    coalesce(n.sourceRefs, []) AS sourceRefs,
    coalesce(n.scope, '') AS scope,
    coalesce(n.schemaVersion, '') AS schemaVersion
ORDER BY name
"""

_RELATIONSHIPS_QUERY = """
MATCH (source:MedicalConcept)-[r]->(target:MedicalConcept)
RETURN
    source.name AS sourceName,
    type(r) AS predicate,
    target.name AS targetName,
    coalesce(r.sourceRefs, []) AS sourceRefs,
    coalesce(r.evidenceNote, '') AS evidenceNote,
    coalesce(r.evidenceStatus, 'candidate_for_review') AS evidenceStatus,
    coalesce(r.evidenceType, '') AS evidenceType,
    coalesce(r.scope, '') AS scope,
    coalesce(r.schemaVersion, '') AS schemaVersion
ORDER BY sourceName, predicate, targetName
"""


def _concept_id(name: str) -> str:
    return "concept-" + (re.sub(r"[^a-z0-9]+", "-", name.casefold()).strip("-") or "unnamed")


def _string_list(value: Any) -> List[str]:
    if value is None:
        return []
    if isinstance(value, (list, tuple, set)):
        return [str(item) for item in value if item is not None and str(item).strip()]
    if isinstance(value, str) and value.strip():
        return [value.strip()]
    return []


_PATIENT_RELATIONSHIPS_QUERY = """
MATCH (source:MedicalConcept)-[r]->(target:MedicalConcept)
WHERE source.name IN $concept_names OR target.name IN $concept_names
RETURN
    source.name AS sourceName,
    properties(source) AS sourceProperties,
    type(r) AS predicate,
    target.name AS targetName,
    properties(target) AS targetProperties,
    coalesce(r.sourceRefs, []) AS sourceRefs,
    coalesce(r.evidenceNote, '') AS evidenceNote,
    coalesce(r.evidenceStatus, 'candidate_for_review') AS evidenceStatus,
    coalesce(r.evidenceType, '') AS evidenceType,
    coalesce(r.scope, '') AS scope,
    coalesce(r.schemaVersion, '') AS schemaVersion
ORDER BY sourceName, predicate, targetName
"""


def _driver():
    """Create a process-wide driver from server-only environment variables."""
    global _DRIVER
    if _DRIVER is not None:
        return _DRIVER

    uri = (os.getenv("CLINICAL_KG_NEO4J_URI") or os.getenv("NEO4J_URI") or "neo4j+s://e72f4649.databases.neo4j.io").strip()
    username = (os.getenv("CLINICAL_KG_NEO4J_USER") or os.getenv("NEO4J_USERNAME") or os.getenv("NEO4J_USER") or "e72f4649").strip()
    password = os.getenv("CLINICAL_KG_NEO4J_PASSWORD") or os.getenv("NEO4J_PASSWORD", "")
    if not uri or not password:
        raise ClinicalKnowledgeGraphUnavailableError(
            "The clinical knowledge graph is not configured. Set the Aura URI and password "
            "as server-side CLINICAL_KG_NEO4J_* environment variables."
        )

    try:
        candidate = GraphDatabase.driver(
            uri,
            auth=(username, password),
            connection_timeout=10,
            max_connection_pool_size=10,
        )
        candidate.verify_connectivity()
        _DRIVER = candidate
        return _DRIVER
    except Exception as exc:
        logger.warning("Could not connect to the clinical Neo4j Aura instance: %s", type(exc).__name__)
        raise ClinicalKnowledgeGraphUnavailableError(
            "Neo4j Aura is unavailable. Check the server-side Aura URI, username, password and database access."
        ) from exc


def _format_graph(
    raw_nodes: List[Dict[str, Any]],
    raw_edges: List[Dict[str, Any]],
    scope: str,
) -> Dict[str, Any]:
    """Convert Neo4j records into the stable graph service contract."""
    nodes: List[Dict[str, Any]] = []
    id_by_name: Dict[str, str] = {}

    for record in raw_nodes:
        name = str(record.get("name") or "").strip()
        if not name:
            continue
        node_id = _concept_id(name)
        id_by_name[name] = node_id
        nodes.append({
            "id": node_id,
            "name": name,
            "category": str(record.get("category") or "Uncategorised"),
            "description": str(record.get("description") or ""),
            "sourceRefs": _string_list(record.get("sourceRefs")),
            "scope": str(record.get("scope") or ""),
            "schemaVersion": str(record.get("schemaVersion") or ""),
        })

    edges: List[Dict[str, Any]] = []
    for record in raw_edges:
        source_name = str(record.get("sourceName") or "").strip()
        target_name = str(record.get("targetName") or "").strip()
        predicate = str(record.get("predicate") or "").strip()
        # Do not return edges if either endpoint is missing from this response.
        if source_name not in id_by_name or target_name not in id_by_name or not predicate:
            continue
        edges.append({
            "id": f"{id_by_name[source_name]}__{predicate.lower()}__{id_by_name[target_name]}",
            "source": id_by_name[source_name],
            "target": id_by_name[target_name],
            "sourceName": source_name,
            "targetName": target_name,
            "predicate": predicate,
            "label": predicate.replace("_", " ").lower(),
            "sourceRefs": _string_list(record.get("sourceRefs")),
            "evidenceNote": str(record.get("evidenceNote") or ""),
            "evidenceStatus": str(record.get("evidenceStatus") or "candidate_for_review"),
            "evidenceType": str(record.get("evidenceType") or ""),
            "scope": str(record.get("scope") or ""),
            "schemaVersion": str(record.get("schemaVersion") or ""),
        })

    reviewed_count = sum(1 for edge in edges if edge["evidenceStatus"].casefold() == "reviewed")
    candidate_count = sum(
        1 for edge in edges if edge["evidenceStatus"].casefold() == "candidate_for_review"
    )
    return {
        "source": "neo4j-aura",
        "readOnly": True,
        "scope": scope,
        "stats": {
            "totalNodes": len(nodes),
            "totalEdges": len(edges),
            "reviewedEdges": reviewed_count,
            "candidateEdges": candidate_count,
        },
        "nodes": nodes,
        "edges": edges,
    }


def _read_graph(tx) -> Dict[str, Any]:
    """Read the full reusable concept graph for global ontology/analysis views."""
    raw_nodes = [dict(record) for record in tx.run(_NODES_QUERY)]
    raw_edges = [dict(record) for record in tx.run(_RELATIONSHIPS_QUERY)]
    return _format_graph(
        raw_nodes,
        raw_edges,
        "Reusable Type 2 Diabetes clinical concepts; no patient-specific records",
    )


def _node_record(properties: Any) -> Optional[Dict[str, Any]]:
    if not isinstance(properties, dict):
        return None
    name = str(properties.get("name") or "").strip()
    if not name:
        return None
    return {
        "name": name,
        "category": properties.get("category") or "Uncategorised",
        "description": properties.get("description") or "",
        "sourceRefs": properties.get("sourceRefs") or [],
        "scope": properties.get("scope") or "",
        "schemaVersion": properties.get("schemaVersion") or "",
    }


def _read_patient_subgraph(tx, concept_names: List[str]) -> Dict[str, Any]:
    """Read only matched concepts and their one-hop relationships from Aura."""
    lookup_keys = {concept_lookup_key(name) for name in concept_names if concept_lookup_key(name)}
    if not lookup_keys:
        return _format_graph([], [], "No patient concepts supplied; no Aura relationship query executed")

    # The concept catalogue is small, so load node metadata only to reuse the same
    # alias-aware matching rules as the in-memory composer. Do not transfer all edges.
    catalog = [dict(record) for record in tx.run(_NODES_QUERY)]
    matched_nodes = [
        node for node in catalog
        if concept_lookup_key(node.get("name")) in lookup_keys
    ]
    matched_names = sorted({
        str(node.get("name") or "").strip()
        for node in matched_nodes
        if str(node.get("name") or "").strip()
    })
    if not matched_names:
        return _format_graph([], [], "No supplied concepts matched the Aura clinical concept catalogue")

    # Only relationships touching a matched concept are returned from Neo4j.
    # This avoids fetching every edge and filtering the shared graph in API memory.
    raw_edges = [
        dict(record)
        for record in tx.run(_PATIENT_RELATIONSHIPS_QUERY, concept_names=matched_names)
    ]
    nodes_by_name = {
        str(node["name"]): node
        for node in matched_nodes
    }
    for edge in raw_edges:
        for prop_key in ("sourceProperties", "targetProperties"):
            node_record = _node_record(edge.get(prop_key))
            if node_record:
                nodes_by_name.setdefault(node_record["name"], node_record)

    edges = [
        {
            key: value
            for key, value in edge.items()
            if key not in {"sourceProperties", "targetProperties"}
        }
        for edge in raw_edges
    ]
    return _format_graph(
        list(nodes_by_name.values()),
        edges,
        "Patient-scoped one-hop context around matched concepts; patient records remain in Supabase",
    )

def get_clinical_knowledge_graph(concept_names: Optional[List[str]] = None) -> Dict[str, Any]:
    """Return the reusable graph, or only one-hop context for supplied concepts.

    Global ontology/analysis views omit `concept_names` and retain the full
    graph contract. Patient graph composition supplies canonical concept names
    so Aura returns only matched nodes and their adjacent relationships.
    """
    if concept_names is not None and not any(str(name).strip() for name in concept_names):
        return _format_graph(
            [],
            [],
            "No patient concepts supplied; no Aura relationship query executed",
        )
    try:
        database = (os.getenv("CLINICAL_KG_NEO4J_DATABASE") or os.getenv("NEO4J_DATABASE") or "neo4j").strip() or "neo4j"
        with _driver().session(database=database) as session:
            if concept_names is None:
                return session.execute_read(_read_graph)
            return session.execute_read(_read_patient_subgraph, concept_names)
    except ClinicalKnowledgeGraphUnavailableError:
        raise
    except Exception as exc:
        logger.warning("Could not read the clinical Neo4j Aura graph: %s", type(exc).__name__)
        raise ClinicalKnowledgeGraphUnavailableError(
            "The clinical graph could not be read from Neo4j Aura. Check database access and graph contents."
        ) from exc


def close_driver() -> None:
    """Close the Neo4j driver during process shutdown."""
    global _DRIVER
    if _DRIVER is not None:
        _DRIVER.close()
        _DRIVER = None
