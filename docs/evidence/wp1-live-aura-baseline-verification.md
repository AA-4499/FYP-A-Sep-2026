# WP1 — Live Neo4j Aura baseline verification

**Date:** 17 December 2026  
**Branch:** `KnowledgeGraph`  
**Jira tracking:** [SCRUM-75 — Implement Doctor Knowledge Graph Enhancements](https://health-management-platform.atlassian.net/browse/SCRUM-75)  
**Scope:** Phase 0 only — verify existing Aura integration and establish a safe live-graph baseline.

## 1. Outcome

**The Aura integration is present in the repository. The live Aura database has not yet been independently verified in this session.**

This distinction is important: the code, UI and read-only queries exist, but source inspection and CI do not prove that the hosted backend can authenticate to the currently intended Aura instance or that the instance contains the expected graph.

No Aura writes, status changes, cleanup, migrations, reseeding or approvals were performed.

## 1A. Neo4j ownership clarification

On 17 December 2026, Elijah confirmed that he personally manages and operates the project's Neo4j Aura instance. Other group members have access, but have not carried out the Neo4j work. Future operational verification and graph-state questions should therefore be coordinated directly with the owner rather than delegated to another teammate.

The owner also identified the checked-in `knowledge_graph/clinical_t2dm_kg_pack_reconciled_clean/knowledge_graph/clinical_t2dm/` directory as the repository reference for the Neo4j work completed so far. Its catalogues, evidence notes, Cypher audit/verification queries, migration scripts and AI handoff describe the intended graph model and operations. The repository package is a source artefact; it does not by itself prove the current contents of the hosted Aura database.

This clarification corrects ownership attribution only. It does not replace a current, owner-run read-only audit or change the historical 23 October audit counts.

## 2. Existing integration confirmed from source

The following path is present on `KnowledgeGraph`:

1. The Doctor frontend's `ClinicalOntologyView.tsx` calls `GET /api/doctor/knowledge-graph`.
2. The Flask API protects this route with Doctor authentication.
3. `clinical_knowledge_graph_service.py` creates a Neo4j driver using backend environment variables, requires a password, verifies connectivity, and reads `:MedicalConcept` nodes and relationships with a read transaction.
4. The service does not issue writes. The shared Aura graph is intended to hold reusable clinical concepts; selected patient-specific context is composed from Supabase separately.

Key source files:

- [Aura integration guide](https://github.com/AA-4499/FYP-A-Sep-2026/blob/KnowledgeGraph/docs/clinical-knowledge-graph-aura.md)
- [Clinical graph service](https://github.com/AA-4499/FYP-A-Sep-2026/blob/KnowledgeGraph/web/backend/services/clinical_knowledge_graph_service.py)
- [Doctor graph API route](https://github.com/AA-4499/FYP-A-Sep-2026/blob/KnowledgeGraph/web/backend/app.py)
- [Clinical ontology frontend](https://github.com/AA-4499/FYP-A-Sep-2026/blob/KnowledgeGraph/web/frontend/src/components/ClinicalOntologyView.tsx)

## 3. Historical and checked-in evidence

The package's `AUDIT_RECONCILIATION.md` records a **read-only audit dated 23 October 2026** that reported 45 `:MedicalConcept` nodes and 42 concept-to-concept relationships. It also recorded additional patient/event/measurement labels and 11 existing-only versus 11 proposed-only relationship triples when compared with the proposed target catalogue.

These are historical supplied results. They must **not** be presented as the current live Aura count until rerun against the currently configured instance.

The checked-in candidate package contains 42 proposed relationships. Its README says the package has not been run against Aura. The 42 candidate rows are not proof of live graph contents.

## 4. Runtime verification attempted

The public application and Render backend endpoints could not be retrieved by the available web/runtime access in this session. The attempted checks were:

- `GET https://diabetes-digital-twin-kg-api.onrender.com/api/health`
- `GET https://diabetes-digital-twin-kg-api.onrender.com/api/doctor/knowledge-graph`
- Open the public Vercel frontend.

These requests failed at the network-access layer before an HTTP response could be inspected. Therefore there is no verified HTTP status, current deployment commit, Aura handshake result or authenticated graph payload from this attempt. This is a tooling/network access limitation, not evidence that the deployment is down.

No credentials were requested or exposed. The Aura password must remain in Render's server-side environment, not Vercel or GitHub.

## 5. Read-only baseline procedure

The repository already contains the audit suite under:

`knowledge_graph/clinical_t2dm_kg_pack_reconciled_clean/knowledge_graph/clinical_t2dm/cypher/audit/`

Run each file separately against the intended Aura database, in this order:

| File | What it checks |
|---|---|
| `00_server_version.cypher` | Neo4j/Aura server version |
| `01_node_label_counts.cypher` | Existing node labels and counts |
| `02_relationship_type_counts.cypher` | Existing relationship types and counts |
| `03_medical_concept_inventory.cypher` | Clinical concept names and metadata |
| `04_medical_relationship_inventory.cypher` | Clinical relationship direction and provenance |
| `05_duplicate_concept_names.cypher` | Duplicate/missing concept names; expected zero rows |
| `06_type1_nodes_and_links.cypher` | Type 1 markers and linked records; run privately because output may contain health-related data |
| `07_nonconcept_node_inventory.cypher` | Counts of all nodes outside the intended concept-only schema |
| `08_constraint_inventory.cypher` | Existing constraints |
| `09_relationships_missing_sources.cypher` | Relationships missing source/evidence notes |
| `10_guardrail_evidence_status_inventory.cypher` | Counts of clinical relationships by evidence status |
| `11_guardrail_relationship_inventory.cypher` | Detailed clinical relationship review queue |
| `12_reviewed_relationships_missing_metadata.cypher` | Any reviewed edge missing source IDs, evidence note or scope |
| `13_duplicate_medical_relationships.cypher` | Duplicate source-predicate-target triples |
| `14_medical_relationships_missing_scope.cypher` | Missing or non-T2D relationship scope |
| `15_medical_relationships_missing_schema_version.cypher` | Missing relationship schema version |

The additional queries 11–15 are read-only checks prepared for this verification. They do not mutate Aura.

## 6. Interpretation and stop conditions

- Confirm the Aura instance/database identity before interpreting any results.
- Do not run migration, deletion, cleanup, seed or review-approval Cypher as part of this baseline step.
- A non-zero duplicate concept-name result is a stop condition.
- Any non-concept nodes must be classified before anyone proposes cleanup. The intended concept-only graph boundary does not authorize deleting existing records.
- Any relationship missing evidence, scope or schema information stays excluded from automated clinical reasoning.
- Do not mark all candidate relationships as reviewed.
- If queries return patient identifiers, clinical readings or other health-related content, retain that output privately. Share summary counts and redacted findings only; never commit raw graph exports to GitHub or paste patient data into Jira.


## 8. Deployment branch compatibility check

The current GitHub branch comparison is:

- `main`: `6250a2761759be70a019bbfe6712dcd32099c390` (4 Dec).
- `TrainingModel`: `1bca361ed4eb307f8b91627ce901c93f963d212f` (28 Nov); the branch is 1 commit ahead and 26 commits behind `main`.
- `KnowledgeGraph`: this verification branch, 21 commits ahead and 0 behind `main` at the time of this report.

Source inspection confirms that `TrainingModel` contains the Aura graph service and Doctor-only graph endpoint. However, both `TrainingModel` and current `main` still default a missing relationship scope to `Type 2 Diabetes` in `clinical_knowledge_graph_service.py`. That can make an edge with no stored scope appear T2D-scoped in the API response.

The current `KnowledgeGraph` branch removes that fallback and preserves missing scope as empty. The guardrail service also requires an explicit T2D scope before an edge is eligible for a rule.

The Render dashboard's current deployment branch and deployed commit were not accessible during this check. A prior setup view had shown the KG API service on `TrainingModel`; treat that as a historical configuration clue only, not confirmation of today's deployment. Before accepting live graph results, verify the active Render branch/commit and plan to deploy the explicit-scope hardening through the team's normal review process.

Relevant source comparisons:
- [TrainingModel Aura graph service](https://github.com/AA-4499/FYP-A-Sep-2026/blob/TrainingModel/web/backend/services/clinical_knowledge_graph_service.py)
- [main Aura graph service](https://github.com/AA-4499/FYP-A-Sep-2026/blob/main/web/backend/services/clinical_knowledge_graph_service.py)
- [KnowledgeGraph Aura graph service](https://github.com/AA-4499/FYP-A-Sep-2026/blob/KnowledgeGraph/web/backend/services/clinical_knowledge_graph_service.py)

## 10. Render shared-workspace read-only inspection

**Inspection date:** 17 December 2026  
**Access mode:** Read-only. No service settings, environment variables, deploys, databases, or running instances were changed.

The connected Render account exposed one team workspace, My Workspace. The resource inventory returned 10 services and no Render Postgres or Key Value instances. Only the FYP-related services were inspected in detail.

### Dedicated KG API

- Service: `diabetes-digital-twin-kg-api`
- URL: `https://diabetes-digital-twin-kg-api.onrender.com`
- Configured source branch: `main`
- Auto deploy: enabled on commit
- Latest deploy status: `live`
- Deployed commit: `6250a2761759be70a019bbfe6712dcd32099c390` (4 Dec 2026)
- Service region: Singapore; plan: free; one instance.

This establishes that the dedicated KG API is configured to deploy from `main`, not `KnowledgeGraph`. The current branch's scope-fallback hardening is therefore not present in this deployed commit.

### Other FYP-related services

| Service | Configured branch | Latest observed state |
|---|---|---|
| `diabetes-digital-twin-api-ra6x` | `TrainingModel` | Live at `1bca361ed4eb307f8b91627ce901c93f963d212f` (28 Nov 2026) |
| `FYP-A-Sep-2026` | `TrainingModel` | Active; latest deploy at the same 28 Nov commit |
| `diabetes-digital-twin-frontend-ra6x` | `TrainingModel` | Active static site |
| `diabetes-digital-twin-api` | `TrainingModel` | Suspended by a user |
| `diabetes-digital-twin-frontend` | `TrainingModel` | Suspended by a user |
| `FYP-A-Sep-2026-1` | `main` | Suspended by a user |

Suspended services were not resumed or otherwise touched. The other non-FYP services in the shared workspace were not inspected.

### Operational telemetry

- The latest dedicated KG API deploy is marked `live`.
- Error logs for the last seven days returned no entries.
- Request logs returned no entries.
- Metrics queries returned empty series.
- The recent service-event query returned no events.

These empty telemetry responses are inconclusive. They do not prove that the service has no traffic, that the application is fully healthy, or that Aura connectivity succeeds.

The public web retrieval tool could not access the Render health URL. The Doctor graph endpoint is authenticated, so no unauthenticated graph payload was attempted. No direct Aura database query was executed.

### Safety and next step

- No environment-variable values or Neo4j credentials were requested or read.
- No patient data or raw graph exports were retrieved.
- No Render configuration, deploy, service state or database was changed.
- Do not change the shared KG API branch or trigger a deployment as part of this audit. Any deployment of the `KnowledgeGraph` hardening must be reviewed and explicitly approved by the group leader through the normal PR process.

Phase 0 now has confirmed Render service identity and configured source branches. **Live Aura graph contents and authenticated Aura connectivity remain unverified.**

## 11. Remaining evidence needed to close Phase 0

The live baseline can be marked complete only after:

1. A maintainer verifies the active Render API deployment and its configured backend branch/commit.
2. An authorised Doctor session confirms the existing API route responds.
3. An authorised Aura user runs the read-only audit suite against the intended database.
4. The team records the returned version, label counts, relationship counts, duplicate checks, constraint inventory and evidence-status summary.
5. The result is compared with the 23 October audit and the checked-in candidate package.

Until these checks are available, the correct status remains **source integration confirmed; live Aura verification pending**.
