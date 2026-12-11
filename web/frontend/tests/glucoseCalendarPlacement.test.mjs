import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import ts from 'typescript';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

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

const samplePatient = {
  id: 'patient-1',
  name: 'Patient 1',
  condition: 'Type 2 Diabetes',
  age: 52,
  hba1c: 7.4,
  fastingGlucose: 6.8,
  bmi: 24.5,
  currentRiskPct: 12,
  timeInRangePct: 75,
  hasContinuousCGM: true,
  keyFactors: [],
  recordedFields: {},
  cgmReadings: [
    {
      cgm: 120,
      date: '2026-11-29T08:00:00+08:00',
      timestamp: Date.parse('2026-11-29T08:00:00+08:00'),
      diet: 'Breakfast',
      insulin: '4U',
    },
  ],
};

test('RecordedMonitoring renders GlucoseCalendarBar immediately after LongitudinalMonitoringView and before Meal and insulin context', () => {
  const clinicalDataMod = loadTsModule('../src/lib/clinicalData.ts');
  const calendarCalls = [];

  const { RecordedMonitoring } = loadTsModule('../src/components/ClinicalWorkspace.tsx', {
    './doctor/DoctorDashboard': {
      DoctorDashboard: () => React.createElement('div', { 'data-testid': 'doctor-dashboard' }),
    },
    './LongitudinalMonitoringView': {
      LongitudinalMonitoringView: ({ patient }) =>
        React.createElement('div', { 'data-testid': 'agp-section', 'data-patient': patient.id }, 'AGP'),
    },
    './GlucoseCalendarBar': {
      GlucoseCalendarBar: ({ patient }) => {
        calendarCalls.push(patient.id);
        return React.createElement('div', { 'data-testid': 'glucose-calendar-bar', 'data-patient': patient.id }, 'Calendar');
      },
    },
    '../lib/clinicalData': clinicalDataMod,
  });

  const html = renderToStaticMarkup(
    React.createElement(RecordedMonitoring, { patient: samplePatient, onNavigate() {} }),
  );

  assert.deepEqual(calendarCalls, ['patient-1']);

  const agpIdx = html.indexOf('data-testid="agp-section"');
  const calIdx = html.indexOf('data-testid="glucose-calendar-bar"');
  const mealIdx = html.indexOf('Meal and insulin context');

  assert.ok(agpIdx !== -1, 'Expected LongitudinalMonitoringView to be rendered');
  assert.ok(calIdx !== -1, 'Expected GlucoseCalendarBar to be rendered');
  assert.ok(mealIdx !== -1, 'Expected Meal and insulin context section to be rendered');
  assert.ok(agpIdx < calIdx, 'Expected GlucoseCalendarBar after LongitudinalMonitoringView');
  assert.ok(calIdx < mealIdx, 'Expected GlucoseCalendarBar above Meal and insulin context');
});

test('PatientHomeView does not import or render GlucoseCalendarBar', () => {
  const homeSource = readFileSync(new URL('../src/components/PatientHomeView.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(homeSource, /GlucoseCalendarBar/);

  let calendarRendered = false;
  const { PatientHomeView } = loadTsModule('../src/components/PatientHomeView.tsx', {
    './DashboardView': {
      DashboardView: ({ patient }) =>
        React.createElement('div', { 'data-testid': 'dashboard-view', 'data-patient': patient.id }, 'Dashboard'),
    },
    './ClinicalWorkspace': {
      RecordSource: () => null,
    },
    './GlucoseCalendarBar': {
      GlucoseCalendarBar: () => {
        calendarRendered = true;
        return React.createElement('div', { 'data-testid': 'glucose-calendar-bar' });
      },
    },
  });

  const html = renderToStaticMarkup(
    React.createElement(PatientHomeView, { patient: samplePatient, onNavigate() {} }),
  );

  assert.equal(calendarRendered, false);
  assert.ok(html.includes('data-testid="dashboard-view"'));
  assert.ok(!html.includes('data-testid="glucose-calendar-bar"'));
});
