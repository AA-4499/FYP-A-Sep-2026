# Knowledge Graph implementation and team handover

**Owner:** KnowledgeGraph workstream  
**Working branch:** `KnowledgeGraph`  
**Jira tracker:** [SCRUM-75 — Implement Doctor Knowledge Graph Enhancements](https://health-management-platform.atlassian.net/browse/SCRUM-75)  
**Last maintained:** 19 December 2026  
**Branch and review status:** use the [KnowledgeGraph branch comparison](https://github.com/AA-4499/FYP-A-Sep-2026/compare/main...KnowledgeGraph) and [SCRUM-75](https://health-management-platform.atlassian.net/browse/SCRUM-75) for the latest ahead/behind count and work record. PR #12 and PR #13 are separate open workstreams and were not modified by this work. Re-check branch status before proposing a merge.

This is the entry point for the clinical Knowledge Graph implementation, architecture decisions, review evidence, API contract, test evidence, plan progress and Doctor-side integration. Start here before changing the KG service, the ontology package or the Doctor UI.

## Current implementation status

The current working branch contains an evidence-gated What-If guardrail service and its Doctor-side UI integration.

- The Doctor can select a saved prediction-history node and evaluate its saved What-If scenario from the prediction details dialog or the prediction inspector.
- The UI only enables evaluation when the stored prediction has an explicit `engine = "gru"`, a valid UUID identifier and `scenario_enabled = true`.
- The browser sends only `contract_version` and `prediction_id`. The backend checks Doctor authentication and patient assignment, then fetches the saved record by both prediction ID and patient ID.
- Results distinguish review-required signals, evidence gaps, model/coverage notices and limitations. No alert is not a safety clearance.
- Missing engine metadata is preserved as missing; it is not defaulted to GRU.
- New route-level regression coverage exercises missing bearer tokens, role rejection, assignment denial/outage, caller-token handoff, malformed bodies and safe validation/not-found/unavailable responses.
- This is a research-workbench signal display. It does not diagnose, prescribe treatment or medication, save a recommendation, approve a graph edge or write patient/prediction data to Aura.

**Deployment boundary:** the Render KG API was last inspected read-only on 17 December 2026 and was configured to deploy from `main`, not `KnowledgeGraph`. The new backend guardrail endpoint is therefore not confirmed as deployed to the shared Render API. A successful Vercel Preview build/deploy is not a production rollout. Do not change shared Render settings or deploy this branch without the group leader's approval and normal review flow.

**Aura boundary:** the linked Neo4j package is the repository reference for the work. Repository notes are not proof of the live Aura contents. No Aura data was changed or approved as part of this integration. The live Aura graph has not been runtime-verified as part of this UI change.

## Progress against the proposed Jira plan

The six phases below are the plan recorded in [SCRUM-75](https://health-management-platform.atlassian.net/browse/SCRUM-75). Statuses are implementation assessments, not percentage-complete estimates; the phases are not equal-sized.

| Phase | Current status | Evidence completed | Remaining work / exit condition |
|---|---|---|---|
| **0 — Environment and baseline audit** | **Partially complete** | Repository/branch review, source-level Aura integration review, read-only audit Cypher inventory and live-baseline procedure are documented. | An authorised maintainer still needs to perform authenticated, read-only inspection of the actual Aura database and confirm live counts, evidence status and data boundaries. Source review is not live verification. |
| **1 — Foundation and access fixes** | **Partially complete** | Doctor-only route protection, current Bearer-token use, assigned-patient checks and Doctor patient selection are present. Guardrail API boundary tests cover role denial, assignment denial and assignment-service outage. | Complete an authenticated end-to-end test of session/token lifecycle and assigned-patient access against the intended deployed environment. |
| **2 — Finalise the KG structure** | **Partially complete; clinical review gate remains open** | The Type 2 Diabetes ontology package, bibliography, 42-edge evidence review matrix and read-only audit queries are documented. The guardrail requires exact provenance metadata and excludes candidates. | Review every source against the full-text claim, reconcile bibliography discrepancies and obtain team/supervisor approval. The 42-edge review matrix is not evidence that the live Aura graph matches it. Do not bulk-promote candidates or clean/migrate live data without approval and backup. |
| **3 — Connect the KG to the backend** | **Partially complete; one vertical slice implemented** | The saved What-If guardrail route reads the patient-bound saved prediction and authoritative patient record, then consults the read-only clinical ontology and bibliography. Results are deterministic, evidence-gated and request-scoped. | The broader original phase—mapping longitudinal patient context to a tailored, small Aura subgraph—has not been completed end to end. Live Aura and deployed API verification remain prerequisites. |
| **4 — Integrate AI and the doctor review workflow** | **Not yet implemented as originally proposed** | The Doctor can inspect guardrail signals, evidence gaps and limitations. | There is no completed AI-generated recommendation draft, doctor edit/approve/reject workflow, recommendation persistence or explicit patient-sharing workflow in this workstream. Do not describe guardrail signals as recommendations. Define the review and clinical governance requirements before implementing it. |
| **5 — Validation and deployment** | **Partially complete** | Backend/frontend automated checks and Vercel Preview runs have passed for earlier commits; test cases and handover documents are maintained. | Run the new API tests in CI, complete authenticated end-to-end/UAT tests, verify the intended Render deployment branch and deployed endpoint with the service owner, then follow the group's release process. No production deployment is claimed. |

**Overall assessment:** the work has produced a tested, guarded What-If-to-KG evidence path and documentation foundation, not completion of the original six-phase plan. Phases 0–3 are partial; Phase 4 remains outstanding; Phase 5 is partial. The most important blockers are authenticated live Aura verification, clinical evidence review/approval, broader patient-context subgraph integration and a reviewed deployment/UAT path.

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

## Architecture and data ownership

| Component | Responsibility | Persistence boundary |
|---|---|---|
| Neo4j Aura | Reusable clinical concepts and evidence-reviewed ontology relationships | Read-only during What-If evaluation; no patient or prediction writes |
| Supabase | Patient profile, assignments and saved prediction snapshots | Authoritative patient/prediction records |
| What-If model | Numerical forecast and scenario comparison | Saved output remains in Supabase |
| KG guardrail service | Deterministic mapping of a saved forecast to reviewed ontology evidence and documented limits | Request-time result only; not persisted |
| Doctor UI | Selection, invocation and presentation of the guardrail result | Doctor-only UI; does not approve evidence or publish recommendations |

Only relationships with exact reviewed status, literature evidence type, Type 2 Diabetes scope, the supported schema version, a non-empty evidence note and resolvable bibliography references can support clinical alerts. Candidate, rejected, unknown or incomplete evidence is excluded. Do not bulk-promote candidate relationships.

## Implementation map

| Area | File | Purpose |
|---|---|---|
| Doctor endpoint | `web/backend/app.py` | Doctor authentication, patient-assignment check and What-If guardrail route |
| Guardrail evaluation | `web/backend/services/kg_guardrail_service.py` | Saved snapshot validation, reviewed-edge gate, rule evaluation and limitation output |
| Clinical ontology reads | `web/backend/services/clinical_knowledge_graph_service.py` | Read-only Aura concepts and relationship metadata |
| Prediction-history subgraph | `web/backend/services/prediction_history_kg_service.py` | Adds recent Supabase predictions as ephemeral graph nodes; preserves missing engine metadata |
| Doctor UI | `web/frontend/src/components/PatientKnowledgeGraphPanel.tsx` | Prediction selection, authenticated action, result display and stale-request protection |
| Guardrail service/evidence tests | `web/backend/tests/test_kg_guardrail_service.py` | Forecast validation, evidence-gating and clinical limitation scenarios |
| Guardrail API boundary tests | `web/backend/tests/test_kg_guardrail_api.py` | HTTP authentication, assignment enforcement, request forwarding and error mapping |
| Prediction-history tests | `web/backend/tests/test_prediction_history_kg_service.py` | Prediction metadata and no-fabricated-engine regression tests |

## Evidence and reference documents

- [Neo4j clinical T2DM package README](../../knowledge_graph/clinical_t2dm_kg_pack_reconciled_clean/knowledge_graph/clinical_t2dm/README.md)
- [What-If guardrails API contract](../evidence/wp1-whatif-guardrails-contract.md)
- [Clinical guardrail test cases](../evidence/wp1-clinical-guardrail-test-cases.md)
- [Review record for the 42 ontology relationships](../evidence/wp1-kg-42-edge-review.md)
- [Live Aura baseline verification and ownership notes](../evidence/wp1-live-aura-baseline-verification.md)
- [Clinical KG overview and Aura usage](../clinical-knowledge-graph-aura.md)

## Verification record

**Baseline before the 19 December API-boundary tests:** [GitHub CI run #217](https://github.com/AA-4499/FYP-A-Sep-2026/actions/runs/50065479457) and [Vercel Preview run #123](https://github.com/AA-4499/FYP-A-Sep-2026/actions/runs/50065479509) both completed successfully for commit `9f493a23790279b4d9b7920e21eeae5f344e2711`. These runs predate the API test file added on 19 December and must not be treated as verification of that new test suite.

The frontend build reports an existing large-chunk warning (main JavaScript chunk approximately 1.77 MB before gzip); it did not fail the earlier build. CI and Preview success do not verify the shared Render API or live Aura graph. The new API boundary tests are awaiting their own CI result.

## Change history and collaboration

- Working branch: `KnowledgeGraph`. Continue implementation there; do not create a new branch for routine KG work.
- Keep `main` unchanged. Do not merge, retarget or deploy without the agreed review process.
- Do not modify shared Render resources or Aura data without explicit approval.
- Record every meaningful implementation, test, design decision and blocker in [SCRUM-75](https://health-management-platform.atlassian.net/browse/SCRUM-75), and update this page when the operational status or verification changes.
- Add concise code comments where they clarify a safety gate or trust boundary; keep this page as the group-facing handover rather than relying on chat history.

For questions or handover, start with this page and then follow the issue history in Jira.
