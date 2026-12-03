import type { ShapExplanation, ShapFeatureAttribution } from '../types';
import { predictConditional, type ConditionalModel } from './conditionalDecoder';

export interface ShapGroupSpec {
  key:
    | 'recent_glucose'
    | 'time_of_day'
    | 'recorded_meal_history'
    | 'demographics'
    | 'historical_bolus_iob'
    | 'planned_carbohydrates'
    | 'planned_bolus_insulin'
    | 'planned_macros'
    | 'planned_activity';
  label: string;
}

export const STANDARD_SHAP_GROUPS: readonly ShapGroupSpec[] = [
  { key: 'recent_glucose', label: 'Recent Glucose Trend' },
  { key: 'time_of_day', label: 'Time of Day' },
  { key: 'recorded_meal_history', label: 'Recorded Meal History' },
  { key: 'demographics', label: 'Demographics (Age/BMI)' },
  { key: 'historical_bolus_iob', label: 'Historical Insulin (IOB)' },
  { key: 'planned_carbohydrates', label: 'Planned Carbohydrates' },
  { key: 'planned_bolus_insulin', label: 'Planned Bolus Insulin' },
] as const;

export const INTEGRATED_SHAP_GROUPS: readonly ShapGroupSpec[] = [
  ...STANDARD_SHAP_GROUPS,
  { key: 'planned_macros', label: 'Planned Protein/Fat/Fiber' },
  { key: 'planned_activity', label: 'Planned Physical Activity' },
] as const;

export interface ExactShapleySolveResult {
  baseValue: number;
  predictedValue: number;
  shapValues: number[];
  additivityError: number;
}

function factorial(n: number): number {
  let result = 1;
  for (let i = 2; i <= n; i++) result *= i;
  return result;
}

function popcount(mask: number): number {
  let count = 0;
  let value = mask;
  while (value !== 0) {
    value &= value - 1;
    count++;
  }
  return count;
}

/**
 * Pure Exact Shapley solver over M players/groups given a coalition value oracle v(mask).
 * Bit i of mask is 1 when group i is included, 0 when masked to baseline.
 */
export function solveExactShapley(
  numGroups: number,
  evaluateCoalition: (mask: number) => number,
): ExactShapleySolveResult {
  if (!Number.isInteger(numGroups) || numGroups < 1 || numGroups > 16) {
    throw new Error('numGroups must be an integer between 1 and 16.');
  }
  const totalCoalitions = 1 << numGroups;
  const values = new Float64Array(totalCoalitions);
  for (let mask = 0; mask < totalCoalitions; mask++) {
    const val = evaluateCoalition(mask);
    if (!Number.isFinite(val)) {
      throw new Error(`Nonfinite coalition output at mask ${mask}.`);
    }
    values[mask] = val;
  }

  const totalFact = factorial(numGroups);
  const weights = new Float64Array(numGroups);
  for (let k = 0; k < numGroups; k++) {
    weights[k] = (factorial(k) * factorial(numGroups - k - 1)) / totalFact;
  }

  const shapValues = new Array<number>(numGroups).fill(0);
  for (let group = 0; group < numGroups; group++) {
    const bit = 1 << group;
    let sum = 0;
    for (let mask = 0; mask < totalCoalitions; mask++) {
      if ((mask & bit) !== 0) continue;
      const subsetSize = popcount(mask);
      sum += weights[subsetSize] * (values[mask | bit] - values[mask]);
    }
    shapValues[group] = sum;
  }

  const baseValue = values[0];
  const predictedValue = values[totalCoalitions - 1];
  const totalShap = shapValues.reduce((acc, v) => acc + v, 0);
  const additivityError = Math.abs(baseValue + totalShap - predictedValue);

  return { baseValue, predictedValue, shapValues, additivityError };
}

export interface ComputeConditionalShapleyInput {
  model: ConditionalModel;
  historyFeatures: number[][];
  staticContext: (number | null)[] | null;
  futureFeatures: number[][];
  historicalOnlyFutureFeatures?: number[][];
  horizonIndex?: number;
}

function buildImpactSummary(
  label: string,
  shapValue: number,
  horizonMin: number,
): string {
  const rounded = Math.abs(shapValue).toFixed(1);
  if (Math.abs(shapValue) < 0.05) {
    return `${label} has minimal impact on the ${horizonMin}-min forecast (${shapValue >= 0 ? '+' : '-'}${rounded} mg/dL).`;
  }
  if (shapValue >= 0) {
    return `${label} raises the ${horizonMin}-min forecast by +${rounded} mg/dL.`;
  }
  return `${label} lowers the ${horizonMin}-min forecast by -${rounded} mg/dL.`;
}

