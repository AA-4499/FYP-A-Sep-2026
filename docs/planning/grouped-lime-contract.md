# Grouped Temporal LIME Design and JSON Contract

**Status:** Contract proposal for WP-3; implementation is planned.  
**Owner:** Fa Zhen (@FZhen2450), algorithm and browser parity  
**Integration owner:** Andy (@AA-49), backend service and `/xai-compare` route  
**Baseline:** Exact Grouped Shapley already implemented in `models/xai/gru_shap.py`; this document specifies the planned LIME comparison.

## 1. Purpose and boundaries

Grouped Temporal LIME explains one chronological GRU forecast by perturbing whole clinical feature groups over time, then fitting a locally weighted linear surrogate to the model's output at a requested forecast horizon.

The contract supports the existing Standard v3 (7 groups) and Integrated v3 (9 groups) feature mappings in `models/xai/gru_shap.py`. The same ordered feature keys and group masks must be used by Python and browser implementations.

LIME is a local approximation of this model's forecast. Its coefficients are not causal effects, clinical advice, insulin dosing guidance, or evidence that an intervention will change a patient's glucose. The endpoint must identify the model, method, target horizon, and local fit quality. A poor local fit must be reported as poor; it must not be hidden by returning only coefficients.

## 2. Explanation procedure

For a single input window and target horizon:

1. Resolve the feature-group schema from the model dimensions: Standard v3 uses `input_dim=14, future_dim=10`; Integrated v3 uses `input_dim=15, future_dim=17`. Both use `static_dim=4`.
2. Build binary coalition masks of shape `(n_samples, n_groups)`. The all-ones mask is the explained instance; the all-zeros mask is the reference instance. The reference is the same model input with every group's history, static, and future channels replaced using the baseline policy in Section 3.
3. Evaluate the frozen GRU for every masked input at the selected horizon. Keep the prediction unit as mg/dL.
4. Let `d` be the Euclidean distance between a binary coalition mask and the all-ones mask (equivalently, the square root of the number of excluded groups). Weight it with `exp(-(d / kernel_width)^2)`, where `kernel_width = 0.75 * sqrt(n_groups)`.
5. Fit a weighted Ridge surrogate with `alpha=1.0`, including an intercept. Return each group's coefficient, the surrogate's prediction at the explained mask, the GRU prediction, and local weighted R-squared.
6. Use a caller-provided integer seed for reproducible perturbation sampling. Include the effective seed and sample count in the response.

The initial implementation uses discrete group inclusion (binary masks), not continuous perturbations of individual channels. Do not silently change the kernel, baseline, regularization, or sampling procedure; a methodological change requires a contract version increment and benchmark review.

## 3. Shared feature groups and baseline policy

Feature keys and order are normative and match `STANDARD_V3_FEATURE_GROUPS` and `INTEGRATED_V3_FEATURE_GROUPS` in `models/xai/gru_shap.py`.

| Order | Key | Standard v3 | Integrated v3 |
| --- | --- | --- | --- |
| 1 | `recent_glucose` | Recent glucose history (history channel 0) | Same |
| 2 | `time_of_day` | Time-of-day history (1, 2) and future (0, 1) | Same |
| 3 | `recorded_meal_history` | Recorded meal history (3–9) | Same |
| 4 | `demographics` | Static age/BMI and missingness flags (0–3) | Same |
| 5 | `historical_bolus_iob` | Historical insulin / IOB (10–13) | Historical insulin / IOB (10–14) |
| 6 | `planned_carbohydrates` | Planned carbohydrate channels (future 2–5) | Same |
| 7 | `planned_bolus_insulin` | Planned bolus channels (future 6–9) | Future 6–9 and 16 |
| 8 | `planned_macros` | Not present | Planned protein/fat/fiber (future 10–13) |
| 9 | `planned_activity` | Not present | Planned physical activity (future 14–15) |

The coalition-off value for a channel group must be the same training-derived baseline used by Exact Grouped Shapley for the same checkpoint and preprocessing statistics. In particular, use the stored training medians and existing time-channel baseline behavior; do not compute a new baseline from the explained window or a held-out cohort. The implementation must make this behavior explicit in its metadata so Python, backend, and browser results are comparable.

