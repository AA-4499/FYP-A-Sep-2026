# Neo4j Aura Knowledge Graph integration

The Doctor Knowledge Graph workspace reads two graph views from one Neo4j Aura database.

- **Patient graph:** the selected patient's recorded diabetes type, comorbidities and complications, represented as a Patient node linked to Condition nodes.
- **Clinical concept graph:** shared `:MedicalConcept` nodes and their literature-linked relationships.

The browser never connects directly to Neo4j and never receives the Neo4j password. The Flask backend authenticates Doctor requests, checks the authenticated user's patient assignments, and then accesses Aura.

## Current Aura connection

Configure these variables on the Python backend (Render for the hosted application):

| Variable | Value |
| --- | --- |
| `CLINICAL_KG_NEO4J_URI` | `neo4j+s://e72f4649.databases.neo4j.io` |
| `CLINICAL_KG_NEO4J_USER` | `e72f4649` |
| `CLINICAL_KG_NEO4J_PASSWORD` | Use the newly rotated Aura database password |
| `CLINICAL_KG_NEO4J_DATABASE` | `neo4j` |

The Aura instance ID in the URI and username is not normally the database name. Aura instances use `neo4j` as the default user database. Use a different value only if the Aura console explicitly shows that a custom database exists in this instance.

The backend also accepts the standard Aura variable names `NEO4J_URI`, `NEO4J_USERNAME`, `NEO4J_PASSWORD` and `NEO4J_DATABASE`. The `CLINICAL_KG_*` names take priority over generic/local Neo4j values.

Configure the Aura password only as a backend secret. Do not commit it, put it into Vercel, or put it in any `VITE_*` variable. If it has ever been exposed, rotate it in Aura and restart/redeploy the backend after updating environment variables. The checked-in `.env.example` files intentionally contain placeholders.

The backend also requires `SUPABASE_URL` and a server-only `SUPABASE_SECRET_KEY` (an `sb_secret_...` key), or the legacy `SUPABASE_SERVICE_ROLE_KEY`. The code retains `SUPABASE_KEY` as a backwards-compatible alias, but its value must still be a server-only secret/service-role key. The `sb_publishable_...` key belongs only in the frontend configuration (`VITE_SUPABASE_ANON_KEY` or `VITE_SUPABASE_PUBLISHABLE_KEY`); the backend deliberately rejects a publishable key for server-side database access.

This service connects using the Bolt URI and the Neo4j Python driver. The Aura Query API URL and MCP URL are not used by this code path.

## Seed the new Aura instance

A newly created Aura instance starts empty; changing the URI does not copy data from the previous instance. The curated source package is checked into this branch at `knowledge_graph/clinical_t2dm_kg_pack_reconciled_clean/knowledge_graph/clinical_t2dm/`. Review its `README.md`, `EVIDENCE_REVIEW_NOTES.md`, `RELATIONSHIP_SEMANTICS.md`, `relationship_evidence_matrix.csv`, bibliography and audit/seed Cypher before any database operation. The package's source inventory contains 42 candidate relationship rows; this is not proof that the live Aura instance currently contains those 42 relationships. Historical counts from a prior audit must be rechecked against the configured live instance using read-only queries.

Do not use `knowledge_graph/seed_graph.py` to populate this shared clinical graph. That legacy scaffold creates patient-specific `Patient`, `Biomarker`, and `RiskFactor` nodes, whereas the integrated Doctor Knowledge Graph reads reusable `:MedicalConcept` nodes from Aura and composes each patient's graph in memory from Supabase.

After importing the reviewed concept package, run these queries separately in Aura Query to verify the target database and graph contents:

```cypher
MATCH (n:MedicalConcept)
RETURN count(n) AS medicalConcepts;
```

```cypher
MATCH (source:MedicalConcept)-[r]->(target:MedicalConcept)
RETURN count(r) AS conceptRelationships;
```

If either count is zero, the Clinical Concepts view can be empty even when the application successfully connects to Aura. Keep the imported catalogue curated and do not run broad cleanup/deletion queries against the shared instance.

## Doctor assignments and patient selection

The UI gets selectable patient IDs from `public.clinician_patient_assignments`. Each assignment row binds `clinician_id` to a `patient_id`. The backend independently validates the assignment before returning a selected patient's graph or analysis. It fails closed if the table cannot be read or the patient is not assigned.

Make sure:
1. The `public.clinician_patient_assignments` table and its row-level security policies exist.
2. The authenticated Doctor can read their own assignment rows.
3. Each Doctor has one row per patient they manage.
4. The configured Supabase backend credentials point at the same project where the app's patient records and assignments live.

The existing general patient directory and other dashboard authorization rules are controlled by Supabase policies. This KG-specific backend guard is not a substitute for reviewing policies on all patient-record endpoints.

## Patient graph details

The patient graph is composed on request from the authorised Supabase `patient_summary` record and shared Aura clinical concepts. Patient IDs, Patient nodes, Condition nodes, demographics, raw CGM traces and the complete patient summary are never written to Aura. The response includes a patient anchor, recorded-condition nodes, exact condition-to-concept matches, and one-hop clinical relationships connected to matched concepts. This patient-specific graph exists only in the API response/browser session; Aura remains the shared reusable concept store.

For condition extraction, the backend reads the selected summary's recorded fields, including diabetes type, comorbidities, and acute, macrovascular, and microvascular complications.

## Graph analysis and AI provider

The Doctor's Graph Analysis tab compares the selected patient's recorded condition nodes and server-derived glycemic signals against the shared clinical concept graph.

