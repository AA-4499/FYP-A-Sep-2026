# Contributing Guide (`AA-4499/FYP-A-Sep-2026`)

This repository uses a strict work-package (`WP-0` through `WP-7`) governance model designed for fair, auditable team contributions and clinical/scientific integrity under [`docs/deployment-truth.md`](docs/deployment-truth.md).

**Team, Verified GitHub Handles & Availability Windows**

| Member | GitHub Handle | Active Window | Primary Ownership |
| --- | --- | --- | --- |
| Andy | `@AA-49` | `W1–W12` (8 Dec 2026 – 28 Feb 2027) | Lead, governance (`WP-0`), integration/CI, backend LIME service + `/xai-compare`, report + usability study (`WP-7`), merger |
| Elijah | `@elijahtan05-eng` | `W1–W12` | Neo4j Aura KG and guardrail backend incl. vignette tests (`WP-1`); reviewer of Andy's PRs |
| Fa Zhen | `@FZhen2450` | `W1–W12` | Grouped Temporal LIME algorithm + browser parity (`WP-3`), XAI benchmarks (`WP-4`), XAI report sections |
| Boon | `@bjitheng` | `W5–W12` (starts Mon 4 Jan 2027) | Auth hardening, Admin replay controls, RLS and deployment audits (`WP-6`), guardrail banner UI |
| Jody | `@jody-05` | `W5–W12` (starts Mon 4 Jan 2027) | Time-shifted CGM replay data (`WP-2`), replay/AGP UI and XAI comparison panel (`WP-5`) |

`AA-4499` is the GitHub **organization** that owns this repository. It is not a person: never use it as a reviewer, assignee or code owner.

---

## 1. Day-0 Git Identity Verification & Fork Cleanup

Every contributor must commit from a verified GitHub identity directly on feature branches of `AA-4499/FYP-A-Sep-2026` (no personal forks and no long-lived personal branches).

### 1.1 Verify Local & Historical Git Identity

```bash
git config --list --show-origin | grep -E "user\.(name|email)"
git log --format="%an <%ae>" -n 30
```

PowerShell equivalent:

```powershell
git config --list --show-origin | Select-String "user\.(name|email)"
git log --format="%an <%ae>" -n 30
```

### 1.2 Link Every Commit Email to Your Own Account

GitHub credits a commit to whichever account has its **author email** verified; `user.name` does not matter. Check how GitHub sees your recent commits (open a commit on GitHub: an unlinked author shows a plain name with no avatar link) and add any missing email under **GitHub → Settings → Emails**.

Known gaps as of 8 Dec 2026:
- **Boon:** commits from `boonjitheng05@gmail.com` resolve to GitHub user `yheng05`, not `bjitheng`. Keep one account, verify both `boonjitheng05@gmail.com` and `104383242@students.swinburne.edu.my` on it, and remove them from the other.
- **Jody:** verify `jodylaw0714@gmail.com` on `jody-05`.
- **Andy and Fa Zhen:** no change needed. Andy's commits resolve to `AA-49` (noreply email); Fa Zhen's `104400141@students.swinburne.edu.my` commits resolve to `FZhen2450`.

To keep future commits consistent, set your email once per machine:

```bash
git config --global user.email "<an email verified on your GitHub account>"
```

### 1.3 Migrate Fa Zhen (`@FZhen2450`) Off Personal Fork

Pull requests from external forks cannot access repository secrets (including Vercel preview deploys in `.github/workflows/vercel-deploy.yml`) and complicate stacked PRs. Move your local clone to `AA-4499/FYP-A-Sep-2026`:

```bash
# 1. Inspect current remotes
git remote -v

# 2. Point origin at the shared upstream repository
git remote set-url origin https://github.com/AA-4499/FYP-A-Sep-2026.git

# 3. Remove any separate upstream/fork remotes once unpushed work is migrated
git fetch origin --prune

# 4. Branch new work directly from origin/main
git switch -c feature/wp-3-<topic> origin/main
```

### 1.4 Retire Long-Lived Personal Branches

