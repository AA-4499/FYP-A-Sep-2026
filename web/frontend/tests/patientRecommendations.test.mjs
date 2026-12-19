import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

const source = readFileSync(new URL('../src/lib/patientRecommendations.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, {
  compilerOptions: {
    target: ts.ScriptTarget.ES2020,
    module: ts.ModuleKind.ESNext,
  },
});
const moduleUrl = `data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`;
const { buildPatientRecommendations, recommendationKnowledgeSummary } = await import(moduleUrl);

const fallbackGraph = {
  patient_id: 'record-a',
  elements: {
    nodes: [
      { data: { id: 'patient', label: 'Patient', kind: 'Patient' } },
      { data: { id: 'fallback-condition', label: 'Type 2 Diabetes (unverified)', kind: 'Condition' } },
      { data: { id: 'concept-glucose', label: 'Glucose monitoring', kind: 'MedicalConcept' } },
    ],
    edges: [
      {
        data: {
          id: 'fallback-glucose-link',
          source: 'fallback-condition',
          target: 'concept-glucose',
          label: 'glucose monitoring',
          status: 'unverified_fallback',
          evidenceStatus: 'unverified_fallback',
          scope: 'Type 2 Diabetes',
          sourceRefs: ['[17]'],
        },
      },
      {
        data: {
          id: 'candidate-meal-link',
          source: 'fallback-condition',
          target: 'concept-glucose',
          label: 'meal timing and glucose',
          status: 'candidate_for_review',
          evidenceStatus: 'candidate_for_review',
          scope: 'Type 2 Diabetes',
          sourceRefs: ['[20]'],
        },
      },
    ],
  },
  stats: { matched_concept_count: 0 },
};

test('unverified Patient fallback and candidate graph edges do not become recommendation evidence', () => {
  const summary = recommendationKnowledgeSummary(fallbackGraph);
  assert.equal(summary.available, true);
  assert.equal(summary.matchedConcepts, 0);
  assert.equal(summary.reviewedLinks, 0);

  const recommendations = buildPatientRecommendations({
    patient: { id: 'record-a', cgmReadings: [] },
    knowledgeGraph: fallbackGraph,
  });
  assert.ok(recommendations.length > 0);
  for (const recommendation of recommendations) {
    assert.deepEqual(recommendation.knowledgeLinks, []);
  }
});

test('only reviewed Type 2 Diabetes relationships can contribute recommendation evidence links', () => {
  const reviewedGraph = {
    ...fallbackGraph,
    elements: {
      ...fallbackGraph.elements,
      edges: [
        ...fallbackGraph.elements.edges,
        {
          data: {
            id: 'reviewed-exercise-link',
            source: 'fallback-condition',
            target: 'concept-glucose',
            label: 'exercise activity and glucose',
            status: 'reviewed',
            evidenceStatus: 'reviewed',
            scope: 'Type 2 Diabetes',
            sourceRefs: ['[22]'],
          },
        },
      ],
    },
  };

  const summary = recommendationKnowledgeSummary(reviewedGraph);
  assert.equal(summary.reviewedLinks, 1);
});
