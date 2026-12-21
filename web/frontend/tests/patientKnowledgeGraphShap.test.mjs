import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import ts from 'typescript';
import React from 'react';
import { act, create } from 'react-test-renderer';

const require = createRequire(import.meta.url);

function loadTsModule(relative, mocks = {}) {
  const source = readFileSync(new URL(relative, import.meta.url), 'utf8');
  const js = ts.transpileModule(source, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2020,
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
    },
  }).outputText;
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', js)(
    (id) => (Object.hasOwn(mocks, id) ? mocks[id] : require(id)),
    mod,
    mod.exports,
  );
  return mod.exports;
}

let lastTapHandler = null;
let lastCyOptions = null;
let lastZoomArg = null;
let currentZoomLevel = 1;
let fitCalls = [];
const mockCytoscape = (options) => {
  lastCyOptions = options;
  currentZoomLevel = 1;
  return {
    on(event, _selector, handler) {
      if (event === 'tap' && typeof handler === 'function') {
        lastTapHandler = handler;
      }
    },
    nodes: () => ({ removeClass() {}, style() {}, forEach() {} }),
    edges: () => ({ style() {}, forEach() {} }),
    elements: (selector) => ({ selector, length: 1, filter: () => ({ length: 1 }) }),
    getElementById: () => ({ length: 1, addClass() {} }),
    minZoom: () => 0.35,
    maxZoom: () => 2.5,
    width: () => 400,
    height: () => 300,
    zoom(arg) {
      if (arg === undefined) return currentZoomLevel;
      lastZoomArg = arg;
      currentZoomLevel = typeof arg === 'number' ? arg : arg.level;
      return currentZoomLevel;
    },
    center() {},
    resize() {},
    fit(...args) {
      fitCalls.push(args);
    },
    destroy() {},
  };
};

const supabaseMock = {
  getSupabaseClient: () => ({
    auth: {
      getSession: async () => ({ data: { session: { access_token: 'test-token' } }, error: null }),
    },
  }),
};
const kgApiMock = {
  getKnowledgeGraphApiUrl: () => 'https://kg.example.test',
};

const panelMod = loadTsModule('../src/components/PatientKnowledgeGraphPanel.tsx', {
  cytoscape: mockCytoscape,
  '../lib/supabase': supabaseMock,
  '../lib/knowledgeGraphApi': kgApiMock,
});

const {
  composeUnifiedPatientGraph,
  filterUnifiedGraphNodes,
  filterUnifiedGraphEdges,
  buildCytoscapeElements,
  PatientKnowledgeGraphPanel,
} = panelMod;

const ontologyMod = loadTsModule('../src/components/ClinicalOntologyView.tsx', {
  cytoscape: mockCytoscape,
  '../lib/supabase': supabaseMock,
  '../lib/knowledgeGraphApi': kgApiMock,
  './KnowledgeGraphChangesView': { KnowledgeGraphChangesView: () => null },
});

const { ClinicalOntologyView } = ontologyMod;

const mockPatient = {
  id: '2000_0_20201230',
  name: 'Elena Morales',
  condition: 'Type 2 Diabetes',
  hba1c: 7.4,
  fastingGlucose: 5.6,
  bmi: 27.5,
  hasContinuousCGM: true,
  timeInRangePct: 68,
  cgmReadings: [{ cgm: 120, date: '2026-01-01T00:00:00Z', timestamp: Date.parse('2026-01-01T00:00:00Z') }],
};

