"""Exact Grouped Shapley explanations for the Medium v3 Conditional GRU."""
from __future__ import annotations

import math
from typing import Any, Dict, List, Mapping, Optional, Tuple

import numpy as np
import torch

SHAP_GROUPS: Tuple[Tuple[str, str], ...] = (
    ("recent_glucose", "Recent Glucose Trend"),
    ("time_of_day", "Time of Day"),
    ("recorded_meal_history", "Recorded Meal History"),
    ("demographics", "Demographics (Age/BMI)"),
    ("historical_bolus_iob", "Historical Insulin (IOB)"),
    ("planned_carbohydrates", "Planned Carbohydrates"),
    ("planned_bolus_insulin", "Planned Bolus Insulin"),
)

_NUM_GROUPS = len(SHAP_GROUPS)
_NUM_COALITIONS = 1 << _NUM_GROUPS  # 128

_SHAPLEY_WEIGHTS: Tuple[float, ...] = tuple(
    math.factorial(s) * math.factorial(_NUM_GROUPS - s - 1) / math.factorial(_NUM_GROUPS)
    for s in range(_NUM_GROUPS)
)


def _normalize_static(
    static_raw: Any,
    static_median: np.ndarray,
    static_mean: np.ndarray,
    static_scale: np.ndarray,
) -> np.ndarray:
    """Convert raw static context [age, bmi, age_missing, bmi_missing] to model input."""
    arr = np.asarray(
        [np.nan, np.nan, 1.0, 1.0] if static_raw is None else static_raw,
        dtype=np.float32,
    ).reshape(-1)
    if arr.size == 2:
        missing = (~np.isfinite(arr)).astype(np.float32)
        arr = np.concatenate([arr, missing])
    elif arr.size != 4:
        raise ValueError("static_raw must have length 2 or 4.")

    out = np.zeros(4, dtype=np.float32)
    vals = np.where(np.isfinite(arr[:2]), arr[:2], static_median)
    out[:2] = ((vals - static_mean) / static_scale).astype(np.float32)
    out[2:4] = arr[2:4]
    return out


def _resolve_hist_future_iob(
    history_raw: np.ndarray,
    future_raw: np.ndarray,
    future_no_bolus_raw: Optional[np.ndarray],
) -> np.ndarray:
    """Separate historical decayed IOB from planned future bolus IOB across future bins."""
    if future_no_bolus_raw is not None:
        arr = np.asarray(future_no_bolus_raw, dtype=np.float32)
        if arr.shape != future_raw.shape:
            raise ValueError("future_no_bolus_raw must match future_raw shape.")
        return arr[:, 6].copy()

    if not np.any(future_raw[:, 7] > 0):
        return future_raw[:, 6].copy()

    first_bolus_idx = int(np.argmax(future_raw[:, 7] > 0))
    hist_iob = np.zeros(future_raw.shape[0], dtype=np.float32)
    if first_bolus_idx > 0:
        hist_iob[:first_bolus_idx] = future_raw[:first_bolus_idx, 6]
    return hist_iob


def _format_impact_summary(shap_value: float) -> str:
    if shap_value >= 0:
        return f"Raises predicted glucose by +{shap_value:.1f} mg/dL"
    return f"Lowers predicted glucose by {shap_value:.1f} mg/dL"


