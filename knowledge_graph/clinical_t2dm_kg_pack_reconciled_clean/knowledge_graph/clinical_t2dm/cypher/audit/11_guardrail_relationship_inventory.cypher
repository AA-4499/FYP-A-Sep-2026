// READ ONLY — detailed relationship inventory for the clinical ontology.
// Run privately; this returns relationship evidence metadata but changes nothing.
MATCH (source:MedicalConcept)-[r]->(target:MedicalConcept)
RETURN
  source.name AS sourceConcept,
  type(r) AS predicate,
  target.name AS targetConcept,
  coalesce(r.evidenceStatus, 'candidate_for_review') AS evidenceStatus,
  coalesce(r.sourceRefs, []) AS sourceRefs,
  coalesce(r.evidenceNote, '') AS evidenceNote,
  coalesce(r.scope, '') AS scope,
  coalesce(r.schemaVersion, '') AS schemaVersion
ORDER BY sourceConcept, predicate, targetConcept;
