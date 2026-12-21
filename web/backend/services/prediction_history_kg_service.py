"""Ephemeral Cytoscape subgraph for recent saved prediction results and SHAP attributions."""
from __future__ import annotations

import json
import logging
import math
import re
from typing import Any, Dict, List, Mapping, Optional, Sequence

import requests

from models.training.supabase_io import SupabaseStorageError, supabase_config, supabase_headers
from .kg_concept_normalization import concept_lookup_key

logger = logging.getLogger(__name__)

_MAX_PREDICTION_SLOTS = 4
_MIN_SHAP_ABS_THRESHOLD = 0.05

# Exact saved-SHAP feature keys only. These aliases create display/navigation
# context against an already-returned ontology node, never clinical evidence.
_SHAP_FEATURE_CONCEPT_NAMES = {
    "planned_carbohydrates": "Dietary Intake",
    "planned_bolus_insulin": "Insulin",
    "recent_glucose": "Blood Glucose",
    "historical_bolus_iob": "Insulin",
}


def _finite_float(value: Any) -> Optional[float]:
    if value is None or isinstance(value, bool):
        return None
    try:
        parsed = float(value)
        return parsed if math.isfinite(parsed) else None
    except (TypeError, ValueError):
        return None


def _slug_feature_key(label: str) -> str:
    return re.sub(r"[^a-z0-9]+", "_", label.casefold()).strip("_") or "feature"


def _parse_output_dict(raw_output: Any) -> Dict[str, Any]:
    if isinstance(raw_output, Mapping):
        return dict(raw_output)
    if isinstance(raw_output, str) and raw_output.strip():
        try:
            parsed = json.loads(raw_output)
            if isinstance(parsed, Mapping):
                return dict(parsed)
        except ValueError:
            return {}
    return {}


def _extract_horizon_min(output: Mapping[str, Any], shap_exp: Mapping[str, Any]) -> int:
    from_shap = _finite_float(shap_exp.get("target_horizon_min"))
    if from_shap is not None and from_shap > 0:
        return int(round(from_shap))
    horizons = output.get("horizons_minutes")
    if isinstance(horizons, Sequence) and not isinstance(horizons, (str, bytes)) and horizons:
        last = _finite_float(horizons[-1])
        if last is not None and last > 0:
            return int(round(last))
    hours = _finite_float(output.get("horizon_hours"))
    if hours is not None and hours > 0:
        return int(round(hours * 60))
    return 240


def _format_horizon_label(horizon_min: int) -> str:
    if horizon_min > 0 and horizon_min % 60 == 0:
        return f"{horizon_min // 60}h"
    return f"{horizon_min}m"


def _extract_point_end_value(points: Any) -> Optional[float]:
    if not isinstance(points, Sequence) or isinstance(points, (str, bytes)) or not points:
        return None
    last = points[-1]
    if isinstance(last, Mapping):
        return _finite_float(last.get("value"))
    return _finite_float(last)


def _format_impact_summary(shap_value: float, legacy: bool = False) -> str:
    suffix = " (legacy ablation)" if legacy else ""
    if shap_value >= 0:
        return f"Raises predicted glucose by +{shap_value:.1f} mg/dL{suffix}"
    return f"Lowers predicted glucose by {shap_value:.1f} mg/dL{suffix}"


