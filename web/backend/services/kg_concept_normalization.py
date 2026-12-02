"""Shared clinical concept alias and key normalization for Knowledge Graph services."""
from __future__ import annotations

import re
from typing import Any, Tuple

ALLOWED_PREDICATES = frozenset({
    "ALTERNATIVE_MARKER_FOR",
    "ASSESSES",
    "ASSOCIATED_WITH",
    "CONTRIBUTES_TO",
    "INFORMS_MANAGEMENT_OF",
    "IS_A",
    "MEASURES",
    "MONITORS",
    "REGULATES",
    "RISK_FACTOR_FOR",
    "SUPPORTS_ASSESSMENT_OF",
    "SUPPORTS_CALCULATION_OF",
    "USED_FOR_DIAGNOSIS_OF",
    "USED_IN_TREATMENT_OF",
    "USED_TO_ASSESS",
})


def parse_relationship_target_key(target_key: str) -> Tuple[str, str, str]:
    """Parse canonical 'From|PREDICATE|To' relationship target keys."""
    parts = [part.strip() for part in (target_key or "").split("|")]
    if len(parts) == 3 and all(parts):
        return parts[0], parts[1].upper(), parts[2]
    return "", "", ""

CONCEPT_ALIASES = {
    "t2dm": "Type 2 Diabetes",
    "t2d": "Type 2 Diabetes",
    "type 2 diabetes": "Type 2 Diabetes",
    "type 2 diabetes mellitus": "Type 2 Diabetes",
    "t1dm": "Type 1 Diabetes",
    "t1d": "Type 1 Diabetes",
    "type 1 diabetes": "Type 1 Diabetes",
    "type 1 diabetes mellitus": "Type 1 Diabetes",
    "pad": "Peripheral Arterial Disease",
    "peripheral arterial disease": "Peripheral Arterial Disease",
    "chd": "Coronary Heart Disease",
    "coronary heart disease": "Coronary Heart Disease",
    "cvd": "Cardiovascular Disease",
    "cardiovascular disease": "Cardiovascular Disease",
    "ckd": "Chronic Kidney Disease",
    "chronic kidney disease": "Chronic Kidney Disease",
    "diabetic nephropathy": "Diabetic Nephropathy",
    "nephropathy": "Diabetic Nephropathy",
    "diabetic neuropathy": "Diabetic Neuropathy",
    "neuropathy": "Diabetic Neuropathy",
    "diabetic retinopathy": "Diabetic Retinopathy",
    "retinopathy": "Diabetic Retinopathy",
    "dka": "Diabetic Ketoacidosis",
    "diabetic ketoacidosis": "Diabetic Ketoacidosis",
    "hypertension": "Hypertension",
    "hyperlipidemia": "Hyperlipidemia",
    "hyperuricemia": "Hyperuricemia",
    "cerebrovascular disease": "Cerebrovascular Disease",
    "hypoglycemia": "Hypoglycemia",
    "hypoglycaemia": "Hypoglycemia",
    "hyperglycemia": "Hyperglycemia",
    "hyperglycaemia": "Hyperglycemia",
    "hba1c": "HbA1c",
    "glycated hemoglobin": "HbA1c",
    "glycated haemoglobin": "HbA1c",
    "fpg": "Fasting Plasma Glucose",
    "fasting glucose": "Fasting Plasma Glucose",
    "fasting plasma glucose": "Fasting Plasma Glucose",
    "postprandial glucose": "Postprandial Glucose",
    "blood glucose": "Blood Glucose",
    "cgm": "CGM",
    "continuous glucose monitoring": "CGM",
    "cbg": "CBG",
    "capillary blood glucose": "CBG",
    "tir": "Time in Range",
    "time in range": "Time in Range",
    "tbr": "Time Below Range",
    "time below range": "Time Below Range",
    "tar": "Time Above Range",
    "time above range": "Time Above Range",
    "mean glucose": "Mean Glucose",
    "gmi": "Glucose Management Indicator",
    "glucose management indicator": "Glucose Management Indicator",
    "glycemic control": "Glycaemic Control",
    "glycaemic control": "Glycaemic Control",
    "glycemic variability": "Glycaemic Variability",
    "glycaemic variability": "Glycaemic Variability",
    "bmi": "BMI",
    "body mass index": "BMI",
    "obesity": "Obesity",
    "egfr": "eGFR",
}


def canonical_concept_name(value: Any) -> str:
    """Return canonical clinical concept name for a raw condition or concept string."""
    raw = re.sub(r"\s+", " ", str(value or "").replace("_", " ").strip())
    if not raw:
        return ""
    alias = CONCEPT_ALIASES.get(raw.casefold())
    if alias:
        return alias
    return raw[:1].upper() + raw[1:]


def concept_lookup_key(value: Any) -> str:
    """Return normalized case-insensitive key for matching conditions to Aura concepts."""
    canonical = canonical_concept_name(value)
    if not canonical:
        return ""
    return re.sub(r"[^a-z0-9]+", " ", canonical.casefold()).strip()
