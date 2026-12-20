# Evidence mapping review notes (candidate, not clinical approval)

This file separates what has been checked against publisher/abstract records from the additional review still required before any AI consumes the relationships.

## Checked against external publisher/abstract records

- [1] DOI `10.1371/journal.pone.0229716` resolves to Gupta & Bansal's PLOS ONE study on BMI and diabetes in India. It can contribute to a population-risk edge but should not be represented as proof that obesity causes diabetes in every individual.
- [2] DOI `10.3390/ijms25031882` resolves to the 2024 review of obesity in Type 2 diabetes.
- [3] DOI `10.1016/j.cmet.2021.12.012` resolves to Klein et al.'s 2022 review on mechanisms linking obesity and diabetes.
- [6] DOI `10.2337/dc19-1782` resolves to Seiglie et al.'s analysis of diabetes prevalence in low-/middle-income countries; use as epidemiological association, not individual causation.
- [9] DOI `10.4137/BMI.S38440` resolves to the HbA1c diagnosis/prognosis review.
- [11] DOI `10.1152/physrev.00063.2017` resolves to Petersen & Shulman's review on insulin action/resistance.
- [14] DOI `10.1007/s10654-017-0246-y` resolves to a systematic review/meta-analysis of food groups and Type 2 diabetes risk; it does not support prescribing a specific meal to a patient.
- [20] DOI `10.2337/dc26-s006` resolves to the 2026 Standards chapter on glycaemic goals, hypoglycaemia and hyperglycaemic crises. It discusses A1C and CGM metrics.
- [22] DOI `10.2337/dci19-0028` resolves to the international CGM time-in-range consensus.
- [23] DOI `10.2337/dc26-s002` resolves to the 2026 diagnosis/classification chapter, which includes A1C and plasma-glucose diagnostic criteria.
- [25] DOI `10.2337/dc26-s008` resolves to the 2026 obesity/weight-management chapter, including BMI screening and individualized nutrition/physical-activity therapy.
- [26] DOI `10.2337/dc26-s009` resolves to the 2026 pharmacologic-approaches chapter, including Type 2 diabetes medication and insulin treatment context.
- [27] DOI `10.2337/dc26-s011` resolves to the 2026 chronic kidney disease chapter, which describes eGFR assessment in people with Type 2 diabetes.
- [28] DOI `10.2337/dc26-s012` resolves to the 2026 retinopathy, neuropathy and foot-care chapter.
- [29] DOI `10.2337/dci24-0032` resolves to the 2024 consensus report on hyperglycaemic crises in adults.

## Bibliography discrepancies to reconcile

