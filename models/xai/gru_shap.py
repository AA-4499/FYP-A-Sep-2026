"""Offline Exact Grouped Shapley and SHAP-library explanations for chronological GRU models.

Supports both:
- Standard conditional v3 checkpoints (7 clinical feature groups; 14 history / 10 future channels)
- Integrated conditional v3 checkpoints (9 clinical feature groups; 15 history / 17 future channels)
"""
from __future__ import annotations

import argparse
from dataclasses import dataclass
import json
import math
from pathlib import Path
from typing import Any, Mapping, Sequence

import numpy as np
import torch
from torch import nn

from models.training.train_chronological import ChronologicalForecast


DEFAULT_CHECKPOINT = Path("models/evaluation/integrated_v3_20261116/checkpoint.pt")
DEFAULT_SUMMARY_OUTPUT = Path("models/evaluation/gru_shap_summary.json")


@dataclass(frozen=True)
class FeatureGroup:
    """Mapping from a clinical feature group to history, static, and future channels."""

    key: str
    label: str
    history_indices: tuple[int, ...] = ()
    static_indices: tuple[int, ...] = ()
    future_indices: tuple[int, ...] = ()


STANDARD_V3_FEATURE_GROUPS: tuple[FeatureGroup, ...] = (
    FeatureGroup(
        key="recent_glucose",
        label="Recent Glucose Trend",
        history_indices=(0,),
    ),
    FeatureGroup(
        key="time_of_day",
        label="Time of Day",
        history_indices=(1, 2),
        future_indices=(0, 1),
    ),
    FeatureGroup(
        key="recorded_meal_history",
        label="Recorded Meal History",
        history_indices=(3, 4, 5, 6, 7, 8, 9),
    ),
    FeatureGroup(
        key="demographics",
        label="Demographics (Age/BMI)",
        static_indices=(0, 1, 2, 3),
    ),
    FeatureGroup(
        key="historical_bolus_iob",
        label="Historical Insulin (IOB)",
        history_indices=(10, 11, 12, 13),
    ),
    FeatureGroup(
        key="planned_carbohydrates",
        label="Planned Carbohydrates",
        future_indices=(2, 3, 4, 5),
    ),
    FeatureGroup(
        key="planned_bolus_insulin",
        label="Planned Bolus Insulin",
        future_indices=(6, 7, 8, 9),
    ),
)

INTEGRATED_V3_FEATURE_GROUPS: tuple[FeatureGroup, ...] = (
    FeatureGroup(
        key="recent_glucose",
        label="Recent Glucose Trend",
        history_indices=(0,),
    ),
    FeatureGroup(
        key="time_of_day",
        label="Time of Day",
        history_indices=(1, 2),
        future_indices=(0, 1),
    ),
    FeatureGroup(
        key="recorded_meal_history",
        label="Recorded Meal History",
        history_indices=(3, 4, 5, 6, 7, 8, 9),
    ),
    FeatureGroup(
        key="demographics",
        label="Demographics (Age/BMI)",
        static_indices=(0, 1, 2, 3),
    ),
    FeatureGroup(
        key="historical_bolus_iob",
        label="Historical Insulin (IOB)",
        history_indices=(10, 11, 12, 13, 14),
    ),
    FeatureGroup(
        key="planned_carbohydrates",
        label="Planned Carbohydrates",
        future_indices=(2, 3, 4, 5),
    ),
    FeatureGroup(
        key="planned_bolus_insulin",
        label="Planned Bolus Insulin",
        future_indices=(6, 7, 8, 9, 16),
    ),
    FeatureGroup(
        key="planned_macros",
        label="Planned Protein/Fat/Fiber",
        future_indices=(10, 11, 12, 13),
    ),
    FeatureGroup(
        key="planned_activity",
        label="Planned Physical Activity",
        future_indices=(14, 15),
    ),
)


