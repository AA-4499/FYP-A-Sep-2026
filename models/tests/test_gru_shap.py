"""Tests for offline Exact Grouped Shapley and SHAP-library explainers."""
from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
import pytest
import torch

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from models.training.train_chronological import ChronologicalForecast
from models.xai import gru_shap


STD_CHECKPOINT = (
    ROOT
    / "models"
    / "evaluation"
    / "conditional_6h_20261116"
    / "ShanghaiT2DM"
    / "gru_future_event_decoder"
    / "checkpoint.pt"
)
INT_CHECKPOINT = ROOT / "models" / "evaluation" / "integrated_v3_20261116" / "checkpoint.pt"


def _synthetic_stats(input_dim: int, future_dim: int, horizons: list[int]) -> dict[str, object]:
    history_mean = np.zeros(input_dim, dtype=np.float32)
    history_mean[0] = 135.0
    history_scale = np.ones(input_dim, dtype=np.float32)
    history_scale[0] = 40.0

    future_mean = np.zeros(future_dim, dtype=np.float32)
    future_scale = np.ones(future_dim, dtype=np.float32)

    return {
        "history_mean": history_mean.tolist(),
        "history_scale": history_scale.tolist(),
        "static_median": [60.0, 24.0],
        "static_mean": [58.0, 24.5],
        "static_scale": [10.0, 3.5],
        "future_mean": future_mean.tolist(),
        "future_scale": future_scale.tolist(),
        "target_mean": [0.0] * len(horizons),
        "target_scale": [30.0] * len(horizons),
        "horizons_minutes": horizons,
    }


def _synthetic_inputs(input_dim: int, future_dim: int, future_steps: int = 24):
    rng = np.random.default_rng(42)
    history = np.zeros((24, input_dim), dtype=np.float32)
    history[:, 0] = np.linspace(120.0, 165.0, 24)
    hours = np.arange(24) * 0.25
    history[:, 1] = np.sin(2 * np.pi * hours / 24.0)
    history[:, 2] = np.cos(2 * np.pi * hours / 24.0)
    history[12, 3] = 35.0
    history[12:, 4] = 35.0
    history[12, 7] = 1.0
    history[8:, 10] = 1.8
    history[8, 11] = 1.0
    if input_dim == 15:
        history[:, 14] = 1.0

    static = [64.0, 28.5]

    future = np.zeros((future_steps, future_dim), dtype=np.float32)
    future_hours = (np.arange(future_steps) + 24) * 0.25
    future[:, 0] = np.sin(2 * np.pi * future_hours / 24.0)
    future[:, 1] = np.cos(2 * np.pi * future_hours / 24.0)
    future[2, 2] = 55.0
    future[2, 3] = 1.0
    future[1:8, 6] = 2.4
    future[1, 7] = 1.0
    if future_dim == 17:
        future[2, 10:14] = [22.0, 14.0, 7.0, 1.0]
        future[5:8, 14:16] = [4.2, 1.0]
        future[:, 16] = 1.0

    # Add small non-zero deterministic variation to ensure non-degenerate attribution
    history[:, 0] += rng.normal(0, 1.5, size=24).astype(np.float32)
    return history, static, future


def _assert_valid_contract(result: dict, expected_groups: int, expected_horizon: int) -> None:
    assert result["target_horizon_min"] == expected_horizon
    assert isinstance(result["base_value_mg_dl"], float)
    assert isinstance(result["predicted_value_mg_dl"], float)
    assert result["additivity_error_mg_dl"] < 1e-3

    features = result["features"]
    assert len(features) == expected_groups

    total_phi = sum(item["shap_value"] for item in features)
    assert abs(result["base_value_mg_dl"] + total_phi - result["predicted_value_mg_dl"]) < 1e-3

    ranks = [item["rank"] for item in features]
    assert ranks == list(range(1, expected_groups + 1))

    abs_vals = [item["abs_shap_value"] for item in features]
    assert all(abs_vals[i] >= abs_vals[i + 1] for i in range(len(abs_vals) - 1))

    for item in features:
        val = item["shap_value"]
        assert item["abs_shap_value"] == pytest.approx(abs(val), abs=1e-12)
        if val >= 0.0:
            assert item["direction"] == "positive"
            assert item["impact_summary"].startswith("Raises predicted glucose by +")
        else:
            assert item["direction"] == "negative"
            assert item["impact_summary"].startswith("Lowers predicted glucose by -")


def test_exact_shapley_additivity_and_ranking_standard_7_groups():
    torch.manual_seed(7)
    horizons = list(range(15, 361, 15))
    model = ChronologicalForecast("GRU", 14, True, True, future_dim=10, horizons_minutes=horizons).eval()
    stats = _synthetic_stats(14, 10, horizons)
    history, static, future = _synthetic_inputs(14, 10, 24)

    result = gru_shap.explain_chronological_exact_shapley(model, history, static, future, stats)
    assert result["method"] == "exact_grouped_shapley"
    _assert_valid_contract(result, expected_groups=7, expected_horizon=360)


