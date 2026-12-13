# KG-Grounded Clinical Guardrails, XAI Evolution, and 3-Month FYP-B Roadmap

**Positioning:** Research / Academic Workbench (Swinburne University of Technology Sarawak FYP-B)  
**Lead Differentiator:** Knowledge-Graph-Grounded Clinical Guardrails connecting Neo4j Aura `:MedicalConcept` evidence directly to Conditional GRU v3 forecasts and What-If simulations  
**Scope Split:** Track A covers a realistic 3-month (Weeks 1–12) solo/small-team FYP-B execution plan; Track B documents the 6–12 month future vision for clinical and hospital research partners.

---

## Executive Summary

Today, our platform already contains two capable subsystems that operate in separate silos:

1. **Conditional Glucose Forecasting and Exact XAI:** The Integrated Conditional GRU v3 model (`ShanghaiT2DMIntegrated.json`, 15 history channels / 17 future channels, 2-layer GRU with 32 hidden units) simulates 6-hour glucose trajectories across meals, macronutrients, insulin boluses, and physical activity (1.00–7.74 MET), accompanied by **Exact Grouped Shapley** attributions already implemented in Python (`models/xai/gru_shap.py`, `web/backend/services/gru_shap_service.py`) and in the browser Web Worker (`web/frontend/src/lib/exactShapley.ts`, `web/frontend/src/lib/conditionalPrediction.worker.ts`).
2. **Governed Clinical Knowledge Graph:** A Neo4j Aura ontology (`knowledge_graph/clinical_t2dm_kg_pack_reconciled_clean/`) of 37 `:MedicalConcept` nodes and 42 literature-linked relationships, read by `web/backend/services/clinical_knowledge_graph_service.py`, composed ephemerally with Supabase patient conditions in `web/backend/services/knowledge_graph_service.py`, analysed using strictly `evidenceStatus=reviewed` edges in `web/backend/services/knowledge_graph_analysis_service.py`, and governed by role-separated `kg_reviewer` / `kg_curator` workflows in `web/backend/services/kg_change_management_service.py` and `web/backend/services/kg_sync_service.py`.

However, these two subsystems do not inform each other during What-If simulation. `web/backend/services/prediction_history_kg_service.py` only attaches saved forecast runs and SHAP feature bars passively to the Doctor Knowledge Graph view after a simulation is saved. It performs no safety, comorbidity, or confounding checks on the forecast or the planned events.

This strategy defines how we close that loop over the next three months without overclaiming clinical autonomy:
- **Section 1** designs **KG-Grounded Clinical Guardrails** that evaluate What-If inputs, patient conditions/biomarkers from Supabase, GRU v3 outputs, and XAI attributions against `evidenceStatus=reviewed` Neo4j Aura rules.
- **Section 2** baselines our **already-implemented Exact Grouped Shapley** engine (preventing double-counting) and specifies **Grouped Temporal LIME** over the identical 7/9 clinical feature groups for side-by-side SHAP-vs-LIME faithfulness and consensus benchmarking.
- **Section 3 (Track A)** lays out a realistic **Weeks 1–12 FYP-B execution roadmap** with explicit out-of-scope boundaries.
- **Section 4 (Track B)** separates the **6–12 month future vision** (causal counterfactual CRN/G-Net upgrades, local Sarawakian/Malaysian cohort validation, multi-CGM hardware ingestion, and governed multi-site KG expansion).

---

## 1. Outside-the-Box Architecture: KG-Grounded Clinical Guardrails

### 1.1 From Disconnected Silos to a Closed Clinical-Research Safety Loop

Currently, a clinician or researcher runs a What-If simulation in `ConditionalSimulatorPanel.tsx` (via browser worker `conditionalPrediction.worker.ts` or backend `POST /api/patients/<patient_id>/conditional-forecast`) in isolation from the patient's comorbidities, renal status, and reviewed ontology rules. Conversely, the Doctor KG panel (`PatientKnowledgeGraphPanel.tsx`) queries `GET /api/doctor/patients/<patient_id>/knowledge-graph` and `POST /api/doctor/patients/<patient_id>/knowledge-graph/analysis`, which see recorded conditions and summary biomarkers (e.g., `eGFR`, `HbA1c`, `BMI`, `hypoglycemia`) but never inspect planned What-If meals, boluses, physical activity METs, or counter-physiological GRU predictions.

Closing this gap turns the platform from "yet another CGM curve predictor" into a **KG-Grounded Research Workbench** where statistical time-series predictions are continuously audited against curated clinical knowledge and observational confounding checks.

