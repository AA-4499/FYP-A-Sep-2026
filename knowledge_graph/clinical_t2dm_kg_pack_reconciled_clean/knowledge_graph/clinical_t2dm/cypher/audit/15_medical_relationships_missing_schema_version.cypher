// READ ONLY — relationship schema/version inventory for the current MedicalConcept graph.
MATCH (source:MedicalConcept)-[r]->(target:MedicalConcept)
WHERE r.schemaVersion IS NULL OR trim(toString(r.schemaVersion)) = ''
RETURN source.name AS sourceConcept, type(r) AS predicate,
       target.name AS targetConcept, r.schemaVersion AS schemaVersion
ORDER BY sourceConcept, predicate, targetConcept;
