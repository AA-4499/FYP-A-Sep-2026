# Knowledge Graph staging and user-acceptance checklist

**Status: prepared, not executed.**  
**Working branch at preparation:** `KnowledgeGraph` (`3e6261c`).  
**Jira:** [SCRUM-75](https://health-management-platform.atlassian.net/browse/SCRUM-75).  
**Implementation handover:** [Knowledge Graph handover](README.md).

This is a manual procedure for a future owner-approved staging run. Passing CI and a Vercel Preview validates the checked-in code/build; it does **not** verify live Supabase RLS, Aura graph parity, authenticated Render runtime, database migrations or production configuration.

## 1. Safety and approval gates

- Run only in a dedicated staging environment explicitly approved by the environment owner.
- Use synthetic accounts and synthetic Patient records only. Do not use PHI, production exports, production tokens or identifiable screenshots.
- Identify the staging frontend, API, Supabase project and Aura database. Confirm frontend requests reach staging, not a shared production-like API.
- A Vercel Preview is not itself a staging backend. Do not point it at a shared API without explicit owner approval.
- Confirm deployed frontend/API commit SHAs. Do not deploy `KnowledgeGraph`, change Render service branches/configuration/secrets, or change auto-deploy settings as part of UAT.
- The environment owner must verify staging migration status and approve any required staging-only migration. Testers must not independently execute SQL, apply Supabase migrations or alter RLS policies.
- Use a backed-up, disposable staging graph. Do not promote `candidate_for_review` edges, merge/delete concepts, write Aura relationships or change graph permissions during UAT.
- Keep external AI disabled unless the privacy/data-processing owner explicitly approves its use with synthetic data. Rules mode is sufficient for baseline UAT.
- Stop immediately if a test exposes another Patient's information, accepts browser-supplied clinical values as authoritative, treats candidate/unverified graph data as evidence, bypasses role/assignment checks or performs an unexplained clinical write.

## 2. Synthetic fixtures

Prepare and record fixture labels in the approved staging test sheet. Do not store credentials or tokens in the repository.

| Fixture | Required state |
|---|---|
| Admin A | Active Admin test account |
| Doctor A | Active Doctor assigned to Patient A |
| Doctor B | Active Doctor not assigned to Patient A |
| Patient A / Patient B | Two distinct active Patients with trusted patient claims |
| Suspended Patient | Synthetic Patient that Admin A can suspend/reactivate |
| Patient A profile | Synthetic T2DM profile and synthetic clinical rows |
| CGM fixtures | Full 14-day window with >=70% occupied 15-minute intervals; another below 70%; a stale window; duplicate samples within an interval |
| Saved prediction A | Patient-bound GRU What-If snapshot with valid model digest, aligned future points, `scenario_enabled=true`, and `submission_origin` stamped by the database as `authenticated_client` or `service_role` |
| Legacy saved prediction | Pre-migration snapshot without a stored submission-origin value | Migration backfills it to `legacy_unknown`; do not infer whether it was originally an authenticated or service-role insert. |
| Invalid predictions | Unknown UUID, other-patient UUID, unsupported engine, disabled scenario, mismatched model digest |
| KG fixture | One reviewed provenance-complete T2DM relationship, plus candidate/unverified examples in a disposable graph |
| SHAP fixture | Non-legacy GRU result with supported feature keys, unknown key and legacy/non-GRU examples |

Supported display-only SHAP keys are exact-match only: `planned_carbohydrates` → Dietary Intake; `planned_bolus_insulin` → Insulin; `recent_glucose` → Blood Glucose; `historical_bolus_iob` → Insulin. Target concept nodes must already exist in the patient-scoped graph response.

## 3. Test cases

### A. Authentication, roles and assignment

| ID | Action | Expected result |
|---|---|---|
| AUTH-01 | Call a Doctor-only route without a bearer token. | `401`; no patient data. |
| AUTH-02 | Call a Doctor-only route using a Patient token. | `403`; no graph/saved-prediction read. |
| AUTH-03 | Patient A calls `GET /api/patients/{PatientA}/knowledge-graph`. | `200`; only Patient A's own synthetic graph. |
| AUTH-04 | Patient A calls `GET /api/patients/{PatientB}/knowledge-graph`. | `403`; Patient B data withheld. |
| AUTH-05 | Doctor A calls `GET /api/doctor/assigned-patients`. | `200`; only assignments visible to Doctor A. |
| AUTH-06 | Doctor A calls `GET /api/doctor/patients/{PatientA}/knowledge-graph`. | `200`; assigned Patient A graph. |
| AUTH-07 | Doctor B calls the same Patient A graph route. | `403`; graph composer/Aura not invoked. |
| AUTH-08 | Approved fault-injection: assignment verification unavailable. | Sanitised `503`; no graph/Aura access. Never disrupt a shared service to simulate this. |

### B. Patient fallback and graph scoping

| ID | Action | Expected result |
|---|---|---|
| PAT-01 | Load graph when the authoritative Patient A Supabase row exists. | Supabase record is authoritative; browser fallback cannot override it. |
| PAT-02 | In a disposable no-row fixture, POST only matching `patient.id` and string `patient.condition` to `/api/patients/{PatientA}/knowledge-graph`. | Minimal condition may be shown as explicitly unverified; status is `unverified_fallback`; no Aura query or clinical relationship is created from fallback. |
| PAT-03 | Repeat with missing or mismatched fallback ID. | Rejected; no fallback concept/edge emitted. |
| PAT-04 | Repeat PAT-02 with browser HbA1c, glucose, BMI, eGFR, TIR, comorbidity or clinical flags. | Extra values are discarded; they do not become authoritative measurements/evidence. |
| PAT-05 | Approved fault-injection: authoritative Supabase lookup unavailable. | Sanitised `503`; browser fallback is not used. |
| PAT-06 | Inspect returned Patient graph. | Only matched concepts and relationships touching those concepts appear; unrelated global relationships are not transferred. |

### C. Doctor What-If and combined KG analysis

Routes:
- `GET /api/doctor/patients/{patient_id}/knowledge-graph`
- `POST /api/doctor/patients/{patient_id}/knowledge-graph/analysis`
- `POST /api/doctor/patients/{patient_id}/whatif-guardrails`

| ID | Action | Expected result |
|---|---|---|
| WHATIF-01 | Doctor A selects Saved prediction A and runs standalone What-If guardrails. | Backend reloads the patient-bound saved record and returns review signals, evidence gaps and limitations; no diagnosis, prescription or Aura write. |
| WHATIF-02 | Run analysis with `{"contract_version":"1.0"}`. | Analysis uses server-derived patient/CGM context; no browser measurements accepted. |
| WHATIF-03 | Select Saved prediction A and run **Analyse What-If + KG**. | Browser submits only `contract_version` and saved prediction UUID; backend validates the stored snapshot and returns compact `whatIfScenario`. |
| WHATIF-04 | Inspect the combined summary/draft. | Baseline/scenario values are labelled model output—not observation, causal effect, treatment instruction or KG evidence. The numerical delta has no KG source citation. |
| WHATIF-05 | Submit browser `signals`, forecast arrays, SHAP values, event amounts or replacement measurements. | `400`; rejected before CGM, saved-prediction, patient-graph or analysis reads. |
| WHATIF-06 | Submit missing/unsupported contract, malformed UUID, unsupported engine, mismatched digest or disabled scenario. | Validation failure (normally `400`); no combined draft. |
| WHATIF-07 | Submit UUID for another patient or unknown prediction. | `404`; no graph analysis/draft. |
| WHATIF-08 | Approved fault-injection: saved-prediction store unavailable. | Sanitised `503`; no CGM/Aura graph query follows. |
| WHATIF-09 | Test optional OpenAI only after privacy approval. | Prompt contains minimised summary only; prediction UUID, timestamp, digest, raw trajectories, raw SHAP and event amounts are absent. Otherwise keep rules mode enabled. |
| WHATIF-10 | Use a synthetic saved prediction whose database row and nested output both contain Patient A's ID. | It may appear in Patient A's prediction history. |
| WHATIF-11 | Repeat with missing, blank or mismatched `patient_id` on the database row or inside the nested output JSON. | Record is excluded from the prediction-history graph; it must not appear as a Patient A prediction or SHAP node. |
| WHATIF-12 | As Patient A, insert a prediction row while supplying `submission_origin='service_role'`. Then try the same with an approved service-role synthetic test insert claiming `authenticated_client`. | The trigger stamps the actual signed JWT role (`authenticated_client` when `auth.role() = 'authenticated'`, or `service_role` when `auth.role() = 'service_role'`), not the caller's supplied value. The `authenticated_client` label does not distinguish browser calls from backend calls using a user's JWT. |
| WHATIF-13 | As the service role, update another field on a previously inserted snapshot and attempt to change `submission_origin`. | The original insertion-origin stamp is preserved. |
| WHATIF-14 | Run combined What-If + KG for one authenticated-client and one service-role snapshot. Inspect the Doctor display and, only if privacy approved, the OpenAI prompt context. | The displayed Supabase JWT role matches the database stamp. UI and AI context state that the stamp records insertion role only and does not prove the model was independently rerun by a trusted server. The prediction UUID, save time, model digest, raw forecast arrays, raw SHAP and event amounts remain excluded from the AI prompt. |
| WHATIF-15 | Run the migration against historical snapshot rows that have no original `submission_origin`, including an environment with the previous narrower two-value constraint. | Old rows become `legacy_unknown`, the narrower constraint is safely replaced, and the Doctor UI says **legacy snapshot (origin unknown)**. No historical origin is invented. |

An absent warning or unavailable guardrail result is not clinical clearance.

### D. CGM quality and provenance

| ID | Action | Expected result |
|---|---|---|
| CGM-01 | Use complete 14-day synthetic data with >=70% occupied 15-minute intervals. | Eligible aggregate metrics may be returned with coverage/window metadata. |
| CGM-02 | Use a complete 14-day window below 70%. | TIR/TBR/TAR, mean glucose and CV withheld; limitations/coverage explanation returned. |
| CGM-03 | Add repeated readings inside one 15-minute interval. | Interval counts once; duplicates do not inflate coverage. |
| CGM-04 | Use stale synthetic readings. | Window labelled historical/stale, not current. |
| CGM-05 | Inject caller-supplied signals into Doctor analysis. | Rejected; clinical/CGM summary comes only from server-side rows. |
| CGM-06 | Compare clinical rankings/citations with SHAP context edges present vs removed. | Same ranked concepts and cited sources; model-attribution edges never become evidence. |

### E. SHAP-to-ontology display

| ID | Action | Expected result |
|---|---|---|
| SHAP-01 | Open Predictions filter for non-legacy GRU prediction with target concepts present. | Only supported feature keys link to existing concept nodes. |
| SHAP-02 | Inspect a SHAP node. | Dotted-violet edge and conditional legend appear; Inspector says **Model context only—not clinical evidence**. |
| SHAP-03 | Include unknown feature or omit target concept. | No link or new ontology node. |
| SHAP-04 | Include legacy ablation or non-GRU prediction. | No SHAP-to-concept links. |
| SHAP-05 | Reload/recompose the same graph. | No duplicate model-attribution edges; link count stays stable. |
| SHAP-06 | Compare Aura graph state before/after graph read. | No ontology node or clinical relationship written by this viewer feature. |
| SHAP-09 | View the graph direction legend with both exact SHAP and legacy ablation explanations available. | Direction labels are neutral (**Explanation + Raises** / **Explanation − Lowers**); they do not imply that every explanation is SHAP. |
| SHAP-07 | Select an exact grouped SHAP saved prediction and inspect its feature list/details. | It is labelled **Ranked SHAP Feature Impact** / **SHAP impact**; only the exact allowlisted keys can have viewer-only concept links. |
| SHAP-08 | Select a legacy saved explanation created by the older ablation fallback. | It is labelled **Ranked legacy ablation sensitivity** / **Ablation delta** with **Legacy ablation** warning and an “ablation details” pop-out label; it is never described as exact grouped SHAP and receives no ontology model-attribution links. |

### F. Recommendation review, publication and access

| ID | Action | Expected result |
|---|---|---|
| REC-01 | Run Graph Analysis with a provenance-complete reviewed edge. | Draft may appear only with source refs from eligible reviewed relationships. |
| REC-02 | Repeat with candidate/unverified/incomplete-provenance/unresolved-source edges only. | No evidence-backed draft action; no Patient evidence links from these edges. |
| REC-03 | Create AI-generated draft as Doctor A. | Editable form with mandatory Doctor-review notice; model does not auto-publish. |
| REC-04 | Edit and explicitly publish synthetic recommendation as Doctor A. | Appears in Doctor manager; visible to Patient A only after approved/published status. |
| REC-05 | Approve/reject existing pending synthetic recommendation as assigned Doctor. | Status transition recorded; Patient reads approved rows only. |
| REC-06 | Read Patient A recommendation as Patient B or unassigned Doctor. | No cross-patient/pending-row access. |
| REC-07 | Attempt Patient update of Doctor-authored status, approval, edit or delete. | Denied by role/RLS policy. |
| REC-08 | Suspend Patient A with Admin A, then read even an approved row. | Suspended Patient access denied. |
| REC-09 | Reactivate Patient A. | Patient regains own approved-row access; Doctor assignment is not silently restored and must be explicitly reassigned. |

Recommendation RLS regressions currently run in PGlite. That is not evidence the shared Supabase migration has been applied. The staging owner must confirm approved migrations are present before testing; do not apply them during UAT.

## 4. Evidence capture

For each executed test, record test ID, date/time with timezone, environment, deployed frontend/API commit SHAs, synthetic role/Patient labels, steps, expected/actual result, HTTP status, redacted screenshot/log, pass/fail/blocked status, defect ID and retest reference.

Never capture or commit bearer/refresh tokens, service-role keys, JWTs, secrets, real Patient identifiers, raw patient data or unredacted clinical payloads. Store restricted staging evidence only in the approved location.

## 5. Stop criteria and sign-off

Stop and raise a defect if:
- A Patient reads another Patient's record or a Doctor accesses an unassigned Patient.
- An unauthenticated/wrong-role request returns patient data.
- Browser-supplied clinical inputs are accepted as authoritative.
- Candidate, unverified or incomplete-provenance relationships become evidence/citations.
- SHAP annotations change clinical analysis/citations or cause Aura writes.
- Invalid/missing/unavailable saved prediction produces combined analysis or clearance-like output.
- A Patient reads pending rows, publishes/reviews a Doctor recommendation or reads another Patient's recommendation.
- A staging test unexpectedly changes shared/production data, configuration or deployment state.

Phase 5 UAT requires explicit sign-off from the environment owner, clinical/supervisor reviewer and project owner. Sign-off must identify the tested commit, frontend/API environments, migration versions, defects accepted/fixed and approved release target.

## 6. Current execution status

- [ ] Isolated synthetic-data staging environment approved and identified.
- [ ] Synthetic accounts, assignments, Patient records and saved GRU fixtures prepared.
- [ ] Staging migration status confirmed by the environment owner.
- [ ] AUTH / Patient isolation checks executed.
- [ ] Patient fallback and Doctor graph boundary checks executed.
- [ ] What-If / combined KG analysis checks executed.
- [ ] CGM coverage/provenance checks executed.
- [ ] SHAP visual/context checks executed.
- [ ] Recommendation review/publish and staging RLS checks executed.
- [ ] Evidence archived and defects retested.
- [ ] Environment owner, clinical reviewer and project owner have signed off.

**As of 20 December 2026, none of these authenticated staging/UAT checks is claimed as complete.** CI and Vercel Previews are automated repository/build verification only. Live Supabase RLS, live Aura graph parity, authenticated Render API behaviour and production deployment remain unverified.