```mermaid
flowchart TB
    subgraph SiloA["Current Silo A: Forecasting & XAI (Browser / Python)"]
        UI["ConditionalSimulatorPanel.tsx\n(Meals, Macros, Bolus, Activity MET)"] --> GRU["Integrated Conditional GRU v3\n(15 hist / 17 future, 6h forecast)"]
        GRU --> SHAP["Exact Grouped Shapley\n(2^7=128 or 2^9=512 coalitions)"]
        SHAP --> LIME["Planned: Grouped Temporal LIME\n(Local Ridge Surrogate)"]
    end

    subgraph SiloB["Current Silo B: Aura KG & Patient Record"]
        SUPA["Supabase Patient Summary\n(Conditions, eGFR, HbA1c, Hypo flag)"] --> COMP["knowledge_graph_service.py\n(Ephemeral Patient Graph, zero PHI in Aura)"]
        AURA["Neo4j Aura (:MedicalConcept)\n37 nodes, reviewed vs candidate_for_review"] --> COMP
        GOV["kg_change_management_service.py\n(kg_reviewer -> kg_curator -> kg_sync_service)"] --> AURA
    end

    subgraph NewLoop["New Bridge: KG-Grounded Clinical Guardrail Engine (FYP-B)"]
        REQ["POST /api/doctor/patients/&lt;id&gt;/whatif-guardrails"]
        RULE1["Rule Family 1: Comorbidity & Activity\n(High MET + CVD/Nephropathy/Hypo)"]
        RULE2["Rule Family 2: Renal & Insulin/Meal\n(CKD / eGFR &lt; 60 + Bolus or High Carb)"]
        RULE3["Rule Family 3: Observational Confounding\n(Counter-physiological GRU/SHAP/LIME sign)"]
        RULE4["Rule Family 4: Evidence Governance Gate\n(Strict evidenceStatus=reviewed filter)"]
    end

    GRU --> REQ
    SHAP --> REQ
    LIME --> REQ
    COMP --> REQ
    AURA -->|"Only evidenceStatus=reviewed edges"| REQ
    REQ --> RULE1
    REQ --> RULE2
    REQ --> RULE3
    REQ --> RULE4
    RULE1 --> OUT["Structured Guardrail Alerts + Literature Citations\n+ XAI Consensus Status in Simulator & Doctor KG UI"]
    RULE2 --> OUT
    RULE3 --> OUT
    RULE4 --> OUT
```

### 1.2 Concrete Guardrail Rules Grounded Strictly in `evidenceStatus=reviewed` Relationships

Per `docs/clinical-knowledge-graph-aura.md` and `web/backend/services/knowledge_graph_analysis_service.py`, any edge marked `candidate_for_review` is **counted but strictly excluded** from automated reasoning (`unreviewedCandidateRelationshipCount`). Our guardrail engine preserves this fail-closed boundary: a clinical guardrail rule fires **only** when the supporting `:MedicalConcept` path in Neo4j Aura carries `evidenceStatus = "reviewed"` and non-empty `sourceRefs` resolved against `knowledge_graph/.../references.json`.

Note an important current fact in `knowledge_graph/clinical_t2dm_kg_pack_reconciled_clean/knowledge_graph/clinical_t2dm/relationship_catalog.json`: the v1 pack contains 42 conservative ontological edges (for example, `Physical Activity -[:INFORMS_MANAGEMENT_OF]-> Type 2 Diabetes`, `eGFR -[:USED_TO_ASSESS]-> Chronic Kidney Disease`, `Diabetic Nephropathy -[:IS_A]-> Microvascular Complication`, `Cardiovascular Disease -[:IS_A]-> Macrovascular Complication`, `Insulin -[:REGULATES]-> Blood Glucose`, and `Blood Glucose -[:SUPPORTS_ASSESSMENT_OF]-> Hypoglycemia`), and initially marks them `candidate_for_review` until individually approved. Therefore, Month 1 of FYP-B explicitly includes reviewing existing edges and submitting/reviewing a small, focused set of safety-guardrail relationships through the existing `kg_reviewer` -> `kg_curator` workflow.

