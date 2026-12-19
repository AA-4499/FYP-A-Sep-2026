# WP1 — First-pass audit of the 42 clinical KG relationships

**Status:** Working review draft — not clinical approval  
**Branch:** `KnowledgeGraph`  
**Scope:** Repository evidence package only; live Aura state is not verified by this document.  
**Gate:** Every relationship remains `candidate_for_review` until the authorised reviewer/curator process accepts it.

**Structural audit:** [T2DM source-registry structural audit](./wp1-source-registry-structural-audit.md) documents matrix/catalogue parity, bibliography usage metadata, publisher spot-checks and remaining full-text review steps.

## 1. Audit result

| Check | Result |
|---|---:|
| Relationship rows in `relationship_evidence_matrix.csv` | 42 |
| Rows currently marked `candidate_for_review` | 42 |
| Rows promoted to `reviewed` by this audit | 0 |
| Distinct source-reference IDs attached to the 42 rows | 25 |
| Attached reference IDs missing from `references.json` | 0 |
| Duplicate source/relationship/target triples | 0 |
| Bibliography entries marked `used` but not cited by these rows | 0 |
| Bibliography entries catalogued but not mapped in v1 | 3 — `[5]`, `[8]`, `[14]` |

All 25 reference IDs used in the matrix resolve in the checked-in bibliography. Reference `[14]` is retained in the wider bibliography but is now correctly marked `catalogued_not_mapped_in_v1`; it is not attached to any of the 42 relationships. Its systematic review concerns population-level food-group associations with incident Type 2 diabetes, not an individualized diet recommendation. Do not add it to an edge without reviewing the exact claim and obtaining team approval.

Reference `[21]` is an online WHO fact sheet and legitimately has no DOI. The live WHO page was updated 7 October 2026; the source registry now records the 2026 update and access date 19 December 2026. Its BMI material supports screening/classification, not direct body-fat measurement.

This is a first-pass structural, source-metadata and semantic review. It is **not** a full-text review of all 29 bibliography entries, a clinical sign-off, or confirmation of current Aura contents.

## 2. Relationship-by-relationship review

