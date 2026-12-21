import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import ts from 'typescript';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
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
let cyFitCalls = 0;
const mockCytoscape = () => ({
  on(event, _selector, handler) {
    if (event === 'tap' && typeof handler === 'function') {
      lastTapHandler = handler;
    }
  },
  nodes: () => ({ removeClass() {}, style() {}, forEach() {} }),
  edges: () => ({ style() {}, forEach() {} }),
  elements: () => ({ filter: () => ({ length: 1 }) }),
  getElementById: () => ({ length: 1, addClass() {} }),
  center() {},
  maxZoom: () => 2.4,
  zoom: () => 1,
  resize() {},
  fit() {
    cyFitCalls += 1;
  },
  destroy() {},
});

let mockSession = { access_token: 'doctor-jwt-token' };
const supabaseMock = {
  getSupabaseClient: () => ({
    auth: {
      getSession: async () => ({ data: { session: mockSession }, error: null }),
      getUser: async () => ({ data: { user: { id: 'doctor-1' } }, error: null }),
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
  PatientKnowledgeGraphPanel,
  filterUnifiedGraphNodes,
} = panelMod;

const { generatePatientGraph, composeUnifiedPatientGraph, PatientRightSidebar } = loadTsModule(
  '../src/components/PatientRightSidebar.tsx',
  {
    './PatientKnowledgeGraphPanel': panelMod,
  },
);

const { DoctorRecommendationManager } = loadTsModule(
  '../src/components/DoctorRecommendationManager.tsx',
  {
    '../lib/recommendationsApi': {
      createDoctorRecommendation: async (x) => x,
      updateDoctorRecommendation: async (id, x) => ({ id, ...x }),
      deleteDoctorRecommendation: async () => {},
    },
  },
);

const changesMod = loadTsModule('../src/components/KnowledgeGraphChangesView.tsx', {
  '../lib/supabase': supabaseMock,
  '../lib/knowledgeGraphApi': kgApiMock,
});

const { ClinicalOntologyView } = loadTsModule('../src/components/ClinicalOntologyView.tsx', {
  cytoscape: mockCytoscape,
  '../lib/supabase': supabaseMock,
  '../lib/knowledgeGraphApi': kgApiMock,
  './KnowledgeGraphChangesView': changesMod,
});

const mockPatient = {
  id: '2000_0_20201230',
  name: 'Elena Morales',
  condition: 'Type 2 Diabetes',
  hba1c: 7.4,
  fastingGlucose: 5.6,
  bmi: 27.5,
  hasContinuousCGM: true,
  timeInRangePct: 68,
  cgmSummary: {
    totalReadings: 96,
    startDate: '2026-01-01',
    endDate: '2026-01-02',
    meanGlucose: 162,
    timeInRangePct: 68,
    timeAboveRangePct: 27,
    timeBelowRangePct: 5,
    cvPct: 38,
    dailyProfiles: [],
  },
  cgmReadings: [{ cgm: 120, date: '2026-01-01T00:00:00Z', timestamp: Date.parse('2026-01-01T00:00:00Z') }],
};

const mockRecommendations = [
  {
    id: 'rec-1',
    patientId: '2000_0_20201230',
    title: 'Review morning glucose patterns',
    patientMessage: 'Your clinician recommends reviewing your dawn glucose rise with your care team.',
    rationale: 'Dawn phenomenon mitigation discussion.',
    category: 'Monitoring',
    priority: 'For review',
    status: 'published',
    publishedAt: new Date().toISOString(),
  },
  {
    id: 'rec-2',
    patientId: '2000_0_20201230',
    title: 'Daily post-meal walk',
    patientMessage: 'A 15-minute walk after lunch or dinner helps lower postprandial glucose peaks.',
    rationale: 'Physical activity enhances insulin sensitivity.',
    category: 'Lifestyle',
    priority: 'Routine',
    status: 'published',
    publishedAt: new Date().toISOString(),
  },
];

test('generatePatientGraph constructs comprehensive nodes and edges from patient data', () => {
  const { nodes, edges } = generatePatientGraph(mockPatient, mockPatient.id);
  assert.ok(nodes.length >= 7, 'Expected recorded profile and measurement nodes');
  assert.ok(edges.length >= 6, 'Expected edges for the recorded facts');

  const core = nodes.find((n) => n.id === 'patient_core');
  assert.ok(core, 'Should have patient core node');
  assert.equal(core.label, 'Elena Morales');
  assert.equal(core.category, 'patient');

  const hba1cNode = nodes.find((n) => n.id === 'node_hba1c');
  assert.ok(hba1cNode, 'Should have HbA1c node');
  assert.match(hba1cNode.label, /7\.4\s*%/, 'Should display patient HbA1c');

  const fastingNode = nodes.find((n) => n.id === 'node_fasting');
  assert.ok(fastingNode, 'Should have Fasting Glucose node');
  assert.ok(fastingNode.label.includes('5.6 mmol/L'), 'Should display fasting glucose');

  const bmiNode = nodes.find((n) => n.id === 'node_bmi');
  assert.ok(bmiNode, 'Should have BMI node');
  assert.ok(bmiNode.label.includes('27.5 kg/m²'), 'Should display BMI');

  const cgmNode = nodes.find((n) => n.id === 'node_cgm');
  assert.ok(cgmNode, 'Should have CGM sensor node');
  assert.ok(cgmNode.label.includes('recorded readings'), 'Should describe recorded history without claiming a live sensor');
});

test('composeUnifiedPatientGraph merges Neo4j Aura MedicalConcept nodes, citations, and live patient biomarkers', () => {
  const neo4jPayload = {
    patient_id: mockPatient.id,
    elements: {
      nodes: [
        { data: { id: 'patient', label: 'Patient', kind: 'Patient', category: 'patient' } },
        { data: { id: 'diabetes_type::type-2-diabetes', label: 'Type 2 Diabetes', kind: 'Condition', category: 'diabetes_type' } },
        { data: { id: 'concept-t2dm', label: 'Type 2 Diabetes', kind: 'MedicalConcept', category: 'Disease', sourceRefs: ['[17]', '[23]'] } },
        { data: { id: 'concept-hba1c', label: 'HbA1c', kind: 'MedicalConcept', category: 'Health Indicator', sourceRefs: ['[9]', '[20]'] } },
      ],
      edges: [
        { data: { id: 'e1', source: 'patient', target: 'diabetes_type::type-2-diabetes', label: 'has diabetes', evidenceStatus: 'recorded' } },
        { data: { id: 'e2', source: 'diabetes_type::type-2-diabetes', target: 'concept-t2dm', label: 'matches clinical concept', evidenceStatus: 'matched' } },
        { data: { id: 'e3', source: 'concept-hba1c', target: 'concept-t2dm', label: 'used for diagnosis of', evidenceStatus: 'reviewed', sourceRefs: ['[23]'] } },
      ],
    },
    stats: { matched_concept_count: 2 },
  };
  const merged = composeUnifiedPatientGraph(mockPatient, neo4jPayload, mockPatient.id);
  assert.ok(merged.nodes.some((n) => n.id === 'concept-t2dm' && n.sourceRefs.includes('[17]')));
  assert.ok(merged.nodes.some((n) => n.id === 'node_hba1c'));
  assert.ok(merged.edges.some((e) => e.source === 'node_hba1c' && e.target === 'concept-hba1c' && e.status === 'matched'));
  assert.ok(merged.edges.some((e) => e.status === 'reviewed' && e.sourceRefs.includes('[23]')));
});

test('Knowledge Graph is hidden for patient in right sidebar, recommendations shown by default', () => {
  const html = renderToStaticMarkup(
    React.createElement(PatientRightSidebar, {
      patient: mockPatient,
      patientId: mockPatient.id,
      recommendations: mockRecommendations,
      canViewKnowledgeGraph: false,
      isOpen: true,
    }),
  );

  assert.ok(html.includes('data-testid="patient-right-sidebar"'), 'Should render sidebar');
  assert.ok(html.includes('My Recommendations'), 'Should show My Recommendations heading');
  assert.ok(html.includes('Review morning glucose patterns'), 'Should show recommendation 1');
  assert.ok(html.includes('Daily post-meal walk'), 'Should show recommendation 2');
  assert.ok(html.includes('Approved by Care Team'), 'Should show approved header');
  assert.doesNotMatch(html, /Knowledge Graph<\/span>/, 'Knowledge Graph tab must be hidden for patients');
  assert.doesNotMatch(html, /Patient Evidence &amp; KG/, 'Patient Evidence & KG panel must be hidden for patients');
  assert.doesNotMatch(html, /Graph Analysis/, 'Graph Analysis must be hidden for patients');
});

test('Unified Patient Evidence & KG in right sidebar can be viewed by doctor', () => {
  const html = renderToStaticMarkup(
    React.createElement(PatientRightSidebar, {
      patient: mockPatient,
      patientId: mockPatient.id,
      recommendations: mockRecommendations,
      canViewKnowledgeGraph: true,
      isOpen: true,
      defaultTab: 'knowledge_graph',
    }),
  );

  assert.ok(html.includes('Knowledge Graph'), 'Doctor should see Knowledge Graph tab');
  assert.ok(html.includes('Patient Evidence &amp; KG'), 'Should show unified Patient Evidence & KG heading');
  assert.ok(html.includes('Interactive patient knowledge graph'), 'Should have Cytoscape canvas aria-label');
  assert.ok(html.includes('Biomarkers'), 'Should show Biomarkers category filter');
  assert.ok(html.includes('Ontology Concepts'), 'Should show Ontology Concepts filter');
  assert.ok(html.includes('Graph Analysis'), 'Should include Graph Analysis inside Patient Evidence & KG panel');
  assert.ok(html.includes('7.4%'), 'Should retain live patient HbA1c metric summary');
  assert.ok(html.includes('68%'), 'Should retain live patient Time in Range metric summary');
});

test('Right sidebar has hide sidebar button matching left sidebar', () => {
  const html = renderToStaticMarkup(
    React.createElement(PatientRightSidebar, {
      patient: mockPatient,
      patientId: mockPatient.id,
      recommendations: mockRecommendations,
      canViewKnowledgeGraph: true,
      isOpen: true,
      onClose: () => {},
    }),
  );

  assert.ok(html.includes('aria-label="Hide sidebar"'), 'Should render hide sidebar button matching left sidebar');
});

test('PatientRightSidebar handles empty recommendations gracefully with empty state', () => {
  const html = renderToStaticMarkup(
    React.createElement(PatientRightSidebar, {
      patient: mockPatient,
      patientId: mockPatient.id,
      recommendations: [],
      canViewKnowledgeGraph: false,
      isOpen: true,
    }),
  );

  assert.ok(html.includes('No recommendations yet'), 'Should render empty state message');
});

test('missing records never invent diagnoses, treatment, or monitoring', () => {
  assert.deepEqual(generatePatientGraph(null), { nodes: [], edges: [] });
  assert.deepEqual(generatePatientGraph(mockPatient, 'another-record'), { nodes: [], edges: [] });
  const missing = {
    ...mockPatient,
    condition: 'Not recorded',
    hba1c: NaN,
    fastingGlucose: NaN,
    bmi: NaN,
    weight: undefined,
    timeInRangePct: NaN,
    cgmSummary: undefined,
    cgmReadings: [],
  };
  const graph = generatePatientGraph(missing);
  assert.equal(graph.nodes.length, 1);
  assert.equal(graph.edges.length, 0);
  assert.doesNotMatch(JSON.stringify(graph), /Type 2|prescri|insulin|Active Monitoring|NaN/);
});

test('only published recommendations for the selected patient are displayed', () => {
  const recommendations = [
    mockRecommendations[0],
    { ...mockRecommendations[1], title: 'Unpublished advice', status: 'draft' },
    { ...mockRecommendations[1], id: 'other', patientId: 'another-record', title: 'Another patient advice' },
  ];
  const html = renderToStaticMarkup(
    React.createElement(PatientRightSidebar, {
      patient: mockPatient,
      patientId: mockPatient.id,
      recommendations,
      isOpen: true,
    }),
  );
  assert.match(html, /Review morning glucose patterns/);
  assert.doesNotMatch(html, /Unpublished advice|Another patient advice/);
});

test('Graph Analysis bridges evidence and citations directly into DoctorRecommendationManager and clears on patient switch', async () => {
  const originalFetch = globalThis.fetch;
  const requests = [];
  globalThis.fetch = async (url, init = {}) => {
    requests.push({ url: String(url), method: init.method || 'GET', body: init.body ? JSON.parse(init.body) : null });
    if (String(url).endsWith('/knowledge-graph')) {
      return new Response(
        JSON.stringify({
          patient_id: mockPatient.id,
          elements: { nodes: [{ data: { id: 'patient', label: 'Patient', kind: 'Patient' } }], edges: [] },
          stats: { matched_concept_count: 2 },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }
    return new Response(
      JSON.stringify({
        provider: 'openai',
        model: 'gpt-test',
        recommendationDraftProvider: 'openai',
        recommendationDraftStatus: 'generated',
        summary: 'Patient records elevated HbA1c and reduced CGM Time in Range with reviewed ontology links.',
        observations: ['Time in Range —ASSESSES→ Glycaemic Control ([20], [22]).'],
        followUpQuestions: ['Check meal timing and post-meal glucose pattern.'],
        contextStats: { matchedConcepts: 3, reviewedRelationships: 2 },
        activeSignals: [{ code: 'suboptimal_tir', label: 'Reduced CGM Time in Range (<70%)' }],
        citedSourceRefs: ['[20]', '[22]'],
        recommendationDraft: {
          title: 'Review post-meal glucose pattern and Time in Range',
          patientMessage: 'Track meal timing and review recurring post-meal peaks with your clinician.',
          rationale: 'Signals: Reduced CGM Time in Range (<70%) · Literature sources: [20], [22]',
          category: 'Monitoring',
          priority: 'For review',
          sourceRefs: ['[20]', '[22]'],
        },
        safetyNote: 'Supports clinician review only.',
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  };

  try {
    function Harness({ activePatient }) {
      const [draft, setDraft] = React.useState(null);
      React.useEffect(() => setDraft(null), [activePatient.id]);
      return React.createElement(PatientRightSidebar, {
        patient: activePatient,
        patientId: activePatient.id,
        recommendations: [],
        canViewKnowledgeGraph: true,
        isOpen: true,
        defaultTab: 'knowledge_graph',
        onDraftRecommendation: setDraft,
        doctorControlsSlot: React.createElement(DoctorRecommendationManager, {
          patientId: activePatient.id,
          items: [],
          onRefresh: () => {},
          draftSeed: draft,
          onDraftConsumed: () => setDraft(null),
        }),
      });
    }

    let tree;
    await act(async () => {
      tree = create(React.createElement(Harness, { activePatient: mockPatient }));
    });

    const hasText = (btn, text) =>
      btn.children.some((child) => typeof child === 'string' && child.includes(text));

    const analyseBtn = tree.root.findAllByType('button').find((b) => hasText(b, 'Analyse graph'));
    assert.ok(analyseBtn, 'Expected Analyse graph button');
    await act(async () => {
      await analyseBtn.props.onClick();
    });

    const analysisReq = requests.find((r) => r.url.endsWith('/knowledge-graph/analysis'));
    assert.ok(analysisReq, 'Expected POST to /knowledge-graph/analysis');
    assert.deepEqual(analysisReq.body, { contract_version: '1.0' }, 'Browser must not send clinical measurements to the analysis endpoint');

    const draftBtn = tree.root
      .findAllByType('button')
      .find((b) => hasText(b, 'Draft from Verified KG Evidence'));
    assert.ok(draftBtn, 'Expected Draft from Verified KG Evidence button');

    await act(async () => {
      draftBtn.props.onClick();
    });

    const renderedText = JSON.stringify(tree.toJSON());
    assert.ok(renderedText.includes('KG Evidence'), 'Should show KG Evidence provenance badge');
    assert.ok(renderedText.includes('AI-generated draft — Doctor review required'), 'AI drafts must be clearly marked for Doctor review');
    assert.ok(renderedText.includes('Verify the clinical meaning and source references'), 'AI draft editor must explain the required review');
    assert.ok(renderedText.includes('[20], [22]'), 'Should pre-fill cited literature sourceRefs');
    const inputs = tree.root.findAllByType('input');
    assert.ok(
      inputs.some((input) => String(input.props.value || '').includes('Review post-meal glucose pattern')),
      'Title input should be pre-filled from evidence',
    );
    assert.ok(
      inputs.some((input) => String(input.props.value || '').includes('[20], [22]')),
      'Rationale input should carry literature sourceRefs',
    );

    // Switching patients must clear the pre-filled draft
    const nextPatient = { ...mockPatient, id: '2001_0_20210101', name: 'Second Patient' };
    await act(async () => {
      tree.update(React.createElement(Harness, { activePatient: nextPatient }));
    });
    assert.ok(
      !JSON.stringify(tree.toJSON()).includes('Review post-meal glucose pattern'),
      'Switching patient must clear another patient draft recommendation',
    );
    act(() => tree.unmount());
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Doctor What-If + KG analysis sends only the selected saved prediction UUID and labels the result as model output', async () => {
  const originalFetch = globalThis.fetch;
  const predictionId = 'b3c3e2c0-9b59-4d7e-a1e3-4f72a2a71d4a';
  const requests = [];
  lastTapHandler = null;
  globalThis.fetch = async (url, init = {}) => {
    const request = {
      url: String(url),
      method: init.method || 'GET',
      body: init.body ? JSON.parse(init.body) : null,
    };
    requests.push(request);
    if (request.url.endsWith('/knowledge-graph')) {
      return new Response(
        JSON.stringify({
          patient_id: mockPatient.id,
          elements: {
            nodes: [
              { data: { id: 'patient', label: 'Patient', kind: 'Patient' } },
              {
                data: {
                  id: 'saved-prediction-1',
                  label: 'Saved What-If prediction',
                  kind: 'PredictionResult',
                  category: 'prediction',
                  predictionId,
                  engine: 'gru',
                  scenarioEnabled: true,
                  predictedGlucoseMgDl: 115,
                  baselineEndMgDl: 130,
                  scenarioEndMgDl: 115,
                  horizonMin: 30,
                  createdAt: '2026-12-20T10:15:00Z',
                },
              },
            ],
            edges: [],
          },
          stats: { matched_concept_count: 1 },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }
    return new Response(
      JSON.stringify({
        provider: 'rules',
        summary: 'Reviewed KG context with a saved model comparison.',
        observations: ['Saved What-If model comparison is an exploratory model output.'],
        followUpQuestions: [],
        contextStats: { matchedConcepts: 1, reviewedRelationships: 0 },
        activeSignals: [],
        citedSourceRefs: [],
        whatIfScenario: {
          predictionId,
          savedAt: '2026-12-20T10:15:00Z',
          engine: 'gru',
          submissionOrigin: 'authenticated_client',
          submissionCaveat: 'Supabase records insertion role only; the API did not independently rerun inference.',
          horizonMinutes: 30,
          sampleCount: 2,
          eventKinds: ['activity'],
          eventCount: 1,
          baseline: { minimumMgDl: 120, maximumMgDl: 140, endMgDl: 130 },
          scenario: { minimumMgDl: 110, maximumMgDl: 135, endMgDl: 115 },
          scenarioMinusBaselineEndMgDl: -15,
          interpretation: 'Saved model comparison only.',
        },
        safetyNote: 'Supports Doctor review only.',
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  };

  try {
    let tree;
    await act(async () => {
      tree = create(
        React.createElement(PatientKnowledgeGraphPanel, {
          patient: mockPatient,
          patientId: mockPatient.id,
          viewerRole: 'doctor',
        }),
        { createNodeMock: () => ({}) },
      );
    });

    assert.equal(typeof lastTapHandler, 'function', 'Expected Cytoscape tap handler after graph load');
    await act(async () => {
      lastTapHandler({ target: { id: () => 'saved-prediction-1', data: () => 'prediction' } });
    });

    const hasText = (button, text) =>
      button.children.some((child) => typeof child === 'string' && child.includes(text));
    const analyseButton = tree.root.findAllByType('button').find((button) => hasText(button, 'Analyse What-If + KG'));
    assert.ok(analyseButton, 'Saved GRU What-If selection should expose the combined analysis action');

    await act(async () => {
      await analyseButton.props.onClick();
    });

    const analysisRequest = requests.find((request) => request.url.endsWith('/knowledge-graph/analysis'));
    assert.ok(analysisRequest, 'Expected Doctor graph analysis request');
    assert.deepEqual(
      analysisRequest.body,
      { contract_version: '1.0', prediction_id: predictionId },
      'Browser must send only the saved prediction UUID, not forecast or SHAP payloads',
    );

    const rendered = JSON.stringify(tree.toJSON());
    assert.ok(rendered.includes('Saved What-If model context'), 'Analysis result should identify the model context');
    assert.ok(rendered.includes('authenticated (user JWT)'), 'The Doctor should see the Supabase-stamped JWT role');
    assert.ok(rendered.includes('did not independently rerun inference'), 'The Doctor should see that insertion origin does not prove inference execution');
    assert.ok(rendered.includes('Model output only—not an observed response'), 'Analysis result must include the non-observed/non-causal caveat');
    assert.ok(rendered.includes('130.0'), 'Baseline endpoint should be rendered');
    assert.ok(rendered.includes('115.0'), 'Scenario endpoint should be rendered');
    act(() => tree.unmount());
  } finally {
    globalThis.fetch = originalFetch;
    lastTapHandler = null;
  }
});

test('Doctor What-If UI distinguishes legacy snapshots whose original submission role is unknown', () => {
  const source = readFileSync(new URL('../src/components/PatientKnowledgeGraphPanel.tsx', import.meta.url), 'utf8');
  assert.ok(source.includes('"legacy snapshot (origin unknown)"'));
  assert.ok(source.includes('analysis.whatIfScenario.submissionOrigin === "authenticated_client"'));
  assert.ok(source.includes('Supabase JWT role at insert'));
});

test('Graph Analysis with no provenance-complete recommendation draft does not expose the draft action', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (String(url).endsWith('/knowledge-graph')) {
      return new Response(
        JSON.stringify({
          patient_id: mockPatient.id,
          elements: { nodes: [{ data: { id: 'patient', label: 'Patient', kind: 'Patient' } }], edges: [] },
          stats: { matched_concept_count: 1 },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }
    return new Response(
      JSON.stringify({
        provider: 'rules',
        model: null,
        summary: 'No provenance-complete reviewed relationship is available.',
        observations: ['Reviewed relationships were excluded because provenance checks were incomplete.'],
        followUpQuestions: [],
        contextStats: {
          matchedConcepts: 1,
          reviewedRelationships: 0,
          incompleteReviewedRelationshipsExcluded: 2,
        },
        activeSignals: [{ code: 'elevated_hba1c', label: 'Elevated HbA1c' }],
        citedSourceRefs: [],
        recommendationDraft: null,
        safetyNote: 'Supports clinician review only.',
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  };

  try {
    const tree = create(React.createElement(PatientRightSidebar, {
      patient: mockPatient,
      patientId: mockPatient.id,
      recommendations: [],
      canViewKnowledgeGraph: true,
      isOpen: true,
      defaultTab: 'knowledge_graph',
      onDraftRecommendation: () => {
        throw new Error('Draft callback must not run without verified evidence');
      },
      doctorControlsSlot: React.createElement(DoctorRecommendationManager, {
        patientId: mockPatient.id,
        items: [],
        onRefresh: () => {},
      }),
    }));

    const hasText = (btn, text) =>
      btn.children.some((child) => typeof child === 'string' && child.includes(text));
    const analyseBtn = tree.root.findAllByType('button').find((b) => hasText(b, 'Analyse graph'));
    assert.ok(analyseBtn, 'Expected Analyse graph button');
    await act(async () => {
      await analyseBtn.props.onClick();
    });

    const draftBtn = tree.root
      .findAllByType('button')
      .find((b) => hasText(b, 'Draft from Verified KG Evidence'));
    assert.equal(draftBtn, undefined, 'No provenance-complete draft must mean no draft action');
    assert.ok(
      JSON.stringify(tree.toJSON()).includes('provenance checks were incomplete'),
      'The analysis limitation should remain visible to the Doctor',
    );
    act(() => tree.unmount());
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('ClinicalOntologyView exposes 3 global ontology tabs without patient selector or unguarded Edit graph tab', () => {
  const html = renderToStaticMarkup(React.createElement(ClinicalOntologyView));
  assert.ok(html.includes('Clinical Ontology'));
  assert.ok(html.includes('Clinical Concepts'));
  assert.ok(html.includes('Literature Sources'));
  assert.ok(html.includes('Change Proposals'));
  assert.ok(html.includes('Proposal-first governance'));
  assert.doesNotMatch(html, /Select patient|Choose an assigned patient/, 'Global ontology must not render patient selector');
  assert.doesNotMatch(html, /Edit graph|Save concept to Neo4j/, 'Unguarded direct Edit graph must be removed');
});

test('Patient read-only Knowledge Graph tab shows graph without Graph Analysis and fetches patient endpoint', async () => {
  const html = renderToStaticMarkup(
    React.createElement(PatientRightSidebar, {
      patient: mockPatient,
      patientId: mockPatient.id,
      recommendations: mockRecommendations,
      canViewKnowledgeGraph: true,
      viewerRole: 'patient',
      isOpen: true,
      defaultTab: 'knowledge_graph',
    }),
  );

  assert.ok(html.includes('Knowledge Graph'), 'Patient should see Knowledge Graph tab');
  assert.ok(html.includes('My Knowledge Graph'), 'Should show patient KG sidebar heading');
  assert.ok(html.includes('My Health Knowledge Graph'), 'Should show patient KG panel heading');
  assert.ok(html.includes('Interactive patient knowledge graph'), 'Should have Cytoscape canvas aria-label');
  assert.ok(html.includes('Biomarkers'), 'Should show Biomarkers category filter');
  assert.ok(html.includes('Ontology Concepts'), 'Should show Ontology Concepts filter');
  assert.doesNotMatch(html, /Graph Analysis/, 'Graph Analysis must stay Doctor-only');
  assert.doesNotMatch(html, /Draft Recommendation from Evidence/, 'Recommendation drafting must stay Doctor-only');

  const originalFetch = globalThis.fetch;
  const requestedUrls = [];
  globalThis.fetch = async (url) => {
    requestedUrls.push(String(url));
    return new Response(
      JSON.stringify({
        patient_id: mockPatient.id,
        elements: { nodes: [{ data: { id: 'patient', label: 'Patient', kind: 'Patient' } }], edges: [] },
        stats: { matched_concept_count: 1 },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  };

  try {
    let tree;
    await act(async () => {
      tree = create(
        React.createElement(PatientRightSidebar, {
          patient: mockPatient,
          patientId: mockPatient.id,
          recommendations: mockRecommendations,
          canViewKnowledgeGraph: true,
          viewerRole: 'patient',
          isOpen: true,
          defaultTab: 'knowledge_graph',
        }),
      );
    });
    assert.ok(tree, 'Expected sidebar tree to mount');
    assert.ok(
      requestedUrls.some((u) => u.endsWith(`/api/patients/${encodeURIComponent(mockPatient.id)}/knowledge-graph`)),
      `Expected fetch to patient-scoped KG endpoint, got: ${requestedUrls.join(', ')}`,
    );
    assert.ok(
      requestedUrls.every((u) => !u.includes('/api/doctor/patients/')),
      `Patient mode must never call doctor KG endpoint, got: ${requestedUrls.join(', ')}`,
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Route and role boundaries enable read-only patient KG in PatientWorkspace, keep Clinical Ontology Doctor-only, and remove patient_knowledge_graph route', () => {
  const typesSource = readFileSync(new URL('../src/types/index.ts', import.meta.url), 'utf8');
  const appSource = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
  const patientWorkspaceSource = readFileSync(new URL('../src/components/PatientWorkspace.tsx', import.meta.url), 'utf8');
  const clinicalWorkspaceSource = readFileSync(new URL('../src/components/ClinicalWorkspace.tsx', import.meta.url), 'utf8');

  assert.doesNotMatch(typesSource, /"patient_knowledge_graph"/, 'patient_knowledge_graph must be removed from types/index.ts');
  assert.doesNotMatch(appSource, /page === "patient_knowledge_graph"/, 'App.tsx must not render duplicate patient_knowledge_graph page');
  assert.match(patientWorkspaceSource, /canViewKnowledgeGraph=\{true\}/, 'PatientWorkspace must enable read-only right-sidebar KG');
  assert.match(patientWorkspaceSource, /viewerRole="patient"/, 'PatientWorkspace must pass viewerRole="patient"');
  assert.doesNotMatch(patientWorkspaceSource, /onDraftRecommendation/, 'PatientWorkspace must not allow drafting recommendations');
  assert.match(clinicalWorkspaceSource, /Evidence &amp; KG/, 'PatientRegistry must include quick Evidence & KG entry point');
});

test('ClinicalOntologyView Propose update shortcut seeds Change Proposals and reviewer approval triggers Neo4j graph refresh', async () => {
  const originalFetch = globalThis.fetch;
  let ontologyLoads = 0;
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    if (u.endsWith('/api/doctor/knowledge-graph')) {
      ontologyLoads += 1;
      return new Response(
        JSON.stringify({
          source: 'neo4j-aura',
          scope: 'Type 2 Diabetes',
          stats: { totalNodes: 1, totalEdges: 0, reviewedEdges: 0, candidateEdges: 0 },
          nodes: [
            {
              id: 'concept-obesity',
              name: 'Obesity',
              category: 'Risk Factor',
              description: 'Associated with insulin resistance.',
              sourceRefs: ['[1]'],
              scope: 'Type 2 Diabetes',
              schemaVersion: 't2dm-medical-kg-v1',
            },
          ],
          edges: [],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }
    if (u.endsWith('/api/doctor/knowledge-graph/proposals') && (!init.method || init.method === 'GET')) {
      return new Response(
        JSON.stringify({
          canReview: true,
          canCurate: false,
          userId: 'reviewer-doc',
          proposals: [
            {
              id: 'prop-99',
              submitted_by: 'author-doc',
              target_type: 'concept',
              operation: 'update',
              target_key: 'Obesity',
              proposed_payload: { description: 'Refined description' },
              change_reason: 'Clarify wording.',
              status: 'submitted',
              created_at: '2026-10-01T00:00:00Z',
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }
    if (u.includes('/proposals/prop-99/review')) {
      return new Response(
        JSON.stringify({
          proposal: { id: 'prop-99', status: 'approved', target_type: 'concept' },
          published: true,
          neo4jSynced: true,
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }
    return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
  };

  try {
    let tree;
    await act(async () => {
      tree = create(React.createElement(ClinicalOntologyView), {
        createNodeMock: () => ({}),
      });
    });
    assert.equal(ontologyLoads, 1);

    const hasText = (btn, text) =>
      btn.children.some((child) => typeof child === 'string' && child.includes(text));

    const proposeBtn = tree.root.findAllByType('button').find((b) => hasText(b, 'Propose update'));
    assert.ok(proposeBtn, 'Selected concept should offer Propose update shortcut');

    await act(async () => {
      proposeBtn.props.onClick();
    });

    const inputs = tree.root.findAllByType('input');
    assert.ok(
      inputs.some((input) => input.props.value === 'Obesity'),
      'Change proposal form should pre-fill target concept name Obesity',
    );

    // Fill reviewer note and approve prop-99
    const reviewTextarea = tree.root
      .findAllByType('textarea')
      .find((ta) => String(ta.props.placeholder || '').includes('evidence check'));
    assert.ok(reviewTextarea, 'Reviewer decision note textarea should render');
    act(() => {
      reviewTextarea.props.onChange({ target: { value: 'Verified citation [1].' } });
    });

    const approveBtn = tree.root.findAllByType('button').find((b) => hasText(b, 'Approve & sync'));
    assert.ok(approveBtn, 'Approve & sync button should render for reviewer');
    await act(async () => {
      await approveBtn.props.onClick();
    });

    assert.equal(ontologyLoads, 2, 'Approving and syncing a proposal should trigger ClinicalOntologyView graph refresh');
    assert.ok(JSON.stringify(tree.toJSON()).includes('synced to Neo4j Aura'));
    act(() => tree.unmount());
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Partial concept update proposal omits blank sourceRefs and skipped Aura sync never claims synchronization', async () => {
  const originalFetch = globalThis.fetch;
  const submittedBodies = [];
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    if (u.endsWith('/api/doctor/knowledge-graph')) {
      return new Response(
        JSON.stringify({
          source: 'neo4j-aura',
          scope: 'Type 2 Diabetes',
          stats: { totalNodes: 1, totalEdges: 0, reviewedEdges: 0, candidateEdges: 0 },
          nodes: [
            {
              id: 'concept-obesity',
              name: 'Obesity',
              category: 'Risk Factor',
              description: 'Associated with insulin resistance.',
              sourceRefs: ['[1]', '[17]'],
              scope: 'Type 2 Diabetes',
              schemaVersion: 't2dm-medical-kg-v1',
            },
          ],
          edges: [],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }
    if (u.endsWith('/api/doctor/knowledge-graph/proposals') && init.method === 'POST') {
      const parsed = JSON.parse(init.body);
      submittedBodies.push(parsed);
      return new Response(
        JSON.stringify({ proposal: { id: 'prop-100', status: 'submitted' }, published: false }),
        { status: 201, headers: { 'content-type': 'application/json' } },
      );
    }
    if (u.endsWith('/api/doctor/knowledge-graph/proposals')) {
      return new Response(
        JSON.stringify({
          canReview: true,
          canCurate: false,
          userId: 'reviewer-doc',
          proposals: [
            {
              id: 'prop-skip',
              submitted_by: 'author-doc',
              target_type: 'concept',
              operation: 'update',
              target_key: 'Obesity',
              proposed_payload: { description: 'Updated wording' },
              change_reason: 'Clarify definition.',
              status: submittedBodies.length === 0 ? 'submitted' : 'approved',
              created_at: '2026-10-01T00:00:00Z',
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }
    if (u.includes('/proposals/prop-skip/review')) {
      return new Response(
        JSON.stringify({
          proposal: { id: 'prop-skip', status: 'approved', target_type: 'concept' },
          published: false,
          neo4jSynced: false,
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }
    return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
  };

  try {
    let tree;
    await act(async () => {
      tree = create(React.createElement(ClinicalOntologyView), {
        createNodeMock: () => ({}),
      });
    });
    const hasText = (btn, text) =>
      btn.children.some((child) => typeof child === 'string' && child.includes(text));

    const proposeBtn = tree.root.findAllByType('button').find((b) => hasText(b, 'Propose update'));
    await act(async () => {
      proposeBtn.props.onClick();
    });

    // Reviewer approves prop-skip while Neo4j Aura sync returns neo4jSynced: false
    const reviewTextarea = tree.root
      .findAllByType('textarea')
      .find((ta) => String(ta.props.placeholder || '').includes('evidence check'));
    act(() => {
      reviewTextarea.props.onChange({ target: { value: 'Approved while Aura offline.' } });
    });
    const approveBtn = tree.root.findAllByType('button').find((b) => hasText(b, 'Approve & sync'));
    await act(async () => {
      await approveBtn.props.onClick();
    });

    // Submit partial concept update with description only and blank sourceRefs
    const textareas = tree.root.findAllByType('textarea');
    const descTextarea = textareas[0];
    const reasonTextarea = textareas.find((ta) => String(ta.props.placeholder || '').includes('why this change is needed'));
    act(() => {
      descTextarea.props.onChange({ target: { value: 'Refined clinical definition.' } });
      reasonTextarea.props.onChange({ target: { value: 'Improve precision.' } });
    });
    const form = tree.root.findByType('form');
    await act(async () => {
      await form.props.onSubmit({ preventDefault() {} });
    });

    assert.equal(submittedBodies.length, 1);
    assert.equal(submittedBodies[0].targetType, 'concept');
    assert.equal(submittedBodies[0].operation, 'update');
    assert.equal(submittedBodies[0].targetKey, 'Obesity');
    assert.deepEqual(
      submittedBodies[0].proposedPayload,
      { description: 'Refined clinical definition.' },
      'Partial concept update must omit unset sourceRefs and scope so existing citations are preserved',
    );
    const fullRendered = JSON.stringify(tree.toJSON());
    assert.doesNotMatch(
      fullRendered,
      /synchronized to Neo4j Aura/,
      'Skipped/unavailable Neo4j sync must never render a synchronized-to-Aura badge',
    );
    assert.match(fullRendered, /Neo4j Aura sync pending or unavailable/);
    act(() => tree.unmount());
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('PatientKnowledgeGraphPanel keeps MedicalConcept nodes in Ontology filter, excludes candidate edges from reviewed evidence, and rounds float metrics', async () => {
  const unroundedPatient = {
    ...mockPatient,
    bmi: 27.53846,
    timeInRangePct: 65.7142857,
    cgmSummary: {
      ...mockPatient.cgmSummary,
      timeInRangePct: 65.7142857,
    },
  };
  const summary = panelMod.buildPatientMetricsSummary(unroundedPatient, unroundedPatient.id);
  const tirItem = summary.find((item) => item.label === 'Time in Range');
  assert.equal(tirItem?.value, '65.7%', 'Time in Range float should round cleanly to 1 decimal place');

  const neo4jPayload = {
    patient_id: mockPatient.id,
    elements: {
      nodes: [
        { data: { id: 'patient', label: 'Patient', kind: 'Patient', category: 'patient' } },
        { data: { id: 'concept-t2dm', label: 'Type 2 Diabetes', kind: 'MedicalConcept', category: 'Disease', sourceRefs: ['[17]'] } },
        { data: { id: 'concept-hba1c', label: 'HbA1c', kind: 'MedicalConcept', category: 'Health Indicator', sourceRefs: ['[20]'] } },
        { data: { id: 'concept-diet', label: 'Dietary Intake', kind: 'MedicalConcept', category: 'Lifestyle', sourceRefs: ['[1]'] } },
      ],
      edges: [
        {
          data: {
            id: 'rev-edge',
            source: 'concept-hba1c',
            target: 'concept-t2dm',
            label: 'used for diagnosis of',
            evidenceStatus: 'reviewed',
            sourceRefs: ['[20]'],
          },
        },
        {
          data: {
            id: 'cand-edge',
            source: 'concept-diet',
            target: 'concept-t2dm',
            label: 'candidate association',
            evidenceStatus: 'candidate_for_review',
            sourceRefs: ['[1]'],
          },
        },
      ],
    },
    stats: { matched_concept_count: 3 },
  };

  const merged = composeUnifiedPatientGraph(mockPatient, neo4jPayload, mockPatient.id);
  for (const cid of ['concept-t2dm', 'concept-hba1c', 'concept-diet']) {
    const node = merged.nodes.find((n) => n.id === cid);
    assert.equal(node?.category, 'concept', `${cid} MedicalConcept should classify under Ontology Concepts`);
  }

  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(JSON.stringify(neo4jPayload), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  try {
    let tree;
    await act(async () => {
      tree = create(
        React.createElement(panelMod.PatientKnowledgeGraphPanel, {
          patient: mockPatient,
          patientId: mockPatient.id,
        }),
        { createNodeMock: () => ({}) },
      );
    });
    const hasText = (btn, text) =>
      btn.children.some((child) => typeof child === 'string' && child.includes(text));
    const ontologyChip = tree.root.findAllByType('button').find((b) => hasText(b, 'Ontology Concepts'));
    act(() => {
      ontologyChip.props.onClick();
    });
    assert.ok(lastTapHandler, 'Cytoscape tap listener should be registered');
    act(() => {
      lastTapHandler({ target: { id: () => 'concept-t2dm' } });
    });
    const jsonAfterTap = JSON.stringify(tree.toJSON());
    assert.match(
      jsonAfterTap,
      /HbA1c.*used for diagnosis of.*Type 2 Diabetes/,
      'Reviewed ontology relationship should display source, predicate, and target labels',
    );
    assert.doesNotMatch(
      jsonAfterTap,
      /candidate association/,
      'Unreviewed candidate_for_review edges (even with sourceRefs) must never appear under Reviewed ontology evidence',
    );
    act(() => tree.unmount());
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Saved SHAP context links existing ontology concepts without becoming clinical evidence', () => {
  const predictionId = 'pred-shap-context-1';
  const shapId = 'pred-shap-context-1::shap::planned_carbohydrates';
  const payload = {
    patient_id: mockPatient.id,
    elements: {
      nodes: [
        { data: { id: 'patient', label: 'Patient', kind: 'Patient', category: 'patient' } },
        {
          data: {
            id: predictionId,
            label: 'Saved GRU prediction',
            kind: 'PredictionResult',
            category: 'prediction',
            engine: 'gru',
            predictionId: 'a0c2e108-7c46-4d1a-89d4-90192edb5a11',
          },
        },
        {
          data: {
            id: shapId,
            label: 'Planned Carbohydrates',
            kind: 'ShapFeature',
            category: 'shap_positive',
            featureKey: 'planned_carbohydrates',
            featureLabel: 'Planned Carbohydrates',
            parentPredictionId: predictionId,
            shapValue: 12,
            direction: 'positive',
          },
        },
        {
          data: {
            id: 'concept-diet',
            label: 'Dietary Intake',
            kind: 'MedicalConcept',
            category: 'Lifestyle',
            sourceRefs: ['[25]'],
          },
        },
        {
          data: {
            id: 'concept-hba1c',
            label: 'HbA1c',
            kind: 'MedicalConcept',
            category: 'Health Indicator',
            sourceRefs: ['[20]'],
          },
        },
      ],
      edges: [
        {
          data: {
            id: 'prediction-to-shap',
            source: predictionId,
            target: shapId,
            label: 'SHAP feature',
            evidenceStatus: 'shap_positive',
            sourceRefs: [],
          },
        },
        {
          data: {
            id: 'shap-to-diet-context',
            source: shapId,
            target: 'concept-diet',
            label: 'model context only',
            evidenceStatus: 'model_attribution',
            status: 'model_attribution',
            modelAttributionOnly: true,
            sourceRefs: [],
            evidenceNote: 'Display-only model context; not clinical evidence.',
          },
        },
      ],
    },
  };

  const graph = composeUnifiedPatientGraph(mockPatient, payload, mockPatient.id);
  const diet = graph.nodes.find((node) => node.id === 'concept-diet');
  const unrelated = graph.nodes.find((node) => node.id === 'concept-hba1c');
  const contextEdge = graph.edges.find((edge) => edge.id === 'shap-to-diet-context');

  assert.equal(diet?.modelContextForPredictions, true);
  assert.equal(unrelated?.modelContextForPredictions, undefined);
  assert.equal(contextEdge?.status, 'model_attribution');
  assert.equal(contextEdge?.modelAttributionOnly, true);
  assert.deepEqual(contextEdge?.sourceRefs, []);

  const predictionsView = filterUnifiedGraphNodes(graph.nodes, 'predictions');
  assert.ok(predictionsView.some((node) => node.id === shapId));
  assert.ok(predictionsView.some((node) => node.id === 'concept-diet'));
  assert.ok(!predictionsView.some((node) => node.id === 'concept-hba1c'));
});

test('Legacy ablation history is never labelled as exact SHAP in the Doctor inspector or pop-out', async () => {
  const originalFetch = globalThis.fetch;
  const predictionId = 'legacy-ablation-prediction';
  const shapId = 'legacy-ablation-prediction::shap::recent_glucose';
  globalThis.fetch = async () => new Response(
    JSON.stringify({
      patient_id: mockPatient.id,
      elements: {
        nodes: [
          { data: { id: 'patient', label: 'Patient', kind: 'Patient', category: 'patient' } },
          {
            data: {
              id: predictionId,
              label: 'Legacy prediction',
              kind: 'PredictionResult',
              category: 'prediction',
              engine: 'gru',
              predictionId: 'c3f7f148-879e-4f8d-b86b-02f9bb0a3a9a',
              isLegacyAblation: true,
              rankedFeatures: [
                {
                  rank: 1,
                  featureKey: 'recent_glucose',
                  label: 'Recent glucose',
                  shapValue: -3.2,
                  absShapValue: 3.2,
                  direction: 'negative',
                  impactSummary: 'Lowers predicted glucose by -3.2 mg/dL (legacy ablation)',
                },
              ],
            },
          },
          {
            data: {
              id: shapId,
              label: 'Recent glucose',
              kind: 'ShapFeature',
              category: 'shap_negative',
              featureKey: 'recent_glucose',
              featureLabel: 'Recent glucose',
              parentPredictionId: predictionId,
              shapValue: -3.2,
              absShapValue: 3.2,
              direction: 'negative',
              isLegacyAblation: true,
            },
          },
        ],
        edges: [
          {
            data: {
              id: 'legacy-prediction-to-feature',
              source: predictionId,
              target: shapId,
              label: 'legacy ablation feature',
              evidenceStatus: 'shap_negative',
              sourceRefs: [],
            },
          },
        ],
      },
      stats: { matched_concept_count: 0 },
    }),
    { status: 200, headers: { 'content-type': 'application/json' } },
  );

  const renderedText = (value) => {
    if (value === null || value === undefined || typeof value === 'boolean') return '';
    if (typeof value === 'string' || typeof value === 'number') return String(value);
    if (Array.isArray(value)) return value.map(renderedText).join(' ');
    if (typeof value === 'object' && value.props) return renderedText(value.props.children);
    return '';
  };

  try {
    let tree;
    await act(async () => {
      tree = create(
        React.createElement(PatientKnowledgeGraphPanel, {
          patient: mockPatient,
          patientId: mockPatient.id,
          viewerRole: 'doctor',
        }),
        { createNodeMock: () => ({}) },
      );
    });
    assert.ok(lastTapHandler, 'Cytoscape tap listener should be registered');

    await act(async () => {
      lastTapHandler({ target: { id: () => predictionId, data: () => 'prediction' } });
    });
    let rendered = JSON.stringify(tree.toJSON());
    assert.ok(rendered.includes('Ranked legacy ablation sensitivity'));
    assert.ok(!rendered.includes('Ranked SHAP Feature Impact'));
    assert.ok(rendered.includes('Explanation + Raises'));
    assert.ok(rendered.includes('Explanation &minus; Lowers') || rendered.includes('Explanation − Lowers'));
    assert.ok(!rendered.includes('SHAP + Raises'));

    await act(async () => {
      lastTapHandler({ target: { id: () => shapId, data: () => 'shap_negative' } });
    });
    rendered = JSON.stringify(tree.toJSON());
    assert.ok(rendered.includes('Ablation delta'));
    assert.ok(!rendered.includes('SHAP impact'));
    assert.ok(rendered.includes('Legacy ablation sensitivity for saved forecast'));
    assert.ok(!rendered.includes('SHAP feature attribution for saved forecast'));

    const popoutButton = tree.root.findAllByType('button').find((button) =>
      renderedText(button.props.children).includes('Pop out details'),
    );
    assert.ok(popoutButton, 'Legacy explanation should be expandable');
    await act(async () => {
      popoutButton.props.onClick();
    });
    const dialog = tree.root.findByProps({ 'data-testid': 'prediction-shap-popout' });
    assert.equal(dialog.props['aria-label'], 'Recent glucose ablation details');
    const popoutText = JSON.stringify(tree.toJSON());
    assert.ok(popoutText.includes('Ablation delta'));
    assert.ok(!popoutText.includes('SHAP impact'));

    act(() => tree.unmount());
  } finally {
    globalThis.fetch = originalFetch;
    lastTapHandler = null;
  }
});

test('Doctor SHAP inspector labels linked ontology concepts as model context only', async () => {
  const originalFetch = globalThis.fetch;
  const predictionId = 'pred-shap-context-2';
  const shapId = 'pred-shap-context-2::shap::recent_glucose';
  globalThis.fetch = async () => new Response(
    JSON.stringify({
      patient_id: mockPatient.id,
      elements: {
        nodes: [
          { data: { id: 'patient', label: 'Patient', kind: 'Patient', category: 'patient' } },
          {
            data: {
              id: predictionId,
              label: 'Saved GRU prediction',
              kind: 'PredictionResult',
              category: 'prediction',
              engine: 'gru',
              predictionId: 'c2c8d10f-6b90-4ac9-bcc4-328568c79a31',
            },
          },
          {
            data: {
              id: shapId,
              label: 'Recent Glucose Trend',
              kind: 'ShapFeature',
              category: 'shap_positive',
              featureKey: 'recent_glucose',
              featureLabel: 'Recent Glucose Trend',
              parentPredictionId: predictionId,
              shapValue: 8.5,
              direction: 'positive',
              impactSummary: 'Raises predicted glucose by +8.5 mg/dL',
            },
          },
          {
            data: {
              id: 'concept-blood-glucose',
              label: 'Blood Glucose',
              kind: 'MedicalConcept',
              category: 'Biomarker',
              sourceRefs: ['[20]'],
            },
          },
        ],
        edges: [
          {
            data: {
              id: 'prediction-to-shap',
              source: predictionId,
              target: shapId,
              label: 'SHAP feature',
              evidenceStatus: 'shap_positive',
              sourceRefs: [],
            },
          },
          {
            data: {
              id: 'shap-to-glucose-context',
              source: shapId,
              target: 'concept-blood-glucose',
              label: 'model context only',
              evidenceStatus: 'model_attribution',
              status: 'model_attribution',
              modelAttributionOnly: true,
              sourceRefs: [],
              evidenceNote: 'Display-only model context; not clinical evidence.',
            },
          },
        ],
      },
      stats: { matched_concept_count: 1 },
    }),
    { status: 200, headers: { 'content-type': 'application/json' } },
  );

  try {
    let tree;
    await act(async () => {
      tree = create(
        React.createElement(PatientKnowledgeGraphPanel, {
          patient: mockPatient,
          patientId: mockPatient.id,
          viewerRole: 'doctor',
        }),
        { createNodeMock: () => ({}) },
      );
    });
    assert.ok(lastTapHandler, 'Cytoscape tap listener should be registered');
    await act(async () => {
      lastTapHandler({ target: { id: () => shapId, data: () => 'shap_positive' } });
    });
    const rendered = JSON.stringify(tree.toJSON());
    assert.ok(rendered.includes('shap-model-context-legend'));
    assert.ok(rendered.includes('Dotted violet link: saved SHAP model context only—not clinical evidence'));
    assert.ok(rendered.includes('shap-model-context'));
    assert.ok(rendered.includes('Model context only—not clinical evidence'));
    assert.ok(rendered.includes('Blood Glucose'));
    assert.ok(rendered.includes('not reviewed clinical relationships, citations, or causal effects'));
    act(() => tree.unmount());
  } finally {
    globalThis.fetch = originalFetch;
    lastTapHandler = null;
  }
});

test('ClinicalOntologyView selecting nodes or connected relationships preserves user zoom without calling cy.fit', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({
        source: 'neo4j-aura',
        scope: 'Type 2 Diabetes',
        stats: { totalNodes: 2, totalEdges: 1, reviewedEdges: 1, candidateEdges: 0 },
        nodes: [
          { id: 'concept-hba1c', name: 'HbA1c', category: 'Health Indicator', description: 'Glycated Hb', sourceRefs: ['[20]'], scope: 'Type 2 Diabetes', schemaVersion: 'v1' },
          { id: 'concept-gc', name: 'Glycaemic Control', category: 'Clinical Concept', description: 'Control', sourceRefs: ['[20]'], scope: 'Type 2 Diabetes', schemaVersion: 'v1' },
        ],
        edges: [
          {
            id: 'e-hba1c-gc',
            source: 'concept-hba1c',
            target: 'concept-gc',
            sourceName: 'HbA1c',
            targetName: 'Glycaemic Control',
            predicate: 'ASSESSES',
            label: 'assesses',
            sourceRefs: ['[20]'],
            evidenceNote: 'Reviewed link.',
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
    let tree;
    await act(async () => {
      tree = create(React.createElement(ClinicalOntologyView), {
        createNodeMock: () => ({}),
      });
    });
    const fitCountBeforeSelection = cyFitCalls;
    act(() => {
      lastTapHandler({ target: { id: () => 'concept-gc' } });
    });
    assert.equal(cyFitCalls, fitCountBeforeSelection, 'Tapping a concept node must not reset zoom via cy.fit');
    act(() => tree.unmount());
  } finally {
    globalThis.fetch = originalFetch;
  }
});