| Guardrail Rule | Trigger Inputs (Patient + What-If + Forecast/XAI) | Required `reviewed` KG Path & `sourceRefs` | Guardrail Output (Research Workbench Warning) |
| :--- | :--- | :--- | :--- |
| **G1. High-MET Activity + Vascular/Renal/Hypo Risk** | Planned `activity` event (e.g., vigorous preset near upper training range up to `7.74` MET or high `(MET - 1) * min` load) **AND** patient has `Diabetic Nephropathy`, `Diabetic Retinopathy`, `Cardiovascular Disease`, `Hypoglycemia`, **OR** predicted trajectory dips below `70 mg/dL`. | `Diabetic Nephropathy / Retinopathy -[:IS_A]-> Microvascular Complication`; `Cardiovascular Disease -[:IS_A]-> Macrovascular Complication`; `Physical Activity -[:INFORMS_MANAGEMENT_OF]-> Type 2 Diabetes`; plus Month-1 reviewed caution link `Physical Activity -[:REQUIRES_CAUTION_WITH]-> Cardiovascular Disease / Hypoglycemia` (citing ADA lifestyle/complication refs). | **Clinical Caution Alert:** Flags exercise-related cardiovascular, proliferative-retinopathy, or delayed post-exercise hypoglycemia risk; clarifies that CGMacros learned generic Fitbit MET intensity (`1.00–7.74` MET) without named sport or comorbidity-stratified safety labels. |
| **G2. Bolus Insulin / High-Carb Plan + CKD / Impaired eGFR** | Planned `bolus` insulin (`> 0 U`) or large carbohydrate bolus **AND** patient records `Chronic Kidney Disease`, `Diabetic Nephropathy`, or `eGFR < 60 mL/min/1.73m²` (already extracted in `knowledge_graph_analysis_service.py`). | `eGFR -[:USED_TO_ASSESS]-> Chronic Kidney Disease`; `Type 2 Diabetes -[:ASSOCIATED_WITH]-> Chronic Kidney Disease`; `Insulin -[:REGULATES]-> Blood Glucose`; plus Month-1 reviewed caution link `Chronic Kidney Disease -[:INFORMS_MANAGEMENT_OF / REQUIRES_CAUTION_WITH]-> Insulin`. | **Renal Clearance & Dosing Caution:** Notes altered renal insulin clearance and elevated hypoglycemia sensitivity in CKD; reminds the clinician that CGMacros contains no administered insulin records (`insulin_source_available` masked) and the simulator does not prescribe doses. |
| **G3. Observational Confounding & Counter-Physiological Sign** | Planned `bolus` raises predicted 4h/6h glucose (`scenario > baseline`), **OR** `Exact Grouped Shapley` / `Grouped LIME` attributes positive `+mg/dL` effect to `planned_bolus_insulin` or negative `-mg/dL` effect to `planned_carbohydrates`. | `Insulin -[:REGULATES]-> Blood Glucose` (`evidenceNote`: insulin participates in glucose lowering/regulation); `Dietary Intake -[:INFORMS_MANAGEMENT_OF]-> Type 2 Diabetes`. | **Observational Confounding Warning:** Directly cites `docs/conditional-model-audit.md` (where ~80% of fixed-origin meal sensitivity peaks were negative and all bolus peaks were positive due to treatment-selection confounding). Warns the user that the neural network is reflecting observational association, not causal pharmacology. |
| **G4. Unmodeled Dual-Intervention & Coverage Gap** | Scenario combines `bolus` + `activity` simultaneously, **OR** patient condition matches a concept whose safety edges are still `candidate_for_review`. | All `evidenceStatus = "candidate_for_review"` edges touching matched concepts; model provenance metadata from `integrated_v3_20261116/metrics.json`. | **Evidence & Domain Boundary Notice:** States explicitly that Shanghai T2DM lacks activity/macros and CGMacros lacks insulin, so joint insulin+activity trajectories are unvalidated extrapolations; surfaces `candidate_for_review` edge count for curator review without acting on unreviewed edges. |

### 1.3 Exact Backend Services, API Touchpoints, and Frontend UI Outputs

To prevent confusion between implemented functionality and planned FYP-B additions, the table below separates **What Exists Today** from **What Will Be Built in FYP-B**. Note that legacy prototype endpoints (`/timeline`, `/risk-assessment`, `/xai-explanation`, `/insights`, `/digital-twin`, `/simulate`, `/report`) remain intentionally gated at HTTP 501 in `web/backend/app.py` per `docs/deployment-truth.md`.

