# 3-Month Pre-FYP-B Execution Plan (Dec 2026 – Feb 2027)

**Repository:** `AA-4499/FYP-A-Sep-2026` (Swinburne University of Technology Sarawak)  
**Repositioned Identity:** **Clinical AI & Explainable AI (XAI) Research Workbench for Type 2 Diabetes**  
**Revision:** 8 Dec 2026 — roles realigned to FYP-A sprint records; Andy's handle corrected to `@AA-49`; replay redesigned without cron.  
**Planning Window:** 12 Weeks — **Tue 8 Dec 2026 (W1) to Sun 28 Feb 2027 (W12)**  
**Governing Truth & Strategy Sources:** [docs/deployment-truth.md](../deployment-truth.md), [docs/strategy/README.md](../strategy/README.md), [docs/strategy/01-market-and-cgm-review.md](../strategy/01-market-and-cgm-review.md), [docs/strategy/02-kg-guardrails-and-3month-roadmap.md](../strategy/02-kg-guardrails-and-3month-roadmap.md), [docs/strategy/03-technical-clarity-and-report-fixes.md](../strategy/03-technical-clarity-and-report-fixes.md).

> [!IMPORTANT]
> **File Path Legend:** Throughout this document, paths marked **`[Planned]`** do not yet exist on disk and will be created under the named Work Package. Unmarked paths are verified existing files in the repository.

---

## 1. Overview, Positioning & Combined Scope

### 1.1 Strategic Repositioning
Following showcase feedback from **Borneo Medical Centre (BMC)**, an external **Research Reviewer**, and **Dr. Jackson**, `FYP-A-Sep-2026` stops pitching itself as a consumer CGM companion app or 3D organ twin and commits strictly to its verified identity: an open, privacy-preserving **Clinical AI & XAI Research Workbench for Type 2 Diabetes**.

### 1.2 Combined 3-Month Pre-FYP-B Scope (Track A + Time-Shifted CGM Replay)
This 12-week plan combines **Track A** from [docs/strategy/02-kg-guardrails-and-3month-roadmap.md](../strategy/02-kg-guardrails-and-3month-roadmap.md) with a **time-shifted CGM research replay** in Supabase:

1. **KG-Grounded Clinical Guardrails (`WP-1`):** Close the silo between the What-If GRU+XAI simulator and the Neo4j Aura `:MedicalConcept` Knowledge Graph (`37` concepts, `42` relationships currently marked `candidate_for_review` in `knowledge_graph/clinical_t2dm_kg_pack_reconciled_clean/knowledge_graph/clinical_t2dm/relationship_catalog.json`). Curate `evidenceStatus = "reviewed"` safety edges via `kg_reviewer` $\rightarrow$ `kg_curator` governance and enforce fail-closed rules `G1–G4` in `web/backend/services/kg_guardrail_service.py` `[Planned]`.
2. **Time-Shifted CGM Research Replay (`WP-2`):** Preload de-identified retrospective **ShanghaiT2DM / CGMacros (Libre native 15-min)** research-archive glucose series once into dedicated replay tables, with timestamps shifted onto the live clock, and reveal one 15-minute point at a time through a view/RPC (`ts <= now()`). This keeps AGP/monitoring views and forecast readiness moving without a cron job and without writing to `public.patient_detail` (Section 6).
   - **Strict Non-Hardware Framing:** This pipeline replays **de-identified public research archives** on a simulated clock. It is **NOT** commercial CGM sensor hardware, **NOT** Bluetooth/cloud telemetry from Dexcom/Abbott/Medtronic, and **NOT** live hospital EHR/HIS integration.
3. **Grouped Temporal LIME & Multi-Horizon XAI (`WP-3` & `WP-4`):**
   - **Exact Grouped Shapley is ALREADY BUILT** in `models/xai/gru_shap.py` ($2^7=128$ coalitions for Standard v3; $2^9=512$ coalitions for Integrated v3), `web/backend/services/gru_shap_service.py`, `web/frontend/src/lib/exactShapley.ts`, and `web/frontend/src/lib/conditionalPrediction.worker.ts` (zero-error exact additivity). We credit it accurately as existing baseline work and never double-count it as new FYP-B work.
   - **Grouped Temporal LIME (`models/xai/gru_lime.py` `[Planned]`)** is the **planned** FYP-B addition over the identical 7/9 clinical feature groups, enabling side-by-side SHAP-vs-LIME consensus, multi-horizon attribution profiles (`+60`, `+180`, `+360` min), and empirical faithfulness benchmarks (`deletion AUC`, `Spearman rho`, `local weighted R^2`) across $\ge 100$ held-out test windows.
4. **Doctor/Researcher Workbench UI & Ops Hardening (`WP-5` & `WP-6`):** Surface `WhatIfGuardrailBanner.tsx` `[Planned]`, `XaiComparisonPanel.tsx` `[Planned]`, replay status indicators, and Admin replay controls while preserving strict role-based auth (`@require_auth`, `clinician_patient_assignments`), Supabase RLS boundaries, and zero-PHI Neo4j Aura isolation.
5. **Report Alignment, Small-N Usability Study & Pre-FYP-B Closeout (`WP-7`):** Rebuild the Sprint 3 report (`Sprint3_With_Figures.docx` $\rightarrow$ FYP-B report) with the verified 7-stage model progression (`models/evaluation/`), GRU-vs-LSTM rationale, active/gated/planned algorithm inventory, and findings from a $N \ge 5$ academic/clinician-advisor usability & trust-calibration study.