function rowsDifferAtIndices(
  rowsA: number[][],
  rowsB: number[] | number[][],
  indices: readonly number[],
): boolean {
  const isMatrix = Array.isArray(rowsB[0]);
  for (let t = 0; t < rowsA.length; t++) {
    const target = isMatrix ? (rowsB as number[][])[t] : (rowsB as number[]);
    for (const idx of indices) {
      if (rowsA[t][idx] !== target[idx]) return true;
    }
  }
  return false;
}

/**
 * Exact Grouped Shapley attribution for Conditional GRU v3 models:
 * - 7 groups (2^7 = 128 coalitions) for standard v1 T1DM/T2DM
 * - 9 groups (2^9 = 512 coalitions) for integrated v2 T2DM
 */
export function computeExactGroupedShapley(
  input: ComputeConditionalShapleyInput,
): ShapExplanation {
  const {
    model,
    historyFeatures,
    staticContext,
    futureFeatures,
    historicalOnlyFutureFeatures,
    horizonIndex: requestedHorizonIndex,
  } = input;

  const isIntegrated = model.version === 2;
  const groups = isIntegrated ? INTEGRATED_SHAP_GROUPS : STANDARD_SHAP_GROUPS;
  const numGroups = groups.length;
  const targetIndex =
    requestedHorizonIndex ?? model.horizons_minutes.length - 1;
  const targetHorizonMin = model.horizons_minutes[targetIndex];
  if (!Number.isFinite(targetHorizonMin)) {
    throw new Error('Unsupported Shapley target horizon.');
  }

  const hMean = model.scalers.history_mean;
  const fMean = model.scalers.future_mean;
  const histOnlyFuture = historicalOnlyFutureFeatures ?? futureFeatures;
  const normalizedHistory =
    isIntegrated
      ? historyFeatures.map((row) => (row.length === 14 ? [...row, 1] : row))
      : historyFeatures;
  const normalizedFuture =
    isIntegrated
      ? futureFeatures.map((row) =>
          row.length === 10 ? [...row, 0, 0, 0, 0, 0, 0, 1] : row,
        )
      : futureFeatures;
  const normalizedHistOnlyFuture =
    isIntegrated
      ? histOnlyFuture.map((row) =>
          row.length === 10 ? [...row, 0, 0, 0, 0, 0, 0, 1] : row,
        )
      : histOnlyFuture;

  // Detect any group whose masked and unmasked inputs are already identical
  // so its coalition bit can reuse the sibling mask output without re-running the GRU.
  const hasValidAgeOrBmi = (staticContext ?? []).some(
    (x) => typeof x === 'number' && Number.isFinite(x) && x > 0,
  );
  const groupActive: boolean[] = [
    rowsDifferAtIndices(normalizedHistory, hMean, [0]),
    rowsDifferAtIndices(normalizedHistory, hMean, [1, 2]) ||
      rowsDifferAtIndices(normalizedFuture, fMean, [0, 1]),
    rowsDifferAtIndices(normalizedHistory, hMean, [3, 4, 5, 6, 7, 8, 9]),
    hasValidAgeOrBmi,
    rowsDifferAtIndices(normalizedHistory, hMean, [10, 11, 12, 13]) ||
      rowsDifferAtIndices(normalizedHistOnlyFuture, fMean, [6, 8, 9]),
    normalizedFuture.some(
      (row) => row[2] !== 0 || row[3] !== 0 || row[4] !== 0 || row[5] !== 0,
    ),
    normalizedFuture.some(
      (row, t) => row[6] !== normalizedHistOnlyFuture[t][6] || row[7] !== 0,
    ),
    ...(isIntegrated
      ? [
          normalizedFuture.some(
            (row) =>
              row[10] !== 0 || row[11] !== 0 || row[12] !== 0 || row[13] !== 0,
          ),
          normalizedFuture.some((row) => row[14] !== 0 || row[15] !== 0),
        ]
      : []),
  ];

  let inactiveMask = 0;
  for (let i = 0; i < numGroups; i++) {
    if (!groupActive[i]) inactiveMask |= 1 << i;
  }

  const totalCoalitions = 1 << numGroups;
  const cache = new Float64Array(totalCoalitions);

  const evaluateCoalition = (mask: number): number => {
    const redundantBits = mask & inactiveMask;
    if (redundantBits !== 0) {
      return cache[mask & ~inactiveMask];
    }

    const useGlucose = (mask & (1 << 0)) !== 0;
    const useTimeOfDay = (mask & (1 << 1)) !== 0;
    const useMealHistory = (mask & (1 << 2)) !== 0;
    const useDemographics = (mask & (1 << 3)) !== 0;
    const useHistIob = (mask & (1 << 4)) !== 0;
    const usePlannedCarbs = (mask & (1 << 5)) !== 0;
    const usePlannedBolus = (mask & (1 << 6)) !== 0;
    const usePlannedMacros = isIntegrated && (mask & (1 << 7)) !== 0;
    const usePlannedActivity = isIntegrated && (mask & (1 << 8)) !== 0;

    const coalitionHistory = normalizedHistory.map((row) => {
      const next = row.slice();
      if (!useGlucose) next[0] = hMean[0];
      if (!useTimeOfDay) {
        next[1] = hMean[1];
        next[2] = hMean[2];
      }
      if (!useMealHistory) {
        for (let idx = 3; idx <= 9; idx++) next[idx] = hMean[idx];
      }
      if (!useHistIob) {
        for (let idx = 10; idx <= 13; idx++) next[idx] = hMean[idx];
      }
      return next;
    });

    const coalitionStatic = useDemographics ? staticContext : [null, null];

    const coalitionFuture = normalizedFuture.map((row, t) => {
      const next = row.slice();
      if (!useTimeOfDay) {
        next[0] = fMean[0];
        next[1] = fMean[1];
      }
      if (!usePlannedCarbs) {
        next[2] = 0;
        next[3] = 0;
        next[4] = 0;
        next[5] = 0;
      }

      const histIob = normalizedHistOnlyFuture[t][6];
      if (useHistIob && usePlannedBolus) {
        next[6] = row[6];
      } else if (useHistIob && !usePlannedBolus) {
        next[6] = histIob;
      } else if (!useHistIob && usePlannedBolus) {
        const plannedDelta = row[6] - histIob;
        next[6] = Math.fround(fMean[6] + plannedDelta);
      } else {
        next[6] = fMean[6];
      }

      if (!usePlannedBolus) {
        next[7] = 0;
      }
      if (!useHistIob) {
        next[8] = fMean[8];
        next[9] = fMean[9];
      }
      if (isIntegrated) {
        if (!usePlannedMacros) {
          next[10] = 0;
          next[11] = 0;
          next[12] = 0;
          next[13] = 0;
        }
        if (!usePlannedActivity) {
          next[14] = 0;
          next[15] = 0;
        }
      }
      return next;
    });

    const prediction = predictConditional(
      model,
      coalitionHistory,
      coalitionStatic,
      coalitionFuture,
    )[targetIndex];
    cache[mask] = prediction;
    return prediction;
  };

  const solved = solveExactShapley(numGroups, evaluateCoalition);

  const ranked = groups
    .map((group, idx) => {
      const shapValue = solved.shapValues[idx];
      const absShapValue = Math.abs(shapValue);
      const direction: 'positive' | 'negative' =
        shapValue >= 0 ? 'positive' : 'negative';
      return {
        feature_key: group.key,
        label: group.label,
        shap_value: shapValue,
        abs_shap_value: absShapValue,
        direction,
        impact_summary: buildImpactSummary(
          group.label,
          shapValue,
          targetHorizonMin,
        ),
        originalIndex: idx,
      };
    })
    .sort(
      (a, b) =>
        b.abs_shap_value - a.abs_shap_value ||
        a.originalIndex - b.originalIndex,
    );

  const features: ShapFeatureAttribution[] = ranked.map((item, idx) => ({
    rank: idx + 1,
    feature_key: item.feature_key,
    label: item.label,
    shap_value: item.shap_value,
    abs_shap_value: item.abs_shap_value,
    direction: item.direction,
    impact_summary: item.impact_summary,
  }));

  return {
    method: 'exact_grouped_shapley',
    target_horizon_min: targetHorizonMin,
    base_value_mg_dl: solved.baseValue,
    predicted_value_mg_dl: solved.predictedValue,
    additivity_error_mg_dl: solved.additivityError,
    features,
  };
}
