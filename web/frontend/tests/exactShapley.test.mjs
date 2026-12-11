import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const readJson = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));

function loadTsModule(relative, mocks = {}) {
  const source = readFileSync(new URL(relative, import.meta.url), 'utf8');
  const js = ts.transpileModule(source, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2020,
      module: ts.ModuleKind.CommonJS,
      esModuleInterop: true,
    },
  }).outputText;
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', js)(
    (id) => (Object.hasOwn(mocks, id) ? mocks[id] : {}),
    mod,
    mod.exports,
  );
  return mod.exports;
}

const decoder = loadTsModule('../src/lib/conditionalDecoder.ts');
const features = loadTsModule('../src/lib/conditionalFeatures.ts');
const shapley = loadTsModule('../src/lib/exactShapley.ts', {
  './conditionalDecoder': decoder,
});
const { conditionalForecast } = loadTsModule('../src/lib/conditionalForecast.ts');

const t1Model = decoder.validateConditionalModel(readJson('../public/conditional-models/ShanghaiT1DM.json'));
const t2IntegratedModel = decoder.validateConditionalModel(
  readJson('../public/conditional-models/ShanghaiT2DMIntegrated.json'),
);
const foods = readJson('../public/conditional-models/foods.json').foods;

test('solveExactShapley satisfies additivity, symmetry, and dummy axioms', () => {
  // Game over 4 players: players 0 and 1 are symmetric, player 2 is dummy (0 contribution),
  // player 3 has negative contribution and synergistic interaction with player 0 & 1.
  const coalitionValue = (mask) => {
    const p0 = (mask & 1) !== 0 ? 1 : 0;
    const p1 = (mask & 2) !== 0 ? 1 : 0;
    const p3 = (mask & 8) !== 0 ? 1 : 0;
    return 110 + 12 * p0 + 12 * p1 + 6 * p0 * p1 - 18 * p3 - 4 * p0 * p3 - 4 * p1 * p3;
  };

  const result = shapley.solveExactShapley(4, coalitionValue);
  assert.equal(result.baseValue, 110);
  assert.equal(result.predictedValue, coalitionValue(0b1111));
  assert.ok(result.additivityError < 1e-10, `Additivity error too large: ${result.additivityError}`);
  assert.ok(
    Math.abs(result.baseValue + result.shapValues.reduce((a, b) => a + b, 0) - result.predictedValue) < 1e-10,
  );

  // Symmetry: players 0 and 1 must have identical Shapley values.
  assert.ok(Math.abs(result.shapValues[0] - result.shapValues[1]) < 1e-10);
  // Dummy: player 2 must have exact 0 Shapley value.
  assert.equal(result.shapValues[2], 0);
  // Positive vs negative signs.
  assert.ok(result.shapValues[0] > 0);
  assert.ok(result.shapValues[3] < 0);
});

test('computeExactGroupedShapley solves 7-group standard T1DM v3 with exact additivity, dummy=0, and descending ranks', () => {
  const history = features.syntheticConditionalHistory('ShanghaiT1DM', foods);
  const scenarioPlan = {
    carbs: 45,
    mealAt: 30,
    bolus: 3,
    bolusAt: 30,
    formulation: 'rapid',
  };
  const future = features.buildFuturePlan(history, scenarioPlan, false);
  const histOnlyFuture = features.buildFuturePlan(
    history,
    features.withoutPlannedEvents(scenarioPlan, 'bolus'),
    false,
  );

  const explanation = shapley.computeExactGroupedShapley({
    model: t1Model,
    historyFeatures: history.features,
    staticContext: history.staticContext,
    futureFeatures: future,
    historicalOnlyFutureFeatures: histOnlyFuture,
  });

  assert.equal(explanation.method, 'exact_grouped_shapley');
  assert.equal(explanation.target_horizon_min, 360);
  assert.equal(explanation.features.length, 7);
  assert.deepEqual(
    new Set(explanation.features.map((f) => f.feature_key)),
    new Set([
      'recent_glucose',
      'time_of_day',
      'recorded_meal_history',
      'demographics',
      'historical_bolus_iob',
      'planned_carbohydrates',
      'planned_bolus_insulin',
    ]),
  );

  const expectedPrediction = decoder.predictConditional(
    t1Model,
    history.features,
    history.staticContext,
    future,
  )[23];
  assert.ok(Math.abs(explanation.predicted_value_mg_dl - expectedPrediction) < 1e-9);
  assert.ok(explanation.additivity_error_mg_dl < 1e-9);

  const sumShap = explanation.features.reduce((sum, f) => sum + f.shap_value, 0);
  assert.ok(Math.abs(explanation.base_value_mg_dl + sumShap - explanation.predicted_value_mg_dl) < 1e-9);

  // Verify rank 1..7, descending abs_shap_value, and direction consistency.
  explanation.features.forEach((f, idx) => {
    assert.equal(f.rank, idx + 1);
    assert.equal(f.abs_shap_value, Math.abs(f.shap_value));
    assert.equal(f.direction, f.shap_value >= 0 ? 'positive' : 'negative');
    assert.ok(typeof f.impact_summary === 'string' && f.impact_summary.length > 0);
    if (idx > 0) {
      assert.ok(explanation.features[idx - 1].abs_shap_value >= f.abs_shap_value);
    }
  });

  // Positive carb impact and negative bolus impact check.
  const carbAttr = explanation.features.find((f) => f.feature_key === 'planned_carbohydrates');
  const bolusAttr = explanation.features.find((f) => f.feature_key === 'planned_bolus_insulin');
  assert.ok(carbAttr && carbAttr.shap_value > 0 && carbAttr.direction === 'positive');
  assert.ok(bolusAttr && bolusAttr.shap_value < 0 && bolusAttr.direction === 'negative');
});