| Layer | Exists Today (Verified in Codebase) | Planned in FYP-B (Track A) |
| :--- | :--- | :--- |
| **Backend Services (`web/backend/services/`)** | • `clinical_knowledge_graph_service.py`: read-only Neo4j Aura `:MedicalConcept` reader<br>• `knowledge_graph_service.py`: ephemeral patient condition + signal graph composer<br>• `knowledge_graph_analysis_service.py`: rule/OpenAI 1-hop graph interpretation (`reviewed` only)<br>• `kg_change_management_service.py` & `kg_sync_service.py`: proposal queue, `kg_reviewer` / `kg_curator` gates, Aura sync<br>• `prediction_history_kg_service.py`: attaches up to 4 saved runs + SHAP nodes to patient graph<br>• `medium_v3_service.py` & `gru_shap_service.py`: 4h Medium v3 inference + 7-group Exact Shapley | • **`kg_guardrail_service.py`**: deterministic guardrail evaluator combining Supabase patient conditions/signals (`extract_patient_conditions`, `extract_patient_signals`), Aura `reviewed` edges, What-If event schedule, GRU delta, and XAI (SHAP + LIME) signs/consensus.<br>• **`gru_lime_service.py`** (or extension of `gru_shap_service.py`): server-side Grouped Temporal LIME wrapper sharing `models/xai/gru_lime.py` and extending backend XAI support to Integrated v3 `(15, 17)` where needed.<br>• Extend `kg_concept_normalization.py` `ALLOWED_PREDICATES` only if a new caution predicate (e.g., `REQUIRES_CAUTION_WITH`) is ratified by the team; otherwise reuse `INFORMS_MANAGEMENT_OF` / `ASSOCIATED_WITH` / `RISK_FACTOR_FOR` with structured `evidenceNote` tags. |
| **API Routes (`web/backend/`)** | • `GET /api/doctor/knowledge-graph`<br>• `GET /api/doctor/knowledge-graph/sources`<br>• `GET /api/doctor/patients/<patient_id>/knowledge-graph`<br>• `POST /api/doctor/patients/<patient_id>/knowledge-graph/analysis`<br>• `GET/POST /api/doctor/knowledge-graph/proposals` & `.../review`<br>• `POST /api/patients/<patient_id>/conditional-forecast` (`web/backend/forecast_routes.py`) | • **`POST /api/doctor/patients/<patient_id>/whatif-guardrails`** (protected by `@require_auth(frozenset({"doctor"}))` and `_verify_doctor_patient_assignment(patient_id)`): accepts the What-If event list, forecast summary (`baseline`, `scenario`, horizon deltas), and optional XAI attributions; returns structured `alerts[]` (`severity`, `ruleId`, `message`, `reviewedEdges[]`, `sourceRefs[]`, `excludedCandidateCount`).<br>• **`POST /api/doctor/patients/<patient_id>/xai-compare`** (or extended field on `conditional-forecast`): returns paired Exact Grouped Shapley + Grouped Temporal LIME attributions and consensus metrics for researcher/clinician inspection. |
| **Frontend (`web/frontend/src/`)** | • `ConditionalSimulatorPanel.tsx`: runs baseline vs What-If GRU v3 in `conditionalPrediction.worker.ts` (`exactShapley.ts`) or backend, renders `PredictionChart.tsx` and highlights<br>• `PatientKnowledgeGraphPanel.tsx`: renders Cytoscape patient + Aura + saved SHAP subgraph<br>• `ClinicalOntologyView.tsx` & `KnowledgeGraphChangesView.tsx`: ontology browser, bibliography, proposal review queue<br>• `LabResultsView.tsx`: saved prediction runs | • **`WhatIfGuardrailBanner.tsx`** embedded in `ConditionalSimulatorPanel.tsx` (Doctor view): calls `/whatif-guardrails` whenever a What-If scenario runs, displaying severity-badged clinical cautions, confounding warnings, and expandable literature `sourceRefs`.<br>• **`XaiComparisonPanel.tsx`** inside `ConditionalSimulatorPanel.tsx` / `LabResultsView.tsx`: side-by-side tornado/bar view comparing Exact Grouped Shapley (mg/dL) vs Grouped Temporal LIME (local Ridge weight + $R^2$ fidelity + sign/rank agreement badge).<br>• **Privacy boundary preserved:** Raw Neo4j ontology and KG paths remain restricted to authenticated Doctor/Researcher views per `knowledge_graph/clinical_t2dm_kg_pack_reconciled_clean/knowledge_graph/clinical_t2dm/AI_APP_HANDOFF.md`; patient views continue to see only Doctor-approved recommendations and neutral non-causal simulation disclaimers. |

---

## 2. XAI Evolution: Exact Grouped Shapley (Already Built) + LIME Addition (Planned)

### 2.1 Accurate Baseline of Already-Implemented Exact Grouped Shapley

To address the research reviewer's feedback accurately without double-counting completed work, we explicitly credit what already exists in the repository today:

1. **Offline PyTorch Evaluator (`models/xai/gru_shap.py`):**
   - Implements `explain_chronological_exact_shapley(...)` and `evaluate_checkpoint_shap(...)` for both **Standard Conditional v3** (`input_dim=14`, `future_dim=10`, **7 groups**, $2^7 = 128$ exact coalitions) and **Integrated Conditional v3** (`input_dim=15`, `future_dim=17`, **9 groups**, $2^9 = 512$ exact coalitions).
   - Groups span history, static, and future tensors (`recent_glucose`, `time_of_day`, `recorded_meal_history`, `demographics`, `historical_bolus_iob`, `planned_carbohydrates`, `planned_bolus_insulin`, plus `planned_macros` and `planned_activity` for Integrated v3).
   - Replaces out-of-coalition groups with the checkpoint's training-mean baseline and tracks the persistence anchor `history[-1, 0]` so **exact Shapley additivity** holds:
     $$\text{base\_value\_mg\_dl} + \sum_{j=1}^{M} \phi_j = \text{predicted\_value\_mg\_dl}$$
     reporting `additivity_error_mg_dl` (near machine precision) alongside ranked `shap_value`, `abs_shap_value`, `direction`, and `impact_summary`.
   - Also includes `explain_chronological_with_shap_library(...)` wrapping optional `shap.KernelExplainer` and `shap.GradientExplainer` for offline library cross-checks.
2. **Backend Service (`web/backend/services/gru_shap_service.py`):**
   - Implements `compute_medium_v3_shap(...)` for the 7-group `(14, 10)` Medium v3 checkpoint, evaluating all 128 coalitions in a single batch inside `web/backend/services/medium_v3_service.py` (`POST /api/patients/<patient_id>/conditional-forecast`).
3. **Browser Web Worker (`web/frontend/src/lib/exactShapley.ts` & `conditionalPrediction.worker.ts`):**
   - Implements `solveExactShapley` and `computeExactGroupedShapley` directly in TypeScript for both 7-group Standard and 9-group Integrated Conditional GRU v3 models (with inactive-group optimization so constant baseline groups reuse sibling coalition outputs), returning `shap_explanation` with every client-side What-If run.