def _extract_ranked_features(output: Mapping[str, Any]) -> tuple[List[Dict[str, Any]], bool]:
    shap_exp = output.get("shap_explanation")
    if isinstance(shap_exp, Mapping) and isinstance(shap_exp.get("features"), list) and shap_exp["features"]:
        items: List[Dict[str, Any]] = []
        seen_keys = set()
        for raw in shap_exp["features"]:
            if not isinstance(raw, Mapping):
                continue
            shap_val = _finite_float(raw.get("shap_value"))
            if shap_val is None:
                continue
            label = str(raw.get("label") or raw.get("feature_key") or "Feature").strip()
            key = str(raw.get("feature_key") or _slug_feature_key(label)).strip() or "feature"
            if key in seen_keys:
                key = f"{key}_{len(seen_keys) + 1}"
            seen_keys.add(key)
            abs_val = abs(shap_val)
            direction = "positive" if shap_val >= 0 else "negative"
            summary = str(raw.get("impact_summary") or "").strip() or _format_impact_summary(shap_val, legacy=False)
            items.append(
                {
                    "featureKey": key,
                    "label": label,
                    "shapValue": shap_val,
                    "absShapValue": abs_val,
                    "direction": direction,
                    "impactSummary": summary,
                }
            )
        items.sort(key=lambda f: (-f["absShapValue"], f["featureKey"]))
        ranked = [{"rank": idx + 1, **item} for idx, item in enumerate(items)]
        return ranked, False

    raw_explanations = output.get("explanations")
    if not isinstance(raw_explanations, list):
        comparison = output.get("comparison")
        if isinstance(comparison, Mapping) and isinstance(comparison.get("explanations"), list):
            raw_explanations = comparison.get("explanations")

    if isinstance(raw_explanations, list) and raw_explanations:
        items = []
        seen_keys = set()
        for raw in raw_explanations:
            if not isinstance(raw, Mapping):
                continue
            change_val = _finite_float(raw.get("change"))
            if change_val is None:
                continue
            label = str(raw.get("name") or "Feature").strip() or "Feature"
            key = _slug_feature_key(label)
            if key in seen_keys:
                key = f"{key}_{len(seen_keys) + 1}"
            seen_keys.add(key)
            abs_val = abs(change_val)
            direction = "positive" if change_val >= 0 else "negative"
            items.append(
                {
                    "featureKey": key,
                    "label": label,
                    "shapValue": change_val,
                    "absShapValue": abs_val,
                    "direction": direction,
                    "impactSummary": _format_impact_summary(change_val, legacy=True),
                }
            )
        items.sort(key=lambda f: (-f["absShapValue"], f["featureKey"]))
        ranked = [{"rank": idx + 1, **item} for idx, item in enumerate(items)]
        return ranked, True

    return [], False


def fetch_recent_prediction_results(patient_id: str, limit: int = _MAX_PREDICTION_SLOTS) -> List[Dict[str, Any]]:
    """Fetch up to `limit` most recent saved predictions from Supabase, failing soft to []."""
    pid = str(patient_id or "").strip()
    if not pid:
        return []
    capped = max(1, min(int(limit), _MAX_PREDICTION_SLOTS))
    try:
        url, key = supabase_config()
    except SupabaseStorageError:
        return []

    try:
        response = requests.get(
            f"{url}/rest/v1/patient_prediction_results",
            headers=supabase_headers(key),
            params={
                "select": "id,patient_id,created_at,event_summary,engine,output,model_sha256",
                "patient_id": f"eq.{pid}",
                "order": "created_at.desc",
                "limit": str(capped),
            },
            timeout=15,
        )
        if not response.ok:
            logger.warning("Prediction history query returned HTTP %s", response.status_code)
            return []
        rows = response.json()
    except (requests.RequestException, ValueError) as exc:
        logger.warning("Prediction history query failed: %s", type(exc).__name__)
        return []

    if not isinstance(rows, list):
        return []
    valid_rows = [
        dict(row)
        for row in rows
        if isinstance(row, Mapping)
        and str(row.get("patient_id") or "").strip() == pid
        and str(_parse_output_dict(row.get("output")).get("patient_id") or "").strip() == pid
    ]
    return valid_rows[:capped]


