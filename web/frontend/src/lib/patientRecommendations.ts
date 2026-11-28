import type { Patient, CGMReading } from '../types';
import type { ClinicalRecommendation } from '../data/knowledgeGraphDemoData';
import type { GlucoseForecast } from './forecast';

type GraphNode = { data?: Record<string, unknown> };
type GraphEdge = { data?: Record<string, unknown> };
export interface PatientKnowledgeGraph {
  patient_id?: string;
  elements?: { nodes?: GraphNode[]; edges?: GraphEdge[] };
  stats?: { matched_concept_count?: number };
}

export interface PersonalizedRecommendation extends ClinicalRecommendation {
  status: 'published';
  source: 'personalized-engine';
  timing: string;
  basis: string[];
  action?: 'open_health' | 'open_what_if';
  knowledgeLinks: string[];
}

export interface RecommendationKnowledgeSummary {
  available: boolean;
  matchedConcepts: number;
  reviewedLinks: number;
  source: string;
}

const DAY = 24 * 60 * 60 * 1000;
const RANGE_LOW = 70;
const RANGE_HIGH = 180;

const numericReadings = (patient: Patient): CGMReading[] =>
  (patient.cgmReadings ?? [])
    .filter(row => Number.isFinite(row.timestamp) && Number.isFinite(row.cgm) && row.cgm >= 0)
    .slice()
    .sort((a, b) => a.timestamp - b.timestamp);

function recentReadings(patient: Patient) {
  const all = numericReadings(patient);
  const latestAt = all[all.length - 1]?.timestamp;
  if (latestAt === undefined) return { all, window: [], latestAt: undefined };
  return { all, window: all.filter(row => row.timestamp >= latestAt - 7 * DAY), latestAt };
}

function graphMatches(graph: PatientKnowledgeGraph | null, terms: string[]) {
  if (!graph?.elements) return [];
  const nodes = graph.elements.nodes ?? [];
  const names = new Map(nodes.map(node => {
    const data = node.data ?? {};
    return [String(data.id ?? ''), `${data.label ?? ''} ${data.description ?? ''}`.toLowerCase()];
  }));
  const matching: { id: string; refs: string[] }[] = [];
  for (const edge of graph.elements.edges ?? []) {
    const data = edge.data ?? {};
    const status = String(data.evidenceStatus ?? data.status ?? '').toLowerCase();
    const scope = String(data.scope ?? 'Type 2 Diabetes').toLowerCase();
    if (status !== 'reviewed' || !scope.includes('type 2 diabetes')) continue;
    const text = `${data.label ?? ''} ${data.evidenceNote ?? ''} ${names.get(String(data.source ?? '')) ?? ''} ${names.get(String(data.target ?? '')) ?? ''}`.toLowerCase();
    if (!terms.some(term => text.includes(term))) continue;
    const refs = Array.isArray(data.sourceRefs) ? data.sourceRefs.map(String).filter(Boolean) : [];
    matching.push({ id: String(data.id ?? ''), refs });
  }
  return matching;
}

function ids(patient: Patient, suffix: string) {
  return `${patient.id}:personalized:${suffix}`;
}

function makeItem(
  patient: Patient,
  input: Omit<PersonalizedRecommendation, 'id' | 'patientId' | 'status' | 'publishedAt' | 'source'>,
  suffix: string,
): PersonalizedRecommendation {
  return { ...input, id: ids(patient, suffix), patientId: patient.id, status: 'published', source: 'personalized-engine' };
}

export function recommendationKnowledgeSummary(graph: PatientKnowledgeGraph | null): RecommendationKnowledgeSummary {
  const reviewedLinks = graphMatches(graph, ['glucose', 'nutrition', 'diet', 'meal', 'activity', 'exercise', 'sleep', 'rest']).length;
  return {
    available: !!graph?.elements,
    matchedConcepts: Number(graph?.stats?.matched_concept_count ?? 0),
    reviewedLinks,
    source: 'Patient-scoped Knowledge Graph; reviewed Type 2 Diabetes relationships only',
  };
}