4. **KG Subgraph Integration (`web/backend/services/prediction_history_kg_service.py`):**
   - Parses saved `shap_explanation` records from `prediction_history` into `shap_positive` and `shap_negative` Cytoscape nodes for Doctor inspection.

**Honest Extension Gaps in Existing SHAP:**
- Backend `gru_shap_service.py` currently supports only the 7-group Medium v3 `(14, 10)` checkpoint, while 9-group Integrated v3 `(15, 17)` SHAP runs in the browser worker and offline `models/xai/gru_shap.py`.
- Both UI and offline summaries default to a single terminal horizon (240 min or 360 min); multi-horizon attribution profiles (e.g., +60, +180, +360 min) are not yet aggregated into a temporal trajectory view.
- There is no local surrogate explainer (LIME) to cross-check SHAP attributions, measure explanation consensus, or benchmark faithfulness.

### 2.2 Planned Addition: Grouped Temporal LIME (`models/xai/gru_lime.py`)

Why add LIME when Exact Grouped Shapley already computes exact coalition values in $2^9 = 512$ forward passes? In research evaluation, **Exact Grouped Shapley** measures global-to-baseline game-theoretic credit across *all* coalition sizes (from empty baseline to full instance), whereas **LIME** fits a *local linear surrogate* strictly in the immediate neighborhood around the simulated patient state. Comparing both exposes non-linear saturation, feature interactions, and explanation instability—critical evidence for an academic workbench.

#### Mathematical & Implementation Design

We design **Grouped Temporal LIME** over the **exact same 7 (Standard v3) or 9 (Integrated v3) `FeatureGroup` definitions** in `models/xai/gru_shap.py` so every attribution vector $\mathbf{w}^{\text{LIME}} \in \mathbb{R}^M$ aligns 1-to-1 with $\boldsymbol{\phi}^{\text{SHAP}} \in \mathbb{R}^M$:

1. **Interpretable Perturbation Space ($z' \in \{0, 1\}^M$ or $\alpha \in [0, 1]^M$):**
   - **Discrete Group-Masking Mode (primary, directly comparable to SHAP):** Each perturbed sample $z'^{(k)} \in \{0, 1\}^M$ activates or masks each clinical group toward the checkpoint's training-mean baseline (or zero-planned-event baseline for future carbs/bolus/activity) via the shared `_evaluate_coalition_masks(...)` forward path. Sample $K$ perturbations (default $K = 256$ for $M=9$, seeded deterministically via `np.random.default_rng(seed)`) biased toward small Hamming distances from $z' = \mathbf{1}$ (e.g., toggling 1 to 3 groups per sample, plus the unperturbed point $z' = \mathbf{1}$).
   - **Continuous Temporal-Amplitude Mode (sensitivity extension):** For continuous future/history channels (`planned_carbohydrates`, `planned_bolus_insulin`, `planned_activity`), optionally sample local scaling factors $\alpha_j \sim \text{clip}(\mathcal{N}(1.0, 0.25^2), 0, 1.5)$ around the planned dose/meal/MET to test local slope sensitivity in mg/dL per unit-fraction change.
2. **Distance Kernel ($\pi_x$):**
   - Exponential kernel over Hamming/Euclidean distance in interpretable group space:
     $$\pi_x(z'^{(k)}) = \exp\!\left(-\frac{\| \mathbf{1} - z'^{(k)} \|_2^2}{\sigma^2}\right), \quad \sigma = 0.75\sqrt{M}$$
   - Assigns highest weight to single-group and pairwise perturbations closest to the patient's actual What-If plan, unlike Shapley which weights empty/near-empty coalitions equally with near-full coalitions.
3. **Weighted Local Surrogate (Ridge Regression):**
   - Solve weighted Ridge regression with intercept $w_0$ and regularization $\lambda = 1.0$:
     $$\min_{w_0, \mathbf{w}} \sum_{k=1}^{K} \pi_x(z'^{(k)}) \left( f_h(z'^{(k)}) - w_0 - \mathbf{w}^\top z'^{(k)} \right)^2 + \lambda \|\mathbf{w}\|_2^2$$
   - Outputs `lime_weight_mg_dl` ($w_j$), `rank`, `direction`, `local_r2` (weighted $R^2$ fidelity of the linear surrogate to GRU outputs in the neighborhood), and `local_mae_mg_dl`.

#### Side-by-Side SHAP vs LIME Evaluation Metrics