def build_prediction_history_shap_elements(
    patient_id: str,
    rows: Optional[Sequence[Mapping[str, Any]]] = None,
) -> Dict[str, Any]:
    """Build ephemeral Cytoscape nodes/edges for up to 4 recent predictions and their top SHAP drivers."""
    pid = str(patient_id or "").strip()
    candidate_rows = (
        list(rows)
        if rows is not None
        else fetch_recent_prediction_results(pid, limit=_MAX_PREDICTION_SLOTS)
    )
    # Keep a second ownership check at the graph-builder boundary. This also
    # protects internal callers that supply rows directly instead of using the
    # patient-filtered Supabase reader above.
    recent_rows: List[Dict[str, Any]] = []
    for candidate in candidate_rows:
        if not isinstance(candidate, Mapping):
            continue
        if str(candidate.get("patient_id") or "").strip() != pid:
            continue
        candidate_output = _parse_output_dict(candidate.get("output"))
        if str(candidate_output.get("patient_id") or "").strip() != pid:
            continue
        recent_rows.append(dict(candidate))
        if len(recent_rows) >= _MAX_PREDICTION_SLOTS:
            break
    if not recent_rows:
        return {
            "nodes": [],
            "edges": [],
            "prediction_history_count": 0,
            "shap_feature_count": 0,
        }

    nodes: List[Dict[str, Any]] = [
        {
            "data": {
                "id": "prediction-history",
                "label": "Prediction History",
                "kind": "PredictionHistory",
                "category": "prediction_history",
                "description": (
                    "Recent saved GRU glucose predictions (up to 4 most recent runs) "
                    "with ranked explanation features labelled as exact grouped SHAP or legacy ablation."
                ),
                "source": "Supabase prediction history",
            }
        }
    ]
    edges: List[Dict[str, Any]] = [
        {
            "data": {
                "id": "patient-prediction-history",
                "source": "patient",
                "target": "prediction-history",
                "label": "has prediction history",
                "status": "recorded",
                "evidenceStatus": "recorded",
            }
        }
    ]

    prediction_count = 0
    shap_feature_count = 0

    for slot_idx, row in enumerate(recent_rows, start=1):
        output = _parse_output_dict(row.get("output"))
        shap_exp = output.get("shap_explanation") if isinstance(output.get("shap_explanation"), Mapping) else {}
        ranked_features, is_legacy = _extract_ranked_features(output)

        pred_val = (
            _finite_float(shap_exp.get("predicted_value_mg_dl"))
            or _finite_float(output.get("scenario_end"))
            or _finite_float(output.get("baseline_end"))
            or _extract_point_end_value(output.get("scenario"))
            or _extract_point_end_value(output.get("baseline"))
            or 0.0
        )
        base_val = _finite_float(shap_exp.get("base_value_mg_dl"))
        if base_val is None:
            base_val = (
                _finite_float(output.get("baseline_end"))
                or _finite_float(output.get("latest_glucose"))
                or pred_val
            )
        horizon_min = _extract_horizon_min(output, shap_exp)
        horizon_label = _format_horizon_label(horizon_min)

        latest_glucose_mg_dl = _finite_float(output.get("latest_glucose"))
        baseline_end_mg_dl = _finite_float(output.get("baseline_end"))
        if baseline_end_mg_dl is None:
            baseline_end_mg_dl = _extract_point_end_value(output.get("baseline"))
        scenario_end_mg_dl = _finite_float(output.get("scenario_end"))
        if scenario_end_mg_dl is None:
            scenario_end_mg_dl = _extract_point_end_value(output.get("scenario"))
        raw_scenario_enabled = output.get("scenario_enabled")
        scenario_enabled = raw_scenario_enabled if isinstance(raw_scenario_enabled, bool) else None
        exposure = output.get("exposure")
        iob_units = _finite_float(exposure.get("iob_units")) if isinstance(exposure, Mapping) else None

        slot_id = f"predict_result_{slot_idx}"
        # Preserve missing engine metadata. The Doctor UI and guardrail API
        # must not infer GRU eligibility from an absent database value.
        engine = str(row.get("engine") or "").strip()
        event_summary = str(row.get("event_summary") or "").strip()
        mode_note = "Legacy ablation sensitivity" if is_legacy else "Exact Grouped SHAP"
        engine_label = f"{engine.upper()} " if engine else ""
        description = (
            f"Saved {engine_label}forecast: {pred_val:.1f} mg/dL at +{horizon_min} min "
            f"(baseline {base_val:.1f} mg/dL) · {mode_note}."
        )

        node_data: Dict[str, Any] = {
            "id": slot_id,
            "label": f"{slot_id}\n{pred_val:.0f} mg/dL (+{horizon_label})",
            "kind": "PredictionResult",
            "category": "prediction",
            "description": description,
            "source": "Supabase prediction history",
            "predictionSlot": slot_idx,
            "predictionId": row.get("id") or slot_id,
            "createdAt": row.get("created_at") or "",
            "predictedGlucoseMgDl": pred_val,
            "baseValueMgDl": base_val,
            "horizonMin": horizon_min,
            "eventSummary": event_summary,
            "isLegacyAblation": is_legacy,
            "rankedFeatures": ranked_features,
        }
        if engine:
            node_data["engine"] = engine
        if latest_glucose_mg_dl is not None:
            node_data["latestGlucoseMgDl"] = latest_glucose_mg_dl
        if baseline_end_mg_dl is not None:
            node_data["baselineEndMgDl"] = baseline_end_mg_dl
        if scenario_end_mg_dl is not None:
            node_data["scenarioEndMgDl"] = scenario_end_mg_dl
        if scenario_enabled is not None:
            node_data["scenarioEnabled"] = scenario_enabled
        if iob_units is not None:
            node_data["iobUnits"] = iob_units

        nodes.append({"data": node_data})
        edges.append(
            {
                "data": {
                    "id": f"history-{slot_id}",
                    "source": "prediction-history",
                    "target": slot_id,
                    "label": f"result #{slot_idx}",
                    "status": "recorded",
                    "evidenceStatus": "recorded",
                }
            }
        )
        prediction_count += 1

        top_features = [f for f in ranked_features if f["absShapValue"] >= _MIN_SHAP_ABS_THRESHOLD][:4]
        if not top_features and ranked_features:
            top_features = ranked_features[:1]

        for feat in top_features:
            rank = int(feat["rank"])
            feature_key = str(feat["featureKey"])
            label = str(feat["label"])
            shap_value = float(feat["shapValue"])
            abs_shap_value = float(feat["absShapValue"])
            impact_summary = str(feat["impactSummary"])
            polarity = "positive" if shap_value >= 0 else "negative"
            cat = "shap_positive" if polarity == "positive" else "shap_negative"
            sign = "+" if shap_value >= 0 else ""

            shap_node_id = f"{slot_id}::shap::{feature_key}"
            nodes.append(
                {
                    "data": {
                        "id": shap_node_id,
                        "label": f"#{rank} {label}\n{sign}{shap_value:.1f} mg/dL",
                        "kind": "ShapFeature",
                        "category": cat,
                        "description": impact_summary,
                        "source": "Legacy ablation sensitivity" if is_legacy else "Exact grouped SHAP explanation",
                        "rank": rank,
                        "featureKey": feature_key,
                        "featureLabel": label,
                        "shapValue": shap_value,
                        "absShapValue": abs_shap_value,
                        "direction": polarity,
                        "parentPredictionId": slot_id,
                        "impactSummary": impact_summary,
                        "isLegacyAblation": is_legacy,
                    }
                }
            )
            edges.append(
                {
                    "data": {
                        "id": f"shap-{slot_id}-{feature_key}",
                        "source": slot_id,
                        "target": shap_node_id,
                        "label": f"#{rank} {sign}{shap_value:.1f} mg/dL",
                        "status": cat,
                        "evidenceStatus": cat,
                        "polarity": polarity,
                        "rank": rank,
                        "shapValue": shap_value,
                        "absShapValue": abs_shap_value,
                    }
                }
            )
            shap_feature_count += 1

    return {
        "nodes": nodes,
        "edges": edges,
        "prediction_history_count": prediction_count,
        "shap_feature_count": shap_feature_count,
    }