The group key list and order are part of the response contract. A model with dimensions other than the two supported schemas must fail with a structured unsupported-schema error unless an explicit, validated feature-group mapping is supplied.

## 4. Request JSON

The backend adapter may wrap this object with authenticated user and patient-assignment context, but must not accept an arbitrary model path, checkpoint path, file URL, or unvalidated feature-group mapping from a client.

```json
{
  "contract_version": "grouped-lime.v1",
  "model_id": "integrated_v3",
  "window_id": "opaque-window-reference",
  "horizons_minutes": [60, 180, 360],
  "num_samples": 2048,
  "seed": 42
}
```

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `contract_version` | string | yes | Must equal `grouped-lime.v1`. |
| `model_id` | string | yes | Server-allowlisted model identifier; never a filesystem path. |
| `window_id` | string | yes | Opaque server-resolved reference; no patient name, email, MRN, or raw user ID. |
| `horizons_minutes` | integer array | yes | Non-empty, unique supported forecast horizons. Initial supported values: 60, 180, 360. |
| `num_samples` | integer | yes | Between 128 and 8192 inclusive. |
| `seed` | integer | yes | Non-negative deterministic random seed. |

The service obtains the input tensors and model artifact from the authenticated server-side context for `window_id`. The public request does not carry raw CGM traces or tensor values.

## 5. Response JSON

One result is returned per requested horizon. Attribution coefficients are in mg/dL for a one-unit change in the binary group indicator around the local surrogate; their sign describes the surrogate's local association with the model output, not a causal effect.

```json
{
  "contract_version": "grouped-lime.v1",
  "method": "grouped_temporal_lime",
  "model": {
    "id": "integrated_v3",
    "checkpoint_version": "integrated_v3_20261116",
    "schema": "integrated_v3",
    "input_dim": 15,
    "static_dim": 4,
    "future_dim": 17
  },
  "baseline": {
    "policy": "training_median_by_checkpoint",
    "preprocessing_version": "integrated_v3_20261116"
  },
  "sampling": {
    "num_samples_requested": 2048,
    "num_samples_used": 2048,
    "seed": 42,
    "kernel": "exponential_l2",
    "kernel_width": 2.25,
    "ridge_alpha": 1.0
  },
  "feature_groups": [
    "recent_glucose",
    "time_of_day",
    "recorded_meal_history",
    "demographics",
    "historical_bolus_iob",
    "planned_carbohydrates",
    "planned_bolus_insulin",
    "planned_macros",
    "planned_activity"
  ],
  "explanations": [
    {
      "horizon_minutes": 60,
      "model_prediction_mg_dl": 148.2,
      "baseline_prediction_mg_dl": 132.4,
      "surrogate_prediction_mg_dl": 147.6,
      "local_weighted_r2": 0.91,
      "local_weighted_mae_mg_dl": 2.8,
      "attributions": [
        {"feature_key": "planned_carbohydrates", "label": "Planned Carbohydrates", "coefficient_mg_dl": 8.7, "rank": 1},
        {"feature_key": "planned_bolus_insulin", "label": "Planned Bolus Insulin", "coefficient_mg_dl": 2.1, "rank": 2},
        {"feature_key": "recent_glucose", "label": "Recent Glucose Trend", "coefficient_mg_dl": 1.2, "rank": 3},
        {"feature_key": "historical_bolus_iob", "label": "Historical Insulin (IOB)", "coefficient_mg_dl": -0.8, "rank": 4},
        {"feature_key": "planned_activity", "label": "Planned Physical Activity", "coefficient_mg_dl": 0.5, "rank": 5},
        {"feature_key": "time_of_day", "label": "Time of Day", "coefficient_mg_dl": 0.3, "rank": 6},
        {"feature_key": "planned_macros", "label": "Planned Protein/Fat/Fiber", "coefficient_mg_dl": -0.2, "rank": 7},
        {"feature_key": "recorded_meal_history", "label": "Recorded Meal History", "coefficient_mg_dl": 0.1, "rank": 8},
        {"feature_key": "demographics", "label": "Demographics (Age/BMI)", "coefficient_mg_dl": 0.0, "rank": 9}
      ]
    }
  ],
  "warnings": []
}
```

