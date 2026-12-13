# GitHub Issues Seed Pack (`WP-0` – `WP-7` & Onboarding)

**Repository:** `AA-4499/FYP-A-Sep-2026` (owned by the `AA-4499` **organization**; Andy's personal account is `@AA-49`)  
**Planning Window:** Tue 8 Dec 2026 (`W1`) – Sun 28 Feb 2027 (`W12`)  
**Revision:** 8 Dec 2026 — handles corrected, roles realigned to FYP-A sprint records, replay redesigned without cron.  
**Source of truth:** [3-month-pre-fypb-plan.md](./3-month-pre-fypb-plan.md) (week-by-week tasks and reviewers), [CONTRIBUTING.md](../../CONTRIBUTING.md) (rules). This file only seeds the issues.

> [!IMPORTANT]
> Paths tagged `[Planned]` do not exist yet. **Exact Grouped Shapley** is already built; **Grouped Temporal LIME** is the planned addition. The **replay (`WP-2`)** reveals de-identified research-archive data on a live clock and is not commercial sensor hardware.

---

## Day-0 Setup (Andy, W1)

| Member | Handle | Active | Owns |
| :--- | :--- | :--- | :--- |
| Andy | `@AA-49` | W1–W12 | WP-0, WP-7 lead, WP-3 backend slice, merges |
| Elijah | `@elijahtan05-eng` | W1–W12 | WP-1 |
| Fa Zhen | `@FZhen2450` | W1–W12 | WP-3 algorithm + browser, WP-4, WP-7 XAI sections |
| Boon | `@bjitheng` | W5–W12 | WP-6, guardrail banner (WP-5) |
| Jody | `@jody-05` | W5–W12 | WP-2 build, WP-5 replay UI + XAI panel |

```bash
gh label create "epic" --color "5319E7" --description "Pre-FYP-B master tracker" --force
gh label create "work-package" --color "0E8A16" --description "Scoped WP-0..WP-7 issue" --force
gh label create "handoff-receipt" --color "1D76DB" --description "Off-repo artifact provenance receipt" --force
gh label create "month-1" --color "FBCA04" --description "Dec 2026 (W1-W4)" --force
gh label create "month-2" --color "D93F0B" --description "Jan 2027 (W5-W8)" --force
gh label create "month-3" --color "B60205" --description "Feb 2027 (W9-W12)" --force
gh label create "w5-onboarding" --color "C2E0C6" --description "Starts Mon 4 Jan 2027" --force

gh api repos/AA-4499/FYP-A-Sep-2026/milestones -f title="Month 1: KG Guardrails & Contracts" -f due_on="2027-01-03T23:59:59Z" -f description="W1-W4. Active: Andy, Elijah, Fa Zhen. W3-W4 lighter (Christmas/New Year)."
gh api repos/AA-4499/FYP-A-Sep-2026/milestones -f title="Month 2: LIME, Replay & Workbench UI" -f due_on="2027-01-31T23:59:59Z" -f description="W5-W8. Boon and Jody start Mon 4 Jan."
gh api repos/AA-4499/FYP-A-Sep-2026/milestones -f title="Month 3: Benchmarks, Usability Study & Closeout" -f due_on="2027-02-28T23:59:59Z" -f description="W9-W12. W9 lighter (CNY Sat 6 Feb). W12 closeout."
```

---

## 1. Master Coordination Issue

**Title:** `[EPIC] Pre-FYP-B 3-Month Execution & Contribution Tracker (Dec 2026 – Feb 2027)` · **Label:** `epic` · **Assignee:** `AA-49`

````markdown
## Purpose
Single place for the plan, WP links and every decision made off GitHub (WhatsApp, Teams, supervisor meetings).

## Plan
docs/planning/3-month-pre-fypb-plan.md (week-by-week tasks, reviewers, replay contract, closeout checklist)

## Work packages
| WP | Title | Owner | Issue |
| --- | --- | --- | --- |
| WP-0 | Day-0 Governance | `@AA-49` | #WP0 |
| WP-1 | KG Evidence Curation & Guardrail Backend | `@elijahtan05-eng` | #WP1 |
| WP-2 | Time-Shifted CGM Research Replay | `@AA-49` (contract, W2) → `@jody-05` (build, W5+) | #WP2 |
| WP-3 | Grouped Temporal LIME & Multi-Horizon XAI | `@FZhen2450` (algorithm, browser) / `@AA-49` (backend service + route) | #WP3 |
| WP-4 | XAI Faithfulness Benchmarks | `@FZhen2450` | #WP4 |
| WP-5 | Workbench XAI & Replay UI | `@jody-05` (replay UI, XAI panel) / `@bjitheng` (guardrail banner) | #WP5 |
| WP-6 | Auth, Admin Replay Controls & Ops | `@bjitheng` | #WP6 |
| WP-7 | FYP-B Report, Ethics, Usability Study & Closeout | `@AA-49` (lead) / `@FZhen2450` (XAI sections) | #WP7 |

## Review rule
One approval from a non-author (CODEOWNERS owner) + green CI. Andy merges; the approving reviewer may merge only under the 48-hour fallback in CONTRIBUTING.md §4.1.

## External-decision log
Log within 24 h: `Date | Participants | Decision | Affected WPs`.
````

```bash
gh issue create --title "[EPIC] Pre-FYP-B 3-Month Execution & Contribution Tracker (Dec 2026 – Feb 2027)" --label "epic" --assignee "AA-49" --body-file /tmp/epic.md
```

---

## 2. Work-Package Issues

Each body mirrors `.github/ISSUE_TEMPLATE/work-package.yml`. Replace `#EPIC` with the master issue number.

### `WP-0` — Day-0 Governance

```bash
gh issue create --title "[WP-0] Day-0 Governance" --label "work-package,month-1" --milestone "Month 1: KG Guardrails & Contracts" --assignee "AA-49" --body-file /tmp/wp-0.md
```

````markdown
### WP ID
WP-0 (Day-0 Governance)

### Primary Owner
`@AA-49`

### Reviewer
`@elijahtan05-eng`

### Active Weeks
W1, W4, W5 (week-by-week tasks: plan Section 4)

### Module / File Boundary
- .github/CODEOWNERS
- .github/PULL_REQUEST_TEMPLATE.md
- .github/ISSUE_TEMPLATE/*.yml
- .github/workflows/ci.yml
- CONTRIBUTING.md
- docs/planning/*
- docs/planning/w5-onboarding-brief.md `[Planned]`

### Dependencies
None (blocks protected-`main` merges for all other WPs); master issue #EPIC

### Acceptance Checklist
- [ ] Governance pack merged (CODEOWNERS uses `@AA-49`, never the `AA-4499` org)
- [ ] `main-protection` ruleset **activated in GitHub settings** (not just documented) right after the governance PR merges: 1 approval, Code Owner review, 3 required CI checks (CONTRIBUTING §6); screenshot or settings link posted on this issue
- [ ] Master Coordination Issue created from this seed pack and linked here
- [ ] All five accounts confirmed to have write access (CODEOWNERS ignores others)
- [ ] Fa Zhen's fork-only work moved onto branches of `AA-4499/FYP-A-Sep-2026`
- [ ] Boon's `boonjitheng05@gmail.com` and Jody's `jodylaw0714@gmail.com` verified on `bjitheng` / `jody-05` (CONTRIBUTING §1.2)
- [ ] Long-lived branches (`Boon`, `JodyTesting`, `AndyTest`, `TrainingModel`, `KnowledgeGraph`) checked for unmerged commits and archived
- [ ] W4 contract freeze + W5 onboarding brief ready before Mon 4 Jan 2027
- [ ] Every PR: one approval, CI green, `deployment-truth.md` checklist in the PR template ticked

### 3-Line Milestone Update Log
```text
Milestone: <Started | Handoff Ready | Verified>
Status/Artifacts: <branch / PR # / receipt # / test counts>
Next/Blocker: <next action or None>
```
````

### `WP-1` — KG Evidence Curation & Guardrail Backend

```bash
gh issue create --title "[WP-1] KG Evidence Curation & Guardrail Backend" --label "work-package,month-1,month-2" --milestone "Month 1: KG Guardrails & Contracts" --assignee "elijahtan05-eng" --body-file /tmp/wp-1.md
```

````markdown
### WP ID
WP-1 (KG Evidence Curation & Guardrail Backend)

### Primary Owner
`@elijahtan05-eng`

### Reviewer
`@AA-49` (W1–W4), `@bjitheng` (W5+)

### Active Weeks
W1–W11 (week-by-week tasks: plan Section 4)

### Module / File Boundary
- knowledge_graph/clinical_t2dm_kg_pack_reconciled_clean/knowledge_graph/clinical_t2dm/*
- web/backend/services/kg_guardrail_service.py `[Planned]`
- `POST /api/doctor/patients/<patient_id>/whatif-guardrails` in web/backend/app.py
- web/backend/tests/test_kg_guardrail_service.py `[Planned]`
- web/backend/tests/fixtures/guardrail_vignettes.json `[Planned]`
- web/backend/tests/test_kg_guardrail_vignettes.py `[Planned]`
- web/frontend/src/components/PatientKnowledgeGraphPanel.tsx (provenance highlighting, W8)

### Dependencies
WP-0; master issue #EPIC

### Acceptance Checklist
- [ ] 42-edge audit documented; live Aura counts verified (W1)
- [ ] Core + 6–10 safety edges promoted to `reviewed` via `kg_reviewer` → `kg_curator`, no bulk promotion (W2)
- [ ] `kg_guardrail_service.py` enforces `G1–G4`, fails closed on non-`reviewed` evidence (W3)
- [ ] `G1–G4` vignette fixtures and tests pass 100% (W4, rerun W9)
- [ ] Optional `lime_attributions` accepted for `G3` (W6)
- [ ] Provenance payload + zero-PHI Aura audit logged in `docs/evidence/` (W7)
- [ ] Every PR: one approval, CI green, `deployment-truth.md` checklist in the PR template ticked

### 3-Line Milestone Update Log
```text
Milestone: <Started | Handoff Ready | Verified>
Status/Artifacts: <branch / PR # / receipt # / test counts>
Next/Blocker: <next action or None>
```
````

### `WP-2` — Time-Shifted CGM Research Replay

```bash
gh issue create --title "[WP-2] Time-Shifted CGM Research Replay" --label "work-package,month-1,month-2,w5-onboarding" --milestone "Month 2: LIME, Replay & Workbench UI" --assignee "jody-05" --body-file /tmp/wp-2.md
```

````markdown
### WP ID
WP-2 (Time-Shifted CGM Research Replay)

### Primary Owner
`@AA-49` (contract, W2) → `@jody-05` (build, W5+)

### Reviewer
`@AA-49` / `@bjitheng`

### Active Weeks
W2, W5–W11 (week-by-week tasks: plan Section 4)

### Module / File Boundary
- docs/planning/rolling-replay-contract.md `[Planned]` (Andy, W2)
- docs/supabase_rolling_replay.sql `[Planned]`
- data/loaders/replay_preload.py `[Planned]`
- web/backend/tests/test_replay_preload.py `[Planned]`
- docs/rolling-cgm-replay.md `[Planned]`
- NOT `public.patient_detail` / `public.patient_summary` (replay must never enter training data)

### Dependencies
WP-0; plan Section 6 contract; master issue #EPIC

### Acceptance Checklist
- [ ] Contract frozen by W4 (plan Section 6)
- [ ] `cgm_replay_streams`, `cgm_replay_readings`, `get_replay_cgm` RPC with RLS; RPC checks role + `clinician_patient_assignments` (W5)
- [ ] Preload is idempotent on `(stream_id, step_index)`; CGMacros uses Libre native 15-min samples only; values 40–400 mg/dL; gaps counted, never filled (W6)
- [ ] No cron and no scheduled workflow; replay advances by `ts <= now()` (W6)
- [ ] Continuity check: series still advancing after 7+ days (W9)
- [ ] Research-archive disclaimer present in UI, API and runbook (W11)
- [ ] Every PR: one approval, CI green, `deployment-truth.md` checklist in the PR template ticked

### 3-Line Milestone Update Log
```text
Milestone: <Started | Handoff Ready | Verified>
Status/Artifacts: <branch / PR # / receipt # / test counts>
Next/Blocker: <next action or None>
```
````

### `WP-3` — Grouped Temporal LIME & Multi-Horizon XAI

```bash
gh issue create --title "[WP-3] Grouped Temporal LIME & Multi-Horizon XAI" --label "work-package,month-1,month-2" --milestone "Month 2: LIME, Replay & Workbench UI" --assignee "FZhen2450" --body-file /tmp/wp-3.md
```

````markdown
### WP ID
WP-3 (Grouped Temporal LIME & Multi-Horizon XAI)

### Primary Owner
`@FZhen2450` (algorithm, browser) / `@AA-49` (backend service + route)

### Reviewer
`@AA-49` for Fa Zhen's PRs; `@FZhen2450` for Andy's

### Active Weeks
W1–W9 (week-by-week tasks: plan Section 4)

### Module / File Boundary
- docs/planning/grouped-lime-contract.md `[Planned]`
- models/xai/gru_shap.py (shared mask helper only; SHAP outputs unchanged)
- models/xai/gru_lime.py `[Planned]`
- models/tests/test_gru_lime.py `[Planned]`
- web/backend/services/gru_lime_service.py `[Planned]` (Andy)
- `POST /api/doctor/patients/<patient_id>/xai-compare` (Andy)
- web/frontend/src/lib/groupedLime.ts `[Planned]`, conditionalPrediction.worker.ts
- web/frontend/tests/groupedLime.test.mjs `[Planned]`

### Dependencies
WP-0; master issue #EPIC

### Acceptance Checklist
- [ ] LIME JSON contract frozen, 1-to-1 with the 7/9 `FeatureGroup` masks (W1)
- [ ] Shared mask helper; existing SHAP tests unchanged and passing (W2)
- [ ] `gru_lime.py` 7- and 9-group, multi-horizon `+60/+180/+360`, `local_r2`, seeded determinism (W5)
- [ ] Backend service + `/xai-compare` with auth tests (W6)
- [ ] Browser LIME matches Python within stated tolerance (W7)
- [ ] No UI or report text calls LIME 'implemented' before it merges
- [ ] Every PR: one approval, CI green, `deployment-truth.md` checklist in the PR template ticked

### 3-Line Milestone Update Log
```text
Milestone: <Started | Handoff Ready | Verified>
Status/Artifacts: <branch / PR # / receipt # / test counts>
Next/Blocker: <next action or None>
```
````

### `WP-4` — XAI Faithfulness Benchmarks

```bash
gh issue create --title "[WP-4] XAI Faithfulness Benchmarks" --label "work-package,month-1,month-2,month-3" --milestone "Month 3: Benchmarks, Usability Study & Closeout" --assignee "FZhen2450" --body-file /tmp/wp-4.md
```

````markdown
### WP ID
WP-4 (XAI Faithfulness Benchmarks)

### Primary Owner
`@FZhen2450`

### Reviewer
`@AA-49` / `@elijahtan05-eng`

### Active Weeks
W4, W6–W9 (week-by-week tasks: plan Section 4)

### Module / File Boundary
- models/xai/compare_xai.py `[Planned]`
- models/xai/extract_eval_windows.py `[Planned]`
- web/backend/tests/test_compare_xai.py `[Planned]`
- docs/evidence/xai-pilot-50-windows.json `[Planned]`
- docs/evidence/xai-benchmark-100plus.json `[Planned]`, xai-benchmark-summary.md `[Planned]`

### Dependencies
WP-3 (`gru_lime.py`); master issue #EPIC

### Acceptance Checklist
- [ ] Metric functions unit-tested (W4)
- [ ] ≥100 stratified held-out windows extracted reproducibly; 50-window pilot (W6)
- [ ] Full benchmark: ρ, Top-3 overlap, sign agreement, deletion AUC, local R², 5-seed stability, latency (W8)
- [ ] Reproducibility rerun matches (W9)
- [ ] Large outputs registered with a Handoff Receipt
- [ ] Every PR: one approval, CI green, `deployment-truth.md` checklist in the PR template ticked

### 3-Line Milestone Update Log
```text
Milestone: <Started | Handoff Ready | Verified>
Status/Artifacts: <branch / PR # / receipt # / test counts>
Next/Blocker: <next action or None>
```
````

### `WP-5` — Workbench XAI & Replay UI

```bash
gh issue create --title "[WP-5] Workbench XAI & Replay UI" --label "work-package,month-2,month-3,w5-onboarding" --milestone "Month 2: LIME, Replay & Workbench UI" --assignee "jody-05" --body-file /tmp/wp-5.md
```

````markdown
### WP ID
WP-5 (Workbench XAI & Replay UI)

### Primary Owner
`@jody-05` (replay UI, XAI panel) / `@bjitheng` (guardrail banner)

### Reviewer
`@bjitheng` ↔ `@jody-05`; `@AA-49` backup

### Active Weeks
W5–W12 (week-by-week tasks: plan Section 4)

### Module / File Boundary
- web/frontend/src/components/LiveReplayStatusBadge.tsx `[Planned]`
- LongitudinalMonitoringView.tsx, PatientHomeView.tsx (auto-refresh)
- web/frontend/src/components/XaiComparisonPanel.tsx `[Planned]`
- web/frontend/src/components/WhatIfGuardrailBanner.tsx `[Planned]` (Boon)
- ConditionalSimulatorPanel.tsx
- web/frontend/tests/*.test.mjs

### Dependencies
WP-1 (guardrail API), WP-2 (replay RPC), WP-3 (LIME contract; mock until W8); master issue #EPIC

### Acceptance Checklist
- [ ] Guardrail banner renders for Doctor only; tests prove Patient view never shows it (W7)
- [ ] Replay badge + 60 s CGM/AGP refresh, labeled as research-archive replay (W7)
- [ ] XAI panel built on the frozen contract mock, then wired to live data (W8)
- [ ] 390 px and contrast polish (W9); usability fixes (W10)
- [ ] `npm test` and `npm run build` green on frozen `main` (W12)
- [ ] Every PR: one approval, CI green, `deployment-truth.md` checklist in the PR template ticked

### 3-Line Milestone Update Log
```text
Milestone: <Started | Handoff Ready | Verified>
Status/Artifacts: <branch / PR # / receipt # / test counts>
Next/Blocker: <next action or None>
```
````

### `WP-6` — Auth, Admin Replay Controls & Ops

```bash
gh issue create --title "[WP-6] Auth, Admin Replay Controls & Ops" --label "work-package,month-2,month-3,w5-onboarding" --milestone "Month 2: LIME, Replay & Workbench UI" --assignee "bjitheng" --body-file /tmp/wp-6.md
```

````markdown
### WP ID
WP-6 (Auth, Admin Replay Controls & Ops)

### Primary Owner
`@bjitheng`

### Reviewer
`@elijahtan05-eng` / `@AA-49`

### Active Weeks
W5–W12 (week-by-week tasks: plan Section 4)

### Module / File Boundary
- web/backend/auth.py, web/backend/app.py (route auth)
- web/backend/replay_routes.py `[Planned]`
- web/backend/tests/test_auth_roles.py, test_replay_routes.py `[Planned]`, test_deployment_truth_guards.py `[Planned]`
- web/frontend/src/components/admin/AdminReplayControlView.tsx `[Planned]`, web/frontend/src/lib/adminApi.ts
- docs/deployment-truth.md, docs/admin-operations.md

### Dependencies
WP-1, WP-2, WP-3 (routes to harden); master issue #EPIC

### Acceptance Checklist
- [ ] `/whatif-guardrails` and `/xai-compare` reject unauthenticated and Patient tokens (401/403) with tests (W5)
- [ ] Admin status/pause/resume/reset only update stream anchors and are audited in `admin_audit_logs` (W6)
- [ ] Admin replay panel + RLS/anon-key audit incl. replay tables and RPC (W8)
- [ ] Vercel/Render probes (W9); Feb 2027 `deployment-truth.md` update (W11)
- [ ] Every PR: one approval, CI green, `deployment-truth.md` checklist in the PR template ticked

### 3-Line Milestone Update Log
```text
Milestone: <Started | Handoff Ready | Verified>
Status/Artifacts: <branch / PR # / receipt # / test counts>
Next/Blocker: <next action or None>
```
````

### `WP-7` — FYP-B Report, Ethics, Usability Study & Closeout

```bash
gh issue create --title "[WP-7] FYP-B Report, Ethics, Usability Study & Closeout" --label "work-package,month-1,month-3" --milestone "Month 3: Benchmarks, Usability Study & Closeout" --assignee "AA-49" --body-file /tmp/wp-7.md
```

````markdown
### WP ID
WP-7 (FYP-B Report, Ethics, Usability Study & Closeout)

### Primary Owner
`@AA-49` (lead) / `@FZhen2450` (XAI sections)

### Reviewer
`@elijahtan05-eng`

### Active Weeks
W1–W4, W7–W12 (week-by-week tasks: plan Section 4)

### Module / File Boundary
- docs/evidence/fypb-report-model-tables.md `[Planned]`
- docs/evidence/fypb-report-rewrite-outline.md `[Planned]`
- docs/planning/usability-study-protocol.md `[Planned]`
- docs/evidence/usability-study-summary.md `[Planned]`
- docs/evidence/fypb-report-xai-section.md `[Planned]` (Fa Zhen)
- README.md, docs/ARCHITECTURE.md
- docs/evidence/pre-fypb-closeout-audit.md `[Planned]`

### Dependencies
WP-4, WP-5, WP-6; master issue #EPIC

### Acceptance Checklist
- [ ] Supervisor confirms whether ethics clearance is needed; application submitted by end of W2 if so
- [ ] 7-stage progression and GRU-vs-LSTM tables verified against `models/evaluation/` (W2)
- [ ] Usability protocol (W7) and N ≥ 5 sessions completed (W10)
- [ ] Report checklist from `03-technical-clarity-and-report-fixes.md` §4.1–4.2 passes (W11)
- [ ] Closeout audit co-signed by all five members; `pre-fypb-v1.0` tagged (W12)
- [ ] Every PR: one approval, CI green, `deployment-truth.md` checklist in the PR template ticked

### 3-Line Milestone Update Log
```text
Milestone: <Started | Handoff Ready | Verified>
Status/Artifacts: <branch / PR # / receipt # / test counts>
Next/Blocker: <next action or None>
```
````

---

## 3. Onboarding Checklists

### W1 (Tue 8 Dec 2026): Andy, Elijah, Fa Zhen
- [ ] Pull `main`; run CONTRIBUTING §3 pre-push checks once locally.
- [ ] Check that GitHub credits your recent commits to your account (CONTRIBUTING §1.2). Andy and Fa Zhen: already correct.
- [ ] Fa Zhen: move any fork-only work to a branch of `AA-4499/FYP-A-Sep-2026`.
- [ ] Open your W1 PR from the plan's Week 1 table and post a `Started` comment on your WP issue.
- [ ] Andy: confirm with the supervisor whether the W10 usability study needs ethics clearance.

### Any time before W5: Boon and Jody (account settings only, not a task)
- [ ] Boon: verify `boonjitheng05@gmail.com` and `104383242@students.swinburne.edu.my` on the account you will keep (`bjitheng`), and remove them from `yheng05`.
- [ ] Jody: verify `jodylaw0714@gmail.com` on `jody-05`.

### W5 (Mon 4 Jan 2027): Boon and Jody
- [ ] Read `docs/planning/w5-onboarding-brief.md` and the frozen contracts (guardrail API, LIME JSON, replay Section 6).
- [ ] Boon: backend tests + RLS check locally; first PR = auth tests for `/whatif-guardrails` and `/xai-compare`.
- [ ] Jody: `npm test && npm run build`; first PR = replay migration (`docs/supabase_rolling_replay.sql`).

---

## 4. Handoff Receipts

When `WP-2` (replay source extracts), `WP-4` (window sets, benchmark JSON) or `WP-7` (anonymized study data) produce large files outside Git, open a Handoff Receipt (`.github/ISSUE_TEMPLATE/handoff-receipt.yml`) with SHA-256, counts and producing commit SHA, and link it from the WP issue and the consuming PR.
