# WP1 — T2DM ontology source-registry structural audit

**Audit date:** 20 December 2026  
**Branch:** `KnowledgeGraph`  
**Scope:** repository package integrity and first-pass publisher/metadata verification  
**Related issue:** [SCRUM-75 — Implement Doctor Knowledge Graph Enhancements](https://health-management-platform.atlassian.net/browse/SCRUM-75)

## 1. Scope and important limitation

This audit checks the relationship matrix, concept catalogue, relationship seed catalogue and bibliography as checked into the repository. It is a structural integrity and citation-metadata review, with selected publisher/abstract spot-checks. It is **not** a full-text review of all 31 sources, a clinical sign-off, permission to reproduce publisher content, or proof that the live Aura graph matches the package.

All 42 proposed relationships remain `candidate_for_review`. This audit promotes **zero** relationships and makes no changes to live Aura.

## 2. Reproducible structural findings

Package root:

`knowledge_graph/clinical_t2dm_kg_pack_reconciled_clean/knowledge_graph/clinical_t2dm/`

| Check | Result |
|---|---:|
| Concept catalogue | 37 concepts |
| Relationship seed catalogue | 42 relationships |
| Evidence review matrix | 42 rows |
| Unique subject/predicate/object triples | 42 (no duplicates) |
| Predicate types | 15 |
| Bibliography records | 31 |
| Distinct source IDs attached to matrix rows | 27 |
| Attached source IDs missing from bibliography | 0 |
| Attached source IDs not marked `used` | 0 |
| Bibliography records marked `used` but not attached | 0 |
| Current edge review statuses | 42 `candidate_for_review`, 0 reviewed |
| Type 1-only references attached to a Type 2 edge | 0 |

The 31 bibliography records have these usage classifications:

| `v1_usage` | Count | Meaning |
|---|---:|---|
| `used` | 27 | Attached to at least one of the 42 v1 relationship rows |
| `catalogued_not_mapped_in_v1` | 3 | Retained in the wider project bibliography but not used by a v1 edge ([5], [8], [14]) |
| `excluded_from_v1` | 1 | Explicitly excluded from v1 evidence mapping ([16]) |

The structural regression is now automated in `web/backend/tests/test_clinical_knowledge_sources.py`. It verifies matrix/catalogue parity down to exact source IDs and evidence notes, unique triples, concept endpoints, source resolution, usage classification and exclusion of Type 1 sources [8] and [16]. [CI #310](https://github.com/AA-4499/FYP-A-Sep-2026/actions/runs/50503325297) passed with **246 backend tests**, **310 frontend tests**, TypeScript and frontend build successful. A follow-up hardening additionally checks exact evidence-note and source-list parity and is covered by CI #314. The 20 December follow-up also verifies the 31-record registry and the Physical Activity row's explicit [31] source mapping; [CI #320](https://github.com/AA-4499/FYP-A-Sep-2026/actions/runs/50640615194) passed with **246 backend tests**, **310 frontend tests**, TypeScript and production build successful.

## 3. Source metadata issues reconciled

### References [30] and [31] — ADA physical-activity guidance

Reference [30] is the ADA 2026 Standards of Care Section 5 source added for the initial Physical Activity relationship. The current annual revision is reference [31]: *5. Facilitating Positive Health Behaviors and Well-being to Improve Health Outcomes: Standards of Care in Diabetes—2027*, **Diabetes Care 2027;50(Suppl. 1):S95–S143**, DOI [10.2337/dc27-S005](https://doi.org/10.2337/dc27-S005), released **14 December 2026**.

The 2027 guideline recommends assessing baseline physical activity and sedentary time (recommendation 5.32), gives adult aerobic-activity guidance (recommendation 5.34), and states that structured exercise training improves glycaemia and insulin sensitivity in Type 2 diabetes. It also describes clinically meaningful A1C reductions without significant weight loss and notes that exercise prescriptions should be individualized to diabetes type, age, comorbidities, technology, treatment plan, functional capacity and hypoglycaemia risk ([official ADA article](https://diabetesjournals.org/care/article/50/Supplement_1/S95/173034/5-Facilitating-Positive-Health-Behaviors-and-Well-being-to-Improve-Health-Outcomes-Standards-of-Care-in-Diabetes-2027)).

This is guideline-level support for a general management relationship. The guideline does **not** supply a universal glucose change per exercise session or a single model coefficient. Any quantitative exercise-effect feature must be grounded in primary intervention studies and must retain cohort, diabetes type, modality, intensity, duration, baseline state, outcome definition, effect estimate, uncertainty and hypoglycaemia context. Keep the edge at `candidate_for_review` until the exact claim and source terms have been reviewed.

### Reference [14] — retained but not mapped

The entry is a systematic review/meta-analysis of prospective studies on food groups and the risk of developing Type 2 diabetes. The publisher record confirms its scope and metadata ([Springer article record](https://link.springer.com/article/10.1007/s10654-017-0246-y), [PubMed record](https://pubmed.ncbi.nlm.nih.gov/28397016/)).

It was marked `used` despite not appearing in any matrix row. It is now `catalogued_not_mapped_in_v1`. The current Dietary Intake → management edge uses the ADA guideline source [25]. Do not attach [14] to that or another edge without separately checking whether the source supports the exact claim. The review concerns population-level associations; it is not an individualized diet intervention recommendation.

### Reference [21] — online source without DOI

[WHO's “Obesity and overweight” fact sheet](https://www.who.int/news-room/fact-sheets/detail/obesity-and-overweight) is an online institutional fact sheet, so a DOI is not expected. The live page shows an update date of **7 October 2026** and describes BMI-based adult overweight/obesity categories, with age-specific references for children. The registry now records 2026 and an access date of 19 December 2026. It supports the BMI screening/classification edge; the graph note must not imply BMI directly measures body fat.

### References [20] and [23]–[28] — group-author citation form

PubMed/publisher records identify the American Diabetes Association Professional Practice Committee for Diabetes as the group author, with named collaborators including Mandeep Bajaj. Example record: [2026 Section 6, PubMed](https://pubmed.ncbi.nlm.nih.gov/41358894/). The source registry retains the group author. The final IEEE bibliography should be reconciled to the formal publisher citation and the supervisor's preferred group-author format; do not simplify these records to “M. Bajaj et al.” without checking the official citation.

### Reference [10] — author spelling discrepancy

The source publisher metadata lists Jean-François Yale, Breay Paty and Peter A. Senior, while the project-supplied bibliography used “D. J. Yale”. This discrepancy is already recorded in `EVIDENCE_REVIEW_NOTES.md`; the final report bibliography should use the publisher's official author record after group confirmation.

### Type 1 Diabetes sources [8] and [16]

Both are retained as non-v1 bibliography records but are not attached to the Type 2-only matrix. The new structural test prevents either from being introduced into a v1 relationship accidentally.

## 4. Remaining source-level review before any edge approval

For each of the 42 candidate rows, an authorised clinical reviewer and project team still need to:

1. Read the full paper or relevant guideline section, not only the title or abstract.
2. Confirm that the exact claim is supported by the cited source(s).
3. Check source quality, population, age group, disease type, endpoint and limitations.
4. Confirm subject/object direction and predicate semantics.
5. Confirm that the note does not imply patient-specific causality, diagnosis, safety or treatment guidance.
6. Confirm bibliography and publisher terms permit the proposed use in the project.
7. Record the reviewer, date, decision and rationale before changing a graph edge to `reviewed`.

The source audit must not set all 42 relationships to reviewed. An evidence ID resolving to a valid bibliography record does not by itself prove that the source supports the exact edge.

## 5. Live Aura boundary

The structural test reads checked-in files only. It does not connect to Neo4j Aura and does not prove that the live graph has 37 concepts, 42 relationships, matching source references or the same candidate statuses. Live Aura verification remains a separate, authorised, read-only task. No Aura content or evidence status was changed by this audit.
