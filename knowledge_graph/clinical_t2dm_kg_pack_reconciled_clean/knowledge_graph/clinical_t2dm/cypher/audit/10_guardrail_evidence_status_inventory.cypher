// READ ONLY — run against the intended Aura database before WP1 guardrail activation.
// This inventories only reusable MedicalConcept-to-MedicalConcept relationships.
// It does not return patient, person, reading, insulin-event or meal-event nodes.

MATCH (source:MedicalConcept)-[r]->(target:MedicalConcept)
WITH
  CASE
    WHEN r.evidenceStatus IS NULL OR trim(toString(r.evidenceStatus)) = ''
      THEN 'missing'
    ELSE toLower(trim(toString(r.evidenceStatus)))
  END AS evidenceStatus,
  count(r) AS relationshipCount
RETURN evidenceStatus, relationshipCount
ORDER BY evidenceStatus;

// READ ONLY — detailed relationship list for review; no writes or status changes.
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

// READ ONLY — any edge marked reviewed but missing mandatory review metadata.
// A non-empty result must block use of those rows in automated guardrail reasoning.
MATCH (source:MedicalConcept)-[r]->(target:MedicalConcept)
WHERE toLower(trim(coalesce(toString(r.evidenceStatus), ''))) = 'reviewed'
  AND (
    r.sourceRefs IS NULL OR size(r.sourceRefs) = 0
    OR r.evidenceNote IS NULL OR trim(toString(r.evidenceNote)) = ''
  )
RETURN
  source.name AS sourceConcept,
  type(r) AS predicate,
  target.name AS targetConcept,
  r.sourceRefs AS sourceRefs,
  r.evidenceNote AS evidenceNote
ORDER BY sourceConcept, predicate, targetConcept;
