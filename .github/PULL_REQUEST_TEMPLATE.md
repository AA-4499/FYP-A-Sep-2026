## Summary & WP Issue

- **Work Package:** `WP-X` <!-- WP-0..WP-7 -->
- **Issue Link:** Closes #<!-- issue_number --> / Refs #<!-- issue_number -->
- **Summary:**
  <!-- Concise summary of what changed and why. -->

---

## Stacked PR Base & Merge Order

- **Base Branch:** `main` <!-- or feature/<wp>-<upstream-topic> if stacked -->
- **Upstream Dependency PR:** `N/A` <!-- or #PR_NUMBER -->
- **Merge Order:** `Standalone` <!-- e.g., 1 of 2; merge after #PR_NUMBER and rebase onto main -->

---

## Reviewer Assignment & Efficiency Gate

- **Assigned Reviewer (1 approval required, see plan Section 4):** @<!-- AA-49 | elijahtan05-eng | FZhen2450 | bjitheng | jody-05 -->
- **Merger:** @AA-49 <!-- if an approved, green PR waits 48h, the approving reviewer may merge and note it on the WP issue -->
- [ ] **Single-WP Scope & Size Target:** Scoped to one WP only; net non-generated diff is `~<=400 LOC` (if >400 LOC, justify split/stack plan below).
- [ ] **48h Review SLA:** PR is ready for review, CI checks are green, and reviewers are tagged.
- [ ] **Clean Commit History:** Checkpoint/WIP noise squashed into logical commits (no `wip`, `tmp`, or merge-from-main clutter).

---

## Pre-Push Verification Evidence

Paste exact commands run after your final edit and observed pass/fail/skip counts (do not paraphrase or omit failures):

- **Backend `unittest`** (`PYTHONPATH=. python -m unittest discover -s web/backend/tests -v`):
  - Result: `Ran X tests in Xs — OK (skipped=Y)`
- **Frontend `tsc --noEmit`** (`cd web/frontend && npx tsc --noEmit`):
  - Result: `0 errors`
- **Frontend tests (`npm test` / `vitest`)** (`cd web/frontend && npm test` — and `npx vitest run` if configured):
  - Result: `X passed, 0 failed, Y skipped`
- **Frontend `npm run build`** (`cd web/frontend && npm run build`):
  - Result: `Succeeded (prebuild asset verification + vite build passed)`
- **`deployment-truth` honesty grep**:
  - `grep -rniE "auroc|xgboost|bilstm" web/backend --exclude-dir=tests`: `0 matches`
  - `grep -ri "shap" web/backend web/frontend/src`: `Only intentional "not SHAP" / provenance disclaimers`

---

## Scientific Integrity & Privacy Checklist

- [ ] **`docs/deployment-truth.md` compliance:** No static-asset 200-HTML SPA fallback regressions (`content-type` verified), and Supabase RLS migrations/policies remain intact.
- [ ] **Zero PHI to Neo4j Aura:** No patient names, emails, MRNs, raw user IDs, or personal identifiers are sent to Aura queries or persisted in KG nodes.
- [ ] **`evidenceStatus=reviewed` fail-closed:** Guardrails and clinical KG lookups fail closed when evidence status is missing, `draft`, `pending`, or `rejected`.
- [ ] **HTTP 501 gates intact:** Prototype endpoints in `web/backend/app.py` (`timeline`, `risk-assessment`, `xai-explanation`, `insights`, `digital-twin`, `simulate`, `report`) retain `501` / `available: false` unless formally promoted with verified metrics and provenance.
- [ ] **Exact Grouped Shapley vs planned LIME honesty:** Code, docstrings, API payloads, and UI labels accurately distinguish implemented Exact Grouped Shapley (`gru_shap_service.py`) from planned Grouped Temporal LIME — no fabricated AUROC, XGBoost, BiLSTM, or unverified accuracy claims.

---

## Handoff Receipt Reference

- **Handoff Receipt Issue:** `N/A — no off-repo artifacts` <!-- Link #ISSUE_NUMBER if datasets, weights, checkpoints, or large benchmark bundles were produced/consumed -->
