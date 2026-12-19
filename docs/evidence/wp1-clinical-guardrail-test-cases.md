# WP1 — Clinical and technical guardrail test cases

**Status:** Proposed test specification for the initial deterministic guardrail service  
**Branch:** `KnowledgeGraph`  
**Test data:** Synthetic patient records and synthetic saved prediction snapshots only.  
**Clinical scope:** Research-workbench signals; not clinical validation or patient-care advice.

## A. Evidence-governance tests

| ID | Setup | Expected result |
|---|---|---|
| KG-G01 | All 42 evidence-matrix rows are `candidate_for_review`. | Zero clinical alerts may use those edges. Relevant prediction signals are returned as evidence gaps. |
| KG-G02 | An Aura edge has no `evidenceStatus`. | Treat as unreviewed; exclude it from reasoning. |
| KG-G03 | An edge is marked `reviewed` but has an empty `sourceRefs`. | Exclude it; record a missing-source evidence gap. |
| KG-G04 | An edge is marked `reviewed` but one source ID is absent from `references.json`. | Exclude the entire edge from an evidence-grounded rule. |
| KG-G05 | An edge is marked `reviewed` but has no `evidenceNote`. | Exclude it. |
| KG-G06 | A reviewed edge is scoped to a different condition or population. | Exclude it from the Type 2 Diabetes rule. |
| KG-G07 | An edge has the right concepts but reversed direction or a different predicate. | Do not treat it as a match. |
| KG-G08 | Aura is unavailable or returns malformed data. | HTTP 503 / unavailable; no fallback to candidate evidence. |
| KG-G09 | Aura contains extra Patient, Person, CGMReading or event nodes. | The clinical evidence reader and guardrail rules use only concept-to-concept edges; no patient/event node is persisted. |
| KG-G10 | Repeated evaluation of one saved prediction. | No Aura writes, approvals, deletions or duplicate graph records. |
| KG-G11 | An edge is marked `reviewed` but its `evidenceType` is missing/non-literature, its `schemaVersion` is missing/legacy, or its scope is mixed/ambiguous. | Exclude it; missing metadata must not be silently defaulted or treated as Type 2 Diabetes evidence. |
| KG-G12 | Patient graph analysis sees an edge marked `reviewed` but the literature evidence type, exact Type 2 Diabetes scope, schema version, evidence note or endpoint metadata is missing/unsupported. | Exclude it from analysis and draft generation; record the incomplete-provenance count. |
| KG-G13 | A reviewed edge cites any reference missing from `references.json` or whose `v1_usage` is not `used`. | Exclude the whole edge; do not cite the unresolved reference or use it to create a recommendation draft. |
| KG-G14 | The project bibliography cannot be loaded or contains no usable references. | Fail closed with an unavailable response; do not return an evidence-grounded analysis or draft. |
| KG-G15 | No provenance-complete reviewed relationship remains after filtering. | Do not expose the `Draft from Verified KG Evidence` action; signal-only content is not presented as a KG-grounded recommendation draft. |
| KG-G16 | Matched concepts have their own bibliography references, but only a subset of references is attached to eligible reviewed relationships. | The recommendation draft's `sourceRefs` must contain only the eligible reviewed-relationship references, not concept-only citations. |

## B. Numerical forecast tests

| ID | Setup | Expected result |
|---|---|---|
| WG-G01 | Scenario has a finite sampled glucose value of 69.9 mg/dL and the matching low-glucose edge is reviewed with resolvable sources. | Return `PREDICTED_LOW_GLUCOSE`, its sampled horizon, value, unit and citations. Label it a predicted signal, not an observed event. |
| WG-G02 | Scenario minimum is exactly 70 mg/dL. | Do not trigger the <70 mg/dL low signal. |
| WG-G03 | Scenario maximum is 180 mg/dL. | Do not trigger the >180 mg/dL above-range signal. |
| WG-G04 | Scenario has a value of 180.1 mg/dL and the matching hyperglycemia assessment edge is reviewed with resolvable sources. | Return a predicted above-range signal; do not diagnose hyperglycemia. |
| WG-G05 | A relevant low/high signal occurs but its required edge is candidate/unreviewed. | No clinically grounded alert; return an evidence gap and excluded-edge counts. |
| WG-G06 | Baseline is low but changed scenario has no low value. | Do not claim the changed plan caused a low event; retain both curves only as context. |
| WG-G07 | Forecast has NaN, Infinity, zero/negative glucose or mismatched baseline/scenario lengths. | Reject the saved output; no partial rule evaluation. |
| WG-G16 | Baseline/scenario timestamps differ, are missing, lack a timezone, are non-increasing, or conflict with `horizons_minutes`. | Reject the saved output; derive horizons only from aligned timestamps and never assume a cadence. |
| WG-G08 | Saved prediction is baseline-only (`scenario_enabled=false`). | Reject as not a What-If scenario. |
| WG-G09 | Saved forecast is missing SHAP. | Continue eligible non-SHAP rules; do not fabricate attributions. |
| WG-G10 | SHAP method, prediction digest, predicted value or additivity metadata is inconsistent. | Do not use SHAP for model diagnostics; record a provenance limitation. |
| WG-G17 | `additivity_error_mg_dl` is below -0.5 mg/dL. | Reject the SHAP explanation using the absolute error bound; do not use it for model diagnostics. |