const mockKgWithShapPayload = {
  patient_id: mockPatient.id,
  elements: {
    nodes: [
      { data: { id: 'patient', label: 'Patient', kind: 'Patient', category: 'patient' } },
      {
        data: {
          id: 'diabetes_type::type-2-diabetes',
          label: 'Type 2 Diabetes',
          kind: 'Condition',
          category: 'condition',
        },
      },
      {
        data: {
          id: 'concept-t2dm',
          label: 'Type 2 Diabetes',
          kind: 'MedicalConcept',
          category: 'Disease',
          sourceRefs: ['[17]'],
        },
      },
      {
        data: {
          id: 'prediction-history',
          label: 'Prediction History',
          kind: 'PredictionHistory',
          category: 'prediction_history',
        },
      },
      {
        data: {
          id: 'predict_result_1',
          label: 'Forecast #1 (168.4 mg/dL)',
          kind: 'PredictionResult',
          category: 'prediction',
          predictionSlot: 1,
          predictionId: 'pred-uuid-1',
          createdAt: '2026-12-03T12:00:00Z',
          predictedGlucoseMgDl: 168.4,
          baseValueMgDl: 141.2,
          horizonMin: 360,
          engine: 'gru',
          eventSummary: 'Meal: 45 g carbs at +30 min',
          latestGlucoseMgDl: 122.5,
          baselineEndMgDl: 141.2,
          scenarioEndMgDl: 168.4,
          scenarioEnabled: true,
          iobUnits: 1.35,
          isLegacyAblation: false,
          rankedFeatures: [
            {
              rank: 1,
              featureKey: 'planned_carbohydrates',
              label: 'Planned Carbohydrates',
              shapValue: 34.6,
              absShapValue: 34.6,
              direction: 'positive',
              impactSummary: 'Planned Carbohydrates raises predicted glucose by +34.6 mg/dL.',
            },
            {
              rank: 2,
              featureKey: 'planned_bolus_insulin',
              label: 'Planned Bolus Insulin',
              shapValue: -12.1,
              absShapValue: 12.1,
              direction: 'negative',
              impactSummary: 'Planned Bolus Insulin lowers predicted glucose by -12.1 mg/dL.',
            },
          ],
        },
      },
      {
        data: {
          id: 'predict_result_2',
          label: 'Forecast #2 (135.0 mg/dL)',
          kind: 'PredictionResult',
          category: 'prediction',
          predictionSlot: 2,
          predictionId: 'pred-uuid-2',
          createdAt: '2026-12-02T09:00:00Z',
          predictedGlucoseMgDl: 135.0,
          baseValueMgDl: 140.0,
          horizonMin: 360,
          engine: 'gru',
          eventSummary: 'Baseline only',
          latestGlucoseMgDl: 118.0,
          baselineEndMgDl: 135.0,
          scenarioEndMgDl: 135.0,
          scenarioEnabled: false,
          iobUnits: 0.0,
          isLegacyAblation: true,
          rankedFeatures: [],
        },
      },
      {
        data: {
          id: 'predict_result_1::shap::planned_carbohydrates',
          label: 'Planned Carbohydrates (+34.6 mg/dL)',
          kind: 'ShapFeature',
          category: 'shap_positive',
          rank: 1,
          featureKey: 'planned_carbohydrates',
          featureLabel: 'Planned Carbohydrates',
          shapValue: 34.6,
          absShapValue: 34.6,
          direction: 'positive',
          parentPredictionId: 'predict_result_1',
          impactSummary: 'Planned Carbohydrates raises predicted glucose by +34.6 mg/dL.',
          isLegacyAblation: false,
        },
      },
      {
        data: {
          id: 'predict_result_1::shap::planned_bolus_insulin',
          label: 'Planned Bolus Insulin (-12.1 mg/dL)',
          kind: 'ShapFeature',
          category: 'shap_negative',
          rank: 2,
          featureKey: 'planned_bolus_insulin',
          featureLabel: 'Planned Bolus Insulin',
          shapValue: -12.1,
          absShapValue: 12.1,
          direction: 'negative',
          parentPredictionId: 'predict_result_1',
          impactSummary: 'Planned Bolus Insulin lowers predicted glucose by -12.1 mg/dL.',
          isLegacyAblation: false,
        },
      },
    ],
    edges: [
      {
        data: {
          id: 'e-hub',
          source: 'patient',
          target: 'prediction-history',
          label: 'has prediction history',
          status: 'recorded',
        },
      },
      {
        data: {
          id: 'e-pred-1',
          source: 'prediction-history',
          target: 'predict_result_1',
          label: 'latest forecast',
          status: 'recorded',
        },
      },
      {
        data: {
          id: 'e-pred-2',
          source: 'prediction-history',
          target: 'predict_result_2',
          label: 'prior forecast',
          status: 'recorded',
        },
      },
      {
        data: {
          id: 'e-shap-pos',
          source: 'predict_result_1',
          target: 'predict_result_1::shap::planned_carbohydrates',
          label: '+34.6 mg/dL',
          status: 'shap_positive',
          polarity: 'positive',
          rank: 1,
          shapValue: 34.6,
          absShapValue: 34.6,
        },
      },
      {
        data: {
          id: 'e-shap-neg',
          source: 'predict_result_1',
          target: 'predict_result_1::shap::planned_bolus_insulin',
          label: '-12.1 mg/dL',
          status: 'shap_negative',
          polarity: 'negative',
          rank: 2,
          shapValue: -12.1,
          absShapValue: 12.1,
        },
      },
    ],
  },
  stats: { matched_concept_count: 1 },
};