| # | Proposed relationship | First-pass disposition | Review note |
|---:|---|---|---|
| 1 | Type 2 Diabetes — `IS_A` → Diabetes | Retain as candidate | Specific subtype to broader disease category; confirm canonical naming. |
| 2 | Prediabetes — `RISK_FACTOR_FOR` → Type 2 Diabetes | Retain as candidate | A higher-risk state, not inevitable progression. |
| 3 | Obesity — `RISK_FACTOR_FOR` → Type 2 Diabetes | Retain as candidate | Population-level risk; must not imply individual causation. |
| 4 | BMI — `USED_TO_ASSESS` → Obesity | Retain as candidate | BMI is a screening/classification proxy, not a direct measure of adiposity. |
| 5 | Obesity — `ASSOCIATED_WITH` → Insulin Resistance | Retain as candidate | Preserve non-causal association wording; inspect source scope. |
| 6 | Insulin Resistance — `CONTRIBUTES_TO` → Type 2 Diabetes | Retain as candidate | One contributor to pathophysiology, not the only mechanism. |
| 7 | HbA1c — `USED_TO_ASSESS` → Glycaemic Control | Retain as candidate | State the marker's time-window and interpretation limits. |
| 8 | HbA1c — `USED_FOR_DIAGNOSIS_OF` → Diabetes | Clarify diagnostic context | A diagnostic criterion, not a stand-alone diagnosis without the applicable criteria/confirmation. |
| 9 | Fasting Plasma Glucose — `USED_FOR_DIAGNOSIS_OF` → Diabetes | Clarify diagnostic context | Include fasting duration, units, guideline version and confirmation context in the evidence note. |
| 10 | Postprandial Glucose — `USED_TO_ASSESS` → Glycaemic Control | Retain as candidate | Interpretation requires a defined timing relative to a meal. |
| 11 | Glycated Albumin — `ALTERNATIVE_MARKER_FOR` → Glycaemic Control | Retain; clarify scope | Alternative in selected contexts; not interchangeable with HbA1c in every patient. |
| 12 | CGM — `MONITORS` → Blood Glucose | Retain as candidate | Technology-to-signal relationship. |
| 13 | CBG — `MEASURES` → Blood Glucose | Retain as candidate | Measurement method-to-quantity relationship. |
| 14 | CGM — `SUPPORTS_CALCULATION_OF` → Mean Glucose | Retain as candidate | Specify monitoring window and data sufficiency. |
| 15 | CGM — `SUPPORTS_CALCULATION_OF` → Time in Range | Retain; define range | Store/declare the applicable glucose range and observation window outside this generic edge. |
| 16 | CGM — `SUPPORTS_CALCULATION_OF` → Time Below Range | Retain; define thresholds | Distinguish <70 mg/dL from <54 mg/dL categories and declare the reporting window. |
| 17 | CGM — `SUPPORTS_CALCULATION_OF` → Time Above Range | Retain; define thresholds | Distinguish 181–250 mg/dL from >250 mg/dL categories and declare the reporting window. |
| 18 | CGM — `SUPPORTS_CALCULATION_OF` → Glucose Management Indicator | Retain as candidate | GMI is an estimate derived from mean CGM glucose, not a replacement for laboratory HbA1c. |
| 19 | CGM — `SUPPORTS_CALCULATION_OF` → Glycaemic Variability | Retain; specify metric | State whether the intended metric is CV or another defined variability measure. |
| 20 | Mean Glucose — `ASSESSES` → Glycaemic Control | Retain as candidate | One component of assessment, not a diagnosis by itself. |
| 21 | Time in Range — `ASSESSES` → Glycaemic Control | Retain as candidate | Goals depend on individual clinical context. |
| 22 | Time Below Range — `ASSESSES` → Glycaemic Control | Retain as candidate | Supports assessment of low-glucose exposure; do not infer a confirmed event from a forecast. |
| 23 | Time Above Range — `ASSESSES` → Glycaemic Control | Retain as candidate | Supports assessment of above-range exposure. |
| 24 | Glucose Management Indicator — `ASSESSES` → Glycaemic Control | Retain as candidate | Preserve the distinction from laboratory HbA1c. |
| 25 | Glycaemic Variability — `ASSESSES` → Glycaemic Control | Retain as candidate | One dimension of CGM interpretation, alongside mean glucose and range metrics. |
| 26 | Blood Glucose — `SUPPORTS_ASSESSMENT_OF` → Hypoglycemia | Retain; clarify limits | A measured value supports assessment; threshold, device, symptoms and clinical context still matter. |
| 27 | Blood Glucose — `SUPPORTS_ASSESSMENT_OF` → Hyperglycemia | Retain; clarify limits | Thresholds depend on context; a predicted value is not an observed clinical event. |
| 28 | Blood Ketone — `SUPPORTS_ASSESSMENT_OF` → Diabetic Ketoacidosis | Retain; clarify limits | Ketone measurement alone does not diagnose DKA. |
| 29 | Diabetic Ketoacidosis — `IS_A` → Hyperglycemic Crisis | Retain as candidate | Classification relationship; verify terminology against the cited consensus report. |
| 30 | Type 2 Diabetes — `ASSOCIATED_WITH` → Microvascular Complication | Retain as candidate | General clinical association, not proof that an individual patient has a complication. |
| 31 | Type 2 Diabetes — `ASSOCIATED_WITH` → Macrovascular Complication | Retain as candidate | General clinical association; preserve non-causal wording. |
| 32 | Type 2 Diabetes — `ASSOCIATED_WITH` → Chronic Kidney Disease | Retain as candidate | General association; do not infer CKD solely from a diabetes diagnosis. |
| 33 | eGFR — `USED_TO_ASSESS` → Chronic Kidney Disease | Clarify longitudinal criteria | eGFR is one assessment measure; CKD classification depends on persistence and/or other kidney markers such as albuminuria. |
| 34 | Diabetic Retinopathy — `IS_A` → Microvascular Complication | Retain as candidate | Classification relationship; verify source and preferred terminology. |
| 35 | Diabetic Neuropathy — `IS_A` → Microvascular Complication | Retain as candidate | Classification relationship; verify source and preferred terminology. |
| 36 | Diabetic Nephropathy — `IS_A` → Microvascular Complication | Retain; clarify terminology | Confirm whether the source and project ontology intend diabetic nephropathy or the broader diabetic kidney disease term. |
| 37 | Cardiovascular Disease — `IS_A` → Macrovascular Complication | Clarify category breadth | The current parent category is simplified; document which cardiovascular conditions it includes. |
| 38 | Insulin — `REGULATES` → Blood Glucose | Retain as candidate | Physiological mechanism, not a guarantee of an individual treatment response. |
| 39 | Insulin — `USED_IN_TREATMENT_OF` → Type 2 Diabetes | Retain; clarify context | A treatment option for some people, not a recommendation for every person with T2D. |
| 40 | Medication — `USED_IN_TREATMENT_OF` → Type 2 Diabetes | Clarify concept breadth | “Medication” is very broad; consider whether “glucose-lowering medication” or medication classes are needed. Do not expand the ontology without team approval. |
| 41 | Dietary Intake — `INFORMS_MANAGEMENT_OF` → Type 2 Diabetes | Retain as candidate | General management context, not an individualized diet prescription. Check whether [14] is relevant before attaching it. |
| 42 | Physical Activity — `INFORMS_MANAGEMENT_OF` → Type 2 Diabetes | Retain as candidate | General management context; not proof of a patient-specific exercise effect or safety threshold. |

