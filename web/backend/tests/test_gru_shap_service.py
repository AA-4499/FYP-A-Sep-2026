"""Tests for Exact Grouped Shapley explanations and medium_v3_service integration."""
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

import numpy as np
import pandas as pd
import torch
from torch import nn

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "web/backend"))

from services import medium_v3_service as v3_service
from services.gru_shap_service import SHAP_GROUPS, compute_medium_v3_shap


class _AdditiveClinicalLinearModel(nn.Module):
    """Deterministic additive surrogate for verifying exact Shapley properties."""

    def forward(self, h: torch.Tensor, s: torch.Tensor, f: torch.Tensor) -> torch.Tensor:
        # Target horizon index -1 (col 3 of 4 horizons)
        # Positive weights on glucose & planned carbs; negative weight on planned bolus IOB & demographics.
        val = (
            1.5 * h[:, -1, 0]            # recent_glucose
            + 0.4 * h[:, -1, 1]          # time_of_day
            + 0.8 * h[:, -1, 3]          # recorded_meal_history
            - 2.0 * s[:, 0]              # demographics
            - 1.2 * h[:, -1, 10]         # historical_bolus_iob
            + 0.6 * f[:, :, 2].sum(dim=1)  # planned_carbohydrates
            - 3.0 * f[:, :, 6].sum(dim=1)  # planned_bolus_insulin
        )
        return torch.stack([val, val, val, val], dim=1)


def _dummy_stats():
    return {
        "history_mean": np.zeros(14, dtype=np.float32),
        "history_scale": np.ones(14, dtype=np.float32),
        "static_median": np.array([50.0, 25.0], dtype=np.float32),
        "static_mean": np.array([50.0, 25.0], dtype=np.float32),
        "static_scale": np.array([10.0, 4.0], dtype=np.float32),
        "future_mean": np.zeros(10, dtype=np.float32),
        "future_scale": np.ones(10, dtype=np.float32),
        "target_mean": np.zeros(4, dtype=np.float32),
        "target_scale": np.ones(4, dtype=np.float32),
    }


def _synthetic_v3_data():
    rows = [
        {
            "Patient Number": "2017_1_20201118",
            "Date": t.isoformat(),
            "CGM (mg / dl)": 125.0 + 10.0 * np.sin(i / 6.0),
            "Dietary intake": "Rice 100 g" if i == 52 else "",
            "Insulin dose - s.c.": "Novolin R, 4 IU" if i == 48 else "",
        }
        for i, t in enumerate(pd.date_range("2021-01-01", periods=64, freq="15min"))
    ]
    return {
        "rows": rows,
        "summary": {"Age (years)": 55, "BMI (kg/m2)": 26, "Type of Diabetes": "T2DM"},
    }