By default `KG_AI_PROVIDER=rules` produces an on-backend graph-grounded summary and deterministic recommendation draft. Only relationships with exact `evidenceStatus=reviewed` and the full Type 2 Diabetes/literature/schema/bibliography provenance gate can support reasoning. Candidate, rejected, missing or incomplete edges are excluded.

The Doctor analysis endpoint is:

```http
POST /api/doctor/patients/<patient_id>/knowledge-graph/analysis
Authorization: Bearer <Supabase access token>
Content-Type: application/json

{"contract_version":"1.0"}
```

The backend checks the Doctor's assignment before reading data. The request rejects any client-supplied `signals`; the browser cannot replace HbA1c, TIR, TBR, TAR or glucose values. After assignment verification, the backend reads only the requested patient's own CGM fields from Supabase using the server-only key, then returns aggregate `recordedCgmWindow` metadata to the Doctor UI.

### CGM assessment boundary

The implementation uses a full 14-day window and requires at least 70% occupied 15-minute intervals. It deduplicates timestamped observations, counts an interval once even when multiple high-frequency readings fall inside it, and never interpolates missing values. If the full span or coverage threshold is not met, CGM-derived metrics are withheld. If the window is more than 14 days old, the UI and analysis mark it as historical, not current.

The duration and data-availability gate follows the [ADA Standards of Care in Diabetes—2026, Section 6](https://diabetesjournals.org/care/article/49/Supplement_1/S132/163927/6-Glycemic-Goals-Hypoglycemia-and-Hyperglycemic/), which describes a 10–14-day CGM assessment with at least 70% active data. This repository uses 14 days. Its occupied-15-minute-interval measure is a software estimate from recorded samples, not device wear-time telemetry. The resulting TIR/TBR/TAR/mean/CV values are descriptive summaries, not personalised targets or treatment instructions.

### Optional OpenAI draft generation

The optional provider can return a clinician-facing analysis and a structured recommendation draft:

```dotenv
KG_AI_PROVIDER=openai
OPENAI_API_KEY=<your-own-server-side-key>
OPENAI_MODEL=gpt-5.4-mini
```

Never send the OpenAI key to the frontend or commit it. The backend sends no patient ID, demographics, raw CGM observations, exact sample timestamps, exact window start/end timestamps or observation counts. The model receives aggregate CGM metrics only when the server-side coverage gate passes, together with condition/concept context and reviewed relationship evidence.

The Responses API uses a strict JSON Schema and `store=false`. The backend independently validates each `sourceRefs` item against the source IDs on fully reviewed, bibliography-resolved relationships; concept-only citations and invented IDs are rejected. Categories and priorities are allowlisted, and any draft containing medication, insulin, dosage, prescription, drug-therapy or treatment wording is rejected. Candidate relationships never contribute.

The Doctor UI labels the result **AI-generated draft — Doctor review required**. The draft enters the editable Doctor recommendation manager; the model cannot approve, publish or send it. Only an explicit Doctor review/edit/publish action can make the recommendation visible in the Patient workspace. If no reviewed source is available or validation fails, no AI draft action is exposed.

The repository and `render.yaml` default to `KG_AI_PROVIDER=rules`; the OpenAI API key is an optional backend-only secret slot. Do not enable the optional provider until the team/project's privacy and governance requirements permit the external processing. Condition labels and aggregate health measurements remain sensitive health context even when identifiers are omitted. The analysis/draft is decision support for Doctor review, not a diagnosis or treatment plan.

**Verification boundary:** the AI request is exercised with mocked responses in CI; no live OpenAI call or provider configuration change is claimed. CGM/Supabase/Neo4j integration tests mock upstream systems; passing CI does not prove live Render, Supabase or Aura configuration.

## Shared deployment status — read-only audit, 19 December 2026

The dedicated Render KG API service `diabetes-digital-twin-kg-api` (`srv-dbgtspifngtc73b7jadg`) is configured to deploy from `main`, with the current live deploy at `6250a2761759be70a019bbfe6712dcd32099c390`. The companion `diabetes-digital-twin-api` service (`srv-dbecccnb9u1s7397pk70`) is configured for `TrainingModel` and was observed suspended. The server-derived CGM analysis endpoint and optional AI recommendation path on `KnowledgeGraph` are therefore not confirmed deployed to the shared hosted API.

A connector branch-target mistake briefly triggered an auto-deploy of detached commit `055a87725c1723856750264c576794111e8ec9f5` to the KG API. The branch was restored to the previously verified `main` SHA using an expected-head check; the temporary deployment is deactivated and the current live deployment is back on `6250a276...`. The detached commit contained only the first CGM service/test files, not the later endpoint integration. No Render service settings, environment values or infrastructure were manually changed. Do not switch the service to `KnowledgeGraph` or deploy this work without the service owner's/group leader's explicit approval.

A passing GitHub CI or Vercel Preview verifies repository tests/builds only. It does not prove live Render, Supabase or Aura configuration. The current API code, OpenAI provider configuration and RLS migration require authorised staging/UAT before release.

## Endpoints to verify

| Endpoint | Expected purpose |
| --- | --- |
| `GET /api/health` | Backend liveness |
| `GET /api/doctor/assigned-patients` | Patient IDs assigned to the current Doctor |
| `GET /api/doctor/knowledge-graph` | Shared clinical concepts and relationships |
| `GET /api/doctor/patients/<patient_id>/knowledge-graph` | Selected assigned patient's condition graph |
| `POST /api/doctor/patients/<patient_id>/knowledge-graph/analysis` | Assignment-scoped Graph Analysis using server-derived CGM coverage; accepts only `contract_version`, never browser-supplied clinical signals |

Backend unit tests mock Neo4j and Supabase. Passing CI validates the code paths and access checks but does not prove that live Aura credentials, seed data, Supabase assignments, or deployment environment variables are configured correctly.
