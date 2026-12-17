# WP1 — `/whatif-guardrails` API contract (draft v1)

**Status:** Draft for team/supervisor review; not yet a clinically validated service  
**Branch:** `KnowledgeGraph`  
**Architecture decision:** What-If remains the numerical forecasting component. Neo4j Aura remains a read-only store of reusable clinical concepts and reviewed relationships. This endpoint is the controlled bridge.

## 1. Purpose and boundaries

The endpoint evaluates a **saved** What-If prediction against:
- the authoritative patient summary from Supabase;
- the saved model output and model/checkpoint provenance;
- the shared Neo4j Aura clinical graph;
- the project bibliography and relationship evidence metadata.

It returns research-workbench guardrail signals and model limitations. It does not:
- write a prediction, patient identifier, reading or event to Aura;
- mutate or approve a KG relationship;
- diagnose a condition or assert that a predicted event occurred;
- prescribe medication, insulin dose, diet or exercise;
- determine that a scenario is “safe” because no rule fired;
- create or publish a patient recommendation.

## 2. Why the caller sends a saved prediction ID

The current simulator defaults to browser inference. When the user saves a run, `ConditionalSimulatorPanel.save()` inserts a snapshot in `patient_prediction_results`; its `output` contains the forecast, model digest, plans and optional SHAP explanation. The current component stores `scenario: null` in the separate database column, but it stores the structured plan inside `output.plans` and the human-readable event summary in `event_summary`.

Therefore v1 accepts only a saved prediction identifier and retrieves the snapshot server-side. It does **not** trust a browser-supplied glucose value, forecast curve, SHAP vector or patient ID.

**Current Doctor UI integration (KnowledgeGraph branch):** the Doctor-side Patient Evidence & KG panel exposes guardrail evaluation from a selected saved prediction node in the recent prediction-history graph. The action is enabled only when the stored row has an explicit `engine = "gru"`, a valid UUID identifier and `output.scenario_enabled = true`. The request sends only `contract_version` and `prediction_id`; the backend continues to enforce Doctor authentication, doctor-patient assignment and the saved row's patient binding. Missing engine metadata is preserved as missing rather than defaulted to GRU. Results show review-required signals, evidence gaps, model notices and limitations. The UI does not create a snapshot or evaluate an unsaved simulator draft.

## 3. Endpoint and authentication

```http
POST /api/doctor/patients/<patient_id>/whatif-guardrails
Authorization: Bearer <Supabase access token>
Content-Type: application/json
```

- Doctor role only.
- Require `_verify_doctor_patient_assignment(patient_id)` before reading the prediction.
- The patient ID is taken from the URL and verified against the doctor's assignments. Do not accept a separate patient ID in the request body.
- Read the saved snapshot by both `id` and `patient_id`; return not-found when the pair does not match.
- Use server-only Supabase and Aura credentials; never return or log those credentials.
- The Aura query must be read-only.

## 4. Request schema

Only these fields are accepted:

```json
{
  "contract_version": "1.0",
  "prediction_id": "b3c3e2c0-9b59-4d7e-a1e3-4f72a2a71d4a"
}
```

| Field | Type | Required | Rule |
|---|---|---:|---|
| `contract_version` | string | Yes | Must equal `1.0`. |
| `prediction_id` | UUID string | Yes | Must identify exactly one saved `patient_prediction_results` row for the URL patient. |

Reject unknown body fields in v1. In particular, the caller must not submit replacement forecast values or arbitrary KG evidence.

## 5. Server-side validation

Before rule evaluation:
1. Confirm the doctor is authenticated and assigned to the URL patient.
2. Validate the prediction UUID.
3. Load exactly one saved snapshot for `id + patient_id`.
4. Verify the row's `patient_id`, `output.patient_id`, `model_sha256` and `output.model_sha256` are consistent.
5. Require a supported `gru` prediction and a genuinely changed What-If scenario (`scenario_enabled = true`).
6. Validate baseline/scenario point arrays, exact timestamp alignment, timezone-aware and strictly increasing timestamps, finite numeric glucose values and positive units. Derive forecast horizons from the saved timestamps; if an explicit `horizons_minutes` array exists, require it to match those timestamps exactly.
7. Validate optional SHAP provenance and shape before using it for a model-diagnostic notice. The absolute additivity error must be no greater than 0.5 mg/dL; large positive and negative errors are both invalid.
8. Load the authoritative patient summary and read-only Aura graph.
9. Use only relationships with `evidenceStatus = reviewed`, `evidenceType = literature`, the exact `scope = Type 2 Diabetes`, `schemaVersion = t2dm-medical-kg-v1`, a non-empty evidence note and source IDs that all resolve against the checked-in bibliography. Missing metadata is never filled with an optimistic default. Everything else is excluded from clinical reasoning.

If patient data, the prediction, bibliography or Aura is unavailable, fail closed. Do not fall back to a candidate edge or infer a missing value.

## 6. Clinical signal mapping

The numerical forecast is **not inserted into Aura**. A deterministic mapping layer interprets it in the request context:

| Saved prediction / patient signal | Canonical KG concept | Use |
|---|---|---|
| Scenario glucose sample <70 mg/dL | Hypoglycemia | Candidate low-glucose signal; not an observed event or diagnosis. |
| Scenario glucose sample >180 mg/dL | Hyperglycemia | Candidate above-range signal; not an observed event or diagnosis. |
| Planned meal/carbohydrate event | Dietary Intake | Event-to-concept context only. |
| Planned bolus event | Insulin | Event-to-concept context only. |
| Planned activity/MET event | Physical Activity | Event-to-concept context only. |
| Patient eGFR value | eGFR | Recorded signal; a single value is not a CKD diagnosis. |
| Recorded CKD condition | Chronic Kidney Disease | Use only when present in the authoritative patient record. |

