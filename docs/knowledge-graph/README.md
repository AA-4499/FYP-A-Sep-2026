# Knowledge Graph implementation and team handover

**Owner:** KnowledgeGraph workstream  
**Working branch:** `KnowledgeGraph`  
**Jira tracker:** [SCRUM-75 — Implement Doctor Knowledge Graph Enhancements](https://health-management-platform.atlassian.net/browse/SCRUM-75)  
**Last maintained:** 19 December 2026  
**Branch and review status:** use the [KnowledgeGraph branch comparison](https://github.com/AA-4499/FYP-A-Sep-2026/compare/main...KnowledgeGraph) and [SCRUM-75](https://health-management-platform.atlassian.net/browse/SCRUM-75) for the latest ahead/behind count and work record. PR #12 and PR #13 are separate open workstreams and were not modified by this work. Re-check branch status before proposing a merge.

This is the entry point for the clinical Knowledge Graph implementation, architecture decisions, review evidence, API contract, test evidence, plan progress and Doctor-side integration. Start here before changing the KG service, the ontology package or the Doctor UI.

## Current implementation status

The current working branch contains an evidence-gated What-If guardrail path, an existing patient-specific graph-analysis workflow and a Doctor recommendation review/publish workflow. The What-If guardrail is an additional analysis surface, not a replacement for those existing components.

- The Doctor can select a saved prediction-history node and evaluate its saved What-If scenario from the prediction details dialog or the prediction inspector.
- The UI only enables evaluation when the stored prediction has an explicit `engine = "gru"`, a valid UUID identifier and `scenario_enabled = true`.
- The browser sends only `contract_version` and `prediction_id`. The backend checks Doctor authentication and patient assignment, then fetches the saved record by both prediction ID and patient ID.
- Results distinguish review-required signals, evidence gaps, model/coverage notices and limitations. No alert is not a safety clearance.
- Missing engine metadata is preserved as missing; it is not defaulted to GRU.
- New route-level regression coverage exercises missing bearer tokens, role rejection, assignment denial/outage, caller-token handoff, malformed bodies and safe validation/not-found/unavailable responses.
- The separate Doctor patient-graph route now has explicit regression tests proving an unassigned Doctor is denied and an assignment-service outage returns a generic 503 before the graph composer (and therefore Aura) is invoked.
- The shared Patient route is authenticated by the global `/api/patients` request hook, which binds a Patient to the `patient_id` in trusted authenticated claims. The graph service also rejects fallback payloads with a missing or mismatched record ID. Tests cover this ID gate, the authoritative-record precedence, fallback-field allowlisting, unverified labelling, no Aura query from fallback and fail-closed Supabase outage behaviour.
- The patient graph service composes an ephemeral patient view from the authoritative Supabase profile, matched clinical concepts, one-hop Aura context and saved prediction-history nodes. Patient-specific nodes are returned in the API response and are not written to Aura.
- The legacy Patient-workspace POST fallback is now allowlisted to only a matching patient record ID and a string diabetes-condition label. Supabase remains authoritative whenever its patient record exists; browser-supplied measurements, comorbidities, complications and clinical flags are discarded if the fallback is needed.
- If the Supabase lookup successfully returns no matching row, the legacy condition label is shown only as an explicitly **unverified** fallback. Its condition edge is marked `unverified_fallback`; the graph service does not call Aura or create reviewed concept relationships from that label. If Supabase itself is unavailable, its `SupabaseStorageError` is propagated and the browser fallback is not used.
- The Patient recommendation builder also ignores `unverified_fallback` and candidate relationships; only relationships with exact `reviewed` status and Type 2 Diabetes scope can contribute graph evidence links. The Doctor route does not accept or forward a browser patient payload.
- Patient graph requests now load the small Aura concept catalogue for the existing alias-aware match, then issue a parameterised Cypher query that returns only relationships touching the matched condition/measurement concepts and their endpoint nodes. Global ontology and graph-analysis views retain the full-graph read path. This avoids transferring every clinical relationship into the patient request before filtering in Python.
- The Doctor graph-analysis endpoint rejects browser-supplied clinical signals. After Doctor assignment verification, it derives CGM summary metrics from the selected patient's Supabase `patient_detail` rows using server-only credentials. The browser sends only `{"contract_version":"1.0"}`.
- CGM coverage is measured as occupied 15-minute intervals over a full 14-day window. At least 70% of intervals must contain a valid reading before TIR/TBR/TAR, mean glucose or CV are exposed. Multiple samples inside one interval cannot inflate the coverage percentage; missing intervals are not interpolated. Inadequate coverage withholds CGM metrics and stale data is clearly labelled historical.
- Graph Analysis defaults to deterministic rules (`KG_AI_PROVIDER=rules`). The optional OpenAI path returns a strict-schema recommendation draft as well as analysis text. The backend checks each draft citation against source IDs on provenance-complete reviewed relationships, validates allowlisted categories/priorities and rejects medication/insulin/dosage/treatment language. Invalid or unreferenced drafts are suppressed.
- The Doctor UI labels OpenAI content as **AI-generated draft — Doctor review required**, asks the Doctor to verify meaning and references, and sends it only to the editable Doctor recommendation form. The AI model cannot approve, publish or send anything to a Patient. The Doctor must explicitly review/edit and publish through the existing recommendation manager.
- The graph-derived draft is now available only when at least one relationship passes the full provenance gate and all bibliography references resolve with `v1_usage = used`. Missing bibliography or incomplete provenance fails closed; concept citations are filtered to usable references, and the draft's own `sourceRefs` are taken only from the eligible reviewed relationships (not concept-only metadata).
- The Doctor UI exposes the draft action only when the analysis response contains non-empty relationship-backed source references. A regression test covers both the valid-draft path and suppression when no provenance-complete draft is returned.
- The Doctor UI routes an eligible rules/AI draft into an editable form. AI drafts have a mandatory review warning; the Doctor explicitly publishes/approves or rejects them. The Patient workspace reads approved/published recommendations only.
- The checked-in `docs/supabase_phase2_workflows.sql` migration defines recommendation RLS. Patient reads are restricted to approved own rows; patient inserts are restricted to own `auto_generated/pending_review` rows; active Doctors/Admins can manage rows for assigned patients (or Admin scope). It now explicitly revokes table access from `PUBLIC`/anon and adds restrictive SELECT/INSERT/UPDATE/DELETE policies, so a separate broad permissive policy cannot widen those boundaries.
- The isolated PGlite migration test applies the exact recommendation-table section, deliberately adds a broad legacy permissive policy, and verifies that anonymous reads, Patient access to pending rows, cross-patient reads/writes, Patient approval/edit/delete and unassigned-Doctor reads are blocked. It also verifies the assigned Doctor can review/publish, and the Patient can see the record only after approval.
- RLS policies wrap stable, row-independent helper calls such as `current_account_active()`, `current_patient_number()` and `is_active_admin()` in scalar `SELECT` expressions so PostgreSQL can cache their result per statement. The assignment predicate remains row-dependent because it receives each row's `patient_id`. See the [Supabase RLS performance guidance](https://supabase.com/docs/guides/database/postgres/row-level-security#call-functions-with-select).
- A Patient's auto-generated pending insert is tested without `RETURNING`; otherwise PostgreSQL's SELECT policy also applies to returned rows, which would correctly deny a pending-row read. The test retrieves the row ID using the isolated database owner, not the Patient session.
- The same policy test suspends a Patient and verifies that even approved recommendations become invisible, then reactivates the Patient and verifies approved-own access is restored. Suspension removes the patient's Doctor assignment by design, so Admin explicitly reassigns the Doctor before subsequent assigned-Doctor assertions.
- These tests verify the checked-in migration in PGlite, not whether this migration has been applied to the shared Supabase project. The workflow SQL header documents that it must run after the base/auth migrations and `docs/supabase_admin_workspace.sql`.
- The What-If guardrail action itself only returns review signals, gaps and limitations. It does not diagnose, prescribe or write patient/prediction data to Aura.

**Deployment boundary — read-only Render audit (19 December 2026):**
- The dedicated `diabetes-digital-twin-kg-api` service (`srv-dbgtspifngtc73b7jadg`, Singapore, free plan) is configured to deploy from `main`, with commit-based auto-deploy. Its latest live deployment is commit `6250a2761759be70a019bbfe6712dcd32099c390`. The current Graph Analysis CGM route, AI draft path and latest branch code are therefore **not confirmed deployed** to this API.
- The companion `diabetes-digital-twin-api` service (`srv-dbecccnb9u1s7397pk70`) is configured for `TrainingModel` and was observed suspended. It is not a currently serving staging target.
- Vercel Preview builds verify frontend compilation/deployment to Preview infrastructure only. They are not production deployment or proof of Render/Aura/Supabase runtime health.
- **Deployment audit event:** a GitHub connector `create_file` operation unexpectedly ignored its branch argument and briefly advanced `main` to detached commit `055a87725c1723856750264c576794111e8ec9f5`. The files were rebuilt on `KnowledgeGraph`; `main` was restored to its previously verified SHA `6250a2761759be70a019bbfe6712dcd32099c390` with an expected-head check. Render's existing auto-deploy briefly built the detached commit; that deployment is now deactivated and the latest live deployment is back on the restored `main` commit. The temporary commit contained only the initial CGM summary service/test files, not the subsequent endpoint integration.
- No Render settings, secrets or infrastructure configuration were changed manually. Do not switch the service branch, configure AI secrets or deploy `KnowledgeGraph` without the group leader/service owner's explicit approval and the normal release review.

**Aura boundary:** the linked Neo4j package is the repository reference for the work. Repository notes are not proof of the live Aura contents. No Aura data was changed or approved as part of this integration. The live Aura graph has not been runtime-verified as part of this UI change.

## Progress against the proposed Jira plan

The six phases below are the plan recorded in [SCRUM-75](https://health-management-platform.atlassian.net/browse/SCRUM-75). Statuses are implementation assessments, not percentage-complete estimates; the phases are not equal-sized.

| Phase | Current status | Evidence completed | Remaining work / exit condition |
|---|---|---|---|
| **0 — Environment and baseline audit** | **Partially complete** | Repository/branch review, source-level Aura integration review, read-only audit Cypher inventory and live-baseline procedure are documented. | An authorised maintainer still needs to perform authenticated, read-only inspection of the actual Aura database and confirm live counts, evidence status and data boundaries. Source review is not live verification. |
| **1 — Foundation and access fixes** | **Partially complete** | Doctor-only route protection, current Bearer-token use, assigned-patient checks and Doctor patient selection are present. What-If and patient-graph API tests cover role denial, assignment denial and assignment-service outage before service invocation. Graph-analysis API tests prove caller-supplied clinical signals are rejected and server-side CGM reads start only after assignment validation. Patient access is bound to the authenticated patient claim; browser fallback remains display-only/unverified. | Complete an authenticated end-to-end test of session/token lifecycle and assigned-patient access against the intended deployed environment. |
| **2 — Finalise the KG structure** | **Partially complete; clinical review gate remains open** | The Type 2 Diabetes ontology package, bibliography, 42-edge evidence review matrix and read-only audit queries are documented. The guardrail requires exact provenance metadata and excludes candidates. | Review every source against the full-text claim, reconcile bibliography discrepancies and obtain team/supervisor approval. The 42-edge review matrix is not evidence that the live Aura graph matches it. Do not bulk-promote candidates or clean/migrate live data without approval and backup. |
| **3 — Connect the KG to the backend** | **Partially complete; patient-scoped one-hop query, What-If guardrails and server CGM quality gate exist** | The Doctor patient-graph route checks patient assignment and has regression coverage before graph access. The shared Patient route checks the authenticated patient claim. The authoritative graph composer extracts recorded conditions/signals from Supabase and asks Aura only for relationships touching matched concepts. Doctor Graph Analysis derives CGM aggregates directly from the assigned patient's Supabase rows; it requires a complete 14-day span and at least 70% occupied 15-minute intervals, rejects client signals, withholds metrics when coverage is inadequate and marks stale windows historical. The saved What-If guardrail remains a separate endpoint. CI covers alias matching, one-hop filtering, assignment boundaries, CGM coverage and fallback failure modes. | The concept catalogue is still read to preserve alias-aware matching; the full graph is still used by global ontology/analysis views. Validate the query against the intended live Aura graph and deployed API, broaden/validate longitudinal context mapping and complete authenticated end-to-end tests. |
| **4 — Integrate AI and the doctor review workflow** | **Partially implemented; source-gated AI drafts are built, governance/UAT remain open** | The optional OpenAI path uses strict structured output and a server-side validator: only source IDs attached to reviewed, provenance-complete relationships are accepted; concept-only/invented citations and medication/insulin/dosage/treatment instructions are rejected. Rules mode remains the default. The Doctor editor clearly labels AI drafts for mandatory review and keeps explicit Doctor publish/approve/reject controls. The checked-in recommendation RLS has explicit grants/revokes, restrictive command-specific boundaries and statement-cached row-independent helper calls; PGlite covers broad legacy policies and suspension/reactivation. | Obtain team/supervisor privacy approval before enabling external AI processing; confirm the live provider configuration and perform authenticated Doctor/Patient read-write tests against the intended staging environment. The live Supabase RLS migration status remains unverified. Do not treat AI output or What-If guardrail output as approved recommendations. |
| **5 — Validation and deployment** | **Partially complete** | [CI #302](https://github.com/AA-4499/FYP-A-Sep-2026/actions/runs/50502359215) passed with **245 backend tests**, **310 frontend tests**, TypeScript and build; [Vercel Preview #208](https://github.com/AA-4499/FYP-A-Sep-2026/actions/runs/50502359192) passed. [CI #296](https://github.com/AA-4499/FYP-A-Sep-2026/actions/runs/50501861919) and [CI #297](https://github.com/AA-4499/FYP-A-Sep-2026/actions/runs/50501877255) each passed with 244 backend / 310 frontend tests for occupied-interval CGM coverage. Earlier CI #298–#300 and Previews #204–#206 verified the WP2 contract and handover docs. Coverage includes Doctor assignment, strict analysis contract version, no browser-signal injection, 14-day/70% CGM coverage, AI source provenance, prohibited-text rejection, recommendation RLS and Patient fallback controls. | Complete authenticated staging/UAT, obtain privacy approval before optional external AI use, verify live Supabase RLS/assignment rules and obtain approval for the Render deployment branch/release path. The KG API currently runs `main` at `6250a276…`; the companion `TrainingModel` API was observed suspended. No rollout of this branch is claimed. |

**Overall assessment:** the workstream now contains source-level patient graph composition and one-hop Aura reads, saved What-If guardrails, server-derived coverage-gated CGM analysis, optional source-validated AI recommendation drafts, and an explicit Doctor review/publish workflow. Phases 0–5 remain partially complete. Phase 2 is still blocked on clinical-source review and team/supervisor approval; Phase 5 is blocked on authenticated staging/UAT and the approved release path. Live Aura and shared Supabase/Render behavior are not claimed as verified.

## How a group member can trace the feature

1. Read the [What-If guardrails API contract](../evidence/wp1-whatif-guardrails-contract.md).
2. Review the [clinical graph package](../../knowledge_graph/clinical_t2dm_kg_pack_reconciled_clean/knowledge_graph/clinical_t2dm/README.md) and [Aura baseline verification notes](../evidence/wp1-live-aura-baseline-verification.md).
3. Check the [42-edge evidence review](../evidence/wp1-kg-42-edge-review.md), [guardrail test cases](../evidence/wp1-clinical-guardrail-test-cases.md) and [Clinical KG reference page](../clinical-knowledge-graph-aura.md).
4. Trace the implementation in the code locations below.
5. Use the Jira issue for the chronological work record, review notes and verification updates.

## User workflow in the Doctor interface

1. Sign in with a Doctor account and select a patient assigned to that Doctor.
2. Open the **Patient Evidence & KG** panel and switch to **Predictions & SHAP**.
3. Select one of the recent saved prediction nodes. The panel currently exposes up to four recent prediction-history records.
4. In the prediction detail dialog, use **KG What-If guardrails**. The action is disabled for an unsaved, non-GRU, malformed-ID or non-What-If record.
5. After evaluation, close the dialog to inspect the complete result in the prediction inspector. It shows the outcome status, review-required signals, evidence gaps, model notices and interpretation limitations.

The simulator's What-If run must already have been saved to prediction history. This integration does not save the run automatically and does not evaluate unsaved browser state.

## Runtime request and trust boundary

```http
POST /api/doctor/patients/<patient_id>/whatif-guardrails
Authorization: Bearer <Supabase access token>
Content-Type: application/json

{
  "contract_version": "1.0",
  "prediction_id": "<saved prediction UUID>"
}
```

The route is Doctor-only and verifies that the authenticated Doctor is assigned to the patient in the URL. The backend reads the saved prediction from Supabase using both `id` and `patient_id`, reads the authoritative patient record, reads the Aura ontology and resolves evidence references against the checked-in bibliography.

The frontend must not send patient measurements, replacement glucose trajectories, SHAP values, evidence records or a separate patient ID in this request. The API must continue to fail closed when the saved prediction, patient record, graph or bibliography cannot be verified.

## Doctor graph-analysis request and evidence gate

```http
POST /api/doctor/patients/<patient_id>/knowledge-graph/analysis
Authorization: Bearer <Supabase access token>
Content-Type: application/json

{"contract_version":"1.0"}
```

The endpoint requires exactly `contract_version: "1.0"` and rejects `signals`, missing/unsupported versions and other unsupported caller fields before any CGM, patient graph or Aura read. The backend verifies Doctor-to-patient assignment before reading CGM rows. It returns `recordedCgmWindow` with coverage, freshness, limitations and window metadata for the Doctor UI. Only aggregate metrics are passed to the optional AI provider; exact sample timestamps, row counts and raw readings are excluded from its request.

The optional AI draft is a strict structured response, not an approval. The backend validates every citation against source IDs on reviewed relationships and rejects prohibited medication/treatment text. The Doctor edits and publishes through the existing recommendation manager; Patient views continue to show approved/published recommendations only.

The 14-day/70% gate is a conservative 14-day implementation of the assessment duration and active-data recommendation in the [ADA Standards of Care in Diabetes—2026, Section 6](https://diabetesjournals.org/care/article/49/Supplement_1/S132/163927/6-Glycemic-Goals-Hypoglycemia-and-Hyperglycemic/). This project estimates active time from occupied 15-minute data intervals; it is not a device wear-time telemetry field. See the [WP2 AI recommendation and CGM analysis contract](../evidence/wp2-ai-recommendation-and-cgm-analysis-contract.md).

## Architecture and data ownership

| Component | Responsibility | Persistence boundary |
|---|---|---|
| Neo4j Aura | Reusable clinical concepts and evidence-reviewed ontology relationships | Read-only during What-If evaluation; no patient or prediction writes |
| Supabase | Patient profile, assignments and saved prediction snapshots | Authoritative patient/prediction records |
| What-If model | Numerical forecast and scenario comparison | Saved output remains in Supabase |
| KG guardrail service | Deterministic mapping of a saved forecast to reviewed ontology evidence and documented limits | Request-time result only; not persisted |
| Patient graph composer | Extracts patient conditions/signals, matches clinical concepts and builds an ephemeral one-hop projection | Patient context is read from Supabase; no patient-specific Aura writes |
| KG analysis/draft service | Builds analysis context from authoritative patient data, reviewed relationships and the server-verified CGM window; optionally returns a strict-schema AI draft after source/text validation | Request-time result; no recommendation write by this service; Doctor review/publish remains separate |
| Recommendation manager | Doctor edits, publishes, approves, rejects and persists recommendation records | Supabase `patient_recommendations`; checked-in restrictive RLS limits patient reads to approved own rows, patient writes to own pending auto-generated items and Doctor writes to assigned patients; live migration status still needs verification |
| Doctor UI | Selection, invocation and presentation of the guardrail result and evidence draft | Doctor-only actions; the What-If result itself does not approve evidence or publish recommendations |

Only relationships with exact reviewed status, literature evidence type, Type 2 Diabetes scope, the supported schema version, a non-empty evidence note and resolvable bibliography references can support clinical alerts. Candidate, rejected, unknown or incomplete evidence is excluded. Do not bulk-promote candidate relationships.

## Implementation map

| Area | File | Purpose |
|---|---|---|
| Doctor endpoint | `web/backend/app.py` | Doctor authentication, patient-assignment check and What-If guardrail route |
| Guardrail evaluation | `web/backend/services/kg_guardrail_service.py` | Saved snapshot validation, reviewed-edge gate, rule evaluation and limitation output |
| Clinical ontology reads | `web/backend/services/clinical_knowledge_graph_service.py` | Read-only full-graph reads for global views plus parameterised patient-scoped one-hop reads |
| Bibliography gate | `web/backend/services/clinical_knowledge_sources_service.py` | Validates bibliography metadata and source references used by analysis/guardrail evidence gates |
| Prediction-history subgraph | `web/backend/services/prediction_history_kg_service.py` | Adds recent Supabase predictions as ephemeral graph nodes; preserves missing engine metadata |
| Doctor UI | `web/frontend/src/components/PatientKnowledgeGraphPanel.tsx` | Prediction selection, authenticated action, result display and stale-request protection |
| Server-side CGM summary | `web/backend/services/patient_cgm_summary_service.py` | Exact patient-scoped server-key read, pagination, timestamp deduplication, 14-day/70% occupied-interval gate and aggregate-only metrics |
| CGM quality tests | `web/backend/tests/test_patient_cgm_summary_service.py` | Coverage threshold, full-window span, high-frequency burst anti-inflation, duplicates, stale/no-data, row identity and upstream outage |
| Graph analysis service | `web/backend/services/knowledge_graph_analysis_service.py` | Builds source-gated graph context, merges only server-verified CGM summaries and optionally returns a structured AI draft after citation/text validation |
| Guardrail service/evidence tests | `web/backend/tests/test_kg_guardrail_service.py` | Forecast validation, evidence-gating and clinical limitation scenarios |
| Guardrail API boundary tests | `web/backend/tests/test_kg_guardrail_api.py` | HTTP authentication, assignment enforcement, request forwarding and error mapping |
| Doctor analysis UI tests | `web/frontend/tests/patientRightSidebar.test.mjs` | Browser sends only the analysis contract version; AI draft is explicitly labelled for Doctor review |
| Graph analysis and AI draft tests | `web/backend/tests/test_knowledge_graph_patient_selection.py` | Reviewed edge metadata, strict source resolution, server-only CGM signals, route trust boundaries, AI source validation, prohibited-text rejection and context minimisation |
| Patient graph tests | `web/backend/tests/test_patient_knowledge_graph.py` | Patient context projection, one-hop Aura context, scoped concept-name requests, no patient-node persistence, Doctor assignment denial/outage, fallback ID matching, untrusted browser-field suppression, unverified fallback status/no Aura lookup and fail-closed Supabase outage |
| Patient recommendation trust tests | `web/frontend/tests/patientRecommendations.test.mjs` | Proves unverified fallback and candidate edges do not become Patient recommendation evidence links; only reviewed Type 2 Diabetes relationships are counted |
| Aura subgraph query tests | `web/backend/tests/test_clinical_knowledge_graph_service.py` | Alias-aware match against the concept catalogue, parameterised one-hop edge query, candidate metadata preservation and empty/unmatched handling |
| Recommendation RLS migration | `docs/supabase_phase2_workflows.sql` | Creates `patient_recommendations`, revokes PUBLIC/anon access, and adds permissive + restrictive policy layers for patient/Doctor/Admin operations; run after `docs/supabase_admin_workspace.sql` |
| Recommendation RLS tests | `web/frontend/tests/adminSql.test.mjs` | Executes the RLS migration section in PGlite; tests grants, patient-approved-only reads, own pending inserts, assigned Doctor management, account suspension/reactivation and resistance to a broad legacy permissive policy |
| Prediction-history tests | `web/backend/tests/test_prediction_history_kg_service.py` | Prediction metadata and no-fabricated-engine regression tests |
## Evidence and reference documents

- [Neo4j clinical T2DM package README](../../knowledge_graph/clinical_t2dm_kg_pack_reconciled_clean/knowledge_graph/clinical_t2dm/README.md)
- [What-If guardrails API contract](../evidence/wp1-whatif-guardrails-contract.md)
- [Doctor AI recommendation and CGM analysis contract](../evidence/wp2-ai-recommendation-and-cgm-analysis-contract.md)
- [Clinical guardrail test cases](../evidence/wp1-clinical-guardrail-test-cases.md)
- [Review record for the 42 ontology relationships](../evidence/wp1-kg-42-edge-review.md)
- [Live Aura baseline verification and ownership notes](../evidence/wp1-live-aura-baseline-verification.md)
- [Clinical KG overview and Aura usage](../clinical-knowledge-graph-aura.md)

## Verification record

**Baseline before the 19 December API-boundary tests:** [GitHub CI run #217](https://github.com/AA-4499/FYP-A-Sep-2026/actions/runs/50065479457) and [Vercel Preview run #123](https://github.com/AA-4499/FYP-A-Sep-2026/actions/runs/50065479509) both completed successfully for commit `9f493a23790279b4d9b7920e21eeae5f344e2711`. These runs predate the API test file added on 19 December and must not be treated as verification of that new test suite.

The frontend build reports an existing large-chunk warning (main JavaScript chunk approximately 1.77 MB before gzip); it did not fail the earlier build. CI and Preview success do not verify the shared Render API or live Aura graph. The What-If API boundary tests are covered by the successful CI #218 record. **19 December 2026 provenance and recommendation hardening:** [CI #231](https://github.com/AA-4499/FYP-A-Sep-2026/actions/runs/50491692068) and [CI #232](https://github.com/AA-4499/FYP-A-Sep-2026/actions/runs/50491701903) passed on the graph-analysis changes: each verified 216 backend tests, 307 frontend tests, frontend TypeScript and build. [Vercel Preview #137](https://github.com/AA-4499/FYP-A-Sep-2026/actions/runs/50491692083) and [Preview #138](https://github.com/AA-4499/FYP-A-Sep-2026/actions/runs/50491701887) also passed. CI #230 additionally covered the UI regression ensuring no draft button appears without a provenance-complete draft (216 backend tests / 307 frontend tests passed). These are Preview deployments only, not production release or proof of shared Render/Aura runtime health.

The graph-analysis gate now rejects reviewed-status relationships with missing or unsupported literature type, exact T2DM scope, schema version, evidence note, endpoints or bibliography references; the full relationship is excluded if any attached source is unresolved or not `v1_usage = used`. Recommendation draft citations are drawn only from the eligible reviewed relationships. A separate UI regression verifies that no draft action is shown when the server supplies no valid draft. The KG-G16 acceptance case documents relationship-only source citations. The latest documentation-only acceptance-case change is covered by its own CI #233 workflow.

**19 December 2026 — recommendation RLS hardening:** [CI #245](https://github.com/AA-4499/FYP-A-Sep-2026/actions/runs/50492969213) passed after the test was aligned with the intended no-readback behavior for pending Patient inserts: 216 backend tests passed; 308 frontend tests passed; frontend TypeScript check and build passed. [Vercel Preview #151](https://github.com/AA-4499/FYP-A-Sep-2026/actions/runs/50492969247) passed. The migration revokes PUBLIC/anon privileges and adds restrictive RLS policies for SELECT, INSERT, UPDATE and DELETE; the PGlite regression injects an overbroad legacy permissive policy and proves the restrictive layer still holds.

The test initially exposed that `INSERT ... RETURNING` would require the Patient to SELECT its new pending row, contrary to the intended privacy boundary. It now mirrors the actual client pattern (insert without returning) and retrieves the test UUID outside the Patient session. Intermediate runs #235–#244 exposed an unrelated storage fixture, the SELECT/RETURNING interaction and test-only assertion/declaration errors; the final CI #245 run passes. The test and migration are still source-level/PGlite verification only: no claim is made that the shared Supabase migration has been applied or live roles have been tested.

**19 December 2026 — recommendation RLS performance and active-account coverage:** [CI #258](https://github.com/AA-4499/FYP-A-Sep-2026/actions/runs/50497476152) passed with **220 backend tests**, **308 frontend tests**, frontend TypeScript and build successful. [Vercel Preview #164](https://github.com/AA-4499/FYP-A-Sep-2026/actions/runs/50497476178) passed. Stable row-independent helpers in the recommendation policies are now called through scalar `SELECT` expressions to enable per-statement caching; `is_assigned_to_patient(patient_id)` remains row-dependent. The PGlite test additionally verifies suspension hides even approved recommendations, reactivation restores the Patient's approved-own visibility, and the Doctor must be explicitly reassigned after patient reactivation because suspension removes that assignment. This verifies the checked-in policy behavior, not live Supabase migration status.

**19 December 2026 — patient-scoped Aura subgraph read:** [CI #253](https://github.com/AA-4499/FYP-A-Sep-2026/actions/runs/50493701391) passed with **220 backend tests**, **308 frontend tests**, frontend TypeScript and build passed. [Vercel Preview #159](https://github.com/AA-4499/FYP-A-Sep-2026/actions/runs/50493701325) passed. Patient graph requests now read concept metadata for alias-aware matching and issue a parameterised relationship query restricted to edges touching matched concepts. The existing global ontology/analysis path continues to fetch the full reusable concept graph. Unit tests verify T2DM/glycated-haemoglobin alias matching, one-hop endpoints, non-matching concept exclusion, missing-status fail-closed display and empty inputs. This is mocked/query-level verification; no live Aura query or deployment is claimed.

**19 December 2026 — RLS statement-cache and active-account regression:** [CI #258](https://github.com/AA-4499/FYP-A-Sep-2026/actions/runs/50497476152) passed with 220 backend / 308 frontend tests, TypeScript and build; [Preview #164](https://github.com/AA-4499/FYP-A-Sep-2026/actions/runs/50497476178) passed. Row-independent stable helpers are now wrapped in scalar `SELECT` expressions; the row-dependent assignment helper is not. PGlite confirms suspended patients cannot read even approved recommendations and regain their own approved-row visibility after reactivation. Admin reassigns the Doctor after reactivation because suspension removes the prior assignment.

**19 December 2026 — Doctor patient-graph route trust boundary:** [CI #259](https://github.com/AA-4499/FYP-A-Sep-2026/actions/runs/50497567411) passed with **222 backend tests**, **308 frontend tests**, TypeScript and build; [Preview #165](https://github.com/AA-4499/FYP-A-Sep-2026/actions/runs/50497567421) passed. New tests prove an unassigned Doctor receives 403 and an assignment lookup outage receives a sanitised 503 before the patient graph service is called. This confirms the request path is blocked before any Aura graph access; it does not verify live Aura or the shared Render/Supabase environment.

**19 December 2026 — Patient graph browser-fallback allowlist:** [CI #262](https://github.com/AA-4499/FYP-A-Sep-2026/actions/runs/50498000661) passed with 222 backend tests / 308 frontend tests, TypeScript and build; [Preview #168](https://github.com/AA-4499/FYP-A-Sep-2026/actions/runs/50498000699) passed for the first service hardening. [CI #263](https://github.com/AA-4499/FYP-A-Sep-2026/actions/runs/50498047842) then passed with **223 backend tests**, **308 frontend tests**, TypeScript and build; [Preview #169](https://github.com/AA-4499/FYP-A-Sep-2026/actions/runs/50498047880) passed. The legacy Patient helper sends only `id` and `condition`; the backend requires an exact matching payload ID and reconstructs a minimal fallback object from those two fields only. Browser-supplied HbA1c, fasting glucose, BMI, eGFR, TIR, hypertension, comorbidities, hypoglycemia and other clinical fields are discarded.

**19 December 2026 — Unverified fallback isolation and Supabase outage gate:** the fallback condition is now visibly labelled `(unverified)`, its Patient-to-Condition edge is marked `unverified_fallback`, and the patient graph service does not query Aura or create clinical concept matches from the browser-supplied condition. If the authoritative Supabase lookup fails with `SupabaseStorageError`, the error propagates and the fallback is not used. Regression tests verify unverified labelling, zero matched concepts/no Aura query, missing/mismatched fallback IDs, and fail-closed Supabase outage behaviour. [CI #267](https://github.com/AA-4499/FYP-A-Sep-2026/actions/runs/50498412084) passed with **224 backend tests**, **308 frontend tests**, TypeScript and build; [Vercel Preview #171](https://github.com/AA-4499/FYP-A-Sep-2026/actions/runs/50498274968) passed. The Patient helper comment now explains that fallback status. This remains source/unit-test verification and does not verify live Supabase/Aura or the shared Render service.

**19 December 2026 — handover refresh:** the current revision of this page, including the unverified Patient fallback, no-Aura-query and Supabase-outage boundary, has been checked by [CI #269](https://github.com/AA-4499/FYP-A-Sep-2026/actions/runs/50498602576): **224 backend tests**, **308 frontend tests**, TypeScript and build passed. [Vercel Preview #175](https://github.com/AA-4499/FYP-A-Sep-2026/actions/runs/50498602572) passed. This is a documentation Preview only; it is not a production release or shared Render deployment.

**19 December 2026 — cross-layer Patient recommendation evidence gate:** [CI #271](https://github.com/AA-4499/FYP-A-Sep-2026/actions/runs/50498843010) passed with **224 backend tests**, **310 frontend tests**, TypeScript and build; [Vercel Preview #177](https://github.com/AA-4499/FYP-A-Sep-2026/actions/runs/50498843070) passed. The new `web/frontend/tests/patientRecommendations.test.mjs` confirms that `unverified_fallback` and `candidate_for_review` relationships yield zero evidence links in the Patient recommendation builder, while a provenance-eligible reviewed Type 2 Diabetes relationship is counted.

**19 December 2026 — WP2 CGM, AI draft and strict analysis contract verification:** [CI #302](https://github.com/AA-4499/FYP-A-Sep-2026/actions/runs/50502359215) passed with **245 backend tests**, **310 frontend tests**, TypeScript and build; [Vercel Preview #208](https://github.com/AA-4499/FYP-A-Sep-2026/actions/runs/50502359192) passed. The Doctor analysis endpoint now requires exactly `contract_version: "1.0"`; regression tests reject missing or unsupported versions before any patient-data query. The server-side CGM summary uses a complete 14-day window and at least 70% occupied 15-minute intervals. Optional OpenAI draft validation remains source-gated and Doctor-review-only.

**19 December 2026 — Render deployment baseline and auto-deploy audit:** read-only inspection found the dedicated KG API service configured to deploy from `main`, currently live at `6250a2761759be70a019bbfe6712dcd32099c390`; the companion API service is configured for `TrainingModel` and was observed suspended. During creation of the CGM service/test files, a connector operation briefly advanced `main` to detached commit `055a87725c1723856750264c576794111e8ec9f5`, triggering Render's existing auto-deploy. The detached deploy is deactivated and the current live KG API deploy is back on restored `main` commit `6250a276...`. The temporary commit contained only the initial CGM service/test files, not the later analysis integration. No manual Render configuration/secret edits were made, and no deployment of the current `KnowledgeGraph` branch is claimed.

## Change history and collaboration

- Working branch: `KnowledgeGraph`. Continue implementation there; do not create a new branch for routine KG work.
- Keep `main` unchanged. Do not merge, retarget or deploy without the agreed review process.
- Do not modify shared Render resources or Aura data without explicit approval.
- Record every meaningful implementation, test, design decision and blocker in [SCRUM-75](https://health-management-platform.atlassian.net/browse/SCRUM-75), and update this page when the operational status or verification changes.
- Add concise code comments where they clarify a safety gate or trust boundary; keep this page as the group-facing handover rather than relying on chat history.

For questions or handover, start with this page and then follow the issue history in Jira.