## 3. Source and governance issues to resolve

1. **Reference [10] author discrepancy:** the project entry uses “D. J. Yale”; the source-review notes record the publisher authors as Jean-François Yale, Breay Paty and Peter A. Senior. Confirm the citation before editing the shared bibliography.
2. **ADA guideline author discrepancies:** the source-review notes identify [20] and [23]–[28] as ADA Professional Practice Committee publications, while the supplied bibliography uses “M. Bajaj et al.”. Reconcile against the official citation records.
3. **Publisher terms:** `EVIDENCE_REVIEW_NOTES.md` flags usage restrictions on ADA Standards content, including text/data-mining and machine-learning use. Confirm project/institutional permissions with the supervisor/library before relying on affected facts as automated AI inputs. Until resolved, keep affected relationships as candidates.
4. **Reference [14]:** it is marked `used` in the bibliography but is not mapped to any of these 42 rows. This is a reconciliation item, not a reason to attach it automatically.
5. **Full-source review:** titles/abstract records are not a substitute for checking each full source section and confirming that the direction, predicate and evidence note match what it supports.

## 4. Guardrail-specific conclusions

- The strongest initial candidate relationships for numerical-signal mapping are #26 (Blood Glucose → Hypoglycemia) and #27 (Blood Glucose → Hyperglycemia), but neither is approved today.
- The existing #33 eGFR → CKD edge supports assessment only. It does not establish that a single low eGFR value diagnoses CKD or justify an insulin-dosing warning.
- Existing #38 Insulin → Blood Glucose is a physiological regulation relationship. It does not establish a patient-specific treatment effect or an insulin-in-CKD caution.
- Existing #41/#42 lifestyle edges are contextual. They do not prove a meal/activity simulation's causal effect or patient-specific safety.
- The proposed `REQUIRES_CAUTION_WITH` predicate is not currently in `ALLOWED_PREDICATES` and is absent from the 42-edge catalogue. Do not add it without source review, team agreement and schema change review.

## 5. Live Aura verification still required

The checked-in evidence matrix is not proof of the current Aura contents. The historical `AUDIT_RECONCILIATION.md` is dated 2026-10-23 and states that it was read-only; it reports 45 existing concepts and 42 existing relationship triples at that time, with 31 exact triples shared with the proposed catalogue.

Use the read-only script `cypher/audit/10_guardrail_evidence_status_inventory.cypher` against the intended Aura database before implementation is enabled. Compare:
- live concept and relationship counts;
- evidence-status distribution;
- reviewed-edge inventory;
- reviewed relationships with missing evidence notes or source IDs;
- Type 1, patient, reading or event nodes that should not be part of the shared clinical ontology.

No Aura mutation, edge approval, data deletion or migration was performed as part of this audit.