export function buildPatientRecommendations(input: {
  patient: Patient;
  forecast?: GlucoseForecast | null;
  knowledgeGraph?: PatientKnowledgeGraph | null;
  forecastSavedAt?: string | null;
}): PersonalizedRecommendation[] {
  const { patient, forecast } = input;
  const knowledgeGraph = input.knowledgeGraph ?? null;
  const { window, latestAt } = recentReadings(patient);
  const result: PersonalizedRecommendation[] = [];
  const belowRange = window.filter(row => row.cgm < RANGE_LOW);
  const aboveRange = window.filter(row => row.cgm > RANGE_HIGH);
  const denominator = window.length || 1;
  const lowPct = Math.round(belowRange.length / denominator * 100);
  const highPct = Math.round(aboveRange.length / denominator * 100);
  const rangeLabel = latestAt ? `Latest 7-day record window ending ${new Date(latestAt).toLocaleDateString()}` : 'No dated CGM readings are linked';

  if (window.length >= 6 && belowRange.length > 0) {
    result.push(makeItem(patient, {
      title: 'Review low readings before planning activity',
      patientMessage: `The latest available 7-day record window includes ${belowRange.length} reading${belowRange.length === 1 ? '' : 's'} below 70 mg/dL (${lowPct}% of readings). This may be old data. Follow your personal care-team plan and review the pattern with your clinician before changing activity or medication.`,
      rationale: rangeLabel,
      category: 'Safety check',
      priority: 'For review',
      timing: 'Before changing an activity or meal plan',
      basis: [`${belowRange.length} of ${window.length} dated readings below 70 mg/dL`, rangeLabel],
      action: 'open_health',
      knowledgeLinks: graphMatches(knowledgeGraph, ['hypoglyc', 'glucose monitoring', 'glucose']).map(item => item.id),
    }, 'low-readings'));
  } else if (window.length >= 6 && highPct >= 30) {
    const matches = graphMatches(knowledgeGraph, ['glucose', 'monitoring', 'glycemic']);
    result.push(makeItem(patient, {
      title: 'Review the recent glucose pattern',
      patientMessage: `${highPct}% of readings in the latest available 7-day record window were above 180 mg/dL. Review the times and meal notes in My health; bring recurring patterns to your care team rather than changing medication from this summary.`,
      rationale: rangeLabel,
      category: 'Glucose pattern',
      priority: 'Discussion',
      timing: 'Review the pattern when planning your next care-team check-in',
      basis: [`${aboveRange.length} of ${window.length} readings above 180 mg/dL`, rangeLabel],
      action: 'open_health',
      knowledgeLinks: matches.map(item => item.id),
    }, 'high-history'));
  }

  const orderedReadings = numericReadings(patient);
  const latest = orderedReadings[orderedReadings.length - 1];
  const latestAge = latest ? Date.now() - latest.timestamp : Number.POSITIVE_INFINITY;
  if (latest && latestAge >= 0 && latestAge <= 3 * 60 * 60 * 1000) {
    const when = new Date(latest.timestamp).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    if (latest.cgm < RANGE_LOW) {
      result.unshift(makeItem(patient, {
        title: 'Check your current reading against your care plan',
        patientMessage: `The latest linked sensor reading was ${latest.cgm.toFixed(0)} mg/dL at ${when}. If this is your current reading or you feel unwell, use the instructions from your care team; this app does not provide emergency or medication advice.`,
        rationale: 'Recent sensor reading; verify in your approved glucose monitor.',
        category: 'Recent reading',
        priority: 'For review',
        timing: 'Now, after confirming the reading in your monitor',
        basis: [`Latest linked reading: ${latest.cgm.toFixed(0)} mg/dL`, `Recorded at ${when}`],
        action: 'open_health',
        knowledgeLinks: graphMatches(knowledgeGraph, ['hypoglyc', 'glucose monitoring']).map(item => item.id),
      }, 'current-low'));
    }
  }

  const origin = forecast?.forecast_start ? Date.parse(forecast.forecast_start) : NaN;
  const baseline = (forecast?.baseline ?? []).filter(point => Number.isFinite(Date.parse(point.timestamp)) && (!Number.isFinite(origin) || Date.parse(point.timestamp) > origin));
  const scenario = (forecast?.scenario ?? []).filter(point => Number.isFinite(Date.parse(point.timestamp)) && (!Number.isFinite(origin) || Date.parse(point.timestamp) > origin));
  const predictedLow = baseline.find(point => point.value < RANGE_LOW);
  const predictedHigh = baseline.filter(point => point.value > RANGE_HIGH);
  const savedDate = input.forecastSavedAt ? new Date(input.forecastSavedAt).toLocaleString() : null;
  const forecastBasis = `6-hour model forecast from record origin ${Number.isFinite(origin) ? new Date(origin).toLocaleString() : 'not recorded'}${savedDate ? `; generated ${savedDate}` : ''}`;

  if (forecast && predictedLow) {
    result.unshift(makeItem(patient, {
      title: 'Review the forecast before applying this plan',
      patientMessage: `The model's baseline curve reaches ${predictedLow.value.toFixed(0)} mg/dL at ${new Date(predictedLow.timestamp).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}. This is a simulated value, not a measurement. Check the source record and follow your personal care-team plan; do not use this forecast to adjust medication.`,
      rationale: forecastBasis,
      category: 'Forecast check',
      priority: 'For review',
      timing: 'Before using this forecast to plan an activity or meal',
      basis: [`Modelled value below 70 mg/dL`, forecastBasis],
      action: 'open_what_if',
      knowledgeLinks: graphMatches(knowledgeGraph, ['glucose', 'hypoglyc']).map(item => item.id),
    }, 'forecast-low'));
  } else if (forecast && predictedHigh.length >= 3) {
    const first = predictedHigh[0];
    const matching = graphMatches(knowledgeGraph, ['nutrition', 'diet', 'meal', 'carbohydrate', 'glucose']);
    const scenarioBelowRange = scenario.some(point => point.value < RANGE_LOW);
    result.push(makeItem(patient, {
      title: 'Compare meal options before the modelled rise',
      patientMessage: `The baseline simulation has ${predictedHigh.length} forecast points above 180 mg/dL; the first is at ${new Date(first.timestamp).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}. In What-if, compare your planned portion with a suitable swap. Options to explore include non-starchy vegetables with beans or lentils, tofu, eggs, or fish, if they fit your preferences and care plan. The model does not prove that a food will cause or prevent a change.`,
      rationale: forecastBasis,
      category: 'Meal planning',
      priority: 'Discussion',
      timing: `Before the modelled rise (${new Date(first.timestamp).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })} in the record's source clock)`,
      basis: [`${predictedHigh.length} forecast points above 180 mg/dL`, forecastBasis],
      action: 'open_what_if',
      knowledgeLinks: matching.map(item => item.id),
    }, 'forecast-meal'));
    if (scenarioBelowRange) {
      result.unshift(makeItem(patient, {
        title: 'Recheck the hypothetical scenario',
        patientMessage: 'The changed-plan curve includes a value below 70 mg/dL. This is a model output, not a measured low. Do not apply the hypothetical plan as care advice; review its event details and discuss concerning outputs with your clinician.',
        rationale: forecastBasis,
        category: 'What-if safety check',
        priority: 'For review',
        timing: 'Before saving or acting on this hypothetical plan',
        basis: ['Changed-plan forecast below 70 mg/dL', forecastBasis],
        action: 'open_what_if',
        knowledgeLinks: graphMatches(knowledgeGraph, ['glucose', 'hypoglyc']).map(item => item.id),
      }, 'scenario-low'));
    }
  }

  if (!result.some(item => item.category === 'Meal planning')) {
    const matching = graphMatches(knowledgeGraph, ['nutrition', 'diet', 'meal', 'carbohydrate']);
    result.push(makeItem(patient, {
      title: 'Choose a meal you can compare and track',
      patientMessage: 'For your next main meal, consider pairing a non-starchy vegetable with a protein option such as beans or lentils, tofu, eggs, or fish if suitable for you. Choose a carbohydrate food and portion that fits your care plan, then use What-if to compare the planned meal. These are examples, not a prescribed diet.',
      rationale: window.length >= 6 ? rangeLabel : 'Meal preferences, allergies and dietary restrictions are not available in this record.',
      category: 'Meal planning',
      priority: 'Routine',
      timing: 'Before your next main meal',
      basis: window.length >= 6 ? [rangeLabel, 'Food preferences and restrictions are not recorded'] : ['Food preferences and restrictions are not recorded'],
      action: 'open_what_if',
      knowledgeLinks: matching.map(item => item.id),
    }, 'meal-general'));
  }

  const hasLowSignal = belowRange.length > 0 || !!predictedLow;
  result.push(makeItem(patient, {
    title: hasLowSignal ? 'Hold activity changes for care-team guidance' : 'Choose a gentle activity after a meal',
    patientMessage: hasLowSignal
      ? 'The available record or simulation contains a low-glucose signal, so this plan does not suggest a new exercise time. Use your personal care plan and ask your clinician what activity timing is appropriate.'
      : 'If it is safe for you and fits your care plan, consider an easy 10-minute walk after your next main meal. If Activity is available in your What-if panel, you can inspect its hypothetical output; it is not proof of a treatment effect.',
    rationale: hasLowSignal ? 'Activity is not personalized when the available data includes a low-glucose signal.' : 'No exercise log is linked, so this is a general, optional routine suggestion.',
    category: 'Movement',
    priority: hasLowSignal ? 'For review' : 'Routine',
    timing: hasLowSignal ? 'Confirm with your care team before changing activity' : 'About 15–30 minutes after a main meal, if appropriate for you',
    basis: hasLowSignal ? ['Low-glucose signal in available data'] : ['General suggestion; activity history is not recorded'],
    action: hasLowSignal ? 'open_health' : 'open_what_if',
    knowledgeLinks: graphMatches(knowledgeGraph, ['activity', 'exercise', 'movement']).map(item => item.id),
  }, 'movement'));

  result.push(makeItem(patient, {
    title: 'Keep a regular wind-down routine',
    patientMessage: 'Choose a consistent time to pause and wind down before your usual bedtime. Sleep or rest observations are not linked to this record, so the app cannot personalize a rest schedule or infer sleep quality.',
    rationale: 'No sleep or rest data is recorded for this patient.',
    category: 'Rest',
    priority: 'Routine',
    timing: 'At your usual evening wind-down time',
    basis: ['Sleep and rest observations are not available'],
    knowledgeLinks: graphMatches(knowledgeGraph, ['sleep', 'rest', 'circadian']).map(item => item.id),
  }, 'rest'));

  if (!window.length && !forecast) {
    result.unshift(makeItem(patient, {
      title: 'Connect a recent reading or run a What-if forecast',
      patientMessage: 'There is not enough dated glucose or forecast data to personalize meal timing. Open My health to review linked readings, or run a What-if simulation in My digital twin.',
      rationale: 'Personalized glucose suggestions need dated readings or a model forecast.',
      category: 'Data needed',
      priority: 'Routine',
      timing: 'When recent readings are available',
      basis: ['No dated CGM history or saved forecast is linked'],
      action: 'open_health',
      knowledgeLinks: [],
    }, 'data-needed'));
  }
  return result;
}