def _coerce_feature_groups(
    feature_groups: Sequence[FeatureGroup | Mapping[str, Any]],
    input_dim: int,
    static_dim: int,
    future_dim: int,
) -> tuple[FeatureGroup, ...]:
    coerced: list[FeatureGroup] = []
    for item in feature_groups:
        if isinstance(item, FeatureGroup):
            group = item
        elif isinstance(item, Mapping):
            key = str(item.get("feature_key") or item.get("key") or "").strip()
            if not key:
                raise ValueError("Custom feature group must define 'key' or 'feature_key'.")
            label = str(item.get("label") or key)
            group = FeatureGroup(
                key=key,
                label=label,
                history_indices=tuple(int(i) for i in item.get("history_indices", ())),
                static_indices=tuple(int(i) for i in item.get("static_indices", ())),
                future_indices=tuple(int(i) for i in item.get("future_indices", ())),
            )
        else:
            raise TypeError(f"Unsupported feature group entry: {type(item).__name__}")

        for idx in group.history_indices:
            if not 0 <= idx < input_dim:
                raise ValueError(f"history index {idx} out of range for input_dim={input_dim}")
        for idx in group.static_indices:
            if not 0 <= idx < static_dim:
                raise ValueError(f"static index {idx} out of range for static_dim={static_dim}")
        for idx in group.future_indices:
            if not 0 <= idx < future_dim:
                raise ValueError(f"future index {idx} out of range for future_dim={future_dim}")
        coerced.append(group)

    if not coerced:
        raise ValueError("feature_groups must not be empty.")
    return tuple(coerced)


def resolve_feature_groups(
    input_dim: int,
    future_dim: int,
    feature_groups: Sequence[FeatureGroup | Mapping[str, Any]] | None = None,
    *,
    static_dim: int = 4,
) -> tuple[FeatureGroup, ...]:
    """Return the 7 standard or 9 integrated feature groups, or validate custom groups."""
    if feature_groups is not None:
        return _coerce_feature_groups(feature_groups, input_dim, static_dim, future_dim)
    if input_dim == 14 and future_dim == 10:
        return STANDARD_V3_FEATURE_GROUPS
    if input_dim == 15 and future_dim == 17:
        return INTEGRATED_V3_FEATURE_GROUPS
    raise ValueError(
        f"Cannot infer default feature groups for input_dim={input_dim}, future_dim={future_dim}. "
        "Expected (14, 10) for standard v3 or (15, 17) for integrated v3, or pass feature_groups explicitly."
    )


def _prepare_sequence(arr: Any, name: str) -> np.ndarray:
    data = np.asarray(arr, dtype=np.float32)
    if data.ndim == 3 and data.shape[0] == 1:
        data = data[0]
    if data.ndim != 2 or data.shape[0] < 1 or data.shape[1] < 1:
        raise ValueError(f"{name} must have shape (steps, channels); got {data.shape}.")
    if not np.isfinite(data).all():
        raise ValueError(f"{name} contains non-finite values.")
    return np.ascontiguousarray(data, dtype=np.float32)


def _prepare_static(static: Any, stats: Mapping[str, Any]) -> np.ndarray:
    static_median = np.asarray(stats["static_median"], dtype=np.float32)
    if static is None:
        raw2 = np.array([np.nan, np.nan], dtype=np.float32)
        missing = np.array([1.0, 1.0], dtype=np.float32)
        return np.concatenate([static_median, missing]).astype(np.float32)

    arr = np.asarray(
        [np.nan if v is None else float(v) for v in np.asarray(static, dtype=object).ravel()],
        dtype=np.float32,
    )
    if arr.size == 2:
        missing = (~np.isfinite(arr)).astype(np.float32)
        if np.any(np.isfinite(arr) & (arr <= 0)):
            raise ValueError("Age/BMI must be positive or unavailable.")
        filled = np.where(np.isfinite(arr), arr, static_median)
        return np.concatenate([filled, missing]).astype(np.float32)
    if arr.size == 4:
        raw2 = arr[:2].copy()
        missing = arr[2:].copy()
        nonfinite = ~np.isfinite(raw2)
        if nonfinite.any():
            raw2 = np.where(nonfinite, static_median, raw2)
            missing = np.where(nonfinite, 1.0, missing)
        if not np.isfinite(missing).all():
            raise ValueError("static missingness flags must be finite.")
        return np.concatenate([raw2, missing]).astype(np.float32)
    raise ValueError(f"static must have 2 or 4 entries (or None); got shape {arr.shape}.")