class GruShapServiceTests(unittest.TestCase):
    def test_exact_shap_additivity_ranking_and_positive_negative_signs(self):
        model = _AdditiveClinicalLinearModel()
        stats = _dummy_stats()

        history = np.zeros((24, 14), dtype=np.float32)
        history[:, 0] = 120.0
        history[-1, 0] = 10.0  # recent_glucose contribution: +15.0
        history[-1, 1] = 0.5   # time_of_day contribution: +0.2
        history[-1, 3] = 2.0   # recorded_meal_history: +1.6
        history[-1, 10] = 2.5  # historical_bolus_iob: -3.0

        static_raw = np.array([60.0, 25.0, 0.0, 0.0], dtype=np.float32)  # age z=+1.0 -> -2.0

        future = np.zeros((16, 10), dtype=np.float32)
        future[2, 2] = 40.0  # planned_carbohydrates: +24.0
        future[2, 3] = 1.0
        future[4:, 6] = 1.0  # 12 bins * -3.0 = -36.0
        future[4, 7] = 1.0

        result = compute_medium_v3_shap(model, history, static_raw, future, stats, target_horizon_min=240)

        self.assertEqual("exact_grouped_shapley", result["method"])
        self.assertEqual(240, result["target_horizon_min"])
        self.assertEqual(7, len(result["features"]))
        self.assertLess(result["additivity_error_mg_dl"], 1e-5)

        total_shap = sum(item["shap_value"] for item in result["features"])
        self.assertAlmostEqual(
            result["predicted_value_mg_dl"],
            result["base_value_mg_dl"] + total_shap,
            places=5,
        )

        # Verify descending sort by abs_shap_value and contiguous ranks 1..7
        abs_vals = [item["abs_shap_value"] for item in result["features"]]
        self.assertEqual(abs_vals, sorted(abs_vals, reverse=True))
        self.assertEqual(list(range(1, 8)), [item["rank"] for item in result["features"]])
        self.assertEqual({k for k, _ in SHAP_GROUPS}, {item["feature_key"] for item in result["features"]})

        by_key = {item["feature_key"]: item for item in result["features"]}
        self.assertAlmostEqual(24.0, by_key["planned_carbohydrates"]["shap_value"], places=4)
        self.assertEqual("positive", by_key["planned_carbohydrates"]["direction"])
        self.assertIn("Raises predicted glucose by +24.0 mg/dL", by_key["planned_carbohydrates"]["impact_summary"])

        self.assertAlmostEqual(-36.0, by_key["planned_bolus_insulin"]["shap_value"], places=4)
        self.assertEqual("negative", by_key["planned_bolus_insulin"]["direction"])
        self.assertIn("Lowers predicted glucose by -36.0 mg/dL", by_key["planned_bolus_insulin"]["impact_summary"])

        self.assertAlmostEqual(15.0, by_key["recent_glucose"]["shap_value"], places=4)
        self.assertAlmostEqual(-2.0, by_key["demographics"]["shap_value"], places=4)
        self.assertAlmostEqual(-3.0, by_key["historical_bolus_iob"]["shap_value"], places=4)

    def test_dummy_property_when_no_planned_events(self):
        model = _AdditiveClinicalLinearModel()
        stats = _dummy_stats()
        stats["future_mean"][2] = 0.25
        stats["future_mean"][6] = 0.40

        history = np.zeros((24, 14), dtype=np.float32)
        history[:, 0] = 130.0
        static_raw = np.array([55.0, 24.0, 0.0, 0.0], dtype=np.float32)
        future = np.zeros((16, 10), dtype=np.float32)
        future[:4, 6] = np.array([0.8, 0.6, 0.4, 0.2], dtype=np.float32)

        result = compute_medium_v3_shap(
            model,
            history,
            static_raw,
            future,
            stats,
            future_no_bolus_raw=future.copy(),
        )
        by_key = {item["feature_key"]: item for item in result["features"]}
        self.assertAlmostEqual(0.0, by_key["planned_carbohydrates"]["shap_value"], places=6)
        self.assertAlmostEqual(0.0, by_key["planned_bolus_insulin"]["shap_value"], places=6)

    def test_medium_v3_service_integration_returns_shap_and_legacy_explanations(self):
        data = _synthetic_v3_data()
        payload = {
            "source": "local",
            "baseline": {"events": []},
            "scenario": {
                "events": [
                    {"kind": "meal", "minutesAhead": 60, "amount": 45},
                    {"kind": "bolus", "minutesAhead": 75, "amount": 4, "formulation": "rapid"},
                ]
            },
        }
        with patch("services.conditional_input_service.local_conditional_input", return_value=data):
            result = v3_service.forecast_patient("2017_1_20201118", payload, "doctor", "test")

        forecast = result["forecast"]
        comparison = result["comparison"]

        self.assertEqual(5, len(comparison["explanations"]))
        self.assertIn("shap_explanation", forecast)
        self.assertIn("shap_explanation", comparison)
        self.assertEqual(forecast["shap_explanation"], comparison["shap_explanation"])

        shap_exp = forecast["shap_explanation"]
        self.assertEqual("exact_grouped_shapley", shap_exp["method"])
        self.assertEqual(240, shap_exp["target_horizon_min"])
        self.assertEqual(7, len(shap_exp["features"]))
        self.assertLess(shap_exp["additivity_error_mg_dl"], 1e-4)
        self.assertAlmostEqual(forecast["scenario_end"], shap_exp["predicted_value_mg_dl"], places=4)

        total_shap = sum(item["shap_value"] for item in shap_exp["features"])
        self.assertAlmostEqual(
            shap_exp["predicted_value_mg_dl"],
            shap_exp["base_value_mg_dl"] + total_shap,
            places=5,
        )

        by_key = {item["feature_key"]: item for item in shap_exp["features"]}
        self.assertGreater(by_key["planned_carbohydrates"]["shap_value"], 0.0)
        self.assertEqual("positive", by_key["planned_carbohydrates"]["direction"])
        self.assertTrue(any(item["direction"] == "negative" and item["shap_value"] < 0 for item in shap_exp["features"]))
        for item in shap_exp["features"]:
            expected_dir = "positive" if item["shap_value"] >= 0 else "negative"
            self.assertEqual(expected_dir, item["direction"])
            self.assertAlmostEqual(abs(item["shap_value"]), item["abs_shap_value"], places=9)
        abs_vals = [item["abs_shap_value"] for item in shap_exp["features"]]
        self.assertEqual(abs_vals, sorted(abs_vals, reverse=True))
        self.assertEqual(list(range(1, 8)), [item["rank"] for item in shap_exp["features"]])


if __name__ == "__main__":
    unittest.main()
