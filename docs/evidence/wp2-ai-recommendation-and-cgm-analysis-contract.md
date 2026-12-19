# WP2 — Doctor AI recommendation and CGM analysis contract

**Status:** Source implementation and mocked/isolated regression tests passed; live provider/runtime and clinical governance approval remain outstanding.  
**Branch:** `KnowledgeGraph`  
**Tracker:** [SCRUM-75 — Implement Doctor Knowledge Graph Enhancements](https://health-management-platform.atlassian.net/browse/SCRUM-75)

## 1. Purpose and scope

This contract describes the Doctor-side Graph Analysis endpoint, its server-derived CGM summary, the optional OpenAI structured-draft path, and the Doctor review/publish boundary.

It supplements the saved What-If guardrail contract. Graph Analysis is a separate workflow: it summarises the assigned patient's authoritative record and reviewed KG context. It does not evaluate an unsaved What-If scenario and it does not publish a patient recommendation by itself.

## 2. Doctor analysis API

```http
POST /api/doctor/patients/<patient_id>/knowledge-graph/analysis
Authorization: Bearer <Supabase access token>
Content-Type: application/json

{
  "contract_version": "1.0"
}
```

The URL patient ID is not caller-selected evidence. The backend:

1. Authenticates a Doctor.
2. Verifies the Doctor is assigned to the URL patient using the caller's authenticated session/token.
3. Requires exactly `contract_version: "1.0"`; rejects missing/unsupported versions, client-supplied `signals` and other unsupported body fields before any CGM, patient graph or Aura read.
4. Reads the selected patient's CGM rows using the backend-only Supabase credential.
5. Reads the selected patient's authoritative graph context and the reusable clinical KG.
6. Resolves bibliography references and includes only provenance-complete reviewed relationships in the analysis context.

The route rejects browser-supplied glycemic signals even if the caller is authenticated. A Doctor may not change HbA1c, TIR, TBR, TAR, mean glucose or variability in the request body to influence a draft.

If assignment verification fails, no CGM, patient graph or Aura analysis read is started. If the server cannot retrieve or verify the patient's CGM rows, the route returns a sanitised 503 and no analysis/draft is returned.

## 3. Server-side CGM summary

Implementation: `web/backend/services/patient_cgm_summary_service.py`.

The service reads only these fields from the assigned patient's `patient_detail` rows:

- `id`
- `Patient Number`
- `Date`
- `CGM (mg / dl)`

It filters on an exact patient ID, orders by date and row ID descending, and paginates the PostgREST response. Each returned row is checked against the requested Patient Number. A server-side configuration, HTTP or identity error raises `SupabaseStorageError`; browser fallback data is never used.

### 14-day coverage gate

The summary uses the most recent valid dated observation as the end of the assessment window and evaluates a full 14-day span. It:

- Parses timestamps into UTC and keeps only finite, positive glucose values.
- Deduplicates identical timestamps deterministically.
- Divides the 14-day period into 1,344 15-minute intervals.
- Counts an interval as occupied when it contains at least one valid reading. Multiple readings in one interval do not increase coverage beyond one interval.
- Requires both a complete 14-day span and at least 70% occupied-interval coverage.
- Does not interpolate missing glucose values.

This is an **interval-coverage estimate from the stored observations**, not a vendor/device wear-time telemetry field. It should not be presented as a device's exact sensor-active percentage. The binning prevents dense high-frequency bursts from inflating coverage when much of the 14-day period has no readings.

The 14-day/70% gate follows the assessment duration and active-data recommendation described in the [ADA Standards of Care in Diabetes—2026, Section 6](https://diabetesjournals.org/care/article/49/Supplement_1/S132/163927/6-Glycemic-Goals-Hypoglycemia-and-Hyperglycemic/). The 2026 Standards describe a 10–14-day CGM assessment with at least 70% wear/active data. This implementation chooses a full 14-day window as its conservative software rule.

Only when both requirements are met are these aggregate signals calculated:

| Metric | Calculation |
|---|---|
| Time in range | Percentage of valid observations from 70 through 180 mg/dL inclusive |
| Time below range | Percentage below 70 mg/dL |
| Time above range | Percentage above 180 mg/dL |
| Mean glucose | Arithmetic mean of valid observations |
| Glucose CV | Population standard deviation divided by mean, multiplied by 100 |

These metrics are descriptive summaries for clinician review. They do not establish an individualised treatment target or medication/action plan. If the window is incomplete or coverage is below 70%, all CGM-derived signals are withheld. A stale window (latest observation more than 14 days before the server's current time) is explicitly marked historical and must not be described as a current reading/status.

## 4. Data minimisation for the optional AI request

The full CGM summary is returned to the authenticated Doctor UI as `recordedCgmWindow`, including coverage and window metadata for interpretation.

The optional OpenAI request receives only the derived context:

- CGM status, window length, coverage and minimum threshold;
- coarse age/freshness of the latest record;
- aggregate TIR/TBR/TAR, mean glucose and CV, only if coverage is adequate;
- limitations describing missing/insufficient/stale data.

The model payload excludes the patient ID, demographics, raw CGM readings, exact sample timestamps, exact window start/end timestamps and observation/active-interval counts. It also excludes browser-supplied clinical measurements and unreviewed KG relationships. The backend keeps the detailed window metadata for the Doctor response; it does not need to send those exact values to the external model.

OpenAI processing is optional and must only be enabled if the team/project's privacy and governance requirements permit the relevant health-context fields to be processed by the configured external provider.

## 5. AI recommendation draft contract

When `KG_AI_PROVIDER=openai`, the backend uses a strict JSON Schema response format. The model is instructed to produce:

- a concise analysis summary;
- observations and clinician follow-up questions;
- a recommendation draft object, or `null`.

The draft is limited to the categories `Monitoring`, `Nutrition`, `Activity` or `Lifestyle` and priorities `Routine` or `For review`. The model is explicitly told not to diagnose, prescribe, recommend medication/insulin/dosage or assert that a measurement/forecast proves an outcome. The request uses `store=false`.

The backend independently validates the model output. A draft is rejected unless:

1. At least one relationship passes the full clinical evidence/provenance gate.
2. The bibliography source IDs are resolved and marked `v1_usage=used`.
3. Every returned `sourceRefs` value is unique and belongs to the reviewed-relationship source allowlist. Concept-only citations and invented IDs are rejected.
4. Title, message and rationale meet the length constraints.
5. Category and priority are allowlisted.
6. The text does not contain prohibited medication, insulin, dosage, prescription, drug-therapy or treatment instructions.

A rejected or absent draft is not exposed as an action in the Doctor UI. The API reports whether the draft was generated, unavailable or rejected as unverified output.

When `KG_AI_PROVIDER=rules` (the checked-in default), the existing deterministic rules-based draft remains in use. The optional AI path does not replace or bypass that fallback mode.

## 6. Doctor review and patient sharing

The Doctor UI labels an OpenAI-produced draft **“AI-generated draft — Doctor review required”** and instructs the Doctor to verify its clinical meaning and references. The draft enters an editable recommendation form. The model cannot approve, publish or send anything.

Only the existing Doctor recommendation manager can persist and publish/approve/reject a recommendation. Patient-facing views continue to load approved/published recommendations only. Creating an AI draft does not change the database and does not make the draft visible to a Patient.

## 7. Tests and verification

Relevant regression coverage:

- `web/backend/tests/test_patient_cgm_summary_service.py`: 14-day coverage, 70% threshold, occupied-interval counting, dense repeated samples, duplicates, stale/no-data windows, pagination, exact patient identity and Supabase outages.
- `web/backend/tests/test_knowledge_graph_patient_selection.py`: server CGM values override legacy client/profile TIR, insufficient coverage withholds CGM metrics, Doctor assignment before data access, rejection of caller signals, CGM outage fail-closed, AI source-only citations, fabricated-source rejection, no-reviewed-edge suppression, prohibited text rejection and model-context minimisation.
- `web/frontend/tests/patientRightSidebar.test.mjs`: Doctor analysis request contains only `contract_version`; AI draft is visibly labelled for Doctor review.
- `web/frontend/src/components/PatientKnowledgeGraphPanel.tsx`: displays server-verified coverage/freshness, not browser-computed analysis signals.

[CI #291](https://github.com/AA-4499/FYP-A-Sep-2026/actions/runs/50501451054) passed with 243 backend tests and 310 frontend tests; TypeScript and build passed. [Vercel Preview #197](https://github.com/AA-4499/FYP-A-Sep-2026/actions/runs/50501451123) passed. The subsequent occupied-interval coverage refinement is verified by [CI #296](https://github.com/AA-4499/FYP-A-Sep-2026/actions/runs/50501861919) and [CI #297](https://github.com/AA-4499/FYP-A-Sep-2026/actions/runs/50501877255), each with 244 backend tests and 310 frontend tests, TypeScript and build passed. Previews #202 and #203 passed. The strict versioned request contract and regression rejecting missing/unsupported `contract_version` before data access passed [CI #302](https://github.com/AA-4499/FYP-A-Sep-2026/actions/runs/50502359215): **245 backend tests**, **310 frontend tests**, TypeScript and build passed; [Vercel Preview #208](https://github.com/AA-4499/FYP-A-Sep-2026/actions/runs/50502359192) passed.

These runs use mocked Supabase/Neo4j/OpenAI boundaries and isolated test data. They do not verify a live OpenAI call, live Supabase migration or patient record, live Aura graph or shared Render deployment.

## 8. Configuration and release boundary

- `web/backend/.env.example` defaults `KG_AI_PROVIDER=rules`.
- `render.yaml` declares `KG_AI_PROVIDER=rules`, `OPENAI_API_KEY` as a non-synced secret slot and a model name. This declaration does not prove the shared Render service has the optional secret configured.
- Never commit an OpenAI key, put it in a browser/Vite environment variable or enable external model processing without the team's privacy/governance approval.
- Read-only Render inspection on 19 December 2026 found `diabetes-digital-twin-kg-api` (`srv-dbgtspifngtc73b7jadg`) configured for `main`; its current live deployment is commit `6250a2761759be70a019bbfe6712dcd32099c390`. The companion `diabetes-digital-twin-api` service (`srv-dbecccnb9u1s7397pk70`) is configured for `TrainingModel` and is suspended. Neither service is running the current `KnowledgeGraph` branch implementation.
- Audit note: a GitHub connector `create_file` call unexpectedly ignored its branch argument and briefly advanced `main` to detached commit `055a87725c1723856750264c576794111e8ec9f5`. The new files were rebuilt on `KnowledgeGraph`; `main` was restored to its previously verified SHA `6250a2761759be70a019bbfe6712dcd32099c390` with an expected-head check. Render's existing auto-deploy briefly built the detached commit, which is now deactivated; the current live deployment is back on the restored `main` SHA. The temporary commit contained only the initial CGM summary service/test, not the subsequently integrated endpoint.
- No Render settings, secrets or infrastructure configuration were changed manually. The current Graph Analysis and AI draft code is not confirmed deployed to the hosted KG API.
- No live Supabase SQL was applied. The recommendation RLS work remains source/PGlite verified.
- No Aura records or relationship statuses were changed.

## 9. Remaining acceptance work

1. Obtain team/supervisor approval for the optional external AI provider and its minimised health-context payload.
2. Confirm the shared Supabase assignment/RLS rules and approved `patient_detail` read access using an authorised staging/UAT account.
3. Confirm the intended Render API branch/commit and endpoint with the service owner, then perform authenticated Doctor UAT on assigned and unassigned patient cases.
4. Validate coverage handling against the team's actual CGM sampling cadence/data dictionary; the 15-minute occupied-interval measure is a software estimate, not device wear telemetry.
5. Have a clinician/supervisor review any sample AI draft and confirm the Doctor edit/approval/share workflow before considering patient-facing release.