### 1.3 Non-Negotiable Scientific Integrity & `deployment-truth.md` Rules
Every member's code, PRs, UI labels, and report text must satisfy [docs/deployment-truth.md](../deployment-truth.md) and [docs/strategy/03-technical-clarity-and-report-fixes.md](../strategy/03-technical-clarity-and-report-fixes.md):
- **Zero unmeasured ML claims:** `auroc`, `xgboost`, and `bilstm` must NEVER appear as implemented capabilities (`grep -ri "auroc\|xgboost\|bilstm" web/backend` must return empty).
- **No heuristic mislabeling as SHAP:** `web/backend/services/xai_service.py` (`0.380` linear stub) must remain gated at `HTTP 501` and explicitly labeled `"not SHAP"`; only `gru_shap.py`, `gru_shap_service.py`, and `exactShapley.ts` are Exact Grouped Shapley.
- **Keep 7 legacy heuristic endpoints gated at `HTTP 501`:** `/timeline`, `/risk-assessment`, `/xai-explanation`, `/insights`, `/digital-twin`, `/simulate`, `/report` in `web/backend/app.py` remain `available: false`, and `web/frontend/src/components/DigitalTwinView.tsx` remains unwired.
- **Explicit confounding & encoding honesty:** Document observational treatment-selection confounding ([docs/conditional-model-audit.md](../conditional-model-audit.md)), generic `1.00–7.74` MET activity encoding ([docs/integrated-v3-activity.md](../integrated-v3-activity.md)), and non-causal research-replay framing.
- **Track B (6–12 months) remains out of scope:** No CRN/G-Net/biophysical ODE training, no IRB clinical trials, no live Borneo Medical Centre EHR integration, no commercial CGM hardware APIs, and no Malaysian food-table retraining during W1–W12.

---

## 2. Team Roster, GitHub Handles, Availability & Domain Ownership

> [!NOTE]
> **Revised 8 Dec 2026.** Roles now follow each member's FYP-A sprint record: Fa Zhen led the GRU forecasting model and What-If simulator, Boon led security/auth/admin, Jody led Supabase data, the food catalog and AGP views, Elijah led KG and CGMacros curation, and Andy led integration and CI. `AA-4499` is the GitHub **organization** that owns the repository; Andy's personal account is `@AA-49`.

| Member | GitHub Handle | Active Window | Role & Primary Domain Ownership | Day-0 Account Check |
| :--- | :--- | :--- | :--- | :--- |
| **Andy** | `@AA-49` | **W1–W12** | **Project Lead, Integration, CI & Merger.** Owns `WP-0` governance, `WP-7` report architecture and the usability study (including the ethics application), the backend `gru_lime_service.py` + `/xai-compare` integration (`WP-3` integration slice), Month-1/Month-2 integration freezes, and merges into `main`. | None needed: commits already resolve to `AA-49` via `79554257+AA-49@users.noreply.github.com`. |
| **Elijah** | `@elijahtan05-eng` | **W1–W12** | **Neo4j Aura KG & Guardrail Lead (`WP-1`).** Owns reviewed-edge curation, `kg_guardrail_service.py` `[Planned]`, `POST /api/doctor/patients/<patient_id>/whatif-guardrails`, the `G1–G4` clinical-vignette fixtures and tests, KG provenance payload, and the zero-PHI Aura audit. Primary reviewer of Andy's PRs. | None needed. |
| **Fa Zhen** | `@FZhen2450` | **W1–W12** | **XAI Lead (`WP-3` algorithm + `WP-4` benchmarks).** Owns the Grouped Temporal LIME contract, `models/xai/gru_lime.py` `[Planned]`, browser parity `groupedLime.ts` `[Planned]`, `compare_xai.py` `[Planned]`, the ≥100 held-out window faithfulness/stability benchmark, and the XAI sections of the FYP-B report. | Commits from `104400141@students.swinburne.edu.my` already resolve to `FZhen2450`. Only task: move any fork-only work onto branches of `AA-4499/FYP-A-Sep-2026`. |
| **Boon** | `@bjitheng` | **W5–W12** (from Mon 4 Jan 2027). No December tasks. | **Auth, Admin & Ops Lead (`WP-6`).** Owns `/xai-compare` and `/whatif-guardrails` auth hardening, Admin replay controls, `WhatIfGuardrailBanner.tsx` `[Planned]` (Doctor-only UI), Supabase RLS/anon-key audits, and Render/Vercel `deployment-truth.md` checks. | Account setting only (can be done any time, ideally in W1): commits from `boonjitheng05@gmail.com` currently resolve to GitHub user `yheng05`, not `bjitheng`. Verify both emails on the one account Boon will keep. |
| **Jody** | `@jody-05` | **W5–W12** (from Mon 4 Jan 2027). No December tasks. | **Replay Data & Workbench UI Lead (`WP-2` + `WP-5`).** Owns the time-shifted CGM replay tables/view/RPC and preload script, `LiveReplayStatusBadge.tsx` `[Planned]`, auto-refreshing CGM/AGP views, and `XaiComparisonPanel.tsx` `[Planned]`. | Account setting only: verify `jodylaw0714@gmail.com` on `jody-05` so past commits are credited. |

