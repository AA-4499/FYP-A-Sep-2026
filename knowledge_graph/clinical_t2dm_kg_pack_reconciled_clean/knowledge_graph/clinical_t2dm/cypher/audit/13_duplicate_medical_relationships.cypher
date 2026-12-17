// READ ONLY — duplicate semantic relationship triples in the MedicalConcept graph.
// Multiple parallel relationships with the same source, predicate and target require review.
MATCH (source:MedicalConcept)-[r]->(target:MedicalConcept)
WITH source.name AS sourceConcept, type(r) AS predicate,
     target.name AS targetConcept, count(r) AS copies
WHERE copies > 1
RETURN sourceConcept, predicate, targetConcept, copies
ORDER BY sourceConcept, predicate, targetConcept;