def compute_medium_v3_shap(
    model: torch.nn.Module,
    history_raw: np.ndarray,
    static_raw: Any,
    future_raw: np.ndarray,
    stats: Mapping[str, Any],
    target_horizon_min: int = 240,
    horizon_index: int = -1,
    future_no_bolus_raw: Optional[np.ndarray] = None,
) -> Dict[str, Any]:
    """Compute Exact Grouped Shapley values across all 2^7 = 128 coalitions in one batch."""
    history = np.asarray(history_raw, dtype=np.float32)
    future = np.asarray(future_raw, dtype=np.float32)
    if history.ndim != 2 or history.shape[1] != 14:
        raise ValueError("history_raw must have shape (sequence_length, 14).")
    if future.ndim != 2 or future.shape[1] != 10:
        raise ValueError("future_raw must have shape (future_steps, 10).")

    scalers = {k: np.asarray(v, dtype=np.float32) for k, v in stats.items()}
    history_mean = scalers["history_mean"]
    history_scale = scalers["history_scale"]
    static_median = scalers["static_median"]
    static_mean = scalers["static_mean"]
    static_scale = scalers["static_scale"]
    future_mean = scalers["future_mean"]
    future_scale = scalers["future_scale"]
    target_mean = scalers["target_mean"]
    target_scale = scalers["target_scale"]

    num_horizons = int(target_mean.shape[0])
    h_idx = horizon_index if horizon_index >= 0 else num_horizons + horizon_index
    if not 0 <= h_idx < num_horizons:
        raise ValueError(f"horizon_index {horizon_index} out of range for {num_horizons} horizons.")

    h_present = ((history - history_mean) / history_scale).astype(np.float32)
    s_present = _normalize_static(static_raw, static_median, static_mean, static_scale)
    f_present = ((future - future_mean) / future_scale).astype(np.float32)

    hist_iob_raw = _resolve_hist_future_iob(history, future, future_no_bolus_raw)
    plan_iob_raw = np.maximum(0.0, future[:, 6] - hist_iob_raw).astype(np.float32)
    hist_iob_norm = ((hist_iob_raw - future_mean[6]) / future_scale[6]).astype(np.float32)
    plan_iob_delta_norm = (plan_iob_raw / future_scale[6]).astype(np.float32)
    zero_carb_norm = np.float32((0.0 - float(future_mean[2])) / float(future_scale[2]))

    masks = np.arange(_NUM_COALITIONS, dtype=np.int32)
    h_batch = np.zeros((_NUM_COALITIONS, history.shape[0], 14), dtype=np.float32)
    s_batch = np.zeros((_NUM_COALITIONS, 4), dtype=np.float32)
    f_batch = np.zeros((_NUM_COALITIONS, future.shape[0], 10), dtype=np.float32)
    # Absent planned_carbohydrates means 0 g planned carbs (unplanned meal baseline).
    f_batch[:, :, 2] = zero_carb_norm

    m_glucose = (masks & (1 << 0)) != 0
    m_time = (masks & (1 << 1)) != 0
    m_meal_hist = (masks & (1 << 2)) != 0
    m_demo = (masks & (1 << 3)) != 0
    m_hist_iob = (masks & (1 << 4)) != 0
    m_plan_carb = (masks & (1 << 5)) != 0
    m_plan_bolus = (masks & (1 << 6)) != 0

    h_batch[m_glucose, :, 0] = h_present[:, 0]

    h_batch[m_time, :, 1:3] = h_present[:, 1:3]
    f_batch[m_time, :, 0:2] = f_present[:, 0:2]

    h_batch[m_meal_hist, :, 3:10] = h_present[:, 3:10]
    f_batch[m_meal_hist, :, 4:6] = f_present[:, 4:6]

    s_batch[m_demo, :] = s_present

    h_batch[m_hist_iob, :, 10:14] = h_present[:, 10:14]
    f_batch[m_hist_iob, :, 8:10] = f_present[:, 8:10]

    f_batch[m_plan_carb, :, 2:4] = f_present[:, 2:4]

    m_both_iob = m_hist_iob & m_plan_bolus
    m_hist_only = m_hist_iob & (~m_plan_bolus)
    m_plan_only = (~m_hist_iob) & m_plan_bolus

    f_batch[m_both_iob, :, 6] = f_present[:, 6]
    f_batch[m_both_iob, :, 7] = f_present[:, 7]

    f_batch[m_hist_only, :, 6] = hist_iob_norm

    f_batch[m_plan_only, :, 6] = plan_iob_delta_norm
    f_batch[m_plan_only, :, 7] = f_present[:, 7]

    was_training = bool(getattr(model, "training", False))
    try:
        if was_training:
            model.eval()
        with torch.no_grad():
            raw_outputs = model(
                torch.from_numpy(h_batch),
                torch.from_numpy(s_batch),
                torch.from_numpy(f_batch),
            )
    finally:
        if was_training:
            model.train()

    anchor_glucose = float(history[-1, 0])
    coalition_preds = (
        raw_outputs[:, h_idx].detach().cpu().numpy().astype(np.float64)
        * float(target_scale[h_idx])
        + float(target_mean[h_idx])
        + anchor_glucose
    )
    if not np.isfinite(coalition_preds).all():
        raise RuntimeError("SHAP evaluation produced non-finite glucose predictions.")

    phi: List[float] = []
    for group_idx in range(_NUM_GROUPS):
        bit = 1 << group_idx
        total = 0.0
        for mask in range(_NUM_COALITIONS):
            if mask & bit:
                continue
            weight = _SHAPLEY_WEIGHTS[mask.bit_count()]
            total += weight * float(coalition_preds[mask | bit] - coalition_preds[mask])
        phi.append(total)

    base_value = float(coalition_preds[0])
    predicted_value = float(coalition_preds[_NUM_COALITIONS - 1])
    additivity_error = float(abs((base_value + sum(phi)) - predicted_value))

    raw_features: List[Dict[str, Any]] = []
    for (feature_key, label), shap_val in zip(SHAP_GROUPS, phi):
        direction = "positive" if shap_val >= 0 else "negative"
        raw_features.append(
            {
                "feature_key": feature_key,
                "label": label,
                "shap_value": shap_val,
                "abs_shap_value": abs(shap_val),
                "direction": direction,
                "impact_summary": _format_impact_summary(shap_val),
            }
        )

    raw_features.sort(key=lambda item: (-item["abs_shap_value"], item["feature_key"]))
    features = [
        {"rank": idx + 1, **item}
        for idx, item in enumerate(raw_features)
    ]

    return {
        "method": "exact_grouped_shapley",
        "target_horizon_min": int(target_horizon_min),
        "base_value_mg_dl": base_value,
        "predicted_value_mg_dl": predicted_value,
        "additivity_error_mg_dl": additivity_error,
        "features": features,
    }