**Merge policy.** Andy (`@AA-49`) merges approved PRs. The approving reviewer may merge instead only under the 48-hour fallback, whose exact conditions are in [CONTRIBUTING.md §4.1](../../CONTRIBUTING.md#41-merge-authority) (approval on the current head, all checks green, no open change requests, Andy pinged 48 h earlier with no reply, not stacked on an unmerged PR). Andy's own PRs are approved by Elijah (or by Fa Zhen for `models/xai/` work) and are never self-approved.

---

## 3. Work-Package Architecture (`WP-0`–`WP-7`) & Contract-First Dependencies

### 3.1 Work-Package Definitions

| WP ID | Title | Primary Owner | Reviewer (1 approval required) | Active Weeks | Core Scope & Contract Output |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **WP-0** | **Day-0 Governance** | `@AA-49` | `@elijahtan05-eng` | W1, W4, W5 | `CODEOWNERS`, PR/issue templates, CI hygiene job, `main` ruleset, fork-to-branch move, W5 onboarding brief. |
| **WP-1** | **KG Evidence Curation & Guardrail Backend** | `@elijahtan05-eng` | `@AA-49` (W1–W4), `@bjitheng` (W5+) | W1–W10 | Audit the 42 edges in `relationship_catalog.json`; promote core + 6–10 safety edges to `evidenceStatus="reviewed"`; build `kg_guardrail_service.py` `[Planned]` (`G1–G4`, fail-closed) + `POST /whatif-guardrails`; own the `G1–G4` vignette fixtures/tests; KG provenance + zero-PHI audit. |
| **WP-2** | **Time-Shifted CGM Research Replay** | `@AA-49` (contract, W2) → `@jody-05` (build, W5+) | `@AA-49` / `@bjitheng` | W2, W5–W9 | De-identified ShanghaiT2DM / CGMacros (Libre native 15-min) series preloaded once with shifted timestamps into a dedicated replay table, exposed through a view/RPC that returns only rows with `ts <= now()`. **No cron, no writes to `public.patient_detail`.** See Section 6. |
| **WP-3** | **Grouped Temporal LIME & Multi-Horizon XAI** | `@FZhen2450` (algorithm, browser parity) / `@AA-49` (backend service + route) | `@AA-49` for Fa Zhen's PRs; `@FZhen2450` for Andy's | W1–W9 | Freeze LIME JSON contract; build `models/xai/gru_lime.py` `[Planned]` over the identical 7/9 `FeatureGroup` masks in `models/xai/gru_shap.py`; multi-horizon (`+60/+180/+360`); `gru_lime_service.py` `[Planned]` + `/xai-compare`; browser `groupedLime.ts` `[Planned]` parity. |
| **WP-4** | **XAI Faithfulness Benchmarks** | `@FZhen2450` | `@AA-49` / `@elijahtan05-eng` | W4, W6–W9 | `models/xai/compare_xai.py` `[Planned]`; ≥100 held-out window SHAP-vs-LIME benchmark (Spearman ρ, Top-3 overlap, sign agreement, deletion AUC, local R², 5-seed stability, latency). |
| **WP-5** | **Workbench XAI & Replay UI** | `@jody-05` (replay UI, XAI panel) / `@bjitheng` (guardrail banner) | `@bjitheng` ↔ `@jody-05`, `@AA-49` backup | W5–W12 | `LiveReplayStatusBadge.tsx`, auto-refreshing CGM/AGP, `XaiComparisonPanel.tsx`, `WhatIfGuardrailBanner.tsx` (Doctor-only), Doctor KG provenance highlighting. |
| **WP-6** | **Auth, Admin Replay Controls & Ops** | `@bjitheng` | `@elijahtan05-eng` / `@AA-49` | W5–W12 | Harden `/xai-compare` + `/whatif-guardrails`; Admin pause/resume/reset of replay streams (anchor updates, audited); RLS/anon-key audit; Render/Vercel `deployment-truth.md` probes. |
| **WP-7** | **FYP-B Report, Ethics, Usability Study & Closeout** | `@AA-49` (lead) / `@FZhen2450` (XAI sections) | `@elijahtan05-eng` | W1–W4, W7–W12 | Ethics application (W1–W2), Sprint 3 → FYP-B report rebuild, N ≥ 5 academic/clinician usability & trust-calibration study, `docs/evidence/` archive, W12 closeout. |

### 3.2 Contract-First Dependency Graph

```mermaid
flowchart LR
    WP0["WP-0: Governance (W1)"]
    ETH["WP-7: Ethics application (W1-W2)"]
    C1["WP-1 Contract: reviewed edges +\n/whatif-guardrails JSON (W1-W2)"]
    C2["WP-2 Contract: replay table + view/RPC (W2)"]
    C3["WP-3 Contract: Grouped LIME JSON (W1-W2)"]
    I1["WP-1 Impl: kg_guardrail_service.py (W3-W6)"]
    I2["WP-2 Impl: replay SQL + preload (W5-W6)"]
    I3["WP-3 Impl: gru_lime.py (W3-W5), service (W6), browser (W7)"]
    WP4["WP-4: compare_xai + 100-window benchmark (W4, W6-W9)"]
    WP5["WP-5: Replay UI, XAI panel, guardrail banner (W5-W11)"]
    WP6["WP-6: Auth, admin replay controls, RLS (W5-W11)"]
    WP7["WP-7: Report, study (W10), closeout (W12)"]
    WP0 --> C1 & C2 & C3
    C1 --> I1
    C2 --> I2
    C3 --> I3
    C3 -. mock JSON .-> WP5
    I1 --> WP5 & WP6
    I2 --> WP5 & WP6
    I3 --> WP4 & WP5
    ETH --> WP7
    WP4 --> WP7
    WP5 --> WP7
    WP6 --> WP7
```

---

## 4. Master 12-Week Schedule (`W1`–`W12`)

**Branch naming:** `feature/wp-N-<topic>`, `fix/wp-N-<issue>`, `docs/<topic>`, `research/<topic>` (see [CONTRIBUTING.md](../../CONTRIBUTING.md)).

**Reading the tables:** one row per member per week = one tracked PR (or a sign-off comment where stated). "Reviewer" is the one required approval; Andy merges per Section 2.

### Month 1 — December 2026 (Andy, Elijah, Fa Zhen; Boon & Jody have no tasks)

#### Week 1: Tue 8 Dec – Sun 13 Dec 2026 *(Kickoff, governance, contracts, ethics)*
| Member | WP | Tasks | Target Files | Branch | Reviewer |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Andy | WP-0, WP-7 | Land the governance pack (CODEOWNERS, templates, CI hygiene job); configure the `main` ruleset (Section 7.3); open Master + WP issues. Confirm with the supervisor whether the usability study needs Swinburne human-research ethics clearance and start the application if so. | `.github/*`, `CONTRIBUTING.md`, `docs/planning/*` | `docs/wp-0-governance-pack` | Elijah |
| Elijah | WP-1 | Read-only audit of all 42 `candidate_for_review` edges against `references.json` and `relationship_evidence_matrix.csv`; verify live Aura `:MedicalConcept` counts; draft the `G1–G4` rule interface and the `/whatif-guardrails` JSON contract. | `.../clinical_t2dm/EVIDENCE_REVIEW_NOTES.md`, `.../relationship_evidence_matrix.csv`, `docs/planning/guardrail-api-contract.md` `[Planned]` | `feature/wp-1-kg-audit-and-guardrail-contract` | Andy |
| Fa Zhen | WP-0, WP-3 | Move any fork-only work onto branches of `AA-4499/FYP-A-Sep-2026`. Write the **Grouped Temporal LIME design & JSON contract** aligned 1-to-1 with the 7 Standard (`input_dim=14, future_dim=10`) and 9 Integrated (`15, 17`) `FeatureGroup` definitions in `models/xai/gru_shap.py`. | `docs/planning/grouped-lime-contract.md` `[Planned]` | `feature/wp-3-grouped-lime-contract` | Andy |

#### Week 2: Mon 14 Dec – Sun 20 Dec 2026 *(KG curation, shared masks, replay contract)*
| Member | WP | Tasks | Target Files | Branch | Reviewer |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Andy | WP-2, WP-7 | Write the **replay contract** (Section 6) so Jody can build from W5; submit the ethics application if required; compile the verified 7-stage model progression and GRU-vs-LSTM ablation tables from `models/evaluation/` (with Fa Zhen checking numbers). | `docs/planning/rolling-replay-contract.md` `[Planned]`, `docs/evidence/fypb-report-model-tables.md` `[Planned]` | `docs/wp-2-replay-contract` | Elijah (Fa Zhen checks tables) |
| Elijah | WP-1 | Promote vetted core T2DM, CKD/eGFR, complication, hypoglycemia, insulin, diet and activity edges to `reviewed` and author 6–10 safety-caution relationships via `kg_reviewer` → `kg_curator` (no bulk promotion). | `.../relationship_catalog.json`, `.../references.json` | `feature/wp-1-kg-curation` | Andy |
| Fa Zhen | WP-3 | Expose a reusable `_evaluate_coalition_masks` helper in `models/xai/gru_shap.py` without changing SHAP outputs; confirm `models/tests/test_gru_shap.py` and `web/backend/tests/test_gru_shap_service.py` still pass. | `models/xai/gru_shap.py`, `models/xai/README.md` | `feature/wp-3-shared-group-masks` | Andy |

#### Week 3: Mon 21 Dec – Sun 27 Dec 2026 *(Lighter Christmas week: async reviews only, no deploys)*
| Member | WP | Tasks | Target Files | Branch | Reviewer |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Andy | WP-7 | Async reviews; draft the FYP-B report rewrite outline (Sections 1 and 2.1–2.3) and the active/gated/planned algorithm inventory per `03-technical-clarity-and-report-fixes.md`. | `docs/evidence/fypb-report-rewrite-outline.md` `[Planned]`, `docs/evidence/algorithm-inventory-table.md` `[Planned]` | `docs/wp-7-report-outline` | Elijah |
| Elijah | WP-1 | Implement `kg_guardrail_service.py` `[Planned]` (strict `evidenceStatus == "reviewed"`, `G1–G4`) and `POST /api/doctor/patients/<patient_id>/whatif-guardrails` behind `@require_auth(frozenset({"doctor"}))` + `_verify_doctor_patient_assignment`. | `web/backend/services/kg_guardrail_service.py` `[Planned]`, `web/backend/app.py`, `web/backend/tests/test_kg_guardrail_service.py` `[Planned]` | `feature/wp-1-kg-guardrail-service` | Andy |
| Fa Zhen | WP-3 | `gru_lime.py` scaffold: discrete binary group masking, exponential kernel σ = 0.75√M, Ridge λ = 1.0, seeded determinism tests. | `models/xai/gru_lime.py` `[Planned]`, `models/tests/test_gru_lime.py` `[Planned]` | `feature/wp-3-gru-lime-scaffold` | Andy |

#### Week 4: Mon 28 Dec 2026 – Sun 3 Jan 2027 *(Lighter New Year week: freeze contracts, prep onboarding)*
| Member | WP | Tasks | Target Files | Branch | Reviewer |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Andy | WP-0 | Verify all Month-1 PRs pass CI; freeze the `whatif-guardrails`, `grouped-lime` and replay contracts; write the W5 onboarding brief and open Boon's and Jody's first issues. | `docs/planning/w5-onboarding-brief.md` `[Planned]` | `docs/wp-0-month1-freeze` | Elijah |
| Elijah | WP-1 | Deterministic `G1–G4` clinical-vignette fixtures (High-MET + CVD/nephropathy/hypo; CKD/eGFR < 60 + bolus; confounded attributions; dual insulin+activity + `candidate_for_review` exclusion) and the vignette test suite. | `web/backend/tests/fixtures/guardrail_vignettes.json` `[Planned]`, `web/backend/tests/test_kg_guardrail_vignettes.py` `[Planned]` | `feature/wp-1-guardrail-vignettes` | Andy |
| Fa Zhen | WP-4 | `compare_xai.py` metric functions (`spearman_rank_corr`, `top_k_overlap`, `sign_agreement`, `deletion_faithfulness_auc`) with unit tests. | `models/xai/compare_xai.py` `[Planned]`, `web/backend/tests/test_compare_xai.py` `[Planned]` | `research/wp-4-compare-xai-metrics` | Andy |

---

### Month 2 — January 2027 (all five members; Boon & Jody start Mon 4 Jan)

#### Week 5: Mon 4 Jan – Sun 10 Jan 2027 *(Onboarding, full LIME, replay schema)*
| Member | WP | Tasks | Target Files | Branch | Reviewer |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Andy | WP-0 | Run the W5 onboarding sync; pair-review Boon's and Jody's first PRs; keep CI green. | — (reviews) | — | — |
| Elijah | WP-1 | Non-destructive sync of `reviewed` edges to Aura; extend guardrail tests to every vignette. | `.../MIGRATION_CHECKLIST.md`, `web/backend/tests/test_kg_guardrail_service.py` | `feature/wp-1-aura-reviewed-sync` | Boon |
| Fa Zhen | WP-3 | Complete `gru_lime.py` for both 7-group and 9-group models: continuous temporal-amplitude mode, multi-horizon `+60/+180/+360`, `local_r2`, `local_mae_mg_dl`. | `models/xai/gru_lime.py` `[Planned]`, `models/tests/test_gru_lime.py` `[Planned]` | `feature/wp-3-gru-lime-multihorizon` | Andy |
| Boon | WP-6 | Onboarding: local backend tests + RLS check. First PR: auth contract tests for `/whatif-guardrails` and the upcoming `/xai-compare` (Doctor role, active status, patient assignment; Patient/unauthenticated → 401/403). | `web/backend/tests/test_auth_roles.py`, `web/backend/auth.py` | `feature/wp-6-guardrail-xai-auth-tests` | Elijah |
| Jody | WP-2 | Onboarding: `npm test && npm run build`. First PR: replay migration per Section 6 (`cgm_replay_streams`, `cgm_replay_readings`, `get_replay_cgm` RPC) with RLS. | `docs/supabase_rolling_replay.sql` `[Planned]` | `feature/wp-2-replay-schema` | Andy |

#### Week 6: Mon 11 Jan – Sun 17 Jan 2027 *(Backend LIME, replay preload, pilot benchmark)*
| Member | WP | Tasks | Target Files | Branch | Reviewer |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Andy | WP-3 | `gru_lime_service.py` sharing `models/xai/gru_lime.py`; `POST /api/doctor/patients/<patient_id>/xai-compare` returning paired Exact Grouped Shapley + Grouped LIME + consensus metrics. | `web/backend/services/gru_lime_service.py` `[Planned]`, `web/backend/forecast_routes.py`, `web/backend/tests/test_gru_lime_service.py` `[Planned]` | `feature/wp-3-backend-lime-xai-compare` | Fa Zhen |
| Elijah | WP-1 | Accept optional `lime_attributions` alongside `shap_attributions` for the `G3` confounding cross-check. | `web/backend/services/kg_guardrail_service.py` `[Planned]` | `feature/wp-1-guardrail-lime-hook` | Boon |
| Fa Zhen | WP-4 | Held-out window extractor (≥100 stratified ShanghaiT2DM + CGMacros windows across meal, bolus, activity); `compare_xai` CLI; 50-window pilot with stability + latency. | `models/xai/extract_eval_windows.py` `[Planned]`, `docs/evidence/xai-pilot-50-windows.json` `[Planned]` | `research/wp-4-eval-windows-and-pilot` | Andy |
| Boon | WP-6 | Admin replay controls: `GET /api/admin/replay/status`, `POST /api/admin/replay/{pause,resume,reset}` (anchor updates), with `admin_audit_logs` entries and `is_active_admin()` guard. | `web/backend/replay_routes.py` `[Planned]`, `web/backend/tests/test_replay_routes.py` `[Planned]` | `feature/wp-6-admin-replay-controls` | Elijah |
| Jody | WP-2 | Idempotent preload script: ShanghaiT2DM 15-min series and CGMacros **Libre native 15-min samples only** (no interpolated 1-min rows, one device per stream), range 40–400 mg/dL, gaps skipped and counted. | `data/loaders/replay_preload.py` `[Planned]`, `web/backend/tests/test_replay_preload.py` `[Planned]` | `feature/wp-2-replay-preload` | Andy |

#### Week 7: Mon 18 Jan – Sun 24 Jan 2027 *(Browser parity, guardrail banner, replay UI)*
| Member | WP | Tasks | Target Files | Branch | Reviewer |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Andy | WP-7 | Usability study protocol (N = 5–8 academic/clinician advisors, retrospective de-identified scenarios), aligned with the ethics decision; recruit participants. | `docs/planning/usability-study-protocol.md` `[Planned]` | `docs/wp-7-usability-protocol` | Elijah |
| Elijah | WP-1 | KG provenance payload (`reviewedEdges[]`, `sourceRefs[]`, `excludedCandidateCount`) aligned with `PatientKnowledgeGraphPanel.tsx`; zero-PHI Aura audit. | `web/backend/services/kg_guardrail_service.py` `[Planned]`, `docs/evidence/aura-zero-phi-audit.md` `[Planned]` | `feature/wp-1-kg-provenance-zero-phi` | Andy |
| Fa Zhen | WP-3 | Browser weighted-Ridge LIME in `groupedLime.ts`, integrated in `conditionalPrediction.worker.ts` beside `exactShapley.ts`; Python-vs-TS parity tests. | `web/frontend/src/lib/groupedLime.ts` `[Planned]`, `web/frontend/src/lib/conditionalPrediction.worker.ts`, `web/frontend/tests/groupedLime.test.mjs` `[Planned]` | `feature/wp-3-browser-lime-parity` | Andy |
| Boon | WP-5 | `WhatIfGuardrailBanner.tsx`: severity badges, citation drawer, non-causal disclaimer; wired into `ConditionalSimulatorPanel.tsx` for Doctor view only; tests for Doctor-only rendering. | `web/frontend/src/components/WhatIfGuardrailBanner.tsx` `[Planned]`, `web/frontend/src/components/ConditionalSimulatorPanel.tsx`, `web/frontend/tests/guardrailBanner.test.mjs` `[Planned]` | `feature/wp-5-guardrail-banner` | Jody |
| Jody | WP-5 | `LiveReplayStatusBadge.tsx` and auto-refreshing CGM/AGP (60 s poll + manual refresh) in `LongitudinalMonitoringView.tsx` / `PatientHomeView.tsx`, reading through `get_replay_cgm`, labeled "Research-archive replay, not a live CGM sensor". | `web/frontend/src/components/LiveReplayStatusBadge.tsx` `[Planned]`, `LongitudinalMonitoringView.tsx`, `PatientHomeView.tsx`, `web/frontend/tests/replayStatusUi.test.mjs` `[Planned]` | `feature/wp-5-replay-badge-and-agp-refresh` | Boon |

#### Week 8: Mon 25 Jan – Sun 31 Jan 2027 *(Month-2 integration)*
| Member | WP | Tasks | Target Files | Branch | Reviewer |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Andy | WP-0, WP-3 | Month-2 integration across worker and backend; full CI + `verifyConditionalAssets.mjs`; triage cross-WP bugs. | `web/frontend/src/lib/conditionalPrediction.worker.ts`, `web/backend/services/gru_lime_service.py` `[Planned]` | `fix/wp-3-month2-integration` | Fa Zhen |
| Elijah | WP-1 | Doctor KG guardrail provenance highlighting in `PatientKnowledgeGraphPanel.tsx`. | `web/frontend/src/components/PatientKnowledgeGraphPanel.tsx`, `web/frontend/src/lib/knowledgeGraphApi.ts` | `feature/wp-1-kg-provenance-ui` | Jody |
| Fa Zhen | WP-4 | Full ≥100 held-out window benchmark (discrete + continuous modes, 5 seeds, three horizons, CPU latency); CSV/JSON + figures. | `docs/evidence/xai-benchmark-100plus.json` `[Planned]`, `docs/evidence/xai-benchmark-summary.md` `[Planned]` | `research/wp-4-100plus-benchmark` | Andy |
| Boon | WP-6 | Admin replay panel UI; Supabase RLS + anon-key audit including the replay tables; automated `deployment-truth` guard tests. | `web/frontend/src/components/admin/AdminReplayControlView.tsx` `[Planned]`, `web/frontend/src/lib/adminApi.ts`, `web/backend/tests/test_deployment_truth_guards.py` `[Planned]` | `feature/wp-6-admin-replay-ui-and-rls-audit` | Elijah |
| Jody | WP-5 | `XaiComparisonPanel.tsx` (SHAP mg/dL vs LIME weight, `local_r2` badge, horizon selector, ρ / sign agreement), built against the frozen W1 contract mock, then wired to `/xai-compare` and the worker. | `web/frontend/src/components/XaiComparisonPanel.tsx` `[Planned]`, `web/frontend/tests/xaiComparisonPanel.test.mjs` `[Planned]` | `feature/wp-5-xai-comparison-panel` | Boon |

---

### Month 3 — February 2027 (W9 lighter for Chinese New Year, Sat 6 Feb 2027)

#### Week 9: Mon 1 Feb – Sun 7 Feb 2027 *(Lighter CNY week: freeze features, async checks)*
| Member | WP | Tasks | Target Files | Branch | Reviewer |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Andy | WP-7 | Feature freeze ahead of the study; schedule W10 sessions; confirm demo accounts hold no PHI. | `docs/evidence/usability-readiness.md` `[Planned]` | `docs/wp-7-study-readiness` | Elijah |
| Elijah | WP-1 | Citation completeness of `reviewed` edges against `references.json`; rerun vignette suite. | `docs/evidence/guardrail-vignette-qa.md` `[Planned]` | `docs/wp-1-vignette-qa` | Andy |
| Fa Zhen | WP-3, WP-4 | Browser worker latency (7- vs 9-group SHAP+LIME); final reproducibility rerun of `compare_xai`. | `docs/evidence/browser-worker-latency.md` `[Planned]` | `research/wp-3-latency-and-rerun` | Andy |
| Boon | WP-6 | Vercel/Render probe; `/xai-compare` and `/whatif-guardrails` reject unauthenticated and Patient tokens. | `docs/evidence/w9-deployment-probe.md` `[Planned]` | `docs/wp-6-w9-probe` | Elijah |
| Jody | WP-2, WP-5 | Verify replay continuity (series still advancing, no gaps from clock math); 390 px and contrast polish. | `docs/evidence/replay-continuity-check.md` `[Planned]` | `fix/wp-5-responsive-polish` | Boon |

#### Week 10: Mon 8 Feb – Sun 14 Feb 2027 *(Usability study)*
| Member | WP | Tasks | Target Files | Branch | Reviewer |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Andy | WP-7 | Run the N ≥ 5 study sessions (Fa Zhen co-facilitates XAI tasks); aggregate interpretability, confounding-warning trust calibration and guardrail usefulness scores. | `docs/evidence/usability-study-summary.md` `[Planned]` | `research/wp-7-usability-results` | Elijah |
| Elijah | WP-1 | Guardrail alert wording fixes from the study; update `docs/clinical-knowledge-graph-aura.md`. | `kg_guardrail_service.py` `[Planned]`, `docs/clinical-knowledge-graph-aura.md` | `fix/wp-1-guardrail-copy` | Andy |
| Fa Zhen | WP-7 | Co-facilitate; write the XAI results and discussion sections of the FYP-B report. | `docs/evidence/fypb-report-xai-section.md` `[Planned]` | `docs/wp-7-xai-report-section` | Andy |
| Boon | WP-6 | Fix backend/CORS/cold-start or admin UX issues from the study; update `docs/admin-operations.md`. | `web/backend/replay_routes.py` `[Planned]`, `docs/admin-operations.md` | `fix/wp-6-usability-ops` | Elijah |
| Jody | WP-5 | UI refinements from the study (tooltips, citation badges); all frontend tests green. | `XaiComparisonPanel.tsx`, `LiveReplayStatusBadge.tsx` | `fix/wp-5-usability-ui` | Boon |

#### Week 11: Mon 15 Feb – Sun 21 Feb 2027 *(Code freeze, report assembly, deployment truth)*
| Member | WP | Tasks | Target Files | Branch | Reviewer |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Andy | WP-7 | Code freeze on `main`; integrate report sections and figures; README/ARCHITECTURE repositioning; end-to-end smoke test (Doctor, Patient, Admin). | `README.md`, `docs/ARCHITECTURE.md`, `docs/evidence/fypb-report-final-checklist.md` `[Planned]` | `docs/wp-7-report-and-architecture` | Elijah |
| Elijah | WP-1 | KG guardrail runbook; verify Aura migration checklist matches live state. | `.../MIGRATION_CHECKLIST.md` | `docs/wp-1-kg-runbook` | Andy |
| Fa Zhen | WP-3, WP-4 | Final `models/xai/README.md` (CLI flags, JSON outputs) and benchmark reproducibility notes. | `models/xai/README.md` | `docs/wp-3-xai-readme` | Andy |
| Boon | WP-6 | Full Vercel + Render + Supabase `deployment-truth.md` verification; update with Feb 2027 timestamps. | `docs/deployment-truth.md`, `docs/evidence/feb-2027-deployment-truth-log.md` `[Planned]` | `docs/wp-6-deployment-truth-feb2027` | Elijah |
| Jody | WP-2, WP-5 | Replay runbook; UI screenshots index for the report; clean `npm test` / `npm run build`. | `docs/rolling-cgm-replay.md` `[Planned]`, `docs/evidence/ui-verification-screenshots-index.md` `[Planned]` | `docs/wp-2-replay-runbook-and-ui-evidence` | Boon |

#### Week 12: Mon 22 Feb – Sun 28 Feb 2027 *(Closeout and sign-off)*
| Member | WP | Tasks | Target Files | Branch | Reviewer |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Andy | WP-7 | Lead the Section 7.2 closeout audit; per-member PR/review/commit summary from GitHub; tag `pre-fypb-v1.0`. | `docs/evidence/pre-fypb-closeout-audit.md` `[Planned]` | `docs/wp-7-closeout-audit` | Elijah |
| Elijah | WP-1 | Sign off `reviewed` boundary, zero-PHI audit and guardrail tests. | (co-sign on closeout PR) | — | — |
| Fa Zhen | WP-3, WP-4 | Sign off benchmark, LIME parity and report XAI sections; archive evidence hashes. | (co-sign on closeout PR) | — | — |
| Boon | WP-6 | Rerun RLS anon check, backend tests and live probes on frozen `main`; sign off. | (co-sign on closeout PR) | — | — |
| Jody | WP-2, WP-5 | Rerun frontend tests/build; verify replay disclaimers and no patient-facing KG leakage; sign off. | (co-sign on closeout PR) | — | — |

---

## 5. Per-Member Load Summary

| Member | Weeks Active | Tracked PRs (planned) | Main Risk | Mitigation |
| :--- | :--- | :--- | :--- | :--- |
| Andy | W1–W12 | ~11 + reviews/merges | Review and merge bottleneck | 48-hour fallback merge rule; Elijah and Fa Zhen review his PRs. |
| Elijah | W1–W12 | ~11 | Aura curation slower than planned | Document unreviewed edges as intentional `G4` gaps rather than bulk-promoting. |
| Fa Zhen | W1–W12 | ~11 | LIME and benchmark both on one person | Backend service/route moved to Andy; benchmark pilot (W6) before full run (W8). |
| Boon | W5–W12 | ~7 | Late start | First PR is tests against existing endpoints, so no dependency wait. |
| Jody | W5–W12 | ~7 | XAI panel depends on LIME | Builds against the frozen W1 JSON contract mock; wires live data in W8. |

---

## 6. Time-Shifted CGM Research Replay Contract (`WP-2`)

### 6.1 Purpose & Non-Hardware Scope
Makes the workbench look longitudinally "live" for demos and the usability study by revealing de-identified retrospective ShanghaiT2DM / CGMacros glucose series one 15-minute point at a time.
- **Required disclaimer (UI, API, report):** "Research-archive replay (ShanghaiT2DM / CGMacros), revealed on a 15-minute clock. Not a commercial CGM sensor, not live patient telemetry, not treatment advice."

### 6.2 Why there is no cron
A GitHub Actions `*/15` schedule runs late or is dropped under load, runs only on the default branch, and is disabled automatically after 60 days without repository activity. A tick-per-run design turns each missed run into a missing reading. Instead, every point is **preloaded once** with a timestamp shifted onto the live clock, and reads return only points whose shifted time has passed. The replay therefore advances by construction and cannot stall.

### 6.3 Supabase Schema (`docs/supabase_rolling_replay.sql` `[Planned]`)
1. **`public.cgm_replay_streams`** (one row per replay patient stream): `stream_id uuid pk`, `replay_patient_id text unique not null` (synthetic ID, never a real patient), `source_cohort text check in ('shanghai_t2dm','cgmacros_t2d')`, `source_record_id text not null`, `cgm_device text` (CGMacros: `'Abbott FreeStyle Libre Pro'` only), `anchor_at timestamptz not null` (wall-clock time that the first sample maps to), `paused_at timestamptz null`, `paused_offset interval not null default '0'`, `loop boolean not null default true`, `is_research_replay boolean not null default true check (is_research_replay)`.
2. **`public.cgm_replay_readings`** (preloaded series): `stream_id uuid references cgm_replay_streams on delete cascade`, `step_index int not null`, `offset_minutes int not null` (= 15 × `step_index`), `glucose_mg_dl numeric not null check (glucose_mg_dl between 40 and 400)`, `source_ts timestamptz not null`, primary key `(stream_id, step_index)`.
3. **`public.get_replay_cgm(p_stream uuid, p_hours int default 336)`** (`SECURITY DEFINER` RPC): computes `effective_now = coalesce(paused_at, now()) - paused_offset`, maps each reading to `anchor_at + offset_minutes` (modulo series length when `loop`), and returns only rows `<= effective_now` within the requested window. It **must check the caller's role and `clinician_patient_assignments`**, because `SECURITY DEFINER` bypasses RLS.
4. **RLS:** both tables have RLS enabled and `revoke all from anon, authenticated`; access only through the RPC or the server-side `SUPABASE_SECRET_KEY`.
5. **No writes to `public.patient_detail` or `public.patient_summary`.** Those tables back dashboards and Admin retraining; replay rows must never enter training or evaluation data. Frontend loaders union replay data only for replay patient IDs.

### 6.4 Preload & Data Hygiene
- ShanghaiT2DM: native 15-min series. CGMacros: native Libre Pro samples only (the Supabase `cgmacros_glucose_readings` table holds a 1-minute interpolated grid with two device rows per timestamp; interpolated rows and the Dexcom series are excluded from a Libre stream).
- Only finite values in 40–400 mg/dL; gaps are skipped and counted, never interpolated or zero-filled. The loader is idempotent on `(stream_id, step_index)`.
- Size: ~96 points per stream per day of replay, so a 14-day looped series is ~1,350 rows per stream. Row growth is not a concern.

### 6.5 Admin Controls & Forecast Hook
- **Pause / resume / reset** (Boon, `WP-6`) only update `paused_at`, `paused_offset` and `anchor_at`, each logged to `admin_audit_logs`. No data is rewritten.
- `GET /api/doctor/replay/status` returns the latest revealed timestamp per stream; the UI polls it and, on change, refreshes CGM/AGP and enables re-running the 6h GRU forecast and `/whatif-guardrails` on the latest 24-step window. No autonomous diagnosis or prescription.
- **Zero-PHI Aura boundary:** replay IDs, timestamps and glucose values never go to Neo4j Aura.


---

## 7. Auditable Contribution Rubric & W12 Pre-FYP-B Closeout Checklist

### 7.1 GitHub-Auditable Contribution Rubric
Individual member marks and FYP-B readiness require **observable GitHub artifacts**—off-platform discussion does not count as engineering evidence:
1. **External-Decision Log Rule:** Any architectural, clinical, or scope decision made on WhatsApp, Microsoft Teams, or in supervisor meetings becomes valid **only** once logged as a comment on the Master Coordination Issue or the relevant `WP-0..WP-7` GitHub Issue.
2. **Traceable PRs & Linked Issues:** Every merged PR uses the PR template (`WP ID`, linked `Closes/Refs #...`, exact `deployment-truth.md` checklist, and test output) on an authorized branch (`feature/<wp>-*`, `fix/<wp>-*`, `docs/*`, `research/*`).
3. **Peer Review Participation:**
   - Every PR has one approving reviewer other than its author (Section 4 tables); `@AA-49` merges, with the 48-hour fallback in CONTRIBUTING.md §4.1. Andy's PRs are approved by `@elijahtan05-eng` (or `@FZhen2450` for `models/xai/`).
   - Every active member completes assigned peer reviews and logs 3-line milestone updates (`started` / `handoff ready` / `verified`) on their owned WP issues.
4. **Automated Test & Evidence Ownership:**
   - Python changes include `web/backend/tests/test_*.py` passing under `python -m unittest discover -s web/backend/tests -v`.
   - Frontend changes include `web/frontend/tests/*.test.mjs` passing under `npm test` (`node --test`) and `npm run build` (`tsc && vite build`).
   - Research/QA outputs (`WP-4`, `WP-7`) commit reproducible JSON/Markdown logs in `docs/evidence/`.

### 7.2 W12 Pre-FYP-B Closeout Checklist (22–28 Feb 2027)
All items below must pass on frozen `main` before tagging `pre-fypb-v1.0`:

- [ ] **Git Identity Check:** Every W1–W12 commit on `main` resolves to one of `AA-49`, `elijahtan05-eng`, `FZhen2450`, `bjitheng`, `jody-05` on GitHub (check the commit list for unlinked authors); no fork-only work remains outside `AA-4499/FYP-A-Sep-2026`.
- [ ] **Honesty Grep Checks (`docs/deployment-truth.md`):**
  - `grep -ri "auroc\|xgboost\|bilstm" web/backend` returns **empty**.
  - `grep -ri "shap" web/backend web/frontend/src` returns only Exact Grouped Shapley (`gru_shap*`, `exactShapley*`, `prediction_history_kg*`) and explicit `"not SHAP"` guards on legacy `xai_service.py`.
- [ ] **Endpoint & UI Boundary Verification:**
  - All 7 legacy heuristic endpoints (`/timeline`, `/risk-assessment`, `/xai-explanation`, `/insights`, `/digital-twin`, `/simulate`, `/report`) still return `HTTP 501` (`available: false`).
  - `DigitalTwinView.tsx` remains unwired; raw Neo4j KG & guardrail banners remain restricted to Doctor/Admin views.
- [ ] **Supabase RLS & Anon-Key Check:** Anonymous REST probes on `patient_detail`, `patient_summary`, `cgm_replay_streams`, and `cgm_replay_readings` (and an anonymous call to `get_replay_cgm`) return `[]` or `401/403` (zero clinical rows exposed).
- [ ] **Production Deployment Probe:** `curl.exe -sI` on Vercel production assets (`/browser-model/gru.json`, `/conditional-models/...`) returns `HTTP 200` with `content-type: application/json`; Render `/api/health` returns `200`; `/api/doctor/patients/<id>/whatif-guardrails` and `/xai-compare` reject unauthenticated/Patient tokens (`401/403`).
- [ ] **CI & Test Suites Green (`.github/workflows/ci.yml`):**
  - `Backend API tests` (`python -m unittest discover -s web/backend/tests -v`) — 100% pass (including `test_kg_guardrail_service.py`, `test_kg_guardrail_vignettes.py`, `test_gru_lime.py`, `test_gru_lime_service.py`, `test_compare_xai.py`, `test_replay_preload.py`, `test_replay_routes.py`, `test_deployment_truth_guards.py`).
  - `Frontend typecheck, tests and build` (`cd web/frontend && npx tsc --noEmit && npm test && npm run build`) — 100% pass (`groupedLime.test.mjs`, `guardrailBanner.test.mjs`, `xaiComparisonPanel.test.mjs`, `replayStatusUi.test.mjs`, `tsc && vite build`).
  - `Honesty and repo hygiene checks` — 100% pass.
- [ ] **Zero-PHI Aura & Guardrail Gate Verified:** `relationship_catalog.json` / live Aura holds zero patient IDs or CGM traces; `kg_guardrail_service.py` fires 0 alerts on `candidate_for_review` edges.
- [ ] **Benchmark & Usability Evidence Archived:**
  - `docs/evidence/xai-benchmark-100plus.json` `[Planned]` + `docs/evidence/xai-benchmark-summary.md` `[Planned]` ($\ge 100$ held-out windows).
  - `docs/evidence/guardrail-vignette-qa.md` `[Planned]` (100% vignette pass rate).
  - `docs/evidence/usability-study-summary.md` `[Planned]` ($N \ge 5$ participants completed).
  - `docs/evidence/pre-fypb-closeout-audit.md` `[Planned]` co-signed by `@AA-49`, `@elijahtan05-eng`, `@FZhen2450`, `@bjitheng`, and `@jody-05`.

### 7.3 `main` Ruleset (Settings → Rules → Rulesets)
The repository is public, so rulesets are available on the free plan. Configure one branch ruleset on the default branch:
- Restrict deletions; block force pushes.
- Require a pull request: **1** approval, **require review from Code Owners**, require conversation resolution. Leave "dismiss stale approvals" and "require branches to be up to date" **off** to avoid re-review churn on a five-person team.
- Required status checks: `Backend API tests`, `Frontend typecheck, tests and build`, `Honesty and repo hygiene checks`.
- Bypass list: empty, or Andy only for documented emergencies (logged on the Master issue).
- Code owners must have **write** access; confirm all five accounts are members/collaborators with write permission, or their CODEOWNERS entries are ignored.