test('composeUnifiedPatientGraph preserves prediction_history, predict_result_1..4, shap_positive/shap_negative nodes & edges', () => {
  const graph = composeUnifiedPatientGraph(mockPatient, mockKgWithShapPayload, mockPatient.id);

  const hub = graph.nodes.find((n) => n.id === 'prediction-history');
  assert.ok(hub);
  assert.equal(hub.category, 'prediction_history');
  assert.equal(hub.kind, 'PredictionHistory');

  const pred1 = graph.nodes.find((n) => n.id === 'predict_result_1');
  assert.ok(pred1);
  assert.equal(pred1.category, 'prediction');
  assert.equal(pred1.predictedGlucoseMgDl, 168.4);
  assert.equal(pred1.baseValueMgDl, 141.2);
  assert.equal(pred1.horizonMin, 360);
  assert.equal(pred1.predictionSlot, 1);
  assert.equal(pred1.latestGlucoseMgDl, 122.5);
  assert.equal(pred1.baselineEndMgDl, 141.2);
  assert.equal(pred1.scenarioEndMgDl, 168.4);
  assert.equal(pred1.scenarioEnabled, true);
  assert.equal(pred1.iobUnits, 1.35);
  assert.equal(pred1.isLegacyAblation, false);
  assert.equal(pred1.rankedFeatures?.length, 2);
  assert.equal(pred1.rankedFeatures?.[0].featureKey, 'planned_carbohydrates');

  const pred2 = graph.nodes.find((n) => n.id === 'predict_result_2');
  assert.ok(pred2);
  assert.equal(pred2.isLegacyAblation, true);
  assert.equal(pred2.iobUnits, 0.0);
  assert.equal(pred2.scenarioEnabled, false);
  assert.equal(pred2.rankedFeatures?.length, 0);

  const shapPos = graph.nodes.find((n) => n.id === 'predict_result_1::shap::planned_carbohydrates');
  assert.ok(shapPos);
  assert.equal(shapPos.category, 'shap_positive');
  assert.equal(shapPos.rank, 1);
  assert.equal(shapPos.shapValue, 34.6);
  assert.equal(shapPos.direction, 'positive');
  assert.equal(shapPos.parentPredictionId, 'predict_result_1');

  const shapNeg = graph.nodes.find((n) => n.id === 'predict_result_1::shap::planned_bolus_insulin');
  assert.ok(shapNeg);
  assert.equal(shapNeg.category, 'shap_negative');
  assert.equal(shapNeg.rank, 2);
  assert.equal(shapNeg.shapValue, -12.1);
  assert.equal(shapNeg.direction, 'negative');

  const edgePos = graph.edges.find((e) => e.id === 'e-shap-pos');
  assert.ok(edgePos);
  assert.equal(edgePos.status, 'shap_positive');
  assert.equal(edgePos.polarity, 'positive');
  assert.equal(edgePos.rank, 1);

  const edgeNeg = graph.edges.find((e) => e.id === 'e-shap-neg');
  assert.ok(edgeNeg);
  assert.equal(edgeNeg.status, 'shap_negative');
  assert.equal(edgeNeg.polarity, 'negative');
  assert.equal(edgeNeg.rank, 2);

  // Filter chip: "predictions" keeps patient + prediction_history + prediction + shap_positive + shap_negative.
  const predFilteredNodes = filterUnifiedGraphNodes(graph.nodes, 'predictions');
  const predFilteredIds = new Set(predFilteredNodes.map((n) => n.id));
  assert.ok(predFilteredIds.has('patient'));
  assert.ok(predFilteredIds.has('prediction-history'));
  assert.ok(predFilteredIds.has('predict_result_1'));
  assert.ok(predFilteredIds.has('predict_result_1::shap::planned_carbohydrates'));
  assert.ok(predFilteredIds.has('predict_result_1::shap::planned_bolus_insulin'));
  assert.equal(predFilteredIds.has('diabetes_type::type-2-diabetes'), false);
  assert.equal(predFilteredIds.has('concept-t2dm'), false);
  assert.equal(predFilteredIds.has('node_hba1c'), false);

  const predFilteredEdges = filterUnifiedGraphEdges(graph.edges, predFilteredNodes);
  assert.ok(predFilteredEdges.some((e) => e.id === 'e-shap-pos'));
  assert.ok(predFilteredEdges.some((e) => e.id === 'e-shap-neg'));

  const cyElements = buildCytoscapeElements(predFilteredNodes, predFilteredEdges);
  assert.ok(cyElements.some((el) => el.data.id === 'e-shap-pos' && el.data.polarity === 'positive'));
  assert.ok(cyElements.some((el) => el.data.id === 'e-shap-neg' && el.data.polarity === 'negative'));
});