| Metric | Definition | What It Tells Researchers |
| :--- | :--- | :--- |
| **Spearman Rank Correlation ($\rho$)** | Rank correlation between $|\phi_j^{\text{SHAP}}|$ and $|w_j^{\text{LIME}}|$ across the $M \in \{7, 9\}$ groups. | Whether both explainers identify the same top clinical drivers (e.g., `recent_glucose` vs `planned_carbohydrates` vs `planned_activity`). |
| **Top-$k$ Set Overlap ($k=3$)** | Jaccard / overlap fraction of the top 3 ranked groups. | Consistency of concise UI summaries shown to clinicians. |
| **Sign / Direction Agreement** | Fraction of active groups where $\text{sign}(\phi_j^{\text{SHAP}}) == \text{sign}(w_j^{\text{LIME}})$, reported overall and specifically for actionable future groups (`planned_carbohydrates`, `planned_bolus_insulin`, `planned_activity`). | Flags local non-monotonicity or confounding reversals where global coalition averaging (SHAP) and local slope (LIME) disagree. |
| **Deletion Faithfulness (AOPC / AUC)** | Iteratively mask groups to baseline in descending order of $|\text{attribution}|$ and measure mean absolute change in predicted glucose $\Delta \hat{y}_h$ across steps $1..M$. | Empirical faithfulness: higher area under the deletion curve confirms the ranked attributions truly drive the GRU's output. |
| **Surrogate Fidelity & Residual** | LIME weighted $R^2$ and MAE on held-out neighborhood masks; SHAP `additivity_error_mg_dl`. | Diagnoses when a linear local surrogate (LIME) breaks down due to strong GRU recurrent non-linearities. |
| **Multi-Seed Stability & Runtime** | Standard deviation of LIME weights across 5 random seeds (when unfixed) vs deterministic SHAP; wall-clock ms per sample in CPU PyTorch and browser JS. | Quantifies the determinism advantage of exact $2^9=512$ grouped Shapley on compact GRUs vs sampling-based LIME. |

```mermaid
flowchart LR
    INST["Patient Window (history, static, future)\n+ GRU v3 Checkpoint"] --> GROUPS["Shared 7/9 Feature Groups\n(models/xai/gru_shap.py)"]
    GROUPS --> SHAP_PATH["Exact Grouped Shapley (Existing)\nAll 2^7=128 or 2^9=512 coalitions"]
    GROUPS --> LIME_PATH["Grouped Temporal LIME (Planned)\nK=256 local masks + exp kernel + Ridge"]
    SHAP_PATH --> CMP["XAI Comparator & Faithfulness Evaluator\n(Spearman rho, Sign Agreement, Deletion AUC, R^2)"]
    LIME_PATH --> CMP
    CMP -->|"Consensus or Disagreement Flag"| GUARD["KG-Grounded Guardrail Engine"]
```

---

## 3. Track A: Realistic 3-Month FYP-B Execution Roadmap (Weeks 1–12)

This roadmap is scoped for a **solo student or 2–3 member FYP-B team** working alongside university coursework. It focuses on high-impact research integration, reproducible benchmarks, and academic clarity rather than speculative infrastructure.

### 3.1 Monthly Milestone Plan

#### Month 1 (Weeks 1–4): KG-to-Simulator Guardrail Contract & Report/Algorithm Narrative Fixes
- **KG Evidence Curation & Governance Activation:** Audit the 42 candidate edges in `relationship_catalog.json` against `references.json`; review and promote the core T2DM, CKD/`eGFR`, complication, hypoglycemia, insulin, diet, and physical activity edges from `candidate_for_review` to `reviewed` via the existing `kg_reviewer` -> `kg_curator` workflow (no bulk promotion). Author and review 6–10 targeted safety/caution relationships (covering high-MET exercise + vascular/renal/hypoglycemia risk, and CKD + insulin clearance) with explicit literature citations.
- **Guardrail Engine Backend:** Implement `web/backend/services/kg_guardrail_service.py` and unit tests (`web/backend/tests/test_kg_guardrail_service.py`) enforcing the fail-closed `evidenceStatus == "reviewed"` filter and the four rule families (`G1–G4`). Add `POST /api/doctor/patients/<patient_id>/whatif-guardrails` in `web/backend/app.py` with full Doctor role + `clinician_patient_assignments` authorization checks.
- **Report & Algorithm Narrative Alignment:** Fix the Sprint 3 report structural and framing gaps (aligned with `03-technical-clarity-and-report-fixes.md`), establishing the Research Workbench identity, verified model progression metrics, and strict `deployment-truth.md` compliance.

#### Month 2 (Weeks 5–8): Grouped Temporal LIME + SHAP-vs-LIME Benchmark + Guardrail UI Integration
- **Grouped Temporal LIME Engine:** Implement `models/xai/gru_lime.py` sharing `FeatureGroup` definitions and `_evaluate_coalition_masks` from `models/xai/gru_shap.py`, plus a unified CLI (`python -m models.xai.compare_xai`) outputting paired SHAP + LIME JSON (including multi-horizon support at +60, +180, +360 min).
- **Backend / Worker Parity:** Expose `POST /api/doctor/patients/<patient_id>/xai-compare` (or integrate into `gru_shap_service.py` for both 7-group Medium v3 and 9-group Integrated v3) and optionally add a lightweight JS weighted-Ridge LIME solver alongside `exactShapley.ts` in `conditionalPrediction.worker.ts` so browser-only mode stays self-contained.
- **Guardrail & XAI UI Integration:** Build `WhatIfGuardrailBanner.tsx` and `XaiComparisonPanel.tsx` inside `ConditionalSimulatorPanel.tsx` (Doctor workspace) and link guardrail provenance into `PatientKnowledgeGraphPanel.tsx`. Verify zero PHI leakage to Aura and zero raw KG leakage to patient views.