def _extract_scalers_and_baselines(
    stats: Mapping[str, Any],
    history_shape: tuple[int, int],
    future_shape: tuple[int, int],
) -> dict[str, np.ndarray]:
    required = (
        "history_mean",
        "history_scale",
        "static_median",
        "static_mean",
        "static_scale",
        "future_mean",
        "future_scale",
        "target_mean",
        "target_scale",
    )
    missing_keys = [k for k in required if k not in stats]
    if missing_keys:
        raise ValueError(f"stats is missing required scaler keys: {missing_keys}")

    history_mean = np.asarray(stats["history_mean"], dtype=np.float32)
    history_scale = np.asarray(stats["history_scale"], dtype=np.float32)
    static_median = np.asarray(stats["static_median"], dtype=np.float32)
    static_mean = np.asarray(stats["static_mean"], dtype=np.float32)
    static_scale = np.asarray(stats["static_scale"], dtype=np.float32)
    future_mean = np.asarray(stats["future_mean"], dtype=np.float32)
    future_scale = np.asarray(stats["future_scale"], dtype=np.float32)
    target_mean = np.asarray(stats["target_mean"], dtype=np.float32)
    target_scale = np.asarray(stats["target_scale"], dtype=np.float32)

    if history_mean.shape != (history_shape[1],) or history_scale.shape != (history_shape[1],):
        raise ValueError("history scaler shape does not match history channels.")
    if future_mean.shape != (future_shape[1],) or future_scale.shape != (future_shape[1],):
        raise ValueError("future scaler shape does not match future channels.")

    if "baseline_history" in stats and stats["baseline_history"] is not None:
        baseline_history = _prepare_sequence(stats["baseline_history"], "baseline_history")
        if baseline_history.shape != history_shape:
            raise ValueError(
                f"baseline_history shape {baseline_history.shape} != history shape {history_shape}"
            )
    else:
        baseline_history = np.broadcast_to(history_mean, history_shape).copy()

    if "baseline_static" in stats and stats["baseline_static"] is not None:
        baseline_static = _prepare_static(stats["baseline_static"], {"static_median": static_median})
    else:
        baseline_static = np.array([static_mean[0], static_mean[1], 0.0, 0.0], dtype=np.float32)

    if "baseline_future" in stats and stats["baseline_future"] is not None:
        baseline_future = _prepare_sequence(stats["baseline_future"], "baseline_future")
        if baseline_future.shape != future_shape:
            raise ValueError(
                f"baseline_future shape {baseline_future.shape} != future shape {future_shape}"
            )
    else:
        baseline_future = np.broadcast_to(future_mean, future_shape).copy()

    return {
        "history_mean": history_mean,
        "history_scale": history_scale,
        "static_median": static_median,
        "static_mean": static_mean,
        "static_scale": static_scale,
        "future_mean": future_mean,
        "future_scale": future_scale,
        "target_mean": target_mean,
        "target_scale": target_scale,
        "baseline_history": baseline_history,
        "baseline_static": baseline_static,
        "baseline_future": baseline_future,
    }


def _resolve_horizon(
    model: nn.Module,
    stats: Mapping[str, Any],
    scalers: Mapping[str, np.ndarray],
    target_horizon_min: int | None,
    horizon_index: int,
) -> tuple[int, int]:
    n_horizons = int(scalers["target_mean"].shape[0])
    raw_horizons = stats.get("horizons_minutes")
    if raw_horizons is not None:
        horizons = [int(h) for h in raw_horizons]
    elif hasattr(model, "output_steps"):
        horizons = [(int(s) + 1) * 15 for s in getattr(model, "output_steps")]
    else:
        horizons = [15 * (i + 1) for i in range(n_horizons)]

    if len(horizons) != n_horizons:
        raise ValueError(
            f"Mismatch between horizons length ({len(horizons)}) and target_mean length ({n_horizons})."
        )

    if target_horizon_min is not None:
        target = int(target_horizon_min)
        if target not in horizons:
            raise ValueError(f"target_horizon_min={target} not found in horizons {horizons}.")
        return horizons.index(target), target

    idx = horizon_index if horizon_index >= 0 else n_horizons + horizon_index
    if not 0 <= idx < n_horizons:
        raise ValueError(f"horizon_index={horizon_index} out of bounds for {n_horizons} horizons.")
    return idx, int(horizons[idx])


