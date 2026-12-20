# WP1 — T2DM ontology source-registry structural audit

**Audit date:** 20 December 2026  
**Branch:** `KnowledgeGraph`  
**Scope:** repository package integrity and first-pass publisher/metadata verification  
**Related issue:** [SCRUM-75 — Implement Doctor Knowledge Graph Enhancements](https://health-management-platform.atlassian.net/browse/SCRUM-75)

## 1. Scope and important limitation

This audit checks the relationship matrix, concept catalogue, relationship seed catalogue and bibliography as checked into the repository. It is a structural integrity and citation-metadata review, with selected publisher/abstract spot-checks. It is **not** a full-text review of all 35 sources, a clinical sign-off, permission to reproduce publisher content, or proof that the live Aura graph matches the package.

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
| Bibliography records | 35 |
| Distinct source IDs attached to matrix rows | 27 |
| Attached source IDs missing from bibliography | 0 |
| Attached source IDs not marked `used` | 0 |
| Bibliography records marked `used` but not attached | 0 |
| Current edge review statuses | 42 `candidate_for_review`, 0 reviewed |
| Type 1-only references attached to a Type 2 edge | 0 |

The 35 bibliography records have these usage classifications:

| `v1_usage` | Count | Meaning |
|---|---:|---|
| `used` | 27 | Attached to at least one of the 42 v1 relationship rows |
| `catalogued_not_mapped_in_v1` | 7 | Retained in the wider project bibliography but not used by a v1 edge ([5], [8], [14], [32], [33], [34], [35]) |
| `excluded_from_v1` | 1 | Explicitly excluded from v1 evidence mapping ([16]) |

The structural regression is now automated in `web/backend/tests/test_clinical_knowledge_sources.py`. It verifies matrix/catalogue parity down to exact source IDs and evidence notes, unique triples, concept endpoints, source resolution, usage classification and exclusion of Type 1 sources [8] and [16]. [CI #310](https://github.com/AA-4499/FYP-A-Sep-2026/actions/runs/50503325297) passed with **246 backend tests**, **310 frontend tests**, TypeScript and frontend build successful. A follow-up hardening additionally checks exact evidence-note and source-list parity and is covered by CI #314. The 20 December follow-up also verifies the 31-record registry and the Physical Activity row's explicit [31] source mapping; [CI #320](https://github.com/AA-4499/FYP-A-Sep-2026/actions/runs/50640615194) passed with **246 backend tests**, **310 frontend tests**, TypeScript and production build successful.

## 3. Source metadata issues reconciled

### References [30] and [31] — ADA physical-activity guidance

Reference [30] is the ADA 2026 Standards of Care Section 5 source added for the initial Physical Activity relationship. The current annual revision is reference [31]: *5. Facilitating Positive Health Behaviors and Well-being to Improve Health Outcomes: Standards of Care in Diabetes—2027*, **Diabetes Care 2027;50(Suppl. 1):S95–S143**, DOI [10.2337/dc27-S005](https://doi.org/10.2337/dc27-S005), released **14 December 2026**.

The 2027 guideline recommends assessing baseline physical activity and sedentary time (recommendation 5.32), gives adult aerobic-activity guidance (recommendation 5.34), and states that structured exercise training improves glycaemia and insulin sensitivity in Type 2 diabetes. It also describes clinically meaningful A1C reductions without significant weight loss and notes that exercise prescriptions should be individualized to diabetes type, age, comorbidities, technology, treatment plan, functional capacity and hypoglycaemia risk ([official ADA article](https://diabetesjournals.org/care/article/50/Supplement_1/S95/173034/5-Facilitating-Positive-Health-Behaviors-and-Well-being-to-Improve-Health-Outcomes-Standards-of-Care-in-Diabetes-2027)).

This is guideline-level support for a general management relationship. The guideline does **not** supply a universal glucose change per exercise session or a single model coefficient. Any quantitative exercise-effect feature must be grounded in primary intervention studies and must retain cohort, diabetes type, modality, intensity, duration, baseline state, outcome definition, effect estimate, uncertainty and hypoglycaemia context. Keep the edge at `candidate_for_review` until the exact claim and source terms have been reviewed.

### Reference [33] — after-meal blood-glucose prediction dataset (catalogued, not mapped)
### Reference [34] — BUT CGM multimodal healthy-cohort dataset (catalogued, not mapped)
### Reference [35] — T2DM short-term exercise metabolomics/lipidomics dataset (catalogued, not mapped)

**Dataset record:** Cox and colleagues, *Effects of Short-Term Exercise on Plasma Metabolic and Lipidomic Profiles of Individuals with Type 2 Diabetes*, Zenodo, published **14 April 2025**, DOI [10.5281/zenodo.15194775](https://doi.org/10.5281/zenodo.15194775). The repository lists a single ZIP archive of **773.84 kB** and a **CC BY 4.0** licence ([Murdoch dataset record](https://researchportal.murdoch.edu.au/esploro/outputs/dataset/Effects-of-short-term-exercise-on-plasma/991005770378607891); [UWA research repository](https://research-repository.uwa.edu.au/en/datasets/effects-of-short-term-exercise-on-plasma-metabolic-and-lipidomic-/)).

**Cohort and measurements:** the dataset description distinguishes 198 healthy controls, 208 T2DM disease controls and **13 people with T2DM in a 12-day exercise intervention**. The exercise cohort has pre/post-intervention fasted samples. The related NMR/lipidomics data include oral glucose tolerance tests before and after the intervention (75 g glucose load with samples through 120 minutes) and samples immediately before/after exercise on the first and last intervention days; acute exercise-session samples were collected for **nine** participants. Measurements use quantified 1H NMR and lipidomics LC-MS methods.

**Suitability and limits:** this is a useful, directly T2DM-relevant metabolic intervention dataset, but the intervention cohort is only 13 people and the acute exercise samples are available for nine. It is metabolomics/lipidomics and OGTT blood-sample data—not continuous CGM. It therefore cannot provide an ongoing glucose time series or a generally applicable per-session glucose reduction. Exact file columns, participant identifiers, units, missingness and processing metadata have not been inspected here. Reference [35] is **catalogued for discovery only**, not mapped to a clinical KG edge or treated as an approved model-training source until the archive, codebook and participant-level structure are checked.


**Dataset record:** Šaclová and colleagues, *Brno University of Technology Continuous Glycaemia, ECG, Activity and Food Intake Database (BUT CGM)*, PhysioNet version 1.0.0, published **2 November 2026**, DOI [10.13026/hv8f-3w60](https://doi.org/10.13026/hv8f-3w60). The repository declares open access under **CC BY 4.0** ([PhysioNet record](https://physionet.org/content/but-cgm/1.0.0/)).

**Cohort and modalities:** 60 participants from a healthy, predominantly physically active sporting population were monitored for approximately 10 days. The dataset combines Dexcom G7 interstitial glucose every five minutes, ECG, accelerometry, free-living sports activity, steps, sleep, meal logging and laboratory CPET with ventilatory thresholds (VT1/VT2). The documented activity file includes activity type, date/time, duration and time spent in CPET-derived training zones; its Note distinguishes basic, tempo and interval activity ([Methods and Data Description](https://physionet.org/content/but-cgm/1.0.0/)).

**Repeat-record and leakage caveat:** the database contains **65 measurement records from 60 unique participants**. Participants 154 and 155 were measured four and three times respectively, and the same CPET result is reused across each participant's measurement folders. Machine-learning splits must group all records by the first three digits of the six-digit folder ID (participant ID); random record-level splitting would leak repeated-person information. Participant-specific date shifting preserves within-person timing but does not preserve temporal alignment between participants.

**Missingness and suitability:** five people did not complete CPET during the measurement period and CPET data are missing for six participants; some CGM and self-reported food data may also be missing or inaccurate, and smartwatch activity can differ from daily questionnaires. This is a valuable open dataset for exploratory CGM/activity/meal time-alignment, exercise-intensity annotation and healthy-cohort physiology checks. However, it is **not a T2DM cohort** and cannot by itself train/validate a T2DM-specific exercise effect or support a clinical T2DM KG relationship. It remains **catalogued for discovery only** and is not mapped to any v1 relationship or AI evidence path. The public record documents the file structure; no files have been downloaded or parsed in this repository task.


**Dataset record:** *After-meal blood glucose level prediction data for type-2 prediabetic and diabetic patients*, Mendeley Data, Version 1, published **25 September 2025**, DOI [10.17632/yf9kpds2ny.1](https://doi.org/10.17632/yf9kpds2ny.1). The repository record declares **CC BY 4.0** and reports five participants (four diabetic and one pre-diabetic), **902 repeated meal observations**, 23 predictor features and a two-hour post-meal blood-glucose target ([Mendeley Data record](https://data.mendeley.com/datasets/yf9kpds2ny/1)).

**Cohort description:** the 2025 Mendeley record specifies four diabetic and one pre-diabetic participant. The associated 2024 *Heliyon* article's methods describe five Type 2 diabetic and prediabetic participants, which is broadly consistent but does not independently verify the exact four-plus-one breakdown. Treat that detailed split as repository-reported until participant labels can be inspected in the downloadable files ([Mendeley Data record](https://data.mendeley.com/datasets/yf9kpds2ny/1); [article record](https://pmc.ncbi.nlm.nih.gov/articles/PMC11015419/)).

**Exercise-field limitation:** the paper says activity logs captured exercise type, time and duration, but the 23-feature model-ready dataset uses exercise duration as the only exercise predictor, within a six-hour pre-reading window. The 902 records are repeated observations from five people, not 902 independent participants.

**File/schema limitation:** no data file was downloaded or parsed during this catalogue pass. Exact file names, column names, participant identifiers, units, missingness and row-level consistency have not been verified. Any later exploratory analysis must use participant-wise splits to avoid leakage between repeated observations. Despite the declared CC BY 4.0 licence, the small cohort and metadata discrepancy make this unsuitable as a stand-alone generalisable exercise-effect training set. Reference [33] is therefore **catalogued for discovery only** and is not mapped to the Physical Activity edge or AI evidence path in v1.

### Reference [32] — acute exercise meta-analysis retained but not mapped

The citation record is *Acute effect of aerobic and resistance exercise on glycemia in individuals with type 2 diabetes: Systematic review and meta-analysis*, by de Almeida and colleagues, **Brazilian Journal of Physical Therapy 2025;29(1):101146**, DOI [10.1016/j.bjpt.2024.101146](https://doi.org/10.1016/j.bjpt.2024.101146); the article record gives an online date of **2 December 2024** and an issue date of January–February 2025 ([PubMed](https://pubmed.ncbi.nlm.nih.gov/39626547/), [PMC record](https://pmc.ncbi.nlm.nih.gov/articles/PMC11647603/)).

The review is relevant to acute single-session exercise and glycaemia in adults with Type 2 diabetes. However, the publisher notice explicitly reserves text and data mining, AI training and similar technology uses. Reference [32] is therefore catalogued for bibliographic discovery only and is **not mapped to the Physical Activity relationship or accepted as AI evidence in v1**. The registry intentionally contains no extracted pooled estimates from this source. Do not copy article text or move extracted effects into model features, prompts or training data unless the team establishes and records a permitted use. This is not a clinical endorsement or legal determination. The Physical Activity → Type 2 Diabetes edge remains a candidate based on the currently mapped guidelines [25], [30] and [31].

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


**20 December 2026 — restricted acute-exercise source catalogued:** bibliography reference [32] records de Almeida et al., *Brazilian Journal of Physical Therapy* 2025;29(1):101146, DOI 10.1016/j.bjpt.2024.101146. The publisher notice reserves text/data mining and AI-training uses. Reference [32] is therefore catalogued-not-mapped, intentionally absent from the relationship catalogue/matrix and ineligible as AI evidence unless permissions are checked and documented. The structural counts are now **32 bibliography records**, **27 attached/used source IDs**, **4 catalogued-not-mapped entries** and **1 excluded source**; all 42 relationships remain candidates. This is bibliographic discovery only, not a model input.


**20 December 2026 — Mendeley after-meal dataset catalogued for discovery:** reference [33], DOI 10.17632/yf9kpds2ny.1, is declared CC BY 4.0 and reports 902 meal observations from five participants with 23 predictor features plus a two-hour post-meal glucose target. The Mendeley record gives a four-diabetic/one-pre-diabetic breakdown; the associated 2024 article describes five Type 2 diabetic and prediabetic participants without independently confirming that exact split. The file-level participant labels remain to be checked. Exercise logs recorded type/time/duration, but duration is the only exercise variable in the 23-feature model-ready set. No dataset files were downloaded or parsed; exact schema and participant IDs remain unverified. The source is catalogue-only and not used for model training or KG evidence. Counts: **33 bibliography records**, **27 attached/used source IDs**, **5 catalogued-not-mapped entries**, **1 excluded source**.


**20 December 2026 — BUT CGM healthy-cohort resource catalogued:** reference [34], DOI 10.13026/hv8f-3w60, is an open-access PhysioNet dataset under CC BY 4.0. It combines 5-minute Dexcom G7 interstitial glucose with free-living activity, meals, sleep, steps and CPET intensity zones in 60 healthy active participants. It has 65 measurement records from 60 unique people because two participants were measured repeatedly; the repository explicitly recommends participant-level splits. It is suitable for exploratory multimodal alignment/healthy-physiology checks, not T2DM training or a clinical KG edge. No files were downloaded or parsed. Counts: **34 bibliography records**, **27 attached/used source IDs**, **6 catalogue-only entries**, **1 excluded source**.


**20 December 2026 — T2DM exercise metabolomics resource catalogued:** reference [35], DOI 10.5281/zenodo.15194775, is a CC BY 4.0, 773.84 kB Zenodo archive describing 13 T2DM participants in a 12-day exercise intervention with pre/post fasted samples, baseline/post OGTT and acute pre/post exercise blood samples for nine participants. It uses NMR metabolomics and lipidomics rather than CGM. It is a useful small-cohort discovery source, but remains catalogue-only pending actual file/column/participant inspection and is not a clinical KG edge or ready-made exercise-response model. Counts: **35 bibliography records**, **27 attached/used IDs**, **7 catalogued-not-mapped sources**, **1 excluded source**.
