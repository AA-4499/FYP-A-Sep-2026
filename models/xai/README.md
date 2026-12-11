# Explainable AI (XAI) & SHAP Explainer Tooling

Contains offline explainability tools for the chronological conditional GRU glucose forecasting models (`models/xai/gru_shap.py`) as well as tabular SHAP artifacts consumed by `web/backend/services/xai_service.py`.

## Grouped Shapley Explanations for Chronological GRU (`models/xai/gru_shap.py`)

`models/xai/gru_shap.py` computes **Exact Grouped Shapley values** over clinical feature groups for both standard v3 and integrated v3 conditional GRU checkpoints:

- **Standard Conditional v3** (`input_dim=14`, `future_dim=10`, $2^7 = 128$ coalitions):
  1. `recent_glucose` — *Recent Glucose Trend* (`history[0]`)
  2. `time_of_day` — *Time of Day* (`history[1:3]`, `future[0:2]`)
  3. `recorded_meal_history` — *Recorded Meal History* (`history[3:10]`)
  4. `demographics` — *Demographics (Age/BMI)* (`static[0:4]`)
  5. `historical_bolus_iob` — *Historical Insulin (IOB)* (`history[10:14]`)
  6. `planned_carbohydrates` — *Planned Carbohydrates* (`future[2:6]`)
  7. `planned_bolus_insulin` — *Planned Bolus Insulin* (`future[6:10]`)
- **Integrated Conditional v3** (`input_dim=15`, `future_dim=17`, $2^9 = 512$ coalitions):
  - Includes all 7 groups above (extending `historical_bolus_iob` with `history[14]` and `planned_bolus_insulin` with `future[16]` for `insulin_source_available`), plus:
  8. `planned_macros` — *Planned Protein/Fat/Fiber* (`future[10:14]`)
  9. `planned_activity` — *Planned Physical Activity* (`future[14:16]`)

### Exact Additivity & Output Contract

Masked (out-of-coalition) groups are replaced by the checkpoint's training-mean baseline (`history_mean`, `[static_mean[0], static_mean[1], 0, 0]`, `future_mean`), and the persistence anchor `history[-1, 0]` tracks the active vs. baseline glucose channel so that:

```text
base_value_mg_dl + sum(feature.shap_value) == predicted_value_mg_dl
```

`explain_chronological_exact_shapley(...)` returns a JSON-serializable dictionary with `method="exact_grouped_shapley"`, `target_horizon_min`, `base_value_mg_dl`, `predicted_value_mg_dl`, `additivity_error_mg_dl`, and `features` sorted descending by `abs_shap_value` (`rank = 1..N`, `direction = "positive" | "negative"`, and `impact_summary`).

### Optional Official `shap` Library Wrapper

`explain_chronological_with_shap_library(...)` wraps:
- `shap.KernelExplainer` over grouped binary coalitions (`method="kernel"`)
- `shap.GradientExplainer` summed over time steps per channel and aggregated by group (`method="gradient"`)

If `shap` is not installed, it raises a clear `ImportError`.

### CLI Usage

Evaluate a trained checkpoint and write ranked global + per-prediction positive/negative SHAP JSON to `models/evaluation/gru_shap_summary.json`:

```bash
python -m models.xai.gru_shap \
  --checkpoint models/evaluation/integrated_v3_20261116/checkpoint.pt \
  --output models/evaluation/gru_shap_summary.json
```

Optional flags:
- `--input <path.json>`: JSON containing a single sample or a `{"samples": [...]}` / `[...]` batch (defaults to sibling `synthetic_parity.json` or `test_input_example.json` if present).
- `--horizon <minutes>`: Target forecast horizon in minutes (defaults to the final horizon, e.g. `360`).
- `--max-samples <n>`: Cap the number of samples evaluated.
