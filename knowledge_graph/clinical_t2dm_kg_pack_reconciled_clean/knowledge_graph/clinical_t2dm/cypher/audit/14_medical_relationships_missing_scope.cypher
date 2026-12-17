// READ ONLY — relationships missing Type 2 Diabetes scope or carrying another scope.
// A non-empty result needs curator review; it must not be silently treated as T2D evidence.
MATCH (source:MedicalConcept)-[r]->(target:MedicalConcept)
WHERE r.scope IS NULL
   OR trim(toString(r.scope)) = ''
   OR NOT toLower(trim(toString(r.scope))) CONTAINS 'type 2 diabetes'
RETURN source.name AS sourceConcept, type(r) AS predicate,
       target.name AS targetConcept, r.scope AS scope
ORDER BY sourceConcept, predicate, targetConcept;