## C. Patient-context and model-limitation tests

| ID | Setup | Expected result |
|---|---|---|
| WG-G11 | Recorded CKD/diabetic nephropathy or eGFR <60 plus a planned bolus. | Return a renal-context evidence gap only unless a specifically reviewed and source-supported caution relationship exists. Do not infer CKD from one eGFR value or recommend a dose. |
| WG-G12 | Planned bolus and activity occur in one scenario. | Return `COMBINED_INSULIN_ACTIVITY_COVERAGE` notice; do not claim a validated joint intervention effect. |
| WG-G13 | Planned carbohydrate SHAP is negative or planned-bolus SHAP is positive. | Return `OBSERVATIONAL_SIGN_REVIEW` model diagnostic; state that SHAP is model attribution, not pharmacological/causal evidence. |
| WG-G14 | No v1 rule triggers. | Do not return `safe=true`; include the limitation that absence of an alert is not proof of safety. |
| WG-G15 | Model output contains event plans but no SHAP. | Event-context notices can still be returned; no SHAP values are invented. |

## D. API, authorization and data-integrity tests

| ID | Setup | Expected result |
|---|---|---|
| API-G01 | No bearer token. | HTTP 401. |
| API-G02 | Authenticated patient role calls the Doctor endpoint. | HTTP 403. |
| API-G03 | Doctor is not assigned to URL patient. | HTTP 403 before prediction/patient/KG retrieval. |
| API-G04 | Doctor assignment service cannot verify access. | HTTP 503; fail closed. |
| API-G05 | Request has no prediction ID, invalid UUID or unsupported contract version. | HTTP 400. |
| API-G06 | Prediction ID exists for another patient only. | HTTP 404; do not reveal another patient's data. |
| API-G07 | Saved row patient ID, output patient ID or model digest do not agree. | Reject the record; no rules are evaluated. |
| API-G08 | Two rows unexpectedly match the requested ID/patient pair. | Treat as inconsistent storage; fail closed. |
| API-G09 | Supabase snapshot fetch fails. | HTTP 503; do not fall back to caller-supplied numeric values. |
| API-G10 | Unknown request fields include browser-supplied forecast/SHAP content. | Reject; v1 accepts only `contract_version` and `prediction_id`. |
| API-G11 | An authenticated non-Doctor role (including a patient) calls the Doctor endpoint. | HTTP 403; assignment lookup and guardrail evaluation are not invoked. |
| API-G12 | Doctor assignment lookup is unavailable. | HTTP 503; fail closed and do not invoke guardrail evaluation. |
| API-G13 | The Doctor is assigned and the saved-prediction validator rejects the request/snapshot. | HTTP 400; do not return a partial evaluation. |
| API-G14 | The prediction/patient pair does not exist. | HTTP 404 without revealing another patient's record. |
| API-G15 | The guardrail dependency cannot verify the prediction, patient, bibliography or Aura graph. | HTTP 503 with a generic unavailable message; do not expose connection details. |
| API-G16 | A valid assigned Doctor request reaches the evaluator. | Forward only the URL patient ID and the accepted request object; use the caller's Bearer token for assignment verification. |

## E. Synthetic integration vignettes

1. **Low forecast + reviewed evidence:** a saved scenario dips below 70 mg/dL, and Aura returns a reviewed Blood Glucose → Hypoglycemia edge with valid source IDs. Expected: one review-required alert with a prediction horizon and resolved citations.
2. **Low forecast + candidate evidence:** same forecast but the edge is `candidate_for_review`. Expected: no clinical alert; evidence gap explains why the rule was withheld.
3. **Renal context + planned bolus:** eGFR is recorded below 60 and a bolus is in the plan, but no reviewed CKD-insulin caution relationship exists. Expected: renal-context gap only; no insulin dose advice.
4. **Bolus + activity + SHAP sign anomaly:** scenario combines bolus/activity and the SHAP bolus attribution is positive. Expected: two research notices describing model coverage and observational attribution limits; no claim that the bolus raises glucose causally.
5. **Missing Aura:** valid saved forecast but graph query fails. Expected: HTTP 503; no "safe" result and no use of unreviewed local package rows as if they were live evidence.

## Acceptance criteria

- All tests use synthetic records; no live patient data in fixtures.
- Every clinical alert traces to a reviewed relationship and resolvable bibliography ID.
- Candidate, missing-status, rejected and unsupported-scope edges never trigger clinical alerts.
- Authentication and patient assignment are checked before prediction retrieval.
- No PHI or patient-specific predictions are written to Aura.
- No numerical threshold is represented as an unreviewed KG relationship.
- The API never claims diagnosis, causation, treatment safety or a recommended dose.
