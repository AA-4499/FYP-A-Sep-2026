// READ ONLY — any edge marked reviewed but missing mandatory review metadata.
// A non-empty result must block use of those rows in automated guardrail reasoning.
MATCH (source:MedicalConcept)-[r]->(target:MedicalConcept)
WHERE toLower(trim(coalesce(toString(r.evidenceStatus), ''))) = 'reviewed'
  AND (
    r.sourceRefs IS NULL OR size(r.sourceRefs) = 0
    OR r.evidenceNote IS NULL OR trim(toString(r.evidenceNote)) = ''
    OR r.scope IS NULL OR trim(toString(r.scope)) = ''
  )
RETURN
  source.name AS sourceConcept,
  type(r) AS predicate,
  target.name AS targetConcept,
  r.evidenceStatus AS evidenceStatus,
  r.sourceRefs AS sourceRefs,
  r.evidenceNote AS evidenceNote,
  r.scope AS scope
ORDER BY sourceConcept, predicate, targetConcept;
