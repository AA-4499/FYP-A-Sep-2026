// READ ONLY — run against the intended Aura database before WP1 guardrail activation.
// Counts reusable MedicalConcept-to-MedicalConcept relationships by evidence status.
// This single query does not return patient/event node properties or change graph data.
MATCH (:MedicalConcept)-[r]->(:MedicalConcept)
WITH
  CASE
    WHEN r.evidenceStatus IS NULL OR trim(toString(r.evidenceStatus)) = ''
      THEN 'missing'
    ELSE toLower(trim(toString(r.evidenceStatus)))
  END AS evidenceStatus,
  count(r) AS relationshipCount
RETURN evidenceStatus, relationshipCount
ORDER BY evidenceStatus;