test('PatientKnowledgeGraphPanel renders canvas controls, Predictions & SHAP filter chip, pop-out modal, legacy notice, and re-fetches on refreshTrigger', async () => {
  const originalFetch = globalThis.fetch;
  let fetchCount = 0;
  globalThis.fetch = async () => {
    fetchCount += 1;
    return new Response(JSON.stringify(mockKgWithShapPayload), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };

  try {
    let tree;
    await act(async () => {
      tree = create(
        React.createElement(PatientKnowledgeGraphPanel, {
          patient: mockPatient,
          patientId: mockPatient.id,
          viewerRole: 'patient',
          onToggleExtend: () => {},
          refreshTrigger: '2026-12-03T12:00:00Z',
        }),
        { createNodeMock: () => ({}) },
      );
    });
    assert.equal(fetchCount, 1);

    const hasText = (node, text) =>
      node.children.some((child) => typeof child === 'string' && child.includes(text));
    const collectText = (node) => {
      if (node == null) return '';
      if (typeof node === 'string' || typeof node === 'number') return String(node);
      if (Array.isArray(node)) return node.map(collectText).join('');
      if (Array.isArray(node.children)) return node.children.map(collectText).join(' ').replace(/\s+/g, ' ');
      return '';
    };

    // Pop-out modal must NOT auto-open on initial mount.
    assert.equal(
      tree.root.findAll((n) => n.props?.['data-testid'] === 'prediction-shap-popout').length,
      0,
      'Pop-out dialog must not open on initial mount',
    );

    // Canvas overlay toolbar buttons exist with aria-label and title, using viewport-centered zoom.
    const zoomInBtn = tree.root.find((n) => n.type === 'button' && n.props['aria-label'] === 'Zoom in');
    const zoomOutBtn = tree.root.find((n) => n.type === 'button' && n.props['aria-label'] === 'Zoom out');
    const expandBtn = tree.root.find((n) => n.type === 'button' && n.props['aria-label'] === 'Expand graph view');
    const resetBtn = tree.root.find((n) => n.type === 'button' && n.props['aria-label'] === 'Reset & refresh graph');
    assert.equal(zoomInBtn.props.title, 'Zoom in');
    assert.equal(zoomOutBtn.props.title, 'Zoom out');
    assert.equal(expandBtn.props.title, 'Expand graph view');
    assert.equal(resetBtn.props.title, 'Reset & refresh graph');

    lastZoomArg = null;
    act(() => {
      zoomInBtn.props.onClick();
    });
    assert.deepEqual(lastZoomArg, { level: 1.25, renderedPosition: { x: 200, y: 150 } });
    act(() => {
      zoomOutBtn.props.onClick();
    });
    assert.deepEqual(lastZoomArg, { level: 1, renderedPosition: { x: 200, y: 150 } });

    // Verify Predictions & SHAP chip and Legend entries exist.
    const chips = tree.root.findAllByType('button');
    const predChip = chips.find((b) => hasText(b, 'Predictions & SHAP'));
    assert.ok(predChip, 'Expected Predictions & SHAP filter chip');
    const renderedAll = JSON.stringify(tree.toJSON());
    assert.ok(renderedAll.includes('Explanation + Raises'));
    assert.ok(
      renderedAll.includes('Explanation &minus; Lowers') || renderedAll.includes('Explanation − Lowers'),
    );
    assert.ok(renderedAll.includes('SHAP'));

    // Click Predictions & SHAP filter chip.
    act(() => {
      predChip.props.onClick();
    });
    assert.ok(
      lastCyOptions.elements.every((el) =>
        el.data.source
          ? true
          : ['patient', 'prediction_history', 'prediction', 'shap_positive', 'shap_negative'].includes(
              el.data.category,
            ),
      ),
    );

    // Click predict_result_1 node -> opens pop-out dialog + updates inline inspector with telemetry & SHAP.
    act(() => {
      lastTapHandler({ target: { id: () => 'predict_result_1' } });
    });
    const popoutDialog = tree.root.find((n) => n.props?.['data-testid'] === 'prediction-shap-popout');
    assert.equal(popoutDialog.props.role, 'dialog');
    assert.equal(popoutDialog.props['aria-modal'], 'true');
    const popoutText = collectText(popoutDialog);
    assert.ok(popoutText.includes('168.4 mg/dL'));
    assert.ok(popoutText.includes('141.2 mg/dL'));
    assert.ok(popoutText.includes('+27.2 mg/dL'));
    assert.ok(popoutText.includes('122.5 mg/dL'));
    assert.ok(popoutText.includes('1.35 U'));
    assert.ok(popoutText.includes('1 Raises glucose'));
    assert.ok(popoutText.includes('1 Lowers glucose'));
    assert.ok(popoutText.includes('+34.6 mg/dL'));
    assert.ok(popoutText.includes('-12.1 mg/dL'));

    // Close pop-out dialog via close button, then re-open via inline "Pop out details" button.
    const closeBtn = tree.root.find((n) => n.type === 'button' && n.props['aria-label'] === 'Close prediction details');
    act(() => {
      closeBtn.props.onClick();
    });
    assert.equal(tree.root.findAll((n) => n.props?.['data-testid'] === 'prediction-shap-popout').length, 0);

    const popoutTriggerBtn = tree.root
      .findAllByType('button')
      .find((b) => hasText(b, 'Pop out details'));
    assert.ok(popoutTriggerBtn, 'Inline inspector should show Pop out details button');
    act(() => {
      popoutTriggerBtn.props.onClick();
    });
    assert.equal(tree.root.findAll((n) => n.props?.['data-testid'] === 'prediction-shap-popout').length, 1);

    // Click predict_result_2 (pre-SHAP / empty rankedFeatures) -> shows Legacy ablation badge & pre-SHAP notice.
    act(() => {
      lastTapHandler({ target: { id: () => 'predict_result_2' } });
    });
    const legacyRendered = JSON.stringify(tree.toJSON());
    assert.ok(legacyRendered.includes('Legacy ablation'));
    assert.ok(legacyRendered.includes('Pre-SHAP saved prediction'));
    assert.ok(legacyRendered.includes('Digital Twin'));
    assert.ok(legacyRendered.includes('0.00 U'));

    // Click shap_positive node -> opens pop-out with Raises predicted glucose & parent ranking button.
    act(() => {
      lastTapHandler({ target: { id: () => 'predict_result_1::shap::planned_carbohydrates' } });
    });
    const shapPosPopout = collectText(
      tree.root.find((n) => n.props?.['data-testid'] === 'prediction-shap-popout'),
    );
    assert.ok(shapPosPopout.includes('Raises predicted glucose'));
    assert.ok(shapPosPopout.includes('predict_result_1'));

    const inspectParentBtn = tree.root
      .findAllByType('button')
      .find((b) => hasText(b, 'Inspect full predict_result_1 ranking'));
    assert.ok(inspectParentBtn, 'SHAP pop-out should link back to full parent prediction ranking');
    act(() => {
      inspectParentBtn.props.onClick();
    });
    assert.ok(
      collectText(tree.root.find((n) => n.props?.['data-testid'] === 'prediction-shap-popout')).includes(
        'Ranked SHAP Feature Impact',
      ),
    );

    // Click shap_negative node -> inspector shows Lowers predicted glucose.
    act(() => {
      lastTapHandler({ target: { id: () => 'predict_result_1::shap::planned_bolus_insulin' } });
    });
    assert.ok(JSON.stringify(tree.toJSON()).includes('Lowers predicted glucose'));

    // Updating refreshTrigger re-fetches KG.
    await act(async () => {
      tree.update(
        React.createElement(PatientKnowledgeGraphPanel, {
          patient: mockPatient,
          patientId: mockPatient.id,
          viewerRole: 'patient',
          onToggleExtend: () => {},
          refreshTrigger: '2026-12-03T12:05:00Z',
        }),
      );
    });
    assert.equal(fetchCount, 2, 'Updating refreshTrigger should re-fetch patient KG');
    act(() => tree.unmount());
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('ClinicalOntologyView renders floating ZoomIn/ZoomOut/Fit/Reset controls with viewport-centered zoom', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({
        source: 'neo4j-aura',
        scope: 'Type 2 Diabetes',
        stats: { totalNodes: 2, totalEdges: 1, reviewedEdges: 1, candidateEdges: 0 },
        nodes: [
          {
            id: 'concept-t2dm',
            name: 'Type 2 Diabetes',
            category: 'Disease',
            description: 'T2D',
            sourceRefs: ['[17]'],
            scope: 'Type 2 Diabetes',
            schemaVersion: 'v1',
          },
          {
            id: 'concept-hba1c',
            name: 'HbA1c',
            category: 'Health Indicator',
            description: 'HbA1c',
            sourceRefs: ['[20]'],
            scope: 'Type 2 Diabetes',
            schemaVersion: 'v1',
          },
        ],
        edges: [
          {
            id: 'e-1',
            source: 'concept-hba1c',
            target: 'concept-t2dm',
            sourceName: 'HbA1c',
            targetName: 'Type 2 Diabetes',
            predicate: 'ASSESSES',
            label: 'assesses',
            sourceRefs: ['[20]'],
            evidenceNote: 'Reviewed',
            evidenceStatus: 'reviewed',
            evidenceType: 'literature',
            scope: 'Type 2 Diabetes',
            schemaVersion: 'v1',
          },
        ],
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );

  try {
    fitCalls = [];
    let tree;
    await act(async () => {
      tree = create(React.createElement(ClinicalOntologyView), {
        createNodeMock: () => ({}),
      });
    });

    const zoomInBtn = tree.root.find((n) => n.type === 'button' && n.props['aria-label'] === 'Zoom in');
    const zoomOutBtn = tree.root.find((n) => n.type === 'button' && n.props['aria-label'] === 'Zoom out');
    const fitBtn = tree.root.find((n) => n.type === 'button' && n.props['aria-label'] === 'Fit graph');
    const resetBtn = tree.root.find((n) => n.type === 'button' && n.props['aria-label'] === 'Reset graph');

    lastZoomArg = null;
    act(() => {
      zoomInBtn.props.onClick();
    });
    assert.deepEqual(lastZoomArg, { level: 1.25, renderedPosition: { x: 200, y: 150 } });

    act(() => {
      zoomOutBtn.props.onClick();
    });
    assert.deepEqual(lastZoomArg, { level: 1, renderedPosition: { x: 200, y: 150 } });

    const fitsBefore = fitCalls.length;
    act(() => {
      fitBtn.props.onClick();
    });
    assert.equal(fitCalls.length, fitsBefore + 1);
    assert.equal(fitCalls[fitCalls.length - 1][0].selector, ':visible');
    assert.equal(fitCalls[fitCalls.length - 1][1], 32);

    act(() => {
      resetBtn.props.onClick();
    });
    assert.equal(fitCalls.length, fitsBefore + 2);
    assert.equal(fitCalls[fitCalls.length - 1][1], 32);

    act(() => tree.unmount());
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('PatientKnowledgeGraphPanel source places toolbar inside canvas container rather than header row', () => {
  const source = readFileSync(new URL('../src/components/PatientKnowledgeGraphPanel.tsx', import.meta.url), 'utf8');
  const canvasMarker = '{/* Cytoscape Canvas */}';
  const canvasIdx = source.indexOf(canvasMarker);
  assert.ok(canvasIdx > 0);
  const headerSegment = source.slice(source.indexOf('My Health Knowledge Graph'), canvasIdx);
  assert.equal(headerSegment.includes('ZoomIn'), false, 'Header must not contain ZoomIn control');
  assert.equal(headerSegment.includes('RotateCcw'), false, 'Header must not contain RotateCcw control');
  const canvasSegment = source.slice(canvasIdx, source.indexOf('{/* Selected Node & Citation Inspector */}'));
  assert.ok(
    canvasSegment.includes(
      'absolute top-2 right-2 z-10 flex items-center gap-1 rounded-xl border border-slate-200/90 bg-white/95 p-1 shadow-sm backdrop-blur-sm',
    ),
  );
  assert.ok(canvasSegment.includes('ZoomIn'));
  assert.ok(canvasSegment.includes('ZoomOut'));
  assert.ok(canvasSegment.includes('RotateCcw'));
});