def _normalize_inputs(
    history_raw: np.ndarray,
    static_raw: np.ndarray,
    future_raw: np.ndarray,
    scalers: Mapping[str, np.ndarray],
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    x_norm = ((history_raw - scalers["history_mean"]) / scalers["history_scale"]).astype(np.float32)
    s_norm = static_raw.copy()
    s_norm[..., :2] = (static_raw[..., :2] - scalers["static_mean"]) / scalers["static_scale"]
    s_norm = s_norm.astype(np.float32)
    f_norm = ((future_raw - scalers["future_mean"]) / scalers["future_scale"]).astype(np.float32)
    return x_norm, s_norm, f_norm


def _evaluate_coalition_masks(
    model: nn.Module,
    masks: np.ndarray,
    groups: Sequence[FeatureGroup],
    history_inst: np.ndarray,
    static_inst: np.ndarray,
    future_inst: np.ndarray,
    scalers: Mapping[str, np.ndarray],
    horizon_idx: int,
) -> np.ndarray:
    """Evaluate a batch of binary group-inclusion masks (B, N) -> predictions in mg/dL."""
    batch_size = int(masks.shape[0])
    x_raw = np.broadcast_to(scalers["baseline_history"], (batch_size, *history_inst.shape)).copy()
    s_raw = np.broadcast_to(scalers["baseline_static"], (batch_size, *static_inst.shape)).copy()
    f_raw = np.broadcast_to(scalers["baseline_future"], (batch_size, *future_inst.shape)).copy()

    for group_idx, group in enumerate(groups):
        active = masks[:, group_idx] >= 0.5
        if not active.any():
            continue
        if group.history_indices:
            cols = list(group.history_indices)
            x_raw[np.ix_(active, np.arange(history_inst.shape[0]), cols)] = history_inst[:, cols]
        if group.static_indices:
            cols = list(group.static_indices)
            s_raw[np.ix_(active, cols)] = static_inst[cols]
        if group.future_indices:
            cols = list(group.future_indices)
            f_raw[np.ix_(active, np.arange(future_inst.shape[0]), cols)] = future_inst[:, cols]

    x_norm, s_norm, f_norm = _normalize_inputs(x_raw, s_raw, f_raw, scalers)
    was_training = model.training
    model.eval()
    preds: list[np.ndarray] = []
    target_scale = float(scalers["target_scale"][horizon_idx])
    target_mean = float(scalers["target_mean"][horizon_idx])
    with torch.inference_mode():
        for start in range(0, batch_size, 512):
            stop = start + 512
            out = model(
                torch.from_numpy(x_norm[start:stop]),
                torch.from_numpy(s_norm[start:stop]),
                torch.from_numpy(f_norm[start:stop]),
            )
            delta = out[:, horizon_idx].detach().cpu().numpy().astype(np.float64)
            anchor = x_raw[start:stop, -1, 0].astype(np.float64)
            preds.append(delta * target_scale + target_mean + anchor)
    if was_training:
        model.train()
    return np.concatenate(preds, axis=0)


def _format_impact_summary(shap_value: float) -> str:
    if shap_value >= 0.0:
        return f"Raises predicted glucose by {shap_value:+.1f} mg/dL"
    return f"Lowers predicted glucose by {shap_value:+.1f} mg/dL"


def _build_explanation_payload(
    *,
    method: str,
    target_horizon_min: int,
    base_value_mg_dl: float,
    predicted_value_mg_dl: float,
    groups: Sequence[FeatureGroup],
    shap_values: np.ndarray,
) -> dict[str, Any]:
    phi = np.asarray(shap_values, dtype=np.float64)
    additivity_error = abs(float(base_value_mg_dl) + float(phi.sum()) - float(predicted_value_mg_dl))

    items = []
    for order_idx, (group, value) in enumerate(zip(groups, phi)):
        val = float(value)
        items.append(
            (
                -abs(val),
                order_idx,
                {
                    "feature_key": group.key,
                    "label": group.label,
                    "shap_value": val,
                    "abs_shap_value": abs(val),
                    "direction": "positive" if val >= 0.0 else "negative",
                    "impact_summary": _format_impact_summary(val),
                },
            )
        )
    items.sort(key=lambda entry: (entry[0], entry[1]))
    features = [{"rank": rank, **entry[2]} for rank, entry in enumerate(items, start=1)]

    return {
        "method": method,
        "target_horizon_min": int(target_horizon_min),
        "base_value_mg_dl": float(base_value_mg_dl),
        "predicted_value_mg_dl": float(predicted_value_mg_dl),
        "additivity_error_mg_dl": float(additivity_error),
        "features": features,
    }


def explain_chronological_exact_shapley(
    model: nn.Module,
    history: np.ndarray | Sequence[Sequence[float]],
    static: np.ndarray | Sequence[float | None] | None,
    future: np.ndarray | Sequence[Sequence[float]],
    stats: Mapping[str, Any],
    *,
    feature_groups: Sequence[FeatureGroup | Mapping[str, Any]] | None = None,
    target_horizon_min: int | None = None,
    horizon_index: int = -1,
) -> dict[str, Any]:
    """Compute exact grouped Shapley values over 7 (standard v3) or 9 (integrated v3) groups."""
    history_inst = _prepare_sequence(history, "history")
    future_inst = _prepare_sequence(future, "future")
    static_inst = _prepare_static(static, stats)
    scalers = _extract_scalers_and_baselines(stats, history_inst.shape, future_inst.shape)
    groups = resolve_feature_groups(
        history_inst.shape[1],
        future_inst.shape[1],
        feature_groups=feature_groups,
        static_dim=static_inst.shape[0],
    )
    horizon_idx, resolved_horizon_min = _resolve_horizon(
        model, stats, scalers, target_horizon_min, horizon_index
    )

    n_groups = len(groups)
    n_coalitions = 1 << n_groups
    bit_positions = np.arange(n_groups, dtype=np.int64)
    coalition_ids = np.arange(n_coalitions, dtype=np.int64)[:, None]
    masks = ((coalition_ids >> bit_positions[None, :]) & 1).astype(np.float32)

    f_vals = _evaluate_coalition_masks(
        model=model,
        masks=masks,
        groups=groups,
        history_inst=history_inst,
        static_inst=static_inst,
        future_inst=future_inst,
        scalers=scalers,
        horizon_idx=horizon_idx,
    )

    subset_sizes = masks.sum(axis=1).astype(np.int64)
    fact = [math.factorial(k) for k in range(n_groups + 1)]
    denom = float(fact[n_groups])
    weights_by_size = np.array(
        [
            (fact[k] * fact[n_groups - k - 1]) / denom if k < n_groups else 0.0
            for k in range(n_groups + 1)
        ],
        dtype=np.float64,
    )

    phi = np.zeros(n_groups, dtype=np.float64)
    all_ids = np.arange(n_coalitions, dtype=np.int64)
    for idx in range(n_groups):
        bit = 1 << idx
        without_mask = all_ids[(all_ids & bit) == 0]
        with_mask = without_mask | bit
        w = weights_by_size[subset_sizes[without_mask]]
        phi[idx] = float(np.sum(w * (f_vals[with_mask] - f_vals[without_mask])))

    return _build_explanation_payload(
        method="exact_grouped_shapley",
        target_horizon_min=resolved_horizon_min,
        base_value_mg_dl=float(f_vals[0]),
        predicted_value_mg_dl=float(f_vals[-1]),
        groups=groups,
        shap_values=phi,
    )


class _HorizonMgDlWrapper(nn.Module):
    """Wraps a normalized-input ChronologicalForecast model to output mg/dL at one horizon."""

    def __init__(
        self,
        base_model: nn.Module,
        history_mean_0: float,
        history_scale_0: float,
        target_mean_h: float,
        target_scale_h: float,
        horizon_idx: int,
    ) -> None:
        super().__init__()
        self.base_model = base_model
        self.history_mean_0 = float(history_mean_0)
        self.history_scale_0 = float(history_scale_0)
        self.target_mean_h = float(target_mean_h)
        self.target_scale_h = float(target_scale_h)
        self.horizon_idx = int(horizon_idx)

    def forward(
        self,
        x_norm: torch.Tensor,
        static_norm: torch.Tensor,
        future_norm: torch.Tensor,
    ) -> torch.Tensor:
        last_glucose_mg_dl = x_norm[:, -1, 0] * self.history_scale_0 + self.history_mean_0
        delta = self.base_model(x_norm, static_norm, future_norm)[:, self.horizon_idx]
        pred = delta * self.target_scale_h + self.target_mean_h + last_glucose_mg_dl
        return pred.unsqueeze(-1)


def explain_chronological_with_shap_library(
    model: nn.Module,
    history: np.ndarray | Sequence[Sequence[float]],
    static: np.ndarray | Sequence[float | None] | None,
    future: np.ndarray | Sequence[Sequence[float]],
    stats: Mapping[str, Any],
    *,
    method: str = "kernel",
    feature_groups: Sequence[FeatureGroup | Mapping[str, Any]] | None = None,
    target_horizon_min: int | None = None,
    horizon_index: int = -1,
    nsamples: int | str = "auto",
    background_samples: Sequence[tuple[Any, Any, Any]] | None = None,
    seed: int = 0,
) -> dict[str, Any]:
    """Compute grouped SHAP attributions using the optional official `shap` library.

    Supports:
    - `method="kernel"`: `shap.KernelExplainer` over grouped binary coalitions.
    - `method="gradient"`: `shap.GradientExplainer` summed over time steps per channel and group.
    """
    try:
        import shap
    except ImportError as exc:
        raise ImportError(
            "The optional 'shap' package is required for explain_chronological_with_shap_library(). "
            "Install `shap` or use explain_chronological_exact_shapley() instead."
        ) from exc

    if method not in ("kernel", "gradient"):
        raise ValueError(f"Unsupported SHAP library method {method!r}; expected 'kernel' or 'gradient'.")

    history_inst = _prepare_sequence(history, "history")
    future_inst = _prepare_sequence(future, "future")
    static_inst = _prepare_static(static, stats)
    scalers = _extract_scalers_and_baselines(stats, history_inst.shape, future_inst.shape)
    groups = resolve_feature_groups(
        history_inst.shape[1],
        future_inst.shape[1],
        feature_groups=feature_groups,
        static_dim=static_inst.shape[0],
    )
    horizon_idx, resolved_horizon_min = _resolve_horizon(
        model, stats, scalers, target_horizon_min, horizon_index
    )

    n_groups = len(groups)

    if method == "kernel":
        def predict_masks(mask_matrix: np.ndarray) -> np.ndarray:
            arr = np.asarray(mask_matrix, dtype=np.float32)
            if arr.ndim == 1:
                arr = arr[None, :]
            return _evaluate_coalition_masks(
                model=model,
                masks=arr,
                groups=groups,
                history_inst=history_inst,
                static_inst=static_inst,
                future_inst=future_inst,
                scalers=scalers,
                horizon_idx=horizon_idx,
            )

        background = np.zeros((1, n_groups), dtype=np.float64)
        instance = np.ones((1, n_groups), dtype=np.float64)
        np.random.seed(seed)
        explainer = shap.KernelExplainer(predict_masks, background)
        raw_shap = explainer.shap_values(instance, nsamples=nsamples, silent=True)
        phi = np.asarray(raw_shap, dtype=np.float64).reshape(-1)
        base_value = float(np.asarray(explainer.expected_value, dtype=np.float64).reshape(-1)[0])
        predicted_value = float(predict_masks(instance)[0])
        return _build_explanation_payload(
            method="shap_kernel_grouped",
            target_horizon_min=resolved_horizon_min,
            base_value_mg_dl=base_value,
            predicted_value_mg_dl=predicted_value,
            groups=groups,
            shap_values=phi,
        )

    # method == "gradient"
    was_training = model.training
    model.eval()
    wrapper = _HorizonMgDlWrapper(
        base_model=model,
        history_mean_0=float(scalers["history_mean"][0]),
        history_scale_0=float(scalers["history_scale"][0]),
        target_mean_h=float(scalers["target_mean"][horizon_idx]),
        target_scale_h=float(scalers["target_scale"][horizon_idx]),
        horizon_idx=horizon_idx,
    )
    wrapper.eval()

    x_inst_n, s_inst_n, f_inst_n = _normalize_inputs(history_inst, static_inst, future_inst, scalers)

    if background_samples:
        bg_x_list, bg_s_list, bg_f_list = [], [], []
        for bg_h, bg_s, bg_f in background_samples:
            h_arr = _prepare_sequence(bg_h, "background history")
            f_arr = _prepare_sequence(bg_f, "background future")
            s_arr = _prepare_static(bg_s, stats)
            xn, sn, fn = _normalize_inputs(h_arr, s_arr, f_arr, scalers)
            bg_x_list.append(xn)
            bg_s_list.append(sn)
            bg_f_list.append(fn)
        bg_tensors = [
            torch.from_numpy(np.stack(bg_x_list, axis=0)),
            torch.from_numpy(np.stack(bg_s_list, axis=0)),
            torch.from_numpy(np.stack(bg_f_list, axis=0)),
        ]
    else:
        bx_n, bs_n, bf_n = _normalize_inputs(
            scalers["baseline_history"],
            scalers["baseline_static"],
            scalers["baseline_future"],
            scalers,
        )
        bg_tensors = [
            torch.from_numpy(np.repeat(bx_n[None], 2, axis=0)),
            torch.from_numpy(np.repeat(bs_n[None], 2, axis=0)),
            torch.from_numpy(np.repeat(bf_n[None], 2, axis=0)),
        ]

    inst_tensors = [
        torch.from_numpy(x_inst_n[None]),
        torch.from_numpy(s_inst_n[None]),
        torch.from_numpy(f_inst_n[None]),
    ]
    grad_samples = 200 if nsamples == "auto" else int(nsamples)
    torch.manual_seed(seed)
    np.random.seed(seed)
    explainer = shap.GradientExplainer(wrapper, bg_tensors)
    raw_sv = explainer.shap_values(inst_tensors, nsamples=grad_samples, rseed=seed)

    hist_sv = np.asarray(raw_sv[0], dtype=np.float64).reshape(history_inst.shape)
    static_sv = np.asarray(raw_sv[1], dtype=np.float64).reshape(static_inst.shape)
    future_sv = np.asarray(raw_sv[2], dtype=np.float64).reshape(future_inst.shape)

    hist_channel_attr = hist_sv.sum(axis=0)
    future_channel_attr = future_sv.sum(axis=0)

    phi = np.zeros(n_groups, dtype=np.float64)
    for idx, group in enumerate(groups):
        val = 0.0
        if group.history_indices:
            val += float(hist_channel_attr[list(group.history_indices)].sum())
        if group.static_indices:
            val += float(static_sv[list(group.static_indices)].sum())
        if group.future_indices:
            val += float(future_channel_attr[list(group.future_indices)].sum())
        phi[idx] = val

    with torch.inference_mode():
        bg_preds = wrapper(*bg_tensors).detach().cpu().numpy().reshape(-1)
        base_value = float(np.mean(bg_preds))
        predicted_value = float(wrapper(*inst_tensors).detach().cpu().numpy().reshape(-1)[0])

    if was_training:
        model.train()

    return _build_explanation_payload(
        method="shap_gradient_grouped",
        target_horizon_min=resolved_horizon_min,
        base_value_mg_dl=base_value,
        predicted_value_mg_dl=predicted_value,
        groups=groups,
        shap_values=phi,
    )


def load_chronological_checkpoint(
    checkpoint_path: str | Path,
) -> tuple[ChronologicalForecast, dict[str, Any], dict[str, Any]]:
    """Load a standard v3 or integrated v3 checkpoint and return (model, stats, metadata)."""
    path = Path(checkpoint_path)
    saved = torch.load(path, map_location="cpu", weights_only=True)
    arch = saved.get("architecture")
    if arch not in ("chronological-history-and-event-gru-v1", "integrated-conditional-v3-gru"):
        raise ValueError(f"Unsupported checkpoint architecture: {arch!r}")

    future_features = saved.get("future_features") or []
    future_dim = len(future_features) if future_features else 10
    model = ChronologicalForecast(
        saved.get("recurrent_kind", "GRU"),
        int(saved["input_dim"]),
        bool(saved.get("static_context", True)),
        bool(saved.get("conditional", True)),
        future_dim=future_dim,
        hidden_dim=int(saved.get("hidden_dim", 32)),
        num_layers=int(saved.get("num_layers", 2)),
        head_dim=int(saved.get("head_dim", 16)),
        horizons_minutes=saved.get("horizons_minutes"),
    )
    model.load_state_dict(saved["state_dict"])
    model.eval()

    stats = dict(saved["scalers"])
    if saved.get("horizons_minutes") is not None:
        stats["horizons_minutes"] = list(saved["horizons_minutes"])

    metadata = {
        "checkpoint": str(path),
        "architecture": arch,
        "cohort": saved.get("cohort"),
        "variant": saved.get("variant"),
        "input_dim": int(saved["input_dim"]),
        "future_dim": future_dim,
        "horizons_minutes": list(saved.get("horizons_minutes") or []),
    }
    return model, stats, metadata


def _normalize_sample_record(record: Mapping[str, Any]) -> dict[str, Any]:
    history = record["history"]
    static = record.get("static", record.get("static_context"))
    future = record.get("future", record.get("future_schedule"))
    if future is None:
        raise ValueError("Input sample must include 'future' or 'future_schedule'.")
    return {"history": history, "static": static, "future": future}


def _load_cli_samples(checkpoint_path: Path, input_path: Path | None) -> list[dict[str, Any]]:
    if input_path is not None:
        payload = json.loads(input_path.read_text(encoding="utf-8"))
        if isinstance(payload, list):
            return [_normalize_sample_record(item) for item in payload]
        if isinstance(payload, Mapping) and "samples" in payload:
            return [_normalize_sample_record(item) for item in payload["samples"]]
        if isinstance(payload, Mapping):
            return [_normalize_sample_record(payload)]
        raise ValueError(f"Unsupported input JSON format in {input_path}")

    for candidate_name in ("synthetic_parity.json", "test_input_example.json"):
        candidate = checkpoint_path.parent / candidate_name
        if candidate.is_file():
            payload = json.loads(candidate.read_text(encoding="utf-8"))
            return [_normalize_sample_record(payload)]

    raise FileNotFoundError(
        "No --input file provided and neither synthetic_parity.json nor test_input_example.json "
        f"was found beside {checkpoint_path}."
    )


def evaluate_checkpoint_shap(
    checkpoint_path: str | Path,
    samples: Sequence[Mapping[str, Any]],
    *,
    target_horizon_min: int | None = None,
    horizon_index: int = -1,
) -> dict[str, Any]:
    """Run exact grouped Shapley across one or more samples and aggregate ranked global importance."""
    model, stats, metadata = load_chronological_checkpoint(checkpoint_path)
    if not samples:
        raise ValueError("At least one input sample is required.")

    per_prediction: list[dict[str, Any]] = []
    agg: dict[str, dict[str, Any]] = {}

    for idx, sample in enumerate(samples):
        normalized = _normalize_sample_record(sample)
        explanation = explain_chronological_exact_shapley(
            model,
            normalized["history"],
            normalized["static"],
            normalized["future"],
            stats,
            target_horizon_min=target_horizon_min,
            horizon_index=horizon_index,
        )
        positive_features = [f for f in explanation["features"] if f["direction"] == "positive"]
        negative_features = [f for f in explanation["features"] if f["direction"] == "negative"]
        per_prediction.append(
            {
                "sample_index": idx,
                **explanation,
                "positive_features": positive_features,
                "negative_features": negative_features,
            }
        )
        for feat in explanation["features"]:
            key = feat["feature_key"]
            bucket = agg.setdefault(
                key,
                {
                    "feature_key": key,
                    "label": feat["label"],
                    "sum_shap": 0.0,
                    "sum_abs_shap": 0.0,
                    "positive_count": 0,
                    "negative_count": 0,
                },
            )
            bucket["sum_shap"] += feat["shap_value"]
            bucket["sum_abs_shap"] += feat["abs_shap_value"]
            if feat["direction"] == "positive":
                bucket["positive_count"] += 1
            else:
                bucket["negative_count"] += 1

    n = float(len(per_prediction))
    ranked_global = sorted(
        agg.values(),
        key=lambda item: -item["sum_abs_shap"],
    )
    global_feature_importance = [
        {
            "rank": rank,
            "feature_key": item["feature_key"],
            "label": item["label"],
            "mean_abs_shap_value": item["sum_abs_shap"] / n,
            "mean_shap_value": item["sum_shap"] / n,
            "positive_count": item["positive_count"],
            "negative_count": item["negative_count"],
        }
        for rank, item in enumerate(ranked_global, start=1)
    ]

    return {
        **metadata,
        "method": "exact_grouped_shapley",
        "target_horizon_min": per_prediction[0]["target_horizon_min"],
        "num_samples": len(per_prediction),
        "global_feature_importance": global_feature_importance,
        "predictions": per_prediction,
    }


def _build_arg_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Evaluate offline exact grouped Shapley values for a chronological GRU checkpoint."
    )
    parser.add_argument(
        "--checkpoint",
        type=Path,
        default=DEFAULT_CHECKPOINT,
        help="Path to a chronological or integrated v3 checkpoint (.pt).",
    )
    parser.add_argument(
        "--input",
        type=Path,
        default=None,
        help="Optional JSON file with a single sample or list/'samples' array.",
    )
    parser.add_argument(
        "--output",
        type=Path,
        default=DEFAULT_SUMMARY_OUTPUT,
        help="Output JSON path (default: models/evaluation/gru_shap_summary.json).",
    )
    parser.add_argument(
        "--horizon",
        type=int,
        default=None,
        help="Target forecast horizon in minutes (defaults to the final model horizon).",
    )
    parser.add_argument(
        "--max-samples",
        type=int,
        default=None,
        help="Optional cap on number of input samples to explain.",
    )
    return parser


def main(argv: Sequence[str] | None = None) -> dict[str, Any]:
    args = _build_arg_parser().parse_args(argv)
    torch.set_num_threads(2)
    samples = _load_cli_samples(args.checkpoint, args.input)
    if args.max_samples is not None:
        samples = samples[: max(1, int(args.max_samples))]
    summary = evaluate_checkpoint_shap(
        args.checkpoint,
        samples,
        target_horizon_min=args.horizon,
    )
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_bytes(
        (json.dumps(summary, indent=2, allow_nan=False) + "\n").encode("utf-8")
    )
    return summary


if __name__ == "__main__":
    result = main()
    print(
        f"Wrote {result['num_samples']} exact grouped SHAP explanation(s) "
        f"for horizon {result['target_horizon_min']} min."
    )