#### Month 3 (Weeks 9–12): Evaluation Protocol, Ablation/Faithfulness Benchmarks, Usability Study & Final FYP-B Report
- **XAI Faithfulness & Agreement Benchmarks:** Run `compare_xai` across held-out Shanghai T2DM and CGMacros T2D test windows; compute Spearman $\rho$, Top-3 overlap, sign agreement, deletion faithfulness AUC, LIME local $R^2$, multi-seed stability, and runtime latency.
- **Guardrail Verification Suite:** Evaluate curated clinical vignette scenarios (CKD + bolus, CVD/nephropathy + 6+ MET exercise, confounding insulin rise, unreviewed-edge exclusion) verifying 100% citation traceability and zero false firing on `candidate_for_review` edges.
- **Academic / Clinician Usability & Interpretability Study:** Conduct a structured small-N evaluation (5–8 participants: academic supervisors, computing/health-informatics reviewers, and/or invited clinical advisors) using de-identified retrospective test cases on the Research Workbench to evaluate interpretability clarity, trust calibration on confounding warnings, and guardrail usefulness.
- **Final FYP-B Thesis & Deployment Verification:** Compile figures, tables, reproducible artifact scripts, and verify production Vercel + Render deployment truth checks (`deployment-truth.md`).

### 3.2 Milestones, Deliverables, and Measurable Success Criteria

| Month | Milestone | Key Deliverables | Measurable Success Criteria |
| :--- | :--- | :--- | :--- |
| **Month 1** (W1–W4) | KG Guardrail Contract & Narrative Reset | • Curated `reviewed` Aura subgraph + 6–10 safety edges<br>• `kg_guardrail_service.py` + `/whatif-guardrails` route<br>• Updated FYP-B report outline & model tables | • 0 `candidate_for_review` edges used in guardrail reasoning (100% unit-tested fail-closed)<br>• Every guardrail alert carries $\ge 1$ valid `sourceRefs` ID<br>• Report passes `deployment-truth.md` audit |
| **Month 2** (W5–W8) | LIME Addition & Workbench UI Integration | • `models/xai/gru_lime.py` + comparison CLI<br>• `WhatIfGuardrailBanner.tsx` + `XaiComparisonPanel.tsx`<br>• Doctor workspace end-to-end tests | • LIME runs over identical 7/9 groups with local weighted $R^2$ reported<br>• Backend + frontend unit tests pass (`pytest` / `unittest` + `vitest` + `tsc`)<br>• UI renders guardrails + SHAP-vs-LIME side-by-side without blocking 6h forecast |
| **Month 3** (W9–W12) | Benchmarks, Usability Study & Thesis | • SHAP-vs-LIME faithfulness & latency report<br>• Guardrail scenario test matrix<br>• Small-N usability study results + Final FYP-B Report | • Faithfulness & agreement benchmarked on $\ge 100$ held-out Shanghai/CGMacros windows<br>• 100% pass rate on guardrail clinical-vignette & confounding-detection tests<br>• Usability survey completed ($N \ge 5$) with documented findings in thesis |

### 3.3 Risks, Mitigations, and Explicit 3-Month Out-of-Scope Boundaries

| Risk | Likelihood / Impact | Concrete Mitigation |
| :--- | :--- | :--- |
| **Sparse `reviewed` KG edges in live Aura** | High / High | Run `cypher/audit/` + `relationship_evidence_matrix.csv` review in Week 1; explicitly document any unreviewed concepts as intentional governance gaps (`G4`) rather than auto-promoting edges. |
| **LIME local instability or low $R^2$ on non-linear GRU** | Medium / Medium | Use deterministic seeded stratified sampling around $z'=\mathbf{1}$, log weighted $R^2$ and multi-seed variance, and surface low-consensus warnings directly as a research finding. |
| **Render/Vercel deployment drift during UI updates** | Medium / Medium | Re-run `curl.exe -sI` `content-type` checks (`deployment-truth.md`) and keep browser Web Worker fallback functional even if backend cold-starts. |
| **Difficulty recruiting practicing clinicians within 12 weeks** | Medium / Medium | Scope the Month 3 study explicitly as an academic usability & trust-calibration evaluation with supervisors/research peers plus any available clinical advisor, using retrospective de-identified cases only. |

**Explicitly Out of Scope for the 3-Month FYP-B Window:**
1. Training causal counterfactual neural architectures (CRN / G-Net) or biophysical ODE glucose-insulin replacements.
2. Prospective patient recruitment, IRB clinical trials, or live hospital EHR/HIS integration (e.g., Borneo Medical Centre production deployment).
3. Real-time Bluetooth/API ingestion from commercial CGM hardware (FreeStyle Libre, Dexcom) or automated insulin dosing recommendations.
4. Type 1 Diabetes physical-activity modeling (CGMacros supplied no T1D activity targets) or Malaysian food-database expansion in training weights.
5. Re-enabling the legacy heuristic endpoints currently gated at HTTP 501 in `web/backend/app.py`.