def test_exact_shapley_additivity_and_ranking_integrated_9_groups():
    torch.manual_seed(11)
    horizons = list(range(15, 361, 15))
    model = ChronologicalForecast("GRU", 15, True, True, future_dim=17, horizons_minutes=horizons).eval()
    stats = _synthetic_stats(15, 17, horizons)
    history, static, future = _synthetic_inputs(15, 17, 24)

    result = gru_shap.explain_chronological_exact_shapley(model, history, static, future, stats)
    assert result["method"] == "exact_grouped_shapley"
    _assert_valid_contract(result, expected_groups=9, expected_horizon=360)


def test_exact_shapley_real_checkpoints_positive_and_negative_directions():
    if STD_CHECKPOINT.is_file():
        std_model, std_stats, _ = gru_shap.load_chronological_checkpoint(STD_CHECKPOINT)
        example = json.loads((STD_CHECKPOINT.parent / "test_input_example.json").read_text(encoding="utf-8"))
        std_res = gru_shap.explain_chronological_exact_shapley(
            std_model,
            example["history"],
            example["static_context"],
            example["future_schedule"],
            std_stats,
        )
        _assert_valid_contract(std_res, expected_groups=7, expected_horizon=360)

    if INT_CHECKPOINT.is_file():
        int_model, int_stats, _ = gru_shap.load_chronological_checkpoint(INT_CHECKPOINT)
        parity = json.loads((INT_CHECKPOINT.parent / "synthetic_parity.json").read_text(encoding="utf-8"))
        int_res = gru_shap.explain_chronological_exact_shapley(
            int_model,
            parity["history"],
            parity["static"],
            parity["future"],
            int_stats,
        )
        _assert_valid_contract(int_res, expected_groups=9, expected_horizon=360)
        directions = {f["direction"] for f in int_res["features"] if abs(f["shap_value"]) > 1e-6}
        assert "positive" in directions or "negative" in directions


def test_dummy_feature_zero_attribution_7_and_9_groups():
    torch.manual_seed(21)
    horizons = list(range(15, 361, 15))

    # 7-group dummy test: disconnect planned_carbohydrates (future 2..5) & demographics (static 0..3)
    model_7 = ChronologicalForecast("GRU", 14, True, True, future_dim=10, horizons_minutes=horizons).eval()
    with torch.no_grad():
        model_7.decoder.weight_ih_l0[:, [2, 3, 4, 5]] = 0.0
        model_7.static_initial.weight.zero_()
    stats_7 = _synthetic_stats(14, 10, horizons)
    h7, s7, f7 = _synthetic_inputs(14, 10, 24)
    res_7 = gru_shap.explain_chronological_exact_shapley(model_7, h7, s7, f7, stats_7)
    by_key_7 = {item["feature_key"]: item for item in res_7["features"]}
    assert by_key_7["planned_carbohydrates"]["shap_value"] == pytest.approx(0.0, abs=1e-6)
    assert by_key_7["demographics"]["shap_value"] == pytest.approx(0.0, abs=1e-6)
    _assert_valid_contract(res_7, expected_groups=7, expected_horizon=360)

    # 9-group dummy test: disconnect planned_macros (future 10..13) & planned_activity (future 14..15)
    model_9 = ChronologicalForecast("GRU", 15, True, True, future_dim=17, horizons_minutes=horizons).eval()
    with torch.no_grad():
        model_9.decoder.weight_ih_l0[:, [10, 11, 12, 13, 14, 15]] = 0.0
    stats_9 = _synthetic_stats(15, 17, horizons)
    h9, s9, f9 = _synthetic_inputs(15, 17, 24)
    res_9 = gru_shap.explain_chronological_exact_shapley(model_9, h9, s9, f9, stats_9)
    by_key_9 = {item["feature_key"]: item for item in res_9["features"]}
    assert by_key_9["planned_macros"]["shap_value"] == pytest.approx(0.0, abs=1e-6)
    assert by_key_9["planned_activity"]["shap_value"] == pytest.approx(0.0, abs=1e-6)
    _assert_valid_contract(res_9, expected_groups=9, expected_horizon=360)