Thresholds are configuration/rule data outside the KG. They must record units, source and version. The typical adult CGM target range of 70–180 mg/dL and low-glucose threshold are grounded in the International Consensus on Time in Range (2019) and ADA Standards of Care in Diabetes—2026, section 6. Individual goals may differ. The graph itself must not encode these thresholds as an unreviewed general-purpose clinical rule.

## 7. Rule families and v1 output behaviour

| Rule ID | Inputs | v1 behaviour |
|---|---|---|
| `PREDICTED_LOW_GLUCOSE` | Scenario trajectory contains a sampled value <70 mg/dL. | Return a review-required signal only when the matching reviewed Blood Glucose → Hypoglycemia evidence path is available. Otherwise record an evidence gap and do not emit a clinically grounded alert. |
| `PREDICTED_ABOVE_RANGE_GLUCOSE` | Scenario trajectory contains a sampled value >180 mg/dL. | Same evidence gate, using the reviewed Blood Glucose → Hyperglycemia path. |
| `RENAL_CONTEXT_WITH_PLANNED_BOLUS` | Recorded CKD/diabetic nephropathy or low eGFR context plus a planned bolus. | v1 records a review gap only. eGFR → CKD assessment and Insulin → Blood Glucose regulation do not by themselves establish a CKD-specific insulin safety/dosing rule. Do not emit dosing advice. |
| `OBSERVATIONAL_SIGN_REVIEW` | Provenance-valid Exact Grouped SHAP has an unexpected sign for a planned carbohydrate or bolus feature. | Return a model-diagnostic notice; do not interpret SHAP as a causal treatment effect. |
| `COMBINED_INSULIN_ACTIVITY_COVERAGE` | The saved scenario includes both bolus and activity. | Return a model-coverage notice because the joint intervention effect is not established by the current training evidence. |

### Evidence rule

A relationship can be used only when:
- `evidenceStatus` is exactly `reviewed`;
- `evidenceType` is exactly `literature`;
- `scope` is exactly `Type 2 Diabetes` (not a mixed-population or substring match);
- `schemaVersion` is exactly `t2dm-medical-kg-v1`;
- `evidenceNote` is present;
- `sourceRefs` is non-empty and every ID resolves in `references.json` with `v1_usage = used`;
- the predicate and direction exactly match the rule.

Do not treat `candidate_for_review`, missing status, rejected, draft or unknown states as reviewed. Record exclusions in the response summary, but never use them to trigger clinical alerts.

## 8. Response schema (illustrative)

```json
{
  "contract_version": "1.0",
  "status": "insufficient_reviewed_evidence",
  "prediction_id": "b3c3e2c0-9b59-4d7e-a1e3-4f72a2a71d4a",
  "evaluated_at": "2026-12-11T08:00:00Z",
  "model": {
    "engine": "gru",
    "model_family": "conditional-v3",
    "model_sha256": "<64-character checkpoint digest>",
    "delivery": "browser"
  },
  "evidence_summary": {
    "total_edges_read": 42,
    "reviewed_edges": 0,
    "candidate_edges_excluded": 42,
    "other_unreviewed_edges_excluded": 0
  },
  "alerts": [],
  "evidence_gaps": [
    {
      "rule_id": "PREDICTED_LOW_GLUCOSE",
      "reason": "No reviewed Blood Glucose → Hypoglycemia relationship with resolvable source references is available."
    }
  ],
  "notices": [
    {
      "rule_id": "OBSERVATIONAL_MODEL_LIMITATION",
      "type": "model_limitation",
      "message": "A model prediction is an observational estimate, not a validated causal intervention effect."
    }
  ],
  "limitations": [
    "A predicted value is not an observed clinical event or diagnosis.",
    "No treatment or insulin dose is recommended.",
    "Absence of an alert does not establish clinical safety."
  ]
}
```

### Status meanings

- `evaluated`: at least one evidence-gated rule produced an alert.
- `insufficient_reviewed_evidence`: a relevant numerical signal exists, but no matching reviewed evidence path is available.
- `no_applicable_signal`: no v1 signal rule was triggered.
- `unavailable`: authoritative patient data, the saved snapshot, bibliography or Aura could not be verified.

## 9. HTTP outcomes

| HTTP | Meaning |
|---:|---|
| 200 | Evaluation completed, including `insufficient_reviewed_evidence` and `no_applicable_signal` statuses. |
| 400 | Invalid body, version, UUID or inconsistent saved forecast. |
| 401 | Missing/invalid authentication. |
| 403 | Caller is not a Doctor or is not assigned to the patient. |
| 404 | No matching saved prediction for the URL patient. |
| 503 | Supabase, bibliography or Aura unavailable; fail closed. |

## 10. Non-goals and follow-up

- v1 does not persist guardrail results or mutate Aura.
- The current Doctor UI evaluates an existing saved prediction-history node; it does not save a snapshot or submit an unsaved What-If draft. Automatic snapshot creation remains a separate follow-up.
- v1 does not automatically generate or publish recommendations.
- A separate recommendation workflow can consume the saved forecast, guardrail output, patient context and evidence citations, then require Doctor review.
- Before any edge is promoted, complete its clinical source review and the source-use/permission check recorded in `EVIDENCE_REVIEW_NOTES.md`.