---

## 4. Track B: 6–12 Month Future Vision (Stakeholder & Hospital Research Partners)

While Track A delivers a rigorous, honest Research Workbench within FYP-B, the architecture is designed to grow into a translational research platform over 6–12 months with institutional and clinical partners (such as **Borneo Medical Centre** or university clinical collaborators, subject to formal ethics/IRB approval).

1. **Causal Counterfactual & Biophysical ODE Upgrades (Solving Treatment-Selection Confounding):**
   - Replace the observational-only What-If delta interpretation and the static heuristic stub in `digital_twin/causal_simulation/counterfactual_engine.py` with time-varying counterfactual estimators—specifically **Counterfactual Recurrent Networks (CRN)** or **G-Net** (temporal g-computation)—or a hybrid physics-informed **biophysical ODE + GRU residual** model.
   - This directly resolves the confounding documented in `docs/conditional-model-audit.md` (where higher blood glucose prompts higher insulin administration in observational data), enabling valid hypothetical "what if insulin or meal is withheld" experiments when formulation pharmacokinetics and treatment propensity are recorded.
2. **Local Malaysian / Sarawakian Cohort & Food Composition Validation:**
   - Establish a formal IRB-approved retrospective/prospective research protocol with local hospital partners (e.g., **Borneo Medical Centre**, Kuching) to evaluate domain generalization on Malaysian/Sarawakian T2DM patients, capturing ethnicity, local comorbidity prevalence (CKD, CVD), and oral hypoglycemic agents alongside insulin.
   - Extend `web/backend/services/food_composition_service.py` from USDA SR Legacy (`usda-sr-legacy.zip`) to incorporate Malaysian and Sarawakian dietary composition tables (e.g., Malaysian Food Composition Database / local staples such as rice dishes, kolo mee, Sarawak laksa, and regional kuih) so carbohydrate, protein, fat, and fiber inputs reflect local meals accurately.
3. **Multi-CGM Hardware & Interoperable Data Adapters:**
   - Build validated ingestion adapters for Abbott FreeStyle Libre and Dexcom Clarity CSV/API exports alongside HL7 FHIR `Observation` and `MedicationAdministration` resources, standardizing 15-minute alignment, sensor warm-up exclusions, and missingness masks rather than relying solely on static Shanghai/CGMacros research archives.
4. **Governed Multi-Site Knowledge Graph Expansion:**
   - Upgrade the Phase-2 Supabase proposal workflow (`docs/kg-change-governance-proposal.md`) with **versioned KG releases**, **automated pre-publish Aura snapshots and rollback scripts**, two-reviewer clinical sign-off for safety rules, and curated integration of **Malaysian Clinical Practice Guidelines (CPG) for Management of Type 2 Diabetes Mellitus** alongside ADA Standards of Care.

---

## References (Verified Repository Sources)

- [clinical-knowledge-graph-aura.md](../clinical-knowledge-graph-aura.md) — Neo4j Aura `:MedicalConcept` architecture, zero-PHI boundary, `evidenceStatus=reviewed` policy.
- [kg-change-governance-proposal.md](../kg-change-governance-proposal.md) — Role-separated `kg_reviewer` / `kg_curator` governance and Phase-2 boundary.
- [integrated-v3-activity.md](../integrated-v3-activity.md) — Integrated Conditional GRU v3 architecture, MET encoding (`1.00–7.74` MET), and held-out 24-horizon mean MAE across 6h (`25.19` / `26.31` mg/dL; 360m MAE: `30.52` / `32.18` mg/dL).
- [conditional-model-audit.md](../conditional-model-audit.md) — Treatment-selection confounding audit (~80% negative meal peak, 100% positive bolus peak) and CRN/G-Net citations.
- [deployment-truth.md](../deployment-truth.md) — Production deployment verification, HTTP 501 prototype endpoint gating, and honesty grep checks.
- [models/xai/README.md](../../models/xai/README.md) & [gru_shap.py](../../models/xai/gru_shap.py) — Implemented Exact Grouped Shapley ($2^7=128$ / $2^9=512$) and optional `shap` wrappers.
- [gru_shap_service.py](../../web/backend/services/gru_shap_service.py) & [exactShapley.ts](../../web/frontend/src/lib/exactShapley.ts) — Backend Medium v3 and browser Web Worker Exact Grouped Shapley implementations.
- [knowledge_graph_analysis_service.py](../../web/backend/services/knowledge_graph_analysis_service.py), [clinical_knowledge_graph_service.py](../../web/backend/services/clinical_knowledge_graph_service.py), [knowledge_graph_service.py](../../web/backend/services/knowledge_graph_service.py), & [prediction_history_kg_service.py](../../web/backend/services/prediction_history_kg_service.py) — Current KG read, composition, analysis, and passive SHAP visualization services.
- [counterfactual_engine.py](../../digital_twin/causal_simulation/counterfactual_engine.py) — Legacy static heuristic module behind gated `/api/patients/<patient_id>/simulate`.
