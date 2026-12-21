import React, { useEffect, useMemo, useRef, useState } from "react";
import cytoscape, { type Core, type ElementDefinition } from "cytoscape";
import {
  Activity,
  BrainCircuit,
  CheckCircle2,
  FileSignature,
  Info,
  Maximize2,
  Minimize2,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import type { Patient } from "../types";
import { getSupabaseClient } from "../lib/supabase";
import { getKnowledgeGraphApiUrl } from "../lib/knowledgeGraphApi";

export interface RecommendationDraftFromEvidence {
  title: string;
  patientMessage: string;
  rationale: string;
  category: string;
  priority: string;
  sourceRefs: string[];
  draftProvider?: "openai" | "rules";
  nonce?: number;
}

export interface KgRankedShapFeature {
  rank: number;
  featureKey: string;
  label: string;
  shapValue: number;
  absShapValue: number;
  direction: "positive" | "negative";
  impactSummary: string;
}

export interface UnifiedGraphNode {
  id: string;
  label: string;
  category:
    | "patient"
    | "condition"
    | "monitoring"
    | "concept"
    | "care"
    | "prediction_history"
    | "prediction"
    | "shap_positive"
    | "shap_negative";
  kind: string;
  description: string;
  sourceRefs: string[];
  details: Array<{ label: string; value: string }>;
  predictionSlot?: number;
  predictionId?: string;
  createdAt?: string;
  predictedGlucoseMgDl?: number;
  baseValueMgDl?: number;
  horizonMin?: number;
  engine?: string;
  eventSummary?: string;
  latestGlucoseMgDl?: number;
  baselineEndMgDl?: number;
  scenarioEndMgDl?: number;
  scenarioEnabled?: boolean;
  iobUnits?: number;
  isLegacyAblation?: boolean;
  rankedFeatures?: KgRankedShapFeature[];
  rank?: number;
  featureKey?: string;
  featureLabel?: string;
  shapValue?: number;
  absShapValue?: number;
  direction?: "positive" | "negative";
  parentPredictionId?: string;
  impactSummary?: string;
  modelContextForPredictions?: boolean;
}

export interface UnifiedGraphEdge {
  id: string;
  source: string;
  target: string;
  label: string;
  status: string;
  sourceRefs: string[];
  evidenceNote: string;
  polarity?: "positive" | "negative";
  rank?: number;
  shapValue?: number;
  absShapValue?: number;
  modelAttributionOnly?: boolean;
}

export interface Neo4jPatientGraphPayload {
  patient_id: string;
  elements: {
    nodes: Array<{ data: Record<string, unknown> }>;
    edges: Array<{ data: Record<string, unknown> }>;
  };
  stats?: {
    total_nodes?: number;
    total_edges?: number;
    condition_count?: number;
    matched_concept_count?: number;
    graph_scope?: string;
  };
  signals?: Record<string, unknown>;
}

export interface PatientCgmWindowSummary {
  status: "adequate_coverage" | "insufficient_coverage" | "no_data" | string;
  windowDays: number;
  observationCount: number;
  activeIntervals: number;
  expectedIntervals: number;
  coveragePct: number | null;
  minimumCoveragePct: number | null;
  windowStart: string | null;
  windowEnd: string | null;
  latestAgeDays: number | null;
  freshness: "recent" | "stale" | "unknown" | string;
  signals: Record<string, number>;
  limitations: string[];
}

export interface WhatIfScenarioContext {
  predictionId: string;
  savedAt?: string | null;
  engine: "gru";
  submissionOrigin: "authenticated_client" | "service_role" | "legacy_unknown";
  submissionCaveat: string;
  horizonMinutes: number;
  sampleCount: number;
  eventKinds: string[];
  eventCount: number;
  baseline: { minimumMgDl: number; maximumMgDl: number; endMgDl: number };
  scenario: { minimumMgDl: number; maximumMgDl: number; endMgDl: number };
  scenarioMinusBaselineEndMgDl: number;
  interpretation: string;
}

export interface PatientAnalysisResponse {
  provider: string;
  model: string | null;
  summary: string;
  observations: string[];
  followUpQuestions: string[];
  contextStats: Record<string, number>;
  safetyNote: string;
  recordedCgmWindow?: PatientCgmWindowSummary | null;
  whatIfScenario?: WhatIfScenarioContext | null;
  activeSignals?: Array<{ code: string; label: string; matchedConcepts?: string[] }>;
  rankedConcepts?: Array<{
    name: string;
    category?: string;
    description?: string;
    sourceRefs?: string[];
    relevanceScore?: number;
  }>;
  citedSourceRefs?: string[];
  recommendationDraft?: RecommendationDraftFromEvidence;
  recommendationDraftStatus?: "generated" | "not_available" | "rejected_unverified_output";
  recommendationDraftProvider?: "openai" | "rules" | null;
}

export interface WhatIfGuardrailAlert {
  rule_id: string;
  severity?: string;
  title: string;
  message: string;
  trigger?: {
    horizon_minutes?: number;
    predicted_glucose_mg_dl?: number;
    threshold_mg_dl?: number;
  };
  source_refs?: string[];
}

export interface WhatIfGuardrailResult {
  contract_version: string;
  status: string;
  prediction_id: string;
  evaluated_at: string;
  model: {
    engine: string;
    model_family: string;
    model_sha256: string;
    delivery: string;
  };
  scenario: {
    scenario_enabled: boolean;
    event_kinds: string[];
    event_count: number;
    minimum_sampled_glucose_mg_dl: number;
    maximum_sampled_glucose_mg_dl: number;
  };
  evidence_summary: {
    total_edges_read: number;
    reviewed_edges: number;
    candidate_edges_excluded: number;
    other_unreviewed_edges_excluded: number;
    relationships_used: number;
  };
  alerts: WhatIfGuardrailAlert[];
  evidence_gaps: Array<{ rule_id: string; reason: string }>;
  notices: Array<{ rule_id: string; type: string; message: string }>;
  limitations: string[];
}

interface PatientKnowledgeGraphPanelProps {
  patient: Patient | null;
  patientId?: string;
  viewerRole?: "doctor" | "patient";
  isExtended?: boolean;
  onToggleExtend?: () => void;
  onDraftRecommendation?: (draft: RecommendationDraftFromEvidence) => void;
  refreshTrigger?: number | string;
}

function textValue(value: unknown, fallback = "Not recorded"): string {
  if (value === null || value === undefined || value === "") return fallback;
  if (Array.isArray(value)) return value.map(String).join(", ") || fallback;
  return String(value);
}

function optionalNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function optionalString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() !== "" ? value : undefined;
}

function isUuid(value: string | undefined): value is string {
  return Boolean(value && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value));
}

function formatIsoTimestamp(value: string | undefined): string {
  if (!value) return "Not recorded";
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) return value;
  return new Date(parsed).toLocaleString();
}

function formatSignedMgDl(value: number): string {
  return `${value >= 0 ? "+" : ""}${value.toFixed(1)} mg/dL`;
}

function LegacyShapNotice({ compact = false }: { compact?: boolean }) {
  return (
    <div
      className={`rounded-xl border border-amber-200 bg-amber-50/90 text-amber-900 ${
        compact ? "p-2.5 text-[11px] leading-4" : "p-3.5 text-xs leading-5"
      }`}
      data-testid="legacy-shap-notice"
    >
      <p className="font-bold text-amber-950">Pre-SHAP saved prediction</p>
      <p className="mt-1">
        This saved result was recorded before Exact Grouped SHAP feature attributions were added, so no
        ranked SHAP values exist for it (its saved glucose telemetry and event context remain shown above).
      </p>
      <p className="mt-1 font-medium text-amber-950">
        Save a new forecast in <span className="font-bold">Digital Twin</span> to generate ranked positive
        and negative SHAP features and child nodes.
      </p>
    </div>
  );
}