test('computeExactGroupedShapley solves 9-group integrated T2DM v3 and gives dummy=0 for absent events & missing demographics', () => {
  const history = features.syntheticConditionalHistory('ShanghaiT2DM', foods);
  const emptyPlan = { carbs: 0, mealAt: 30, bolus: 0, bolusAt: 30, formulation: 'rapid', events: [] };
  const emptyFuture = features.buildFuturePlan(history, emptyPlan, true);

  const baselineExplanation = shapley.computeExactGroupedShapley({
    model: t2IntegratedModel,
    historyFeatures: history.features,
    staticContext: [null, null],
    futureFeatures: emptyFuture,
    historicalOnlyFutureFeatures: emptyFuture,
  });

  assert.equal(baselineExplanation.features.length, 9);
  assert.ok(baselineExplanation.additivity_error_mg_dl < 1e-9);
  for (const key of [
    'demographics',
    'planned_carbohydrates',
    'planned_bolus_insulin',
    'planned_macros',
    'planned_activity',
  ]) {
    const feat = baselineExplanation.features.find((f) => f.feature_key === key);
    assert.ok(feat, `Missing feature ${key}`);
    assert.equal(feat.shap_value, 0, `Absent group ${key} must have dummy Shapley value 0`);
  }

  // Now run with meal + macros + bolus + activity active.
  const richPlan = {
    carbs: 0,
    mealAt: 30,
    bolus: 0,
    bolusAt: 30,
    formulation: 'rapid',
    events: [
      { kind: 'meal', minutesAhead: 30, amount: 50, protein: 25, fat: 15, fiber: 6 },
      { kind: 'bolus', minutesAhead: 30, amount: 3, formulation: 'rapid' },
      { kind: 'activity', minutesAhead: 90, amount: 30, activityId: '17190', met: 3.8 },
    ],
  };
  const richFuture = features.buildFuturePlan(history, richPlan, true);
  const histOnlyFuture = features.buildFuturePlan(
    history,
    features.withoutPlannedEvents(richPlan, 'bolus'),
    true,
  );
  const richExplanation = shapley.computeExactGroupedShapley({
    model: t2IntegratedModel,
    historyFeatures: history.features,
    staticContext: history.staticContext,
    futureFeatures: richFuture,
    historicalOnlyFutureFeatures: histOnlyFuture,
  });

  assert.equal(richExplanation.features.length, 9);
  assert.ok(richExplanation.additivity_error_mg_dl < 1e-9);
  assert.notEqual(
    richExplanation.features.find((f) => f.feature_key === 'planned_macros').shap_value,
    0,
  );
  assert.notEqual(
    richExplanation.features.find((f) => f.feature_key === 'planned_activity').shap_value,
    0,
  );
});

test('worker attaches shap_explanation and conditionalForecast preserves it in saved forecast output', () => {
  const workerSelf = {};
  const workerJs = ts.transpileModule(
    readFileSync(new URL('../src/lib/conditionalPrediction.worker.ts', import.meta.url), 'utf8'),
    { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS } },
  ).outputText;
  new Function('require', 'self', 'exports', workerJs)(
    (id) =>
      id === './conditionalDecoder'
        ? decoder
        : id === './exactShapley'
        ? shapley
        : features,
    workerSelf,
    {},
  );

  const history = features.syntheticConditionalHistory('ShanghaiT2DM', foods);
  const baselinePlan = { carbs: 0, mealAt: 30, bolus: 0, bolusAt: 30, formulation: 'rapid', events: [] };
  const scenarioPlan = {
    carbs: 0,
    mealAt: 30,
    bolus: 0,
    bolusAt: 30,
    formulation: 'rapid',
    events: [{ kind: 'meal', minutesAhead: 30, amount: 40, protein: 15, fat: 10, fiber: 4 }],
  };

  let posted;
  workerSelf.postMessage = (payload) => {
    posted = payload;
  };
  workerSelf.onmessage({
    data: {
      model: t2IntegratedModel,
      history,
      baseline: baselinePlan,
      scenario: scenarioPlan,
      minutes: 360,
    },
  });

  assert.ok(posted && posted.result, 'Worker should post result');
  assert.equal(posted.result.shap_explanation.method, 'exact_grouped_shapley');
  assert.equal(posted.result.shap_explanation.features.length, 9);

  const forecast = conditionalForecast(
    history.recordId,
    'supabase',
    'ShanghaiT2DM',
    t2IntegratedModel.checkpoint_sha256,
    'integrated-v3',
    history,
    posted.result,
    baselinePlan,
    scenarioPlan,
  );
  assert.deepEqual(forecast.shap_explanation, posted.result.shap_explanation);
});