def add_model_attribution_context_edges(
    history_elements: Mapping[str, Any],
    clinical_concepts: Sequence[Mapping[str, Any]],
) -> Dict[str, Any]:
    """Link allowlisted saved-GRU SHAP nodes to concepts already in the patient graph.

    This is an ephemeral navigation aid only. It never creates concept nodes,
    Aura relationships, evidence references, or causal/clinical assertions.
    """
    result = dict(history_elements)
    nodes = list(history_elements.get("nodes") or [])
    edges = list(history_elements.get("edges") or [])
    result["nodes"] = nodes
    result["edges"] = edges

    concept_by_key: Dict[str, Mapping[str, Any]] = {}
    for concept in clinical_concepts:
        if not isinstance(concept, Mapping):
            continue
        concept_id = str(concept.get("id") or "").strip()
        concept_name = str(concept.get("name") or "").strip()
        lookup_key = concept_lookup_key(concept_name)
        if concept_id and lookup_key:
            concept_by_key.setdefault(lookup_key, concept)

    node_data_by_id = {
        str((node.get("data") or {}).get("id") or ""): node.get("data") or {}
        for node in nodes
        if isinstance(node, Mapping) and isinstance(node.get("data"), Mapping)
    }
    existing_edge_ids = {
        str((edge.get("data") or {}).get("id") or "")
        for edge in edges
        if isinstance(edge, Mapping) and isinstance(edge.get("data"), Mapping)
    }
    link_count = sum(
        1
        for edge in edges
        if isinstance(edge, Mapping)
        and isinstance(edge.get("data"), Mapping)
        and edge["data"].get("status") == "model_attribution"
        and edge["data"].get("modelAttributionOnly") is True
    )

    for shap_node in nodes:
        if not isinstance(shap_node, Mapping) or not isinstance(shap_node.get("data"), Mapping):
            continue
        shap_data = shap_node["data"]
        if str(shap_data.get("kind") or "") != "ShapFeature":
            continue

        parent_id = str(shap_data.get("parentPredictionId") or "")
        parent = node_data_by_id.get(parent_id)
        if (
            not isinstance(parent, Mapping)
            or str(parent.get("kind") or "") != "PredictionResult"
            or str(parent.get("engine") or "").casefold() != "gru"
            or parent.get("isLegacyAblation") is True
        ):
            continue

        feature_key = str(shap_data.get("featureKey") or "")
        target_name = _SHAP_FEATURE_CONCEPT_NAMES.get(feature_key)
        if not target_name:
            continue
        concept = concept_by_key.get(concept_lookup_key(target_name))
        if not isinstance(concept, Mapping):
            continue

        concept_id = str(concept.get("id") or "").strip()
        shap_id = str(shap_data.get("id") or "").strip()
        if not concept_id or not shap_id:
            continue
        edge_id = f"model-context-{shap_id}-{concept_id}"
        if edge_id in existing_edge_ids:
            continue

        edges.append({
            "data": {
                "id": edge_id,
                "source": shap_id,
                "target": concept_id,
                "label": "model context only",
                "status": "model_attribution",
                "evidenceStatus": "model_attribution",
                "modelAttributionOnly": True,
                "contextType": "saved_shap_feature_to_existing_concept",
                "featureKey": feature_key,
                "featureLabel": str(shap_data.get("featureLabel") or shap_data.get("label") or target_name),
                "rank": shap_data.get("rank"),
                "shapValue": shap_data.get("shapValue"),
                "sourceRefs": [],
                "evidenceNote": (
                    "Display-only association from a saved GRU SHAP feature to an already-returned "
                    "MedicalConcept node. This is not a reviewed clinical relationship, cited evidence, "
                    "or a causal treatment effect."
                ),
            }
        })
        existing_edge_ids.add(edge_id)
        link_count += 1

    result["shap_concept_link_count"] = link_count
    return result