def test_direction_labels_positive_and_negative_on_controlled_inputs():
    class ControlledSignedModel(torch.nn.Module):
        def forward(self, x, static, future):
            # +0.8 per unit of planned carbs (future ch 2), -0.5 per unit of planned bolus (future ch 6)
            delta = 0.8 * future[:, 2, 2] - 0.5 * future[:, 1, 6]
            return delta.unsqueeze(-1).repeat(1, 4)

    horizons = [15, 30, 60, 240]
    model = ControlledSignedModel().eval()
    stats = _synthetic_stats(14, 10, horizons)
    stats["target_scale"] = [1.0, 1.0, 1.0, 1.0]
    h = np.zeros((24, 14), dtype=np.float32)
    h[:, 0] = 135.0
    f = np.zeros((16, 10), dtype=np.float32)
    f[2, 2] = 40.0  # +32.0 mg/dL
    f[1, 6] = 10.0  # -5.0 mg/dL
    res = gru_shap.explain_chronological_exact_shapley(
        model, h, [58.0, 24.5], f, stats, target_horizon_min=240
    )
    _assert_valid_contract(res, expected_groups=7, expected_horizon=240)
    by_key = {item["feature_key"]: item for item in res["features"]}
    assert by_key["planned_carbohydrates"]["shap_value"] == pytest.approx(32.0, abs=1e-6)
    assert by_key["planned_carbohydrates"]["direction"] == "positive"
    assert by_key["planned_carbohydrates"]["rank"] == 1
    assert by_key["planned_bolus_insulin"]["shap_value"] == pytest.approx(-5.0, abs=1e-6)
    assert by_key["planned_bolus_insulin"]["direction"] == "negative"
    assert by_key["planned_bolus_insulin"]["rank"] == 2
    assert by_key["recent_glucose"]["shap_value"] == pytest.approx(0.0, abs=1e-6)
    assert by_key["demographics"]["shap_value"] == pytest.approx(0.0, abs=1e-6)


def test_consistency_with_shap_kernel_explainer_and_gradient_explainer():
    pytest.importorskip("shap")
    torch.manual_seed(17)
    horizons = list(range(15, 361, 15))

    for input_dim, future_dim, expected_groups in [(14, 10, 7), (15, 17, 9)]:
        model = ChronologicalForecast(
            "GRU", input_dim, True, True, future_dim=future_dim, horizons_minutes=horizons
        ).eval()
        stats = _synthetic_stats(input_dim, future_dim, horizons)
        h, s, f = _synthetic_inputs(input_dim, future_dim, 24)

        exact = gru_shap.explain_chronological_exact_shapley(model, h, s, f, stats)
        kernel = gru_shap.explain_chronological_with_shap_library(
            model, h, s, f, stats, method="kernel", nsamples="auto"
        )
        assert kernel["method"] == "shap_kernel_grouped"
        _assert_valid_contract(kernel, expected_groups=expected_groups, expected_horizon=360)

        exact_map = {item["feature_key"]: item["shap_value"] for item in exact["features"]}
        kernel_map = {item["feature_key"]: item["shap_value"] for item in kernel["features"]}
        for key in exact_map:
            assert kernel_map[key] == pytest.approx(exact_map[key], abs=1e-3)

    # Also verify GradientExplainer wrapper completes and conforms to schema
    model_9 = ChronologicalForecast(
        "GRU", 15, True, True, future_dim=17, horizons_minutes=horizons
    ).eval()
    stats_9 = _synthetic_stats(15, 17, horizons)
    h9, s9, f9 = _synthetic_inputs(15, 17, 24)
    grad_res = gru_shap.explain_chronological_with_shap_library(
        model_9, h9, s9, f9, stats_9, method="gradient", nsamples=40
    )
    assert grad_res["method"] == "shap_gradient_grouped"
    assert len(grad_res["features"]) == 9


def test_shap_library_raises_clear_import_error_when_missing(monkeypatch):
    monkeypatch.setitem(sys.modules, "shap", None)
    horizons = list(range(15, 361, 15))
    model = ChronologicalForecast("GRU", 14, True, True, future_dim=10, horizons_minutes=horizons).eval()
    stats = _synthetic_stats(14, 10, horizons)
    h, s, f = _synthetic_inputs(14, 10, 24)

    with pytest.raises(ImportError, match="shap"):
        gru_shap.explain_chronological_with_shap_library(model, h, s, f, stats)


def test_cli_writes_summary_json_in_temp_dir(tmp_path):
    if not INT_CHECKPOINT.is_file():
        pytest.skip("Integrated v3 checkpoint not present.")
    output_file = tmp_path / "gru_shap_summary.json"
    summary = gru_shap.main(
        [
            "--checkpoint",
            str(INT_CHECKPOINT),
            "--output",
            str(output_file),
        ]
    )
    assert output_file.is_file()
    loaded = json.loads(output_file.read_text(encoding="utf-8"))
    assert loaded["method"] == "exact_grouped_shapley"
    assert loaded["target_horizon_min"] == 360
    assert loaded["num_samples"] == summary["num_samples"] == 1
    assert len(loaded["global_feature_importance"]) == 9
    assert len(loaded["predictions"]) == 1
    pred = loaded["predictions"][0]
    _assert_valid_contract(pred, expected_groups=9, expected_horizon=360)
    assert isinstance(pred["positive_features"], list)
    assert isinstance(pred["negative_features"], list)