Every group defined by the selected schema must appear in every horizon result, including zero-valued coefficients (7 for Standard v3; 9 for Integrated v3). Sort by descending absolute coefficient for display while retaining a stable tie-break by the normative group order. `baseline_prediction_mg_dl` is the GRU output with all groups masked off; `surrogate_prediction_mg_dl` is the fitted local model's output at the all-ones coalition. The `local_weighted_r2` and `local_weighted_mae_mg_dl` describe surrogate fidelity on the sampled neighborhood, not forecast accuracy.

For Standard v3, set `schema` to `standard_v3`, use its 7 ordered keys, and report dimensions 14/4/10. `kernel_width` is 1.9843 (unrounded internal value `0.75 * sqrt(7)`); for Integrated v3 it is 2.25.

## 6. Errors and low-fidelity results

Errors use a stable machine-readable envelope:

```json
{
  "contract_version": "grouped-lime.v1",
  "error": {
    "code": "UNSUPPORTED_HORIZON",
    "message": "The requested forecast horizon is not available for this model.",
    "retryable": false
  }
}
```

Initial error codes: `INVALID_REQUEST`, `UNSUPPORTED_MODEL`, `UNSUPPORTED_SCHEMA`, `UNSUPPORTED_HORIZON`, `WINDOW_NOT_FOUND`, `MODEL_UNAVAILABLE`, `EXPLANATION_FAILED`. Do not include raw patient data, stack traces, secret configuration, or provider responses in client-visible error messages.

Return a normal explanation plus `LOW_LOCAL_FIDELITY` in `warnings` when weighted R-squared is below 0.70. Do not suppress the result or upgrade the fidelity label. If an explanation cannot be computed, return a structured error rather than fabricated or cached coefficients from another window.

## 7. SHAP comparison and benchmark alignment

The comparison adapter should align SHAP and LIME by `model_id`, `window_id`, `horizon_minutes`, feature-group key, and preprocessing/checkpoint version. It may report rank correlation, top-k overlap, sign agreement, deletion faithfulness AUC, local weighted R-squared, and latency as separate measures. Do not present agreement as proof that either method is correct; compare both against the same held-out windows and the same model outputs.

The API/UI must label the methods **Exact Grouped Shapley** and **Grouped Temporal LIME** distinctly. Do not label LIME coefficients as SHAP values, causal effects, risk scores, or treatment recommendations.

## 8. Privacy and provenance

- Keep the endpoint behind the planned authenticated doctor/researcher authorization and patient-assignment checks; the service integration owner owns endpoint hardening.
- Keep patient identifiers and raw patient data out of Neo4j Aura and out of explanation metadata, logs, benchmark summaries, and error payloads.
- Record model/checkpoint and preprocessing versions, schema, baseline policy, seed, sample count, horizon, and contract version with every saved benchmark result.
- Use de-identified or opaque window references in reproducibility artifacts. Any off-repository dataset, checkpoint, or benchmark bundle needs a handoff receipt issue as required by the repository guide.

## 9. Versioning and acceptance checklist

Increment the contract version when changing feature keys/order, dimensions, baseline semantics, kernel, Ridge alpha, supported horizon semantics, units, or response meaning. Additive optional metadata may remain within v1 if existing consumers can ignore it safely.

- [ ] Python and browser implementations use the same feature keys, order, masks, baseline, kernel, and horizon target.
- [ ] Standard v3 and Integrated v3 request/response fixtures cover all supported horizons.
- [ ] Fixed-seed requests produce deterministic results within documented floating-point tolerance.
- [ ] The all-ones coalition equals the model prediction; the all-zeros coalition equals the declared baseline prediction.
- [ ] Low-fidelity output is visible and warning-tagged.
- [ ] Errors are structured and contain no PHI or internal stack details.
- [ ] SHAP and LIME are named and compared accurately, with no causal or clinical advice claims.
