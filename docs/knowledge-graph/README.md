# Knowledge Graph implementation and team handover

**Owner:** KnowledgeGraph workstream  
**Working branch:** `KnowledgeGraph`  
**Jira tracker:** [SCRUM-75 — Implement Doctor Knowledge Graph Enhancements](https://health-management-platform.atlassian.net/browse/SCRUM-75)  
**Last maintained:** 17 December 2026
**Branch and review status:** use the [KnowledgeGraph branch comparison](https://github.com/AA-4499/FYP-A-Sep-2026/compare/main...KnowledgeGraph) and [SCRUM-75](https://health-management-platform.atlassian.net/browse/SCRUM-75) for the latest ahead/behind count and work record. PR #12 and PR #13 are separate open workstreams and were not modified by this work. Re-check branch status before proposing a merge.

This is the entry point for the clinical Knowledge Graph implementation, architecture decisions, review evidence, API contract, test evidence and Doctor-side integration. Start here before changing the KG service, the ontology package or the Doctor UI.

## Current implementation status

The current working branch contains the evidence-gated What-If guardrail service and its Doctor-side UI integration.

- The Doctor can select a saved prediction-history node and evaluate its saved What-If scenario from the prediction details dialog or the prediction inspector.
- The UI only enables evaluation when the stored prediction has an explicit `engine = "gru"`, a valid UUID identifier and `scenario_enabled = true`.
- The browser sends only `contract_version` and `prediction_id`. The backend checks Doctor authentication and patient assignment, then fetches the saved record by both prediction ID and patient ID.
- Results distinguish review-required signals, evidence gaps, model/coverage notices and limitations. No alert is not a safety clearance.
- Missing engine metadata is preserved as missing; it is not defaulted to GRU.
- This is a research-workbench signal display. It does not diagnose, prescribe treatment or medication, save a recommendation, approve a graph edge or write patient/prediction data to Aura.

**Deployment boundary:** the Render KG API was last inspected read-only on 17 December 2026 and was configured to deploy from `main`, not `KnowledgeGraph`. The new backend guardrail endpoint is therefore not confirmed as deployed to the shared Render API. A successful Vercel Preview build/deploy is not a production rollout. Do not change shared Render settings or deploy this branch without the group leader's approval and normal review flow.

**Aura boundary:** the linked Neo4j package is the repository reference for the work. Repository notes are not proof of the live Aura contents. No Aura data was changed or approved as part of this integration. The live Aura graph has not been runtime-verified as part of this UI change.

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
| Guardrail tests | `web/backend/tests/test_kg_guardrail_service.py` | API/service safety and evidence-gating scenarios |
| Prediction-history tests | `web/backend/tests/test_prediction_history_kg_service.py` | Prediction metadata and no-fabricated-engine regression tests |

## Evidence and reference documents

- [Neo4j clinical T2DM package README](../../knowledge_graph/clinical_t2dm_kg_pack_reconciled_clean/knowledge_graph/clinical_t2dm/README.md)
- [What-If guardrails API contract](../evidence/wp1-whatif-guardrails-contract.md)
- [Clinical guardrail test cases](../evidence/wp1-clinical-guardrail-test-cases.md)
- [Review record for the 42 ontology relationships](../evidence/wp1-kg-42-edge-review.md)
- [Live Aura baseline verification and ownership notes](../evidence/wp1-live-aura-baseline-verification.md)
- [Clinical KG overview and Aura usage](../clinical-knowledge-graph-aura.md)

## Verification record

The latest completed checks cover both the prediction-detail-dialog action and the group-facing documentation updates:

- [GitHub CI run #213](https://github.com/AA-4499/FYP-A-Sep-2026/actions/runs/50064908578): passed after the prediction-detail-dialog action was added — 205 backend tests passed; frontend TypeScript check passed; 306 frontend unit tests passed; frontend production build passed.
- [Vercel Preview run #119](https://github.com/AA-4499/FYP-A-Sep-2026/actions/runs/50064908581): passed for the UI integration — Preview only, not a production deployment.
- [GitHub CI run #215](https://github.com/AA-4499/FYP-A-Sep-2026/actions/runs/50065032576): passed on the documentation/README revision — 205 backend tests passed; frontend TypeScript check passed; 306 frontend unit tests passed; frontend production build passed.
- [Vercel Preview run #121](https://github.com/AA-4499/FYP-A-Sep-2026/actions/runs/50065032646): passed on the documentation/README revision — Preview only, not a production deployment.

The frontend build reports an existing large-chunk warning (main JavaScript chunk approximately 1.77 MB before gzip); it did not fail the build. CI and Preview success do not verify the shared Render API or live Aura graph.

## Change history and collaboration

- Working branch: `KnowledgeGraph`. Continue implementation there; do not create a new branch for routine KG work.
- Keep `main` unchanged. Do not merge, retarget or deploy without the agreed review process.
- Do not modify shared Render resources or Aura data without explicit approval.
- Record every meaningful implementation, test, design decision and blocker in [SCRUM-75](https://health-management-platform.atlassian.net/browse/SCRUM-75), and update this page when the operational status or verification changes.
- Add concise code comments where they clarify a safety gate or trust boundary; keep this page as the group-facing handover rather than relying on chat history.

For questions or handover, start with this page and then follow the issue history in Jira.