Retire `Boon`, `JodyTesting`, `AndyTest`, `TrainingModel`, and `KnowledgeGraph` once all needed commits are merged into `main`:

```bash
# 1. Confirm no unmerged commits remain relative to origin/main
git fetch origin --prune
for b in Boon JodyTesting AndyTest TrainingModel KnowledgeGraph; do
  echo "=== $b ==="
  git log --oneline origin/main..origin/$b 2>/dev/null || echo "(not on remote)"
done

# 2. (Optional) Create an archival tag before deleting a retired branch
git tag archive/TrainingModel origin/TrainingModel
git push origin archive/TrainingModel

# 3. Delete retired remote branches (repeat only after confirming step 1 is empty/archived)
git push origin --delete Boon JodyTesting AndyTest TrainingModel KnowledgeGraph

# 4. Delete local copies
git branch -d Boon JodyTesting AndyTest TrainingModel KnowledgeGraph
```

---

## 2. Branch Naming Standard

Create short-lived, single-WP branches directly from `main` (or from an upstream stacked PR branch when explicitly stacking):

| Pattern | When to Use | Example |
| --- | --- | --- |
| `feature/<wp>-<topic>` | New WP deliverable or scoped capability | `feature/wp-1-kg-guardrail` |
| `fix/<wp>-<issue>` | Bug fix, test repair, or security/honesty fix | `fix/wp-6-auth-role-check` |
| `docs/<topic>` | Documentation, strategy, or report alignment | `docs/fyp-b-report-alignment` |
| `research/<topic>` | Experimental benchmark scripts or ablation analysis | `research/temporal-lime-faithfulness` |

Rules:
- Use lowercase `kebab-case`.
- Valid `<wp>` prefixes: `wp-0`, `wp-1`, `wp-2`, `wp-3`, `wp-4`, `wp-5`, `wp-6`, `wp-7`.
- Never push directly to `main` or reuse personal sandbox branches.

---

## 3. Mandatory Pre-Push Checklist

Run **all** applicable checks after your final edit and paste exact counts into the PR template before pushing.

### PowerShell (Windows)