- Reference [10]: the publisher record lists Jean-François Yale, Breay Paty and Peter A. Senior; the supplied project reference uses “D. J. Yale”. Please correct the final bibliography to the publisher record after confirming with the group. Source: [Canadian Journal of Diabetes publisher page](https://www.canadianjournalofdiabetes.com/article/S1499-2671%2817%2930820-1/fulltext).
- References [20], [23]–[28]: PubMed/publisher records list the American Diabetes Association Professional Practice Committee for Diabetes as the group author, followed by named collaborators including Mandeep Bajaj. Retain the group author in the source registry and reconcile the final IEEE citation form against the official record. Example publisher records: [section 6](https://doi.org/10.2337/dc26-s006), [section 2](https://doi.org/10.2337/dc26-s002), [section 8](https://doi.org/10.2337/dc26-s008), [section 9](https://doi.org/10.2337/dc26-s009), [section 11](https://doi.org/10.2337/dc26-s011), [section 12](https://doi.org/10.2337/dc26-s012).
- Reference [14] is retained in the broader bibliography but is now correctly marked `catalogued_not_mapped_in_v1`: none of the 42 v1 relationships cites it. Its systematic review covers population-level food-group associations with incident Type 2 diabetes, not an individualized diet prescription. Do not add it to the Dietary Intake management edge without a separately reviewed claim and team approval. Source: [Springer publisher record](https://link.springer.com/article/10.1007/s10654-017-0246-y).
- Reference [21] is a WHO online fact sheet, so the absence of a DOI is expected rather than a missing identifier. The live [WHO fact sheet](https://www.who.int/news-room/fact-sheets/detail/obesity-and-overweight) shows a 7 October 2026 update; the checked-in record now uses year 2026 and access date 19 December 2026. It supports BMI-based screening/classification; do not present BMI as a direct body-fat measurement.
- Reference [8] is explicitly a review of CGM use in adults with Type 1 diabetes and reference [16] is a Type 1 diabetes review. Neither is used as support for this Type 2-only graph. The wider bibliography can retain them for the project report, but the v1 KG intentionally excludes them from every graph edge.

## Still required before a final Aura migration

1. Read/check the full source or relevant guidance section for each row in `relationship_evidence_matrix.csv`, not only the title/abstract.
2. Confirm that each edge's direction, predicate and note match what the source supports.
3. Confirm the target clinical scope is appropriate for this group project and that no claim implies a patient-specific diagnosis.
4. Mark only accepted graph relationships as `reviewed`. The seed script writes every proposed edge as `candidate_for_review`; the AI read query filters for `evidenceStatus = 'reviewed'`.
5. Keep all numerical thresholds outside v1 until the clinical rule, unit, population, source version and evaluation plan are agreed.

## Source permissions for AI use

The official ADA Standards of Care chapter pages/PDFs include usage language restricting reproduction and text/data mining, machine learning or similar technology use without permission. This package contains short, human-authored relationship summaries and citations, not copied guideline text; however, the team should **check applicable publisher terms and any institutional permissions with the supervisor/library before using ADA-derived graph facts as AI input in a deployed or evaluated system**. Keep affected edges at `candidate_for_review` until the source claim and its permitted project use have been reviewed. This note is a risk flag, not legal advice. Official examples: [ADA 2026 section 2](https://doi.org/10.2337/dc26-s002), [section 6](https://doi.org/10.2337/dc26-s006).


## Reference [31] — ADA Standards of Care in Diabetes—2027

The ADA's 2027 Section 5 was released on **14 December 2026** and is published as *Diabetes Care* 2027;50(Suppl. 1):S95–S143, DOI [10.2337/dc27-S005](https://doi.org/10.2337/dc27-S005). The publisher page gives the ADA Professional Practice Committee for Diabetes as group author. Recommendations 5.32 and 5.34 address baseline activity/sedentary time and adult aerobic activity. The Type 2 diabetes discussion states that structured exercise training improves glycaemia and insulin sensitivity and that clinically meaningful A1C reductions can occur without significant weight loss.

This source supports the broad Physical Activity → Type 2 Diabetes management relationship. It does **not** provide one universal glucose reduction for a single exercise session. Its discussion emphasizes heterogeneous responses and individualized exercise prescriptions. A numeric model feature therefore requires primary-study evidence with a matching cohort and exercise protocol, a clearly defined glucose outcome and time window, and an uncertainty estimate; the guideline's weekly activity target must not be converted into a glucose delta.

Official source: [ADA 2027 Section 5](https://doi.org/10.2337/dc27-S005). The publisher's reuse and text/data-mining terms remain a separate approval gate.


## Reference [32] — acute exercise meta-analysis (catalogued, not mapped)

**Citation:** Josiane Aparecida de Almeida, Ana Paula Delgado Bomtempo Batalha, Carolina Vargas de Oliveira Santos, Tamiris Schaeffer Fontoura, Mateus Camaroti Laterza, and Lilian Pinto da Silva. “Acute effect of aerobic and resistance exercise on glycemia in individuals with type 2 diabetes: Systematic review and meta-analysis.” *Brazilian Journal of Physical Therapy*. 2025;29(1):101146. Online publication 2 December 2024. DOI: [10.1016/j.bjpt.2024.101146](https://doi.org/10.1016/j.bjpt.2024.101146). [PubMed record](https://pubmed.ncbi.nlm.nih.gov/39626547/); [PMC record](https://pmc.ncbi.nlm.nih.gov/articles/PMC11647603/).

**Relevance:** this review evaluates acute glucose responses after single aerobic or resistance-exercise sessions in adults with Type 2 diabetes. It is relevant background for the broad Physical Activity → Type 2 Diabetes management concept and for identifying the protocol details future primary-study evidence would need to retain (exercise type, duration/intensity, meal timing, glucose measurement method, population and post-session time point).

**Use restriction:** the article page states that all rights are reserved, expressly including text/data mining, AI training and similar technologies. For that reason, this reference is retained for bibliographic discovery only as `catalogued_not_mapped_in_v1`. It is deliberately excluded from the relationship matrix/catalogue and from the AI evidence/citation pathway. Do not copy its text, transfer extracted effect estimates to model features or prompts, or use it for AI training unless the team obtains and records an applicable permission or a supervisor/library determination of permitted use.

This record is not a patient-specific effect coefficient, a prescription or clinical approval. The existing Physical Activity relationship remains `candidate_for_review` and continues to cite only the currently mapped guidelines [25], [30] and [31] in v1.


## Reference [33] — after-meal blood-glucose prediction dataset (catalogued, not mapped)

**Repository record:** Benzir Ahmed, A. K. Obidul Huq, Mohammed Eunus Ali, Mohammad Masud, and Mahmuda Naznin. *After-meal blood glucose level prediction data for type-2 prediabetic and diabetic patients*. Mendeley Data, Version 1, published 25 September 2025. DOI: [10.17632/yf9kpds2ny.1](https://doi.org/10.17632/yf9kpds2ny.1). [Mendeley Data record](https://data.mendeley.com/datasets/yf9kpds2ny/1). Declared licence: **CC BY 4.0**.

**Dataset description:** the repository page reports five participants (four diabetic and one pre-diabetic), 902 meal samples, 23 predictor features and a blood-glucose target measured two hours after a meal. The predictors are described as six profile fields, nine medication fields, six meal fields, exercise duration and pre-meal blood glucose. The article explains that exercise activity type, time and duration were manually logged, but only exercise duration is included as an input feature in the 23-feature model-ready data. The study uses a six-hour pre-reading exercise window.

**Cohort description:** the 2025 Mendeley repository record specifies four diabetic participants and one pre-diabetic participant. The related 2024 *Heliyon* paper's methods describe five Type 2 diabetic and prediabetic participants. These descriptions are broadly compatible, but the paper excerpt does not independently verify the exact 4/1 split. Treat that breakdown as repository-reported until participant labels can be checked in the downloadable files; do not infer individual diagnoses from profile features.

**Small-sample / leakage concern:** 902 rows are repeated meal observations from only five people. They are not 902 independent participants. Any future model experiment must split by participant rather than randomly splitting rows; otherwise measurements from the same people may leak across training and evaluation. This dataset cannot by itself establish a generalisable exercise response or causal effect.

**File-level gate:** no data files were downloaded or parsed in this review. Exact filenames, columns, participant IDs, units, missingness, duplicate records and row-level consistency remain unknown. The public catalogue view available during this pass exposed the dataset description and licence but not a file-level schema. Before even an exploratory import, inspect the downloaded files and reconcile their schema against the 23-predictor description and source-paper preprocessing.

**Decision:** retain as `catalogued_not_mapped_in_v1`. It is not attached to any relationship, not an AI evidence citation and not an input to the What-If model. The declared CC BY 4.0 licence is recorded, but it does not resolve the small-cohort limitations or independently confirm the repository's exact four-plus-one participant breakdown.


## Reference [34] — BUT CGM multimodal healthy-cohort dataset (catalogued, not mapped)

**Citation:** Lucie Šaclová, Andrea Nemcova, Tobiáš Goldschmidt, Martin Kralik, Daniela Chlíbková, Lukas Smital, Radovan Smisek, and Jaromír Hubálek. *Brno University of Technology Continuous Glycaemia, ECG, Activity and Food Intake Database (BUT CGM)*. PhysioNet, Version 1.0.0, published 2 November 2026. DOI: [10.13026/hv8f-3w60](https://doi.org/10.13026/hv8f-3w60). [PhysioNet record](https://physionet.org/content/but-cgm/1.0.0/). Declared licence: **CC BY 4.0**.

**Cohort and acquisition:** 60 healthy, predominantly physically active participants (18 women, 42 men; age 20–46, mean 25.7 ± 5.9) were monitored in free-living conditions for approximately ten consecutive days. Interstitial glucose was recorded using Dexcom G7 every five minutes. Other modalities include single-lead ECG, three-axis accelerometry, sports-watch activity/steps/sleep, meal logs and daily questionnaires. A laboratory graded exercise test/CPET provides VT1/VT2 ventilatory-threshold references.

**Exercise and schema usefulness:** the documented activities file includes activity type, date/time, duration and time spent in each CPET-derived intensity zone; the Note column identifies basic, tempo and interval activity. The CGM file includes timestamp and glycaemia. Meal files include meal time/description and macronutrient information. CPET data and summary files provide exercise physiology and VT1/VT2/VO2peak summaries with units. This is a stronger public dataset for testing time alignment between activity dose/intensity, meals and continuous glucose than the five-person Mendeley dataset.

**Repeat participants / leakage control:** there are **65 measurement records from 60 unique participants** because participant 154 has four records and participant 155 has three. Their single CPET test is reused across their participant-specific measurement folders. All model splits must group records by the first three digits of the six-digit folder ID (participant ID); repeated measurements cannot cross training/test partitions. The same CPET result copied to repeat records must not be mistaken for independent test observations.

**Time and missingness limitations:** dates have been shifted to 2100–2199 with participant-specific week offsets, preserving within-participant clock/timing relationships but not time alignment between participants. Five participants did not perform CPET during the 10-day measurement period and CPET is missing for six participants. Some CGM and food-log data may be incomplete or inaccurate; smartwatch activity can differ from daily questionnaires, and only smartwatch-recorded activities are within the activity annotations. Data completeness should be checked using the supplied completeness metadata.

**Size:** PhysioNet reports approximately 60.5 GB uncompressed (59.4 GB ZIP), so a full download is not a sensible first step for the group's current free-tier storage constraints. A targeted sample-folder inspection may be a later exploratory option, subject to group agreement and storage planning.

**Decision:** retain as `catalogued_not_mapped_in_v1`. Although its modalities and public CC BY 4.0 licence make it valuable for exploratory activity/CGM pipeline validation, the cohort is explicitly healthy and predominantly active, not Type 2 diabetes. It must not be used as T2DM training/evaluation data or to support a clinical Type 2 Diabetes KG edge. It could provide a separate healthy-cohort comparator or validate parser/time-alignment code, but any such use needs participant-level splits and explicit cohort labels. The public documentation was reviewed; **no data files were downloaded or parsed** during this repository task.


## Reference [35] — T2DM short-term exercise metabolomics/lipidomics dataset (catalogued, not mapped)

**Citation:** Maartje Cox, Aaron Raman, Timothy Fairchild, John Beilby, Bu Yeap, Jeremy Kirk Nicholson, Julien Wist, Jeremiah Peiffer, and Nathan Lawler. *Effects of Short-Term Exercise on Plasma Metabolic and Lipidomic Profiles of Individuals with Type 2 Diabetes*. Zenodo, 14 April 2025. DOI: [10.5281/zenodo.15194775](https://doi.org/10.5281/zenodo.15194775). [Murdoch dataset record](https://researchportal.murdoch.edu.au/esploro/outputs/dataset/Effects-of-short-term-exercise-on-plasma/991005770378607891); [UWA repository record](https://research-repository.uwa.edu.au/en/datasets/effects-of-short-term-exercise-on-plasma-metabolic-and-lipidomic-/). Declared licence: **CC BY 4.0**. One ZIP archive, **773.84 kB**.

**Cohort:** the archive description identifies 198 healthy controls, 208 people with T2DM serving as disease controls and 13 people with T2DM who completed a 12-day exercise intervention. The exercise cohort has pre/post-intervention fasted samples. The separate NMR/lipidomics dataset describes pre/post OGTT samples and acute pre/post exercise training samples on the first (Ex1) and final (Ex12) intervention days. The exercise-session blood samples are available for nine of the 13 intervention participants.

**Measurement type:** blood samples were analyzed using quantified 1H NMR and lipidomics LC-MS. The OGTT used a 75 g glucose drink, with samples at fasting and 30, 60, 90 and 120 minutes. This gives sparse, protocol-timed blood-sample metabolic measurements, not continuous glucose monitoring or a high-frequency glucose trajectory. It may help explore metabolic changes associated with short-term exercise in people with T2DM, but the sample size and measurement modality sharply limit generalisation to a What-If time-series glucose forecast.

**File-level gate:** the public repository exposes a 773.84 kB downloadable archive, but its file contents, column names, participant identifiers, units, missing values, and data/codebook linkage have not been inspected in this repository task. Before analytical use, inspect the archive, understand NMR/LC-MS transformations, check the exact availability of glucose measurements versus other metabolites/lipids, and establish participant-level train/test splits. The dataset's open licence does not remove the small-cohort or modality limitations.

**Decision:** retain as `catalogued_not_mapped_in_v1`. It is a promising T2DM exercise intervention source for exploratory metabolomics/OGTT analysis after file-level verification, but not a continuous CGM source, not a per-session glucose-effect coefficient, not a validated model-training input yet, and not a clinical KG relationship.