function RankedShapFeatureList({
  features,
  showImpactSummary = false,
  showPolarityCounts = false,
  isLegacyAblation = false,
}: {
  features: KgRankedShapFeature[];
  showImpactSummary?: boolean;
  showPolarityCounts?: boolean;
  isLegacyAblation?: boolean;
}) {
  const sorted = [...features].sort((a, b) => a.rank - b.rank);
  const maxAbs = Math.max(...sorted.map((f) => f.absShapValue), 0.01);
  const positiveCount = sorted.filter((f) => f.direction === "positive").length;
  const negativeCount = sorted.filter((f) => f.direction === "negative").length;

  return (
    <div className="space-y-2 border-t border-slate-200/70 pt-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[11px] font-bold text-slate-800">
          {isLegacyAblation ? "Ranked legacy ablation sensitivity" : "Ranked SHAP Feature Impact"}
        </p>
        {showPolarityCounts && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-700">
              {positiveCount} Raises glucose
            </span>
            <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
              {negativeCount} Lowers glucose
            </span>
          </div>
        )}
      </div>
      <ul className="space-y-2">
        {sorted.map((feat) => {
          const positive = feat.direction === "positive";
          const widthPct = Math.min(
            100,
            Math.max(feat.absShapValue > 0.01 ? 5 : 0, (feat.absShapValue / maxAbs) * 100),
          );
          return (
            <li key={feat.featureKey} className="space-y-1">
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="min-w-0 truncate font-medium text-slate-700">
                  <span className="mr-1 text-slate-400">#{feat.rank}</span>
                  {feat.label}
                </span>
                <span
                  className={`shrink-0 rounded-full border px-1.5 py-0.5 text-[10px] font-semibold ${
                    positive
                      ? "border-rose-200 bg-rose-50 text-rose-700"
                      : "border-emerald-200 bg-emerald-50 text-emerald-700"
                  }`}
                >
                  {formatSignedMgDl(feat.shapValue)}
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200/70">
                <div
                  className={`h-full rounded-full ${positive ? "bg-rose-500" : "bg-emerald-500"}`}
                  style={{ width: `${widthPct}%` }}
                />
              </div>
              {showImpactSummary && feat.impactSummary && (
                <p className="text-[11px] leading-4 text-slate-500">{feat.impactSummary}</p>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function PredictionTelemetryItems({ node }: { node: UnifiedGraphNode }) {
  const hasBaselineScenario =
    node.baselineEndMgDl !== undefined && node.scenarioEndMgDl !== undefined;
  return (
    <>
      {node.latestGlucoseMgDl !== undefined && (
        <div>
          <dt className="text-slate-400">Latest CGM</dt>
          <dd className="font-semibold text-slate-700">
            {`${node.latestGlucoseMgDl.toFixed(1)} mg/dL`}
          </dd>
        </div>
      )}
      {node.iobUnits !== undefined && (
        <div>
          <dt className="text-slate-400">Active IOB</dt>
          <dd className="font-semibold text-slate-700">{`${node.iobUnits.toFixed(2)} U`}</dd>
        </div>
      )}
      {hasBaselineScenario && (
        <div className="col-span-2">
          <dt className="text-slate-400">Baseline → Scenario</dt>
          <dd className="font-semibold text-slate-700">
            {`${node.baselineEndMgDl!.toFixed(1)} → ${node.scenarioEndMgDl!.toFixed(1)} mg/dL`}
            {node.scenarioEnabled !== undefined && (
              <span className="ml-1.5 text-[10px] font-normal text-slate-500">
                ({node.scenarioEnabled ? "What-if scenario applied" : "Baseline only"})
              </span>
            )}
          </dd>
        </div>
      )}
    </>
  );
}

function roundMetric(value: number): number {
  return Number(value.toFixed(1));
}

export function classifyConceptCategory(
  name: string,
  rawCategory: string,
  kind: string,
  direction?: string,
): UnifiedGraphNode["category"] {
  const k = kind.toLowerCase();
  const rawCat = rawCategory.toLowerCase();
  if (rawCat === "prediction_history" || k === "predictionhistory") return "prediction_history";
  if (rawCat === "prediction" || k === "predictionresult") return "prediction";
  if (rawCat === "shap_positive" || (k === "shapfeature" && direction === "positive")) return "shap_positive";
  if (rawCat === "shap_negative" || (k === "shapfeature" && direction === "negative")) return "shap_negative";
  if (k === "patient" || k === "patient record") return "patient";
  if (k === "condition") return "condition";
  if (k === "recorded information" || k === "biomarker") return "monitoring";
  if (k === "medicalconcept") return "concept";
  const combined = (rawCategory + " " + name).toLowerCase();
  if (/disease|condition|complication|diabetes|hypoglyc|hyperglyc|crisis/.test(combined)) return "condition";
  if (/monitor|metric|measurement|hba1c|glucose|cgm|cbg|indicator|egfr|bmi/.test(combined)) return "monitoring";
  return "concept";
}

export const PREDICTION_GRAPH_CATEGORIES = new Set<UnifiedGraphNode["category"]>([
  "prediction_history",
  "prediction",
  "shap_positive",
  "shap_negative",
]);

export function filterUnifiedGraphNodes(
  nodes: UnifiedGraphNode[],
  selectedCategory: string,
): UnifiedGraphNode[] {
  if (selectedCategory === "all") return nodes;
  if (selectedCategory === "predictions") {
    return nodes.filter(
      (n) =>
        n.category === "patient" ||
        PREDICTION_GRAPH_CATEGORIES.has(n.category) ||
        n.modelContextForPredictions === true,
    );
  }
  return nodes.filter((n) => n.category === "patient" || n.category === selectedCategory);
}

export function filterUnifiedGraphEdges(
  edges: UnifiedGraphEdge[],
  visibleNodes: UnifiedGraphNode[],
): UnifiedGraphEdge[] {
  const visibleIds = new Set(visibleNodes.map((n) => n.id));
  return edges.filter((e) => visibleIds.has(e.source) && visibleIds.has(e.target));
}

export function buildCytoscapeElements(
  nodes: UnifiedGraphNode[],
  edges: UnifiedGraphEdge[],
): ElementDefinition[] {
  return [
    ...nodes.map((node) => ({
      data: {
        id: node.id,
        label: node.label,
        category: node.category,
        kind: node.kind,
        ...(node.predictionSlot !== undefined ? { predictionSlot: node.predictionSlot } : {}),
        ...(node.predictionId !== undefined ? { predictionId: node.predictionId } : {}),
        ...(node.rank !== undefined ? { rank: node.rank } : {}),
        ...(node.direction !== undefined ? { direction: node.direction } : {}),
        ...(node.shapValue !== undefined ? { shapValue: node.shapValue } : {}),
        ...(node.absShapValue !== undefined ? { absShapValue: node.absShapValue } : {}),
        ...(node.parentPredictionId !== undefined ? { parentPredictionId: node.parentPredictionId } : {}),
        ...(node.isLegacyAblation !== undefined ? { isLegacyAblation: node.isLegacyAblation } : {}),
      },
    })),
    ...edges.map((edge) => ({
      data: {
        id: edge.id,
        source: edge.source,
        target: edge.target,
        label: edge.label,
        status: edge.status,
        ...(edge.polarity !== undefined ? { polarity: edge.polarity } : {}),
        ...(edge.rank !== undefined ? { rank: edge.rank } : {}),
        ...(edge.shapValue !== undefined ? { shapValue: edge.shapValue } : {}),
        ...(edge.absShapValue !== undefined ? { absShapValue: edge.absShapValue } : {}),
        ...(edge.modelAttributionOnly === true ? { modelAttributionOnly: true } : {}),
      },
    })),
  ];
}

export function buildPatientMetricsSummary(
  patient: Patient | null,
  patientId?: string,
): Array<{ label: string; value: string; tone: "neutral" | "warn" | "alert" }> {
  if (!patient || (patientId && patientId !== patient.id)) return [];
  const items: Array<{ label: string; value: string; tone: "neutral" | "warn" | "alert" }> = [];
  if (typeof patient.hba1c === "number" && Number.isFinite(patient.hba1c) && patient.hba1c > 0) {
    items.push({
      label: "HbA1c",
      value: `${roundMetric(patient.hba1c)}%`,
      tone: patient.hba1c >= 8.0 ? "alert" : patient.hba1c >= 7.0 ? "warn" : "neutral",
    });
  }
  const tir =
    typeof patient.cgmSummary?.timeInRangePct === "number" && Number.isFinite(patient.cgmSummary.timeInRangePct)
      ? patient.cgmSummary.timeInRangePct
      : typeof patient.timeInRangePct === "number" && Number.isFinite(patient.timeInRangePct)
      ? patient.timeInRangePct
      : NaN;
  const validReadings = (patient.cgmReadings ?? []).filter(
    (r) => Number.isFinite(r.cgm) && r.cgm > 0 && Number.isFinite(r.timestamp),
  );
  if (validReadings.length > 0 && Number.isFinite(tir) && tir >= 0 && tir <= 100) {
    items.push({
      label: "Time in Range",
      value: `${roundMetric(tir)}%`,
      tone: tir < 50 ? "alert" : tir < 70 ? "warn" : "neutral",
    });
  }
  if (typeof patient.fastingGlucose === "number" && Number.isFinite(patient.fastingGlucose) && patient.fastingGlucose > 0) {
    items.push({
      label: "Fasting glucose",
      value: `${roundMetric(patient.fastingGlucose)} mmol/L`,
      tone: patient.fastingGlucose > 7.0 ? "warn" : "neutral",
    });
  }
  if (typeof patient.bmi === "number" && Number.isFinite(patient.bmi) && patient.bmi > 0) {
    items.push({
      label: "BMI",
      value: `${roundMetric(patient.bmi)} kg/m²`,
      tone: patient.bmi >= 28 ? "warn" : "neutral",
    });
  }
  return items;
}


/**
 * Composes recorded patient facts + biomarkers with Neo4j Aura :MedicalConcept nodes and reviewed links.
 * Never fabricates missing clinical values, diagnoses, or unrecorded sensors.
 */
export function composeUnifiedPatientGraph(
  patient: Patient | null,
  neo4jGraph?: Neo4jPatientGraphPayload | null,
  patientId?: string,
): { nodes: UnifiedGraphNode[]; edges: UnifiedGraphEdge[] } {
  if (!patient || (patientId && patientId !== patient.id)) {
    return { nodes: [], edges: [] };
  }
  if (neo4jGraph && neo4jGraph.patient_id && neo4jGraph.patient_id !== patient.id) {
    neo4jGraph = null;
  }

  const nodesById = new Map<string, UnifiedGraphNode>();
  const edgesById = new Map<string, UnifiedGraphEdge>();

  const coreId = neo4jGraph ? "patient" : "patient_core";
  nodesById.set(coreId, {
    id: coreId,
    label: patient.name?.trim() || "Patient record",
    category: "patient",
    kind: "Patient record",
    description: "Authorised patient anchor combining recorded profile metrics with Neo4j clinical ontology.",
    sourceRefs: [],
    details: [{ label: "Patient ID", value: patient.id }],
  });

  if (neo4jGraph?.elements) {
    for (const element of neo4jGraph.elements.nodes || []) {
      const data = element.data || {};
      const rawId = textValue(data.id, "");
      if (!rawId || rawId === "patient") continue;
      const label = textValue(data.label, "Unnamed node");
      const kind = textValue(data.kind, "MedicalConcept");
      const rawCategory = textValue(data.category, kind);
      const direction =
        data.direction === "positive" || data.direction === "negative"
          ? data.direction
          : undefined;
      const category = classifyConceptCategory(label, rawCategory, kind, direction);
      const refs = Array.isArray(data.sourceRefs) ? data.sourceRefs.map(String).filter(Boolean) : [];
      const rankedFeatures: KgRankedShapFeature[] | undefined = Array.isArray(data.rankedFeatures)
        ? data.rankedFeatures
            .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
            .map((item, idx) => {
              const shapValue = optionalNumber(item.shapValue) ?? 0;
              const absShapValue = optionalNumber(item.absShapValue) ?? Math.abs(shapValue);
              const itemDirection: "positive" | "negative" =
                item.direction === "positive" || item.direction === "negative"
                  ? item.direction
                  : shapValue >= 0
                  ? "positive"
                  : "negative";
              return {
                rank: optionalNumber(item.rank) ?? idx + 1,
                featureKey: textValue(item.featureKey, `feature_${idx + 1}`),
                label: textValue(item.label, textValue(item.featureKey, `Feature ${idx + 1}`)),
                shapValue,
                absShapValue,
                direction: itemDirection,
                impactSummary: textValue(item.impactSummary, ""),
              };
            })
        : undefined;

      const predictionSlot = optionalNumber(data.predictionSlot);
      const predictionId = optionalString(data.predictionId);
      const createdAt = optionalString(data.createdAt);
      const predictedGlucoseMgDl = optionalNumber(data.predictedGlucoseMgDl);
      const baseValueMgDl = optionalNumber(data.baseValueMgDl);
      const horizonMin = optionalNumber(data.horizonMin);
      const engine = optionalString(data.engine);
      const eventSummary = optionalString(data.eventSummary);
      const latestGlucoseMgDl = optionalNumber(data.latestGlucoseMgDl);
      const baselineEndMgDl = optionalNumber(data.baselineEndMgDl);
      const scenarioEndMgDl = optionalNumber(data.scenarioEndMgDl);
      const scenarioEnabled = typeof data.scenarioEnabled === "boolean" ? data.scenarioEnabled : undefined;
      const iobUnits = optionalNumber(data.iobUnits);
      const isLegacyAblation = typeof data.isLegacyAblation === "boolean" ? data.isLegacyAblation : undefined;
      const rank = optionalNumber(data.rank);
      const featureKey = optionalString(data.featureKey);
      const featureLabel = optionalString(data.featureLabel);
      const shapValue = optionalNumber(data.shapValue);
      const absShapValue = optionalNumber(data.absShapValue);
      const parentPredictionId = optionalString(data.parentPredictionId);
      const impactSummary = optionalString(data.impactSummary);

      const defaultDescription =
        kind === "Condition"
          ? "Recorded in the selected patient's Supabase summary."
          : category === "prediction_history"
          ? "Recent saved Digital Twin predictions for this patient."
          : category === "prediction"
          ? "Saved Digital Twin glucose forecast with feature attributions."
          : category === "shap_positive" || category === "shap_negative"
          ? impactSummary || (isLegacyAblation
              ? "Legacy ablation sensitivity for saved forecast."
              : "SHAP feature attribution for saved forecast.")
          : "Reusable MedicalConcept from Neo4j Aura.";

      const details: Array<{ label: string; value: string }> = [
        { label: "Type", value: kind },
        { label: "Category", value: rawCategory },
        ...(refs.length ? [{ label: "Citations", value: refs.join(", ") }] : []),
      ];

      nodesById.set(rawId, {
        id: rawId,
        label,
        category,
        kind,
        description: textValue(data.description, defaultDescription),
        sourceRefs: refs,
        details,
        ...(predictionSlot !== undefined ? { predictionSlot } : {}),
        ...(predictionId !== undefined ? { predictionId } : {}),
        ...(createdAt !== undefined ? { createdAt } : {}),
        ...(predictedGlucoseMgDl !== undefined ? { predictedGlucoseMgDl } : {}),
        ...(baseValueMgDl !== undefined ? { baseValueMgDl } : {}),
        ...(horizonMin !== undefined ? { horizonMin } : {}),
        ...(engine !== undefined ? { engine } : {}),
        ...(eventSummary !== undefined ? { eventSummary } : {}),
        ...(latestGlucoseMgDl !== undefined ? { latestGlucoseMgDl } : {}),
        ...(baselineEndMgDl !== undefined ? { baselineEndMgDl } : {}),
        ...(scenarioEndMgDl !== undefined ? { scenarioEndMgDl } : {}),
        ...(scenarioEnabled !== undefined ? { scenarioEnabled } : {}),
        ...(iobUnits !== undefined ? { iobUnits } : {}),
        ...(isLegacyAblation !== undefined ? { isLegacyAblation } : {}),
        ...(rankedFeatures !== undefined ? { rankedFeatures } : {}),
        ...(rank !== undefined ? { rank } : {}),
        ...(featureKey !== undefined ? { featureKey } : {}),
        ...(featureLabel !== undefined ? { featureLabel } : {}),
        ...(shapValue !== undefined ? { shapValue } : {}),
        ...(absShapValue !== undefined ? { absShapValue } : {}),
        ...(direction !== undefined ? { direction } : {}),
        ...(parentPredictionId !== undefined ? { parentPredictionId } : {}),
        ...(impactSummary !== undefined ? { impactSummary } : {}),
      });
    }

    for (const [idx, element] of (neo4jGraph.elements.edges || []).entries()) {
      const data = element.data || {};
      const source = textValue(data.source, "");
      const target = textValue(data.target, "");
      if (!source || !target) continue;
      const resolvedSource = source === "patient" ? coreId : source;
      const resolvedTarget = target === "patient" ? coreId : target;
      if (!nodesById.has(resolvedSource) || !nodesById.has(resolvedTarget)) continue;
      const edgeId = textValue(data.id, `neo4j-edge-${idx}`);
      const refs = Array.isArray(data.sourceRefs) ? data.sourceRefs.map(String).filter(Boolean) : [];
      const status = textValue(data.evidenceStatus, textValue(data.status, "recorded"));
      const polarity: "positive" | "negative" | undefined =
        data.polarity === "positive" || data.polarity === "negative"
          ? data.polarity
          : status === "shap_positive"
          ? "positive"
          : status === "shap_negative"
          ? "negative"
          : undefined;
      const rank = optionalNumber(data.rank);
      const shapValue = optionalNumber(data.shapValue);
      const absShapValue = optionalNumber(data.absShapValue);
      edgesById.set(edgeId, {
        id: edgeId,
        source: resolvedSource,
        target: resolvedTarget,
        label: textValue(data.label, "related to"),
        status,
        sourceRefs: refs,
        evidenceNote: textValue(data.evidenceNote, ""),
        ...(polarity !== undefined ? { polarity } : {}),
        ...(rank !== undefined ? { rank } : {}),
        ...(shapValue !== undefined ? { shapValue } : {}),
        ...(absShapValue !== undefined ? { absShapValue } : {}),
        ...(data.modelAttributionOnly === true ? { modelAttributionOnly: true } : {}),
      });
    }

    for (const edge of edgesById.values()) {
      if (edge.status !== "model_attribution" || edge.modelAttributionOnly !== true) continue;
      const contextTarget = nodesById.get(edge.target);
      if (!contextTarget || contextTarget.kind !== "MedicalConcept") continue;
      nodesById.set(edge.target, { ...contextTarget, modelContextForPredictions: true });
    }
  } else {
    const condition = patient.condition?.trim();
    if (condition && !/^(not recorded|unknown|unspecified)$/i.test(condition)) {
      nodesById.set("node_diabetes", {
        id: "node_diabetes",
        label: `Condition: ${condition}`,
        category: "condition",
        kind: "Recorded information",
        description: "From this patient's recorded profile.",
        sourceRefs: [],
        details: [{ label: "Condition", value: condition }],
      });
      edgesById.set("edge_node_diabetes", {
        id: "edge_node_diabetes",
        source: coreId,
        target: "node_diabetes",
        label: "has recorded information",
        status: "recorded",
        sourceRefs: [],
        evidenceNote: "",
      });
    }
  }

  const addMeasurement = (
    id: string,
    label: string,
    value: string,
    conceptMatchNames: string[],
  ) => {
    nodesById.set(id, {
      id,
      label: `${label}: ${value}`,
      category: "monitoring",
      kind: "Recorded information",
      description: "From this patient's recorded profile or CGM summary.",
      sourceRefs: [],
      details: [{ label, value }],
    });
    edgesById.set(`edge_${id}`, {
      id: `edge_${id}`,
      source: coreId,
      target: id,
      label: "has recorded information",
      status: "recorded",
      sourceRefs: [],
      evidenceNote: "",
    });
    for (const node of nodesById.values()) {
      if (
        node.kind === "MedicalConcept" &&
        conceptMatchNames.some((targetName) => node.label.toLowerCase() === targetName.toLowerCase())
      ) {
        edgesById.set(`match_${id}_${node.id}`, {
          id: `match_${id}_${node.id}`,
          source: id,
          target: node.id,
          label: "maps to concept",
          status: "matched",
          sourceRefs: node.sourceRefs,
          evidenceNote: "",
        });
      }
    }
  };

  if (typeof patient.hba1c === "number" && Number.isFinite(patient.hba1c) && patient.hba1c > 0) {
    addMeasurement("node_hba1c", "HbA1c", `${roundMetric(patient.hba1c)} %`, ["HbA1c"]);
  }
  if (
    typeof patient.fastingGlucose === "number" &&
    Number.isFinite(patient.fastingGlucose) &&
    patient.fastingGlucose > 0
  ) {
    addMeasurement("node_fasting", "Fasting", `${roundMetric(patient.fastingGlucose)} mmol/L`, ["Fasting Plasma Glucose"]);
  }
  if (typeof patient.bmi === "number" && Number.isFinite(patient.bmi) && patient.bmi > 0) {
    addMeasurement("node_bmi", "BMI", `${roundMetric(patient.bmi)} kg/m²`, ["BMI"]);
  }
  const readings = (patient.cgmReadings ?? []).filter(
    (row) => Number.isFinite(row.cgm) && row.cgm > 0 && Number.isFinite(row.timestamp),
  );
  if (readings.length > 0) {
    addMeasurement("node_cgm", "CGM history", `${readings.length} recorded readings`, ["CGM"]);
    const tir = patient.cgmSummary?.timeInRangePct ?? patient.timeInRangePct;
    if (typeof tir === "number" && Number.isFinite(tir) && tir >= 0 && tir <= 100) {
      addMeasurement("node_glycemic", "Time in range", `${roundMetric(tir)}%`, ["Time in Range"]);
    }
  }

  return {
    nodes: Array.from(nodesById.values()),
    edges: Array.from(edgesById.values()),
  };
}

export function buildDraftFromAnalysis(
  patient: Patient | null,
  analysis: PatientAnalysisResponse,
): RecommendationDraftFromEvidence {
  const serverDraft = analysis.recommendationDraft;
  const refs = serverDraft?.sourceRefs?.length
    ? serverDraft.sourceRefs
    : analysis.citedSourceRefs ?? [];
  if (serverDraft && serverDraft.title && serverDraft.patientMessage) {
    return {
      title: serverDraft.title,
      patientMessage: serverDraft.patientMessage,
      rationale: serverDraft.rationale || analysis.summary,
      category: serverDraft.category || "Monitoring",
      priority: serverDraft.priority || "For review",
      sourceRefs: refs,
      draftProvider: analysis.recommendationDraftProvider ?? (analysis.provider === "openai" ? "openai" : "rules"),
      nonce: Date.now(),
    };
  }
  const citeSuffix = refs.length ? ` (Literature sources: ${refs.join(", ")})` : "";
  return {
    title: "Review glycemic profile and clinical evidence",
    patientMessage:
      "Your care team reviewed your latest glucose profile and clinical guidance. Please follow your agreed monitoring routine and discuss any pattern changes at your next check-in.",
    rationale: `${analysis.summary}${citeSuffix}`,
    category: "Monitoring",
    priority: patient?.riskCategory === "High" ? "Urgent" : "For review",
    sourceRefs: refs,
    nonce: Date.now(),
  };
}

async function fetchDoctorKgEndpoint<T>(
  path: string,
  method: "GET" | "POST" = "GET",
  body?: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<T> {
  const client = getSupabaseClient();
  if (!client) throw new Error("Supabase authentication is not configured.");
  const { data, error } = await client.auth.getSession();
  if (error) throw new Error(error.message);
  if (!data.session) throw new Error("Sign in to load Neo4j clinical evidence.");
  const response = await fetch(`${getKnowledgeGraphApiUrl()}${path}`, {
    method,
    signal,
    headers: {
      Authorization: `Bearer ${data.session.access_token}`,
      Accept: "application/json",
      ...(method === "POST" ? { "Content-Type": "application/json" } : {}),
    },
    ...(method === "POST" ? { body: JSON.stringify(body ?? {}) } : {}),
  });
  const contentType = response.headers.get("content-type") || "";
  const payload = contentType.includes("application/json") ? await response.json() : {};
  if (!response.ok) {
    throw new Error(typeof payload.error === "string" ? payload.error : `Request failed (${response.status}).`);
  }
  return payload as T;
}

export function PatientKnowledgeGraphPanel({
  patient,
  patientId,
  viewerRole = "doctor",
  isExtended = false,
  onToggleExtend,
  onDraftRecommendation,
  refreshTrigger,
}: PatientKnowledgeGraphPanelProps) {
  const effectivePatientId = patientId || patient?.id || "";
  const [neo4jGraph, setNeo4jGraph] = useState<Neo4jPatientGraphPayload | null>(null);
  const [graphLoading, setGraphLoading] = useState(false);
  const [graphError, setGraphError] = useState("");
  const [analysis, setAnalysis] = useState<PatientAnalysisResponse | null>(null);
  const [analysisLoading, setAnalysisLoading] = useState(false);
  const [analysisError, setAnalysisError] = useState("");
  const [guardrailResult, setGuardrailResult] = useState<WhatIfGuardrailResult | null>(null);
  const [guardrailLoading, setGuardrailLoading] = useState(false);
  const [guardrailError, setGuardrailError] = useState<{ predictionId: string; message: string } | null>(null);
  const [selectedCategory, setSelectedCategory] = useState<string>("all");
  const [selectedNodeId, setSelectedNodeId] = useState<string>("");
  const [popoutNodeId, setPopoutNodeId] = useState<string>("");
  const [refreshSeq, setRefreshSeq] = useState(0);

  const cyContainerRef = useRef<HTMLDivElement | null>(null);
  const cyRef = useRef<Core | null>(null);
  const prevPatientContextRef = useRef<string>("");
  const guardrailRequestRef = useRef(0);

  useEffect(() => {
    const contextKey = `${effectivePatientId}::${patient?.id ?? ""}::${viewerRole}`;
    const contextChanged = prevPatientContextRef.current !== contextKey;
    prevPatientContextRef.current = contextKey;

    if (contextChanged) {
      setNeo4jGraph(null);
      setAnalysis(null);
      setAnalysisError("");
      setSelectedNodeId("");
      setPopoutNodeId("");
    }
    setGraphError("");
    if (!effectivePatientId || !patient || patient.id !== effectivePatientId) return undefined;

    const controller = new AbortController();
    let active = true;
    const kgPath =
      viewerRole === "patient"
        ? `/api/patients/${encodeURIComponent(effectivePatientId)}/knowledge-graph`
        : `/api/doctor/patients/${encodeURIComponent(effectivePatientId)}/knowledge-graph`;
    setGraphLoading(true);
    void fetchDoctorKgEndpoint<Neo4jPatientGraphPayload>(
      kgPath,
      "GET",
      undefined,
      controller.signal,
    )
      .then((result) => {
        if (!active) return;
        if (result && Array.isArray(result.elements?.nodes) && Array.isArray(result.elements?.edges)) {
          setNeo4jGraph(result);
        }
      })
      .catch((err: unknown) => {
        if (!active || controller.signal.aborted) return;
        setGraphError(err instanceof Error ? err.message : "Neo4j clinical concepts unavailable.");
      })
      .finally(() => {
        if (active && !controller.signal.aborted) setGraphLoading(false);
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [effectivePatientId, patient?.id, refreshSeq, refreshTrigger, viewerRole]);

  const metricsSummary = useMemo(
    () => buildPatientMetricsSummary(patient, effectivePatientId),
    [patient, effectivePatientId],
  );

  const unifiedGraph = useMemo(
    () => composeUnifiedPatientGraph(patient, neo4jGraph, effectivePatientId),
    [patient, neo4jGraph, effectivePatientId],
  );

  const filteredNodes = useMemo(
    () => filterUnifiedGraphNodes(unifiedGraph.nodes, selectedCategory),
    [unifiedGraph.nodes, selectedCategory],
  );

  const visibleEdges = useMemo(
    () => filterUnifiedGraphEdges(unifiedGraph.edges, filteredNodes),
    [unifiedGraph.edges, filteredNodes],
  );

  const selectedNode = useMemo(
    () =>
      filteredNodes.find((n) => n.id === selectedNodeId) ||
      filteredNodes[0] ||
      unifiedGraph.nodes.find((n) => n.id === selectedNodeId) ||
      unifiedGraph.nodes[0],
    [unifiedGraph.nodes, filteredNodes, selectedNodeId],
  );

  const canEvaluateSelectedPrediction =
    viewerRole !== "patient" &&
    selectedNode?.category === "prediction" &&
    selectedNode.engine === "gru" &&
    selectedNode.scenarioEnabled === true &&
    isUuid(selectedNode.predictionId);

  const activeGuardrailResult =
    selectedNode && guardrailResult?.prediction_id === selectedNode.predictionId ? guardrailResult : null;
  const activeGuardrailError =
    selectedNode && guardrailError?.predictionId === selectedNode.predictionId ? guardrailError : null;

  // Guardrail output is tied to one selected saved snapshot. Discard stale
  // results if the doctor switches patients, roles, or prediction nodes.
  useEffect(() => {
    guardrailRequestRef.current += 1;
    setGuardrailResult(null);
    setGuardrailError(null);
    setGuardrailLoading(false);
  }, [effectivePatientId, selectedNode?.id, viewerRole]);

  const nodeLabelById = useMemo(
    () => new Map(unifiedGraph.nodes.map((n) => [n.id, n.label])),
    [unifiedGraph.nodes],
  );

  const connectedReviewedEdges = useMemo(() => {
    if (!selectedNode) return [];
    return unifiedGraph.edges.filter(
      (e) =>
        (e.source === selectedNode.id || e.target === selectedNode.id) &&
        e.status === "reviewed",
    );
  }, [unifiedGraph.edges, selectedNode]);

  const connectedModelContextEdges = useMemo(() => {
    if (
      !selectedNode ||
      (selectedNode.category !== "shap_positive" && selectedNode.category !== "shap_negative")
    ) return [];
    return unifiedGraph.edges.filter(
      (edge) =>
        edge.source === selectedNode.id &&
        edge.status === "model_attribution" &&
        edge.modelAttributionOnly === true,
    );
  }, [unifiedGraph.edges, selectedNode]);

  const popoutNode = useMemo(() => {
    if (!popoutNodeId) return undefined;
    const found = unifiedGraph.nodes.find((n) => n.id === popoutNodeId);
    if (
      !found ||
      (found.category !== "prediction" &&
        found.category !== "shap_positive" &&
        found.category !== "shap_negative")
    ) {
      return undefined;
    }
    return found;
  }, [unifiedGraph.nodes, popoutNodeId]);

  useEffect(() => {
    if (!popoutNodeId || typeof window === "undefined") return undefined;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setPopoutNodeId("");
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [popoutNodeId]);

  const zoomBy = (factor: number) => {
    const cy = cyRef.current;
    if (!cy) return;
    const minZoom = typeof cy.minZoom === "function" ? cy.minZoom() : 0.35;
    const maxZoom = typeof cy.maxZoom === "function" ? cy.maxZoom() : 2.5;
    const next = Math.max(minZoom, Math.min(maxZoom, cy.zoom() * factor));
    if (typeof cy.width === "function" && typeof cy.height === "function") {
      cy.zoom({ level: next, renderedPosition: { x: cy.width() / 2, y: cy.height() / 2 } });
    } else {
      cy.zoom(next);
    }
  };

  useEffect(() => {
    if (!cyContainerRef.current) return undefined;
    const elements: ElementDefinition[] = buildCytoscapeElements(filteredNodes, visibleEdges);

    const cy = cytoscape({
      container: cyContainerRef.current,
      elements,
      style: [
        {
          selector: "node",
          style: {
            "background-color": "#f5f3ff",
            "border-color": "#c4b5fd",
            "border-width": 1.5,
            shape: "round-rectangle",
            width: "label",
            height: "label",
            padding: "8px 10px",
            label: "data(label)",
            color: "#0f172a",
            "font-size": 9,
            "font-weight": 600,
            "text-wrap": "wrap",
            "text-max-width": "92px",
            "text-valign": "center",
            "text-halign": "center",
          },
        },
        {
          selector: 'node[category = "patient"]',
          style: {
            "background-color": "#0f766e",
            "border-color": "#0f766e",
            color: "#ffffff",
            "font-size": 10,
            "font-weight": 700,
            padding: "10px 14px",
          },
        },
        {
          selector: 'node[category = "condition"]',
          style: {
            "background-color": "#fff7ed",
            "border-color": "#fdba74",
            color: "#9a3412",
          },
        },
        {
          selector: 'node[category = "monitoring"]',
          style: {
            "background-color": "#ecfeff",
            "border-color": "#67e8f9",
            color: "#155e75",
          },
        },
        {
          selector: 'node[category = "care"]',
          style: {
            "background-color": "#f0fdf4",
            "border-color": "#86efac",
            color: "#166534",
          },
        },
        {
          selector: 'node[category = "prediction_history"]',
          style: {
            "background-color": "#eef2ff",
            "border-color": "#6366f1",
            color: "#312e81",
          },
        },
        {
          selector: 'node[category = "prediction"]',
          style: {
            "background-color": "#eff6ff",
            "border-color": "#3b82f6",
            color: "#1e3a8a",
            "font-weight": 700,
          },
        },
        {
          selector: 'node[category = "shap_positive"]',
          style: {
            "background-color": "#fef2f2",
            "border-color": "#ef4444",
            color: "#991b1b",
          },
        },
        {
          selector: 'node[category = "shap_negative"]',
          style: {
            "background-color": "#ecfdf5",
            "border-color": "#10b981",
            color: "#065f46",
          },
        },
        {
          selector: "node.is-selected",
          style: {
            "border-color": "#0d9488",
            "border-width": 3,
            "overlay-color": "#14b8a6",
            "overlay-opacity": 0.15,
            "overlay-padding": 5,
          },
        },
        {
          selector: "edge",
          style: {
            width: 1.2,
            "line-color": "#cbd5e1",
            "target-arrow-color": "#94a3b8",
            "target-arrow-shape": "triangle",
            "arrow-scale": 0.8,
            "curve-style": "bezier",
            label: "data(label)",
            "font-size": 7,
            color: "#64748b",
            "text-rotation": "autorotate",
            "text-background-color": "#ffffff",
            "text-background-opacity": 0.85,
            "text-background-padding": "2px",
          },
        },
        {
          selector: 'edge[status = "model_attribution"]',
          style: {
            "line-style": "dotted",
            "line-color": "#7c3aed",
            "target-arrow-shape": "none",
            "target-arrow-color": "#7c3aed",
            width: 1.6,
          },
        },
        {
          selector: 'edge[status = "reviewed"]',
          style: {
            "line-color": "#0f766e",
            "target-arrow-color": "#0f766e",
            width: 1.6,
          },
        },
        {
          selector: 'edge[status = "candidate_for_review"]',
          style: {
            "line-style": "dashed",
            "line-color": "#f59e0b",
            "target-arrow-color": "#f59e0b",
          },
        },
        {
          selector: 'edge[polarity = "positive"]',
          style: {
            "line-style": "solid",
            "line-color": "#ef4444",
            "target-arrow-color": "#ef4444",
            width: 2,
          },
        },
        {
          selector: 'edge[polarity = "negative"]',
          style: {
            "line-style": "dashed",
            "line-color": "#10b981",
            "target-arrow-color": "#10b981",
            width: 2,
          },
        },
      ],
      layout: {
        name: "cose",
        animate: false,
        fit: true,
        padding: 24,
        nodeRepulsion: 6800,
        idealEdgeLength: 85,
        gravity: 0.32,
        numIter: 420,
      },
      minZoom: 0.35,
      maxZoom: 2.5,
      wheelSensitivity: 0.2,
    });

    cyRef.current = cy;
    cy.on("tap", "node", (event) => {
      const tappedId = event.target.id();
      setSelectedNodeId(tappedId);
      const tappedNode = filteredNodes.find((n) => n.id === tappedId);
      const cat =
        tappedNode?.category ??
        (typeof event.target.data === "function" ? event.target.data("category") : undefined);
      if (cat === "prediction" || cat === "shap_positive" || cat === "shap_negative") {
        setPopoutNodeId(tappedId);
      }
    });
    if (selectedNode?.id && cy.getElementById(selectedNode.id).length) {
      cy.getElementById(selectedNode.id).addClass("is-selected");
    }

    return () => {
      cy.destroy();
      cyRef.current = null;
    };
  }, [filteredNodes, visibleEdges]);

  useEffect(() => {
    const cy = cyRef.current;
    if (!cy) return;
    cy.nodes().removeClass("is-selected");
    if (selectedNode?.id && cy.getElementById(selectedNode.id).length) {
      cy.getElementById(selectedNode.id).addClass("is-selected");
    }
  }, [selectedNode?.id]);

  useEffect(() => {
    if (!cyRef.current) return undefined;
    const timer = setTimeout(() => {
      cyRef.current?.resize();
      cyRef.current?.fit(undefined, 24);
    }, 320);
    return () => clearTimeout(timer);
  }, [isExtended]);

  const handleEvaluateWhatIfGuardrails = async () => {
    if (!effectivePatientId || !canEvaluateSelectedPrediction || !selectedNode?.predictionId || guardrailLoading) {
      return;
    }

    const predictionId = selectedNode.predictionId;
    const requestId = ++guardrailRequestRef.current;
    setGuardrailLoading(true);
    setGuardrailError(null);
    setGuardrailResult(null);

    try {
      const result = await fetchDoctorKgEndpoint<WhatIfGuardrailResult>(
        `/api/doctor/patients/${encodeURIComponent(effectivePatientId)}/whatif-guardrails`,
        "POST",
        { contract_version: "1.0", prediction_id: predictionId },
      );
      if (requestId === guardrailRequestRef.current) {
        setGuardrailResult(result);
      }
    } catch (err: unknown) {
      if (requestId === guardrailRequestRef.current) {
        setGuardrailError({
          predictionId,
          message: err instanceof Error ? err.message : "Could not evaluate What-If guardrails.",
        });
      }
    } finally {
      if (requestId === guardrailRequestRef.current) {
        setGuardrailLoading(false);
      }
    }
  };

  const handleRunAnalysis = async () => {
    if (!effectivePatientId || analysisLoading) return;
    setAnalysisLoading(true);
    setAnalysisError("");
    try {
      const result = await fetchDoctorKgEndpoint<PatientAnalysisResponse>(
        `/api/doctor/patients/${encodeURIComponent(effectivePatientId)}/knowledge-graph/analysis`,
        "POST",
        {
          contract_version: "1.0",
          ...(canEvaluateSelectedPrediction && selectedNode?.predictionId
            ? { prediction_id: selectedNode.predictionId }
            : {}),
        },
      );
      setAnalysis(result);
    } catch (err: unknown) {
      setAnalysisError(err instanceof Error ? err.message : "Could not analyse patient knowledge graph.");
    } finally {
      setAnalysisLoading(false);
    }
  };

  const matchedConceptCount = neo4jGraph?.stats?.matched_concept_count ?? 0;

  return (
    <div className="mt-4 space-y-3.5" data-testid="patient-kg-panel">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <span className="text-xs font-bold text-slate-900">
            {viewerRole === "patient" ? "My Health Knowledge Graph" : "Patient Evidence & KG"}
          </span>
          <p className="text-xs text-slate-500 truncate">
            {graphLoading
              ? "Syncing Neo4j Aura concepts…"
              : neo4jGraph
              ? `Neo4j Aura · ${matchedConceptCount} matched concept${matchedConceptCount === 1 ? "" : "s"}`
              : "Recorded metrics & clinical ontology"}
          </p>
        </div>
      </div>

      {/* Live Patient Metrics Summary Strip */}
      {metricsSummary.length > 0 && (
        <div className="grid grid-cols-2 gap-1.5" data-testid="patient-kg-metrics">
          {metricsSummary.map((metric) => (
            <div
              key={metric.label}
              className={
                "rounded-xl border px-2.5 py-1.5 text-xs " +
                (metric.tone === "alert"
                  ? "border-rose-200 bg-rose-50/70 text-rose-900"
                  : metric.tone === "warn"
                  ? "border-amber-200 bg-amber-50/70 text-amber-900"
                  : "border-slate-200 bg-slate-50/80 text-slate-800")
              }
            >
              <span className="block text-[10px] font-medium opacity-75">{metric.label}</span>
              <span className="font-bold">{metric.value}</span>
            </div>
          ))}
        </div>
      )}

      {graphError && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-2.5 py-2 text-xs text-amber-900">
          <span className="truncate">{graphError}</span>
          <button
            type="button"
            onClick={() => setRefreshSeq((v) => v + 1)}
            className="inline-flex shrink-0 items-center gap-1 font-semibold underline"
          >
            <RefreshCw className="h-3 w-3" /> Retry
          </button>
        </div>
      )}

      {/* Category Filter Chips */}
      <div className="flex flex-wrap gap-1">
        {[
          { id: "all", label: "All" },
          { id: "condition", label: "Conditions" },
          { id: "monitoring", label: "Biomarkers" },
          { id: "concept", label: "Ontology Concepts" },
          { id: "predictions", label: "Predictions & SHAP" },
        ].map((chip) => (
          <button
            key={chip.id}
            type="button"
            onClick={() => setSelectedCategory(chip.id)}
            className={`rounded-lg px-2 py-1 text-xs font-semibold transition ${
              selectedCategory === chip.id
                ? "bg-purple-100 text-purple-900 font-bold"
                : "bg-slate-100 text-slate-600 hover:bg-slate-200"
            }`}
          >
            {chip.label}
          </button>
        ))}
      </div>

      {/* Cytoscape Canvas */}
      <div className="relative overflow-hidden rounded-2xl border border-slate-200 bg-slate-50/70">
        <div
          ref={cyContainerRef}
          className={`w-full cursor-grab active:cursor-grabbing ${isExtended ? "h-[380px]" : "h-[260px]"}`}
          role="img"
          aria-label="Interactive patient knowledge graph"
        />
        <div className="absolute top-2 right-2 z-10 flex items-center gap-1 rounded-xl border border-slate-200/90 bg-white/95 p-1 shadow-sm backdrop-blur-sm">
          <button
            type="button"
            onClick={() => zoomBy(1.25)}
            aria-label="Zoom in"
            title="Zoom in"
            className="rounded-lg p-1 text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => zoomBy(0.8)}
            aria-label="Zoom out"
            title="Zoom out"
            className="rounded-lg p-1 text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          {onToggleExtend && (
            <button
              type="button"
              onClick={onToggleExtend}
              aria-label={isExtended ? "Collapse graph view" : "Expand graph view"}
              aria-pressed={isExtended}
              title={isExtended ? "Collapse graph view" : "Expand graph view"}
              className="rounded-lg p-1 text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition"
            >
              {isExtended ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setSelectedCategory("all");
              setSelectedNodeId("");
              setPopoutNodeId("");
              setRefreshSeq((v) => v + 1);
              cyRef.current?.fit(undefined, 24);
            }}
            aria-label="Reset & refresh graph"
            title="Reset & refresh graph"
            className="rounded-lg p-1 text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        </div>
        <div className="pointer-events-none absolute bottom-2 right-2 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-xs font-medium text-slate-500 shadow-sm">
          Tap node to inspect
        </div>
      </div>

      {visibleEdges.some((edge) => edge.status === "model_attribution" && edge.modelAttributionOnly === true) && (
        <div
          className="flex items-center gap-2 rounded-lg border border-violet-200 bg-violet-50/70 px-2.5 py-1.5 text-[10px] leading-4 text-violet-950"
          role="note"
          data-testid="shap-model-context-legend"
        >
          <span className="inline-block w-6 shrink-0 border-t-2 border-dotted border-violet-600" aria-hidden="true" />
          <span>
            Dotted violet link: saved SHAP model context only—not clinical evidence, a reviewed relationship or a causal effect.
          </span>
        </div>
      )}

      {/* Selected Node & Citation Inspector */}
      {selectedNode && (
        <div className="rounded-2xl border border-slate-200 bg-slate-50/60 p-3 text-xs">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <span
                className={`h-2.5 w-2.5 rounded-full shrink-0 ${
                  selectedNode.category === "patient"
                    ? "bg-teal-600"
                    : selectedNode.category === "condition"
                    ? "bg-amber-500"
                    : selectedNode.category === "monitoring"
                    ? "bg-cyan-500"
                    : selectedNode.category === "care"
                    ? "bg-emerald-500"
                    : selectedNode.category === "prediction_history"
                    ? "bg-indigo-500"
                    : selectedNode.category === "prediction"
                    ? "bg-blue-500"
                    : selectedNode.category === "shap_positive"
                    ? "bg-rose-500"
                    : selectedNode.category === "shap_negative"
                    ? "bg-emerald-500"
                    : "bg-purple-500"
                }`}
              />
              <h4 className="font-bold text-slate-900 truncate">{selectedNode.label}</h4>
            </div>
            <span className="rounded-full border border-slate-200 bg-white px-2 py-0.5 text-xs font-semibold text-slate-600 shrink-0">
              {selectedNode.kind}
            </span>
          </div>

          <p className="mt-1.5 text-xs leading-relaxed text-slate-600">{selectedNode.description}</p>

          {selectedNode.category === "prediction" && (
            <div className="mt-2.5 space-y-2.5 border-t border-slate-200/70 pt-2.5" data-testid="prediction-node-inspector">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  {selectedNode.isLegacyAblation && (
                    <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                      Legacy ablation
                    </span>
                  )}
                  {selectedNode.engine && (
                    <span className="rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-blue-800">
                      {selectedNode.engine}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setPopoutNodeId(selectedNode.id)}
                  className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-white px-2 py-1 text-[11px] font-semibold text-blue-800 hover:bg-blue-50 transition"
                >
                  <Maximize2 className="h-3 w-3" />
                  Pop out details
                </button>
              </div>

              <dl className="grid grid-cols-2 gap-1.5 text-xs">
                {selectedNode.predictedGlucoseMgDl !== undefined && (
                  <div>
                    <dt className="text-slate-400">Predicted glucose</dt>
                    <dd className="font-bold text-blue-900">
                      {`${selectedNode.predictedGlucoseMgDl.toFixed(1)} mg/dL`}
                    </dd>
                  </div>
                )}
                {selectedNode.baseValueMgDl !== undefined && (
                  <div>
                    <dt className="text-slate-400">Base value</dt>
                    <dd className="font-semibold text-slate-700">
                      {`${selectedNode.baseValueMgDl.toFixed(1)} mg/dL`}
                    </dd>
                  </div>
                )}
                {selectedNode.horizonMin !== undefined && (
                  <div>
                    <dt className="text-slate-400">Horizon</dt>
                    <dd className="font-semibold text-slate-700">{`+${selectedNode.horizonMin} min`}</dd>
                  </div>
                )}
                {selectedNode.createdAt && (
                  <div>
                    <dt className="text-slate-400">Saved at</dt>
                    <dd className="font-semibold text-slate-700 truncate">
                      {formatIsoTimestamp(selectedNode.createdAt)}
                    </dd>
                  </div>
                )}
                <PredictionTelemetryItems node={selectedNode} />
              </dl>

              {selectedNode.eventSummary && (
                <p className="rounded-lg bg-white/80 px-2.5 py-1.5 text-[11px] leading-4 text-slate-600 border border-slate-200/70 whitespace-pre-line">
                  {selectedNode.eventSummary}
                </p>
              )}

              {viewerRole !== "patient" && (
                <section className="space-y-2.5 border-t border-slate-200/70 pt-2.5" data-testid="whatif-guardrail-panel">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-bold text-slate-900">KG What-If guardrails</p>
                      <p className="mt-0.5 text-[11px] leading-4 text-slate-600">
                        Checks this saved scenario against reviewed Type 2 Diabetes evidence. The forecast remains a model estimate.
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={!canEvaluateSelectedPrediction || guardrailLoading}
                      onClick={() => void handleEvaluateWhatIfGuardrails()}
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-indigo-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-indigo-800 hover:bg-indigo-50 disabled:cursor-not-allowed disabled:opacity-50"
                      data-testid="evaluate-whatif-guardrails"
                    >
                      <ShieldCheck className={`h-3.5 w-3.5 ${guardrailLoading ? "animate-pulse" : ""}`} />
                      {guardrailLoading
                        ? "Evaluating…"
                        : guardrailResult?.prediction_id === selectedNode.predictionId
                        ? "Re-evaluate"
                        : "Evaluate"}
                    </button>
                  </div>

                  {!canEvaluateSelectedPrediction && (
                    <p className="rounded-lg bg-slate-100 px-2.5 py-2 text-[11px] leading-4 text-slate-600">
                      This action is available for saved GRU predictions with an applied What-If scenario. Save a What-If run first, then select its prediction node.
                    </p>
                  )}

                  {activeGuardrailError && (
                    <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-2 text-[11px] leading-4 text-rose-800">
                      {activeGuardrailError.message}
                    </p>
                  )}

                  {activeGuardrailResult && (
                    <div className="space-y-2.5 rounded-xl border border-slate-200 bg-white p-2.5" data-testid="whatif-guardrail-result">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-slate-900">
                          {activeGuardrailResult.status === "evaluated"
                            ? "Signal(s) require Doctor review"
                            : activeGuardrailResult.status === "insufficient_reviewed_evidence"
                            ? "Insufficient reviewed evidence"
                            : activeGuardrailResult.status === "no_applicable_signal"
                            ? "No v1 signal was triggered"
                            : `Evaluation: ${activeGuardrailResult.status}`}
                        </span>
                        <span className="text-[10px] text-slate-500">
                          {formatIsoTimestamp(activeGuardrailResult.evaluated_at)}
                        </span>
                      </div>

                      <dl className="grid grid-cols-2 gap-1.5 text-[10px] text-slate-600 sm:grid-cols-3">
                        <div>
                          <dt>Reviewed edges</dt>
                          <dd className="font-semibold text-slate-900">{activeGuardrailResult.evidence_summary.reviewed_edges}</dd>
                        </div>
                        <div>
                          <dt>Candidate edges excluded</dt>
                          <dd className="font-semibold text-slate-900">{activeGuardrailResult.evidence_summary.candidate_edges_excluded}</dd>
                        </div>
                        <div>
                          <dt>Relationships used</dt>
                          <dd className="font-semibold text-slate-900">{activeGuardrailResult.evidence_summary.relationships_used}</dd>
                        </div>
                      </dl>

                      {activeGuardrailResult.alerts.length > 0 && (
                        <div className="space-y-1.5">
                          <p className="text-[11px] font-bold text-slate-800">Review-required signals</p>
                          {activeGuardrailResult.alerts.map((alert) => (
                            <div key={alert.rule_id} className="rounded-lg border border-amber-200 bg-amber-50/70 p-2">
                              <p className="text-[11px] font-semibold text-amber-950">{alert.title}</p>
                              <p className="mt-0.5 text-[11px] leading-4 text-amber-900">{alert.message}</p>
                              {alert.trigger && (
                                <p className="mt-1 text-[10px] text-amber-900">
                                  +{alert.trigger.horizon_minutes} min · predicted {alert.trigger.predicted_glucose_mg_dl?.toFixed(1)} mg/dL · threshold {alert.trigger.threshold_mg_dl?.toFixed(0)} mg/dL
                                </p>
                              )}
                              {!!alert.source_refs?.length && (
                                <p className="mt-1 text-[10px] text-amber-900">Evidence references: {alert.source_refs.join(", ")}</p>
                              )}
                            </div>
                          ))}
                        </div>
                      )}

                      {activeGuardrailResult.evidence_gaps.length > 0 && (
                        <div className="space-y-1">
                          <p className="text-[11px] font-bold text-slate-800">Evidence gaps</p>
                          {activeGuardrailResult.evidence_gaps.map((gap) => (
                            <p key={gap.rule_id} className="text-[11px] leading-4 text-slate-600">
                              <span className="font-semibold">{gap.rule_id}:</span> {gap.reason}
                            </p>
                          ))}
                        </div>
                      )}

                      {activeGuardrailResult.notices.length > 0 && (
                        <div className="space-y-1">
                          <p className="text-[11px] font-bold text-slate-800">Model and coverage notices</p>
                          {activeGuardrailResult.notices.map((notice) => (
                            <p key={notice.rule_id} className="text-[11px] leading-4 text-slate-600">
                              <span className="font-semibold">{notice.type}:</span> {notice.message}
                            </p>
                          ))}
                        </div>
                      )}

                      <div className="rounded-lg bg-slate-50 px-2.5 py-2 text-[10px] leading-4 text-slate-600">
                        <p className="font-semibold text-slate-800">Interpretation limits</p>
                        <ul className="mt-1 list-disc space-y-0.5 pl-4">
                          {activeGuardrailResult.limitations.map((limitation) => (
                            <li key={limitation}>{limitation}</li>
                          ))}
                        </ul>
                      </div>
                      <p className="text-[10px] leading-4 text-slate-500">
                        No alert does not establish that this scenario is safe. This evaluation is not a diagnosis or treatment instruction.
                      </p>
                    </div>
                  )}
                </section>
              )}

              {selectedNode.rankedFeatures && selectedNode.rankedFeatures.length > 0 ? (
                <RankedShapFeatureList
                  features={selectedNode.rankedFeatures}
                  isLegacyAblation={selectedNode.isLegacyAblation}
                />
              ) : (
                <LegacyShapNotice compact />
              )}
            </div>
          )}

          {(selectedNode.category === "shap_positive" || selectedNode.category === "shap_negative") && (
            <div className="mt-2.5 space-y-2 border-t border-slate-200/70 pt-2.5" data-testid="shap-node-inspector">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  {selectedNode.rank !== undefined && (
                    <span className="rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-bold text-slate-700">
                      Rank #{selectedNode.rank}
                    </span>
                  )}
                  <span
                    className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                      selectedNode.category === "shap_positive"
                        ? "border-rose-200 bg-rose-50 text-rose-700"
                        : "border-emerald-200 bg-emerald-50 text-emerald-700"
                    }`}
                  >
                    {selectedNode.category === "shap_positive"
                      ? "Raises predicted glucose"
                      : "Lowers predicted glucose"}
                  </span>
                  {selectedNode.isLegacyAblation && (
                    <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                      Legacy ablation
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setPopoutNodeId(selectedNode.id)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 transition"
                >
                  <Maximize2 className="h-3 w-3" />
                  Pop out details
                </button>
              </div>

              <dl className="grid grid-cols-2 gap-1.5 text-xs">
                {selectedNode.shapValue !== undefined && (
                  <div>
                    <dt className="text-slate-400">
                      {selectedNode.isLegacyAblation ? "Ablation delta" : "SHAP impact"}
                    </dt>
                    <dd
                      className={`font-bold ${
                        selectedNode.shapValue >= 0 ? "text-rose-700" : "text-emerald-700"
                      }`}
                    >
                      {formatSignedMgDl(selectedNode.shapValue)}
                    </dd>
                  </div>
                )}
                {selectedNode.parentPredictionId && (
                  <div>
                    <dt className="text-slate-400">Parent prediction</dt>
                    <dd className="font-semibold text-slate-700 truncate">
                      {selectedNode.parentPredictionId}
                    </dd>
                  </div>
                )}
              </dl>
              {connectedModelContextEdges.length > 0 && (
                <div className="space-y-1 rounded-lg border border-violet-200 bg-violet-50/70 px-2.5 py-2" data-testid="shap-model-context">
                  <p className="text-[11px] font-bold text-violet-950">Model context only—not clinical evidence</p>
                  {connectedModelContextEdges.map((edge) => (
                    <p key={edge.id} className="text-[11px] leading-4 text-violet-900">
                      {nodeLabelById.get(edge.target) || edge.target}
                    </p>
                  ))}
                  <p className="text-[10px] leading-4 text-violet-800">
                    These links connect a saved SHAP feature to an existing ontology concept for navigation. They are not reviewed clinical relationships, citations, or causal effects.
                  </p>
                </div>
              )}
            </div>
          )}

          {selectedNode.category !== "prediction" &&
            selectedNode.category !== "shap_positive" &&
            selectedNode.category !== "shap_negative" &&
            selectedNode.details.length > 0 && (
            <dl className="mt-2.5 grid grid-cols-2 gap-1.5 border-t border-slate-200/70 pt-2 text-xs">
              {selectedNode.details.map((detail) => (
                <div key={detail.label} className="min-w-0">
                  <dt className="text-slate-400 truncate">{detail.label}</dt>
                  <dd className="font-semibold text-slate-700 truncate">{detail.value}</dd>
                </div>
              ))}
            </dl>
          )}

          {connectedReviewedEdges.length > 0 && (
            <div className="mt-2.5 space-y-1 border-t border-slate-200/70 pt-2">
              <p className="text-[11px] font-semibold text-teal-800">Reviewed ontology evidence:</p>
              {connectedReviewedEdges.slice(0, 3).map((edge) => {
                const srcLabel = nodeLabelById.get(edge.source) || edge.source;
                const tgtLabel = nodeLabelById.get(edge.target) || edge.target;
                return (
                  <p key={edge.id} className="text-[11px] leading-4 text-slate-600">
                    • {srcLabel} → {edge.label} → {tgtLabel}
                    {edge.sourceRefs.length > 0 ? ` (${edge.sourceRefs.join(", ")})` : ""}
                  </p>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Upgraded Graph Analysis + Recommendation Bridge (Doctor-only) */}
      {viewerRole !== "patient" && (
      <section className="rounded-2xl border border-indigo-200/90 bg-indigo-50/50 p-3.5 space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-start gap-2 min-w-0">
            <BrainCircuit className="mt-0.5 h-4 w-4 shrink-0 text-indigo-700" />
            <div className="min-w-0">
              <h3 className="text-xs font-bold text-indigo-950">Graph Analysis</h3>
              <p className="mt-0.5 text-[11px] leading-4 text-indigo-900/80">
                Combines HbA1c, CGM Time in Range, and recorded conditions with reviewed Neo4j relationships.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={analysisLoading || !effectivePatientId}
            onClick={() => void handleRunAnalysis()}
            className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-indigo-700 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-indigo-800 disabled:opacity-50"
          >
            <Activity className={"h-3.5 w-3.5 " + (analysisLoading ? "animate-pulse" : "")} />
            {analysisLoading
              ? "Analysing…"
              : analysis
              ? "Re-run"
              : canEvaluateSelectedPrediction
              ? "Analyse What-If + KG"
              : "Analyse graph"}
          </button>
        </div>

        {canEvaluateSelectedPrediction && !analysis?.whatIfScenario && (
          <p className="text-[10px] leading-4 text-slate-500">
            The selected saved What-If prediction can be included in the next KG analysis. Only its saved ID is sent; forecast values are retrieved and validated by the backend.
          </p>
        )}

        {analysisError && (
          <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-2.5 py-2 text-xs text-rose-800">
            {analysisError}
          </p>
        )}

        {analysis && (
          <div className="space-y-2.5 rounded-xl border border-indigo-100 bg-white p-3 text-xs">
            <p className="leading-relaxed text-slate-700">{analysis.summary}</p>

            {analysis.whatIfScenario && (
              <div className="rounded-lg border border-indigo-200 bg-indigo-50/60 px-2.5 py-2 text-[10px] leading-4 text-indigo-950" data-testid="whatif-analysis-context">
                <p className="font-semibold">Saved What-If model context · {analysis.whatIfScenario.engine.toUpperCase()}</p>
                <p>
                  Supabase JWT role at insert:{" "}
                  <strong>
                    {analysis.whatIfScenario.submissionOrigin === "service_role"
                      ? "service_role"
                      : analysis.whatIfScenario.submissionOrigin === "authenticated_client"
                      ? "authenticated (user JWT)"
                      : "legacy snapshot (origin unknown)"}
                  </strong>
                  . This records the JWT role only, not whether a browser or backend sent the request.
                </p>
                <p>
                  {analysis.whatIfScenario.eventKinds.length
                    ? analysis.whatIfScenario.eventKinds.join(", ")
                    : "Saved scenario"}{" "}
                  · {analysis.whatIfScenario.eventCount} event(s) · {analysis.whatIfScenario.horizonMinutes}-minute forecast
                </p>
                <p>
                  Baseline endpoint {analysis.whatIfScenario.baseline.endMgDl.toFixed(1)} → scenario endpoint{" "}
                  {analysis.whatIfScenario.scenario.endMgDl.toFixed(1)} mg/dL
                  {" "}({formatSignedMgDl(analysis.whatIfScenario.scenarioMinusBaselineEndMgDl)})
                </p>
                <p className="mt-1 text-indigo-800">
                  {analysis.whatIfScenario.submissionCaveat}
                </p>
                <p className="text-indigo-800">
                  Model output only—not an observed response or evidence that a planned event caused the difference.
                </p>
              </div>
            )}

            {analysis.recordedCgmWindow && (
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 px-2.5 py-2 text-[10px] leading-4 text-slate-700" data-testid="cgm-analysis-window">
                <p className="font-semibold text-slate-800">Server-verified CGM record window</p>
                {analysis.recordedCgmWindow.status === "adequate_coverage" ? (
                  <p>
                    {analysis.recordedCgmWindow.windowDays}-day window · {analysis.recordedCgmWindow.coveragePct ?? "—"}% coverage · ending {formatIsoTimestamp(analysis.recordedCgmWindow.windowEnd ?? undefined)}
                    {analysis.recordedCgmWindow.freshness === "stale" ? " · historical, not current" : ""}
                  </p>
                ) : (
                  <p>CGM metrics withheld: the record did not meet the required 14-day span and 70% coverage threshold.</p>
                )}
                {!!analysis.recordedCgmWindow.limitations?.length && (
                  <p className="mt-1 text-slate-500">{analysis.recordedCgmWindow.limitations[0]}</p>
                )}
              </div>
            )}

            {!!analysis.activeSignals?.length && (
              <div className="flex flex-wrap gap-1">
                {analysis.activeSignals.map((sig) => (
                  <span
                    key={sig.code}
                    className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-900"
                  >
                    {sig.label}
                  </span>
                ))}
              </div>
            )}

            {!!analysis.citedSourceRefs?.length && (
              <p className="text-[11px] text-slate-600">
                <span className="font-semibold text-slate-800">Cited sources:</span>{" "}
                {analysis.citedSourceRefs.join(", ")}
              </p>
            )}

            {!!analysis.observations?.length && (
              <ul className="space-y-1 border-t border-slate-100 pt-2 text-[11px] leading-4 text-slate-600">
                {analysis.observations.slice(0, 4).map((obs, idx) => (
                  <li key={idx} className="flex items-start gap-1.5">
                    <CheckCircle2 className="mt-0.5 h-3 w-3 shrink-0 text-teal-700" />
                    <span>{obs}</span>
                  </li>
                ))}
              </ul>
            )}

            {!!analysis.followUpQuestions?.length && (
              <div className="border-t border-slate-100 pt-2 text-[11px] text-slate-500">
                <span className="inline-flex items-center gap-1 font-semibold text-slate-700">
                  <ShieldCheck className="h-3 w-3 text-teal-700" /> Clinician check:
                </span>{" "}
                {analysis.followUpQuestions[0]}
              </div>
            )}

            {onDraftRecommendation && analysis.recommendationDraft?.sourceRefs?.length ? (
              <div className="space-y-1.5">
                <button
                  type="button"
                  onClick={() => onDraftRecommendation(buildDraftFromAnalysis(patient, analysis))}
                  className="mt-1 flex w-full items-center justify-center gap-1.5 rounded-xl bg-teal-700 px-3 py-2 text-xs font-bold text-white hover:bg-teal-800 transition"
                >
                  <FileSignature className="h-3.5 w-3.5" />
                  Draft from Verified KG Evidence
                </button>
                <p className="text-[10px] leading-4 text-slate-400">
                  Available only when a reviewed relationship and all of its bibliography references pass the evidence checks. Review and edit the draft before publishing it.
                </p>
              </div>
            ) : null}

            <p className="flex items-start gap-1 text-[10px] leading-4 text-slate-400">
              <Info className="mt-0.5 h-3 w-3 shrink-0" />
              <span>{analysis.safetyNote}</span>
            </p>
          </div>
        )}
      </section>
      )}

      {/* Legend */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 pt-1 text-xs text-slate-500">
        <span className="flex items-center gap-1">
          <span className="h-2 w-2 rounded-full bg-teal-600" /> Patient
        </span>
        <span className="flex items-center gap-1">
          <span className="h-2 w-2 rounded-full bg-amber-500" /> Condition
        </span>
        <span className="flex items-center gap-1">
          <span className="h-2 w-2 rounded-full bg-cyan-500" /> Biomarker
        </span>
        <span className="flex items-center gap-1">
          <span className="h-2 w-2 rounded-full bg-purple-500" /> Ontology
        </span>
        <span className="flex items-center gap-1">
          <span className="h-2 w-2 rounded-full bg-blue-500" /> Prediction
        </span>
        <span className="flex items-center gap-1">
          <span className="h-2 w-2 rounded-full bg-rose-500" /> Explanation + Raises
        </span>
        <span className="flex items-center gap-1">
          <span className="h-2 w-2 rounded-full bg-emerald-500" /> Explanation &minus; Lowers
        </span>
      </div>

      {/* Pop-out Prediction & Explanation Detail Modal */}
      {popoutNode && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-[1px]"
          onClick={() => setPopoutNodeId("")}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={
              popoutNode.category === "prediction"
                ? `${popoutNode.id} prediction details`
                : popoutNode.isLegacyAblation
                  ? (popoutNode.featureLabel || popoutNode.label) + " ablation details"
                  : (popoutNode.featureLabel || popoutNode.label) + " SHAP details"
            }
            data-testid="prediction-shap-popout"
            className="max-w-lg w-full max-h-[85vh] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-xl space-y-4 text-xs"
            onClick={(e) => e.stopPropagation()}
          >
            {popoutNode.category === "prediction" ? (
              <>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <h3 className="text-sm font-bold text-slate-900">{popoutNode.id}</h3>
                      {popoutNode.horizonMin !== undefined && (
                        <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-semibold text-slate-700">
                          {`+${popoutNode.horizonMin} min`}
                        </span>
                      )}
                      {popoutNode.engine && (
                        <span className="rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-blue-800">
                          {popoutNode.engine}
                        </span>
                      )}
                      {popoutNode.isLegacyAblation && (
                        <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                          Legacy ablation
                        </span>
                      )}
                    </div>
                    <p className="text-xs leading-5 text-slate-600">{popoutNode.description}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPopoutNodeId("")}
                    aria-label="Close prediction details"
                    title="Close prediction details"
                    className="shrink-0 rounded-lg border border-slate-200 bg-white p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800 transition"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <dl className="grid grid-cols-2 gap-2.5 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3">
                  {popoutNode.predictedGlucoseMgDl !== undefined && (
                    <div>
                      <dt className="text-slate-400">Predicted glucose</dt>
                      <dd className="font-bold text-blue-900">
                        {`${popoutNode.predictedGlucoseMgDl.toFixed(1)} mg/dL`}
                      </dd>
                    </div>
                  )}
                  {popoutNode.baseValueMgDl !== undefined && (
                    <div>
                      <dt className="text-slate-400">Base value</dt>
                      <dd className="font-semibold text-slate-800">
                        {`${popoutNode.baseValueMgDl.toFixed(1)} mg/dL`}
                      </dd>
                    </div>
                  )}
                  {popoutNode.predictedGlucoseMgDl !== undefined &&
                    popoutNode.baseValueMgDl !== undefined && (
                      <div>
                        <dt className="text-slate-400">Net change</dt>
                        <dd
                          className={`font-bold ${
                            popoutNode.predictedGlucoseMgDl - popoutNode.baseValueMgDl >= 0
                              ? "text-rose-700"
                              : "text-emerald-700"
                          }`}
                        >
                          {formatSignedMgDl(
                            popoutNode.predictedGlucoseMgDl - popoutNode.baseValueMgDl,
                          )}
                        </dd>
                      </div>
                    )}
                  {popoutNode.createdAt && (
                    <div>
                      <dt className="text-slate-400">Saved at</dt>
                      <dd className="font-semibold text-slate-700">
                        {formatIsoTimestamp(popoutNode.createdAt)}
                      </dd>
                    </div>
                  )}
                  <PredictionTelemetryItems node={popoutNode} />
                </dl>

                {popoutNode.eventSummary && (
                  <div className="rounded-xl border border-slate-200/80 bg-slate-50/50 p-3">
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                      Recorded scenario / events
                    </p>
                    <p className="mt-1 whitespace-pre-line text-xs leading-5 text-slate-700">
                      {popoutNode.eventSummary}
                    </p>
                  </div>
                )}

                {viewerRole !== "patient" && (
                  <section
                    className="space-y-2 rounded-xl border border-indigo-100 bg-indigo-50/50 p-3"
                    data-testid="whatif-guardrail-popout-action"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-semibold text-indigo-950">KG What-If guardrails</p>
                        <p className="mt-0.5 text-[11px] leading-4 text-indigo-900/80">
                          Evaluate this saved scenario against reviewed clinical evidence.
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={
                          !canEvaluateSelectedPrediction ||
                          selectedNode?.id !== popoutNode.id ||
                          guardrailLoading
                        }
                        onClick={() => void handleEvaluateWhatIfGuardrails()}
                        className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-indigo-700 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-indigo-800 disabled:cursor-not-allowed disabled:opacity-50"
                        data-testid="evaluate-whatif-guardrails-popout"
                      >
                        <ShieldCheck className={`h-3.5 w-3.5 ${guardrailLoading ? "animate-pulse" : ""}`} />
                        {guardrailLoading ? "Evaluating…" : "Evaluate"}
                      </button>
                    </div>
                    {!canEvaluateSelectedPrediction && (
                      <p className="text-[11px] leading-4 text-slate-600">
                        Only saved GRU predictions with an applied What-If scenario can be evaluated.
                      </p>
                    )}
                    {activeGuardrailError && (
                      <p role="alert" className="text-[11px] leading-4 text-rose-800">
                        {activeGuardrailError.message}
                      </p>
                    )}
                    {activeGuardrailResult && (
                      <p role="status" className="text-[11px] leading-4 text-indigo-950">
                        Evaluation completed: <strong>{activeGuardrailResult.status}</strong>. Close this dialog to inspect alerts, evidence gaps and model limitations in the prediction inspector.
                      </p>
                    )}
                  </section>
                )}

                {popoutNode.rankedFeatures && popoutNode.rankedFeatures.length > 0 ? (
                  <RankedShapFeatureList
                    features={popoutNode.rankedFeatures}
                    showImpactSummary
                    showPolarityCounts
                    isLegacyAblation={popoutNode.isLegacyAblation}
                  />
                ) : (
                  <LegacyShapNotice />
                )}
              </>
            ) : (
              <>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {popoutNode.rank !== undefined && (
                        <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-bold text-slate-700">
                          {`Rank #${popoutNode.rank}`}
                        </span>
                      )}
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                          popoutNode.category === "shap_positive"
                            ? "border-rose-200 bg-rose-50 text-rose-700"
                            : "border-emerald-200 bg-emerald-50 text-emerald-700"
                        }`}
                      >
                        {popoutNode.category === "shap_positive"
                          ? "Raises predicted glucose"
                          : "Lowers predicted glucose"}
                      </span>
                      {popoutNode.isLegacyAblation && (
                        <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                          Legacy ablation
                        </span>
                      )}
                    </div>
                    <h3 className="text-sm font-bold text-slate-900">
                      {popoutNode.featureLabel || popoutNode.label}
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPopoutNodeId("")}
                    aria-label="Close prediction details"
                    title="Close prediction details"
                    className="shrink-0 rounded-lg border border-slate-200 bg-white p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800 transition"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <dl className="grid grid-cols-2 gap-2.5 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3">
                  {popoutNode.shapValue !== undefined && (
                    <div>
                      <dt className="text-slate-400">
                        {popoutNode.isLegacyAblation ? "Ablation delta" : "SHAP impact"}
                      </dt>
                      <dd
                        className={`text-sm font-bold ${
                          popoutNode.shapValue >= 0 ? "text-rose-700" : "text-emerald-700"
                        }`}
                      >
                        {formatSignedMgDl(popoutNode.shapValue)}
                      </dd>
                    </div>
                  )}
                  {popoutNode.parentPredictionId && (
                    <div>
                      <dt className="text-slate-400">Parent prediction</dt>
                      <dd className="font-semibold text-slate-800">
                        {popoutNode.parentPredictionId}
                      </dd>
                    </div>
                  )}
                </dl>

                {popoutNode.impactSummary && (
                  <p className="rounded-xl border border-slate-200/80 bg-slate-50/50 p-3 text-xs leading-5 text-slate-700">
                    {popoutNode.impactSummary}
                  </p>
                )}

                {popoutNode.parentPredictionId && (
                  <div className="flex justify-end pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        const parentId = popoutNode.parentPredictionId!;
                        setSelectedNodeId(parentId);
                        setPopoutNodeId(parentId);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-bold text-blue-900 hover:bg-blue-100 transition"
                    >
                      {`Inspect full ${popoutNode.parentPredictionId} ranking`}
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default PatientKnowledgeGraphPanel;