```powershell
# 1. Backend unit tests
$env:PYTHONPATH = (Get-Location).Path
python -m unittest discover -s web/backend/tests -v

# 2. Frontend typecheck, unit tests, and production build
Push-Location web/frontend
npx tsc --noEmit
npm test   # runs `node --test tests/*.test.mjs` per web/frontend/package.json
npm run build
Pop-Location

# 3. Deployment-truth honesty & repo hygiene checks
python -c "import pathlib, re, sys; hits=[f'{p}:{i+1}' for p in pathlib.Path('web/backend').rglob('*') if p.is_file() and 'tests' not in p.parts for i,l in enumerate(p.read_text(errors='ignore').splitlines()) if re.search(r'auroc|xgboost|bilstm', l, re.I)]; print('Backend prohibited hits:', hits); sys.exit(1 if hits else 0)"
git ls-files | Select-String -Pattern "(^|/|\\)\.env($|\.)" | Where-Object { $_ -notmatch "\.env\.example$" }

# 4. Validate GitHub YAML syntax
python -c "import pathlib, yaml; [yaml.safe_load(p.read_text(encoding='utf-8')) for p in list(pathlib.Path('.github/workflows').glob('*.yml')) + list(pathlib.Path('.github/ISSUE_TEMPLATE').glob('*.yml'))]; print('YAML syntax OK')"
```

### Bash (Linux / macOS / WSL / CI Parity)

```bash
# 1. Backend unit tests
PYTHONPATH=. python -m unittest discover -s web/backend/tests -v

# 2. Frontend typecheck, unit tests, and production build
(
  cd web/frontend
  npx tsc --noEmit
  npm test   # runs `node --test tests/*.test.mjs` per web/frontend/package.json
  npm run build
)

# 3. Deployment-truth honesty & repo hygiene checks
! grep -rniE --exclude-dir=tests "auroc|xgboost|bilstm" web/backend
grep -ri "shap" web/backend web/frontend/src || true  # Only intentional "not SHAP" / provenance disclaimers allowed
git ls-files | grep -E '(^|/)\.env($|\.)' | grep -vE '(^|/)\.env\.example$' && exit 1 || true

# 4. Validate GitHub YAML syntax
python -c "import pathlib, yaml; [yaml.safe_load(p.read_text(encoding='utf-8')) for p in list(pathlib.Path('.github/workflows').glob('*.yml')) + list(pathlib.Path('.github/ISSUE_TEMPLATE').glob('*.yml'))]; print('YAML syntax OK')"
```

---

## 4. PR Review Matrix

Every PR to `main` needs **one approval** from someone other than the author (normally the CODEOWNERS owner of the touched paths), plus green CI. Andy (`@AA-49`) is the default merger; the only exception is the 48-hour fallback in §4.1. Boon and Jody have no tasks in `W1–W4` and join reviews from `W5` (Mon 4 Jan 2027). Week-by-week reviewers are in [`docs/planning/3-month-pre-fypb-plan.md`](docs/planning/3-month-pre-fypb-plan.md), Section 4.

| WP ID | Scope | Primary Owner | Default Reviewer |
| --- | --- | --- | --- |
| `WP-0` | Day-0 Governance | `@AA-49` | `@elijahtan05-eng` |
| `WP-1` | KG Evidence Curation & Guardrail Backend (incl. `G1–G4` vignette tests) | `@elijahtan05-eng` | `@AA-49` (`W1–W4`) / `@bjitheng` (`W5+`) |
| `WP-2` | Time-Shifted CGM Research Replay (de-identified archive data; not sensor hardware; no cron) | `@AA-49` (contract, `W2`) → `@jody-05` (`W5+`) | `@AA-49` / `@bjitheng` |
| `WP-3` | Grouped Temporal LIME & Multi-Horizon XAI | `@FZhen2450` (algorithm, browser) / `@AA-49` (backend service, route) | `@AA-49` for Fa Zhen; `@FZhen2450` for Andy |
| `WP-4` | XAI Faithfulness Benchmarks | `@FZhen2450` | `@AA-49` / `@elijahtan05-eng` |
| `WP-5` | Workbench XAI & Replay UI (`W5–W12`) | `@jody-05` / `@bjitheng` (guardrail banner) | `@bjitheng` ↔ `@jody-05` |
| `WP-6` | Auth, Admin Replay Controls & Ops (`W5–W12`) | `@bjitheng` | `@elijahtan05-eng` / `@AA-49` |
| `WP-7` | FYP-B Report, Ethics, Usability Study & Closeout | `@AA-49` / `@FZhen2450` (XAI sections) | `@elijahtan05-eng` |

### 4.1 Merge Authority

**Default:** Andy (`@AA-49`) merges every PR into `main`, except his own PRs, which their approving reviewer merges.

**48-hour fallback:** the approving reviewer of a PR (never its author) may merge it themselves only when **all** of these are true:
1. Their approval is on the PR's **current head commit** (no commits pushed after it).
2. All three required checks are green on that head: `Backend API tests`, `Frontend typecheck, tests and build`, `Honesty and repo hygiene checks`.
3. No review is in "Changes requested" state and every conversation is resolved.
4. They pinged `@AA-49` on the PR after approving, and **48 hours** have passed since that ping with no reply from Andy.
5. The PR is not stacked on an unmerged PR (its base is `main`, or its upstream PR has already merged).

The merger then comments on the WP issue: `Merged under §4.1 fallback: PR #N, pinged <date>`. Andy can revert within 24 hours if needed.

**What the ruleset enforces vs. what is team convention:** the `main` ruleset (§6) enforces one approval, code-owner review, the three checks and resolved conversations. It does **not** restrict *who* clicks merge: any member with write access can merge a PR that passes it. "Andy merges" and the §4.1 conditions are a team rule, checked at the W12 closeout audit, not a GitHub setting.

**Stacked PRs:** CI runs on every PR whatever its base. A stacked PR merges only after its upstream PR has merged and it has been retargeted to `main`.

### Efficiency & Quality Rules

- **48h Review SLA:** Reviewers acknowledge within 24 hours and complete review within 48 hours of PR readiness. Ping the reviewer on the PR if 24h passes without triage.
- **PR Sizing (`~<=400 LOC`):** Target `<= 400` net non-generated lines changed per PR. Lockfiles, snapshot JSONs, or generated fixtures should be isolated or noted clearly.
- **Single-WP Scope:** One PR maps to one WP issue. Unrelated cleanups belong in a separate PR.
- **Stacked PRs:** When a feature exceeds 400 LOC or depends on an unmerged PR, branch `PR #2` off `PR #1`'s branch, document the base branch and merge order in `.github/PULL_REQUEST_TEMPLATE.md`, and rebase `PR #2` onto `main` after `PR #1` lands.
- **Clean Commit History:** Squash `wip`, `fix typo`, or `checkpoint` commits locally (`git rebase -i`) before marking a PR ready for review. Merge to `main` via **Squash and merge** (or fast-forward clean logical commits).
- **Cross-Member Blocking Review Criteria (Automatic Request Changes):**
  1. Any violation of [`docs/deployment-truth.md`](docs/deployment-truth.md) (e.g., missing asset returning `200 text/html`, unverified AUROC/XGBoost/BiLSTM claims, or broken RLS assumptions).
  2. Any PHI sent to Neo4j Aura or logged in plaintext.
  3. Any weakening of `evidenceStatus=reviewed` fail-closed guardrail enforcement.
  4. Any unapproved removal of HTTP `501` gates on prototype endpoints in `web/backend/app.py`.
  5. Conflating implemented Exact Grouped Shapley (`gru_shap_service.py`) with planned Grouped Temporal LIME.
  6. Failing CI checks or missing regression tests for changed behavior.

---

## 5. Auditable Contribution Logging

To keep team contribution records verifiable for FYP-B assessment:

1. **3-Line WP Milestone Comments:** On the tracking Work Package issue (`.github/ISSUE_TEMPLATE/work-package.yml`), the owner posts a 3-line comment at **Started**, **Handoff Ready**, and **Verified**:
   ```text
   Milestone: Started | Handoff Ready | Verified
   Status/Artifacts: feature/wp-1-kg-guardrail | PR #42 | Receipt #43 | 12/12 tests passing
   Next/Blocker: Ready for review by @bjitheng | None
   ```
2. **External Decision Logging:** Any architectural, clinical-scope, or timeline decision made in WhatsApp, Microsoft Teams, or supervisor meetings must be logged within **24 hours** as a comment on the Master Coordination Issue (`Date`, `Participants`, `Decision`, `Affected WPs`).
3. **Handoff Receipts for Off-Repo Artifacts:** Large datasets, trained checkpoints, or benchmark outputs shared outside Git must be registered using `.github/ISSUE_TEMPLATE/handoff-receipt.yml` with SHA-256 checksums, counts, manifest hash, and producing commit SHA.
4. **Committed Audit Reports:** Periodic sprint/closeout contribution summaries are committed under `docs/evidence/` so evidence survives outside GitHub UI threads.

---

## 6. GitHub Ruleset Setup for `main`

The repository is public, so rulesets work on the free plan. An organization owner of `AA-4499` (Andy) configures **Settings → Rules → Rulesets → New branch ruleset**:

1. **Name:** `main-protection`; **Enforcement:** `Active`; **Target:** default branch.
2. **Restrict deletions** and **Block force pushes:** enabled.
3. **Require a pull request before merging:** enabled
   - Required approvals: `1`
   - Require review from Code Owners: enabled (enforces `.github/CODEOWNERS`)
   - Require conversation resolution: enabled
   - Dismiss stale approvals: off; require branches to be up to date: off (avoids re-review churn on a five-person team)
4. **Require status checks to pass:** `Backend API tests`, `Frontend typecheck, tests and build`, `Honesty and repo hygiene checks`.
5. **Bypass list:** empty, or Andy only for documented emergencies logged on the Master Coordination Issue.
6. **Access check:** CODEOWNERS ignores anyone without write access. Confirm all five accounts (`AA-49`, `elijahtan05-eng`, `FZhen2450`, `bjitheng`, `jody-05`) have write permission on the repository.
