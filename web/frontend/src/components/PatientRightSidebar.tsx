import React, { useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Info,
  Lightbulb,
  PanelRightClose,
  Search,
  Share2,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import type { Patient, NavigationModule } from "../types";
import type { ClinicalRecommendation } from "../data/knowledgeGraphDemoData";
import {
  PatientKnowledgeGraphPanel,
  composeUnifiedPatientGraph,
  type RecommendationDraftFromEvidence,
} from "./PatientKnowledgeGraphPanel";

export type SidebarTab = "recommendations" | "knowledge_graph";
type SidebarRecommendation = ClinicalRecommendation & {
  timing?: string;
  basis?: string[];
  knowledgeLinks?: string[];
};

interface PatientRightSidebarProps {
  patient: Patient | null;
  patientId?: string;
  recommendations?: SidebarRecommendation[];
  recommendationMode?: "care_team" | "personalized";
  recommendationsUpdatedAt?: string;
  canViewKnowledgeGraph?: boolean;
  viewerRole?: "doctor" | "patient";
  onNavigate?: (module: NavigationModule) => void;
  isOpen?: boolean;
  onClose?: () => void;
  defaultTab?: SidebarTab;
  requestedTab?: { tab: SidebarTab; nonce: number } | null;
  doctorControlsSlot?: React.ReactNode;
  pendingReviewNotice?: string;
  onDraftRecommendation?: (draft: RecommendationDraftFromEvidence) => void;
  kgRefreshTrigger?: number | string;
}

/** Compose factual recorded patient graph nodes (used before or alongside Neo4j Aura enrichment). */
export function generatePatientGraph(patient: Patient | null, patientId?: string) {
  return composeUnifiedPatientGraph(patient, null, patientId);
}

export { composeUnifiedPatientGraph };

export function PatientRightSidebar({
  patient,
  patientId,
  recommendations: suppliedRecommendations = [],
  recommendationMode = "care_team",
  recommendationsUpdatedAt,
  canViewKnowledgeGraph = false,
  viewerRole = "doctor",
  isOpen = true,
  onClose,
  defaultTab = "recommendations",
  requestedTab,
  doctorControlsSlot,
  pendingReviewNotice,
  onDraftRecommendation,
  kgRefreshTrigger,
}: PatientRightSidebarProps) {
  // If canViewKnowledgeGraph is false, active tab is strictly "recommendations"
  const [activeTab, setActiveTab] = useState<SidebarTab>(
    canViewKnowledgeGraph && defaultTab === "knowledge_graph"
      ? "knowledge_graph"
      : "recommendations",
  );
  const [isExtended, setIsExtended] = useState<boolean>(false);
  const recommendations = suppliedRecommendations.filter(
    (rec) =>
      rec.status === "published" &&
      rec.patientId === patient?.id &&
      (!patientId || rec.patientId === patientId),
  );
  const [expandedRecs, setExpandedRecs] = useState<Record<string, boolean>>({});
  const [recCategoryFilter, setRecCategoryFilter] = useState<string>("all");
  const [recSearch, setRecSearch] = useState<string>("");

  // If canViewKnowledgeGraph changes to false, force back to recommendations
  useEffect(() => {
    if (!canViewKnowledgeGraph && activeTab === "knowledge_graph") {
      setActiveTab("recommendations");
    }
  }, [canViewKnowledgeGraph, activeTab]);

  // Honour external tab requests (e.g. "Evidence & KG" shortcut from PatientRegistry)
  useEffect(() => {
    if (!requestedTab) return;
    if (requestedTab.tab === "knowledge_graph" && canViewKnowledgeGraph) {
      setActiveTab("knowledge_graph");
    } else {
      setActiveTab("recommendations");
    }
  }, [requestedTab, canViewKnowledgeGraph]);

  // Filter recommendations by search and category
  const filteredRecommendations = useMemo(() => {
    return recommendations.filter((item) => {
      const matchesCategory =
        recCategoryFilter === "all" ||
        item.category.toLowerCase().includes(recCategoryFilter.toLowerCase());
      const query = recSearch.trim().toLowerCase();
      const matchesSearch =
        !query ||
        item.title.toLowerCase().includes(query) ||
        item.patientMessage.toLowerCase().includes(query) ||
        item.category.toLowerCase().includes(query);
      return matchesCategory && matchesSearch;
    });
  }, [recommendations, recCategoryFilter, recSearch]);

  const recCategories = useMemo(() => {
    const set = new Set<string>();
    recommendations.forEach((r) => {
      if (r.category) set.add(r.category);
    });
    return Array.from(set);
  }, [recommendations]);

  const toggleRecExpand = (id: string) => {
    setExpandedRecs((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleDraftFromEvidence = (draft: RecommendationDraftFromEvidence) => {
    setActiveTab("recommendations");
    onDraftRecommendation?.(draft);
  };

  if (!isOpen) return null;

  return (
    <aside
      data-testid="patient-right-sidebar"
      aria-label="Care recommendations and clinical sidebar"
      className={`w-full shrink-0 transition-opacity duration-300 ease-in-out lg:sticky lg:top-5 ${
        isExtended ? "lg:w-[520px] xl:w-[580px]" : "lg:w-[350px] xl:w-[380px]"
      }`}
    >
      <div className="flex flex-col rounded-2xl border border-slate-200/90 bg-white p-4 shadow-sm sm:p-5">
        {/* Top Header */}
        <div className="flex items-center justify-between border-b border-slate-100 pb-3.5">
          <div className="flex items-center gap-2 min-w-0">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-teal-50 text-teal-700 shrink-0">
              {activeTab === "knowledge_graph" ? (
                <Share2 className="h-4 w-4 text-purple-700" />
              ) : (
                <Lightbulb className="h-4 w-4 text-teal-700" />
              )}
            </span>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-slate-900 truncate">
                {viewerRole === "patient"
                  ? activeTab === "knowledge_graph"
                    ? "My Knowledge Graph"
                    : "My Recommendations"
                  : !canViewKnowledgeGraph
                  ? "My Recommendations"
                  : activeTab === "knowledge_graph"
                  ? "Patient Evidence & Knowledge Graph"
                  : recommendationMode === "personalized"
                  ? "Recommendations & Evidence"
                  : "Patient Recommendations"}
              </h2>
              <p className="text-xs font-medium text-slate-500 truncate">
                {viewerRole === "patient"
                  ? activeTab === "knowledge_graph"
                    ? "Your health profile & reviewed clinical concepts"
                    : recommendationMode === "personalized"
                    ? "Live health-data suggestions"
                    : "Doctor-Approved Guidance"
                  : !canViewKnowledgeGraph
                  ? recommendationMode === "personalized"
                    ? "Live health-data suggestions"
                    : "Doctor-Approved Guidance"
                  : activeTab === "knowledge_graph"
                  ? "Neo4j Aura concepts & glycemic signals"
                  : recommendationMode === "personalized"
                  ? "Health data, Digital Twin & reviewed graph context"
                  : "Clinician & Patient Workspace"}
              </p>
            </div>
          </div>

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Hide sidebar"
              className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 transition"
            >
              <PanelRightClose size={18} />
            </button>
          )}
        </div>

        {/* Tab Switcher: Only displayed when doctor has permission to view knowledge graph */}
        {canViewKnowledgeGraph && (
          <div className="mt-3.5 flex rounded-xl bg-slate-100 p-1 text-xs font-semibold text-slate-600">
            <button
              type="button"
              onClick={() => setActiveTab("recommendations")}
              className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg py-2 transition ${
                activeTab === "recommendations"
                  ? "bg-white text-teal-800 shadow-sm font-bold"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Lightbulb className="h-3.5 w-3.5 text-teal-600" />
              <span>Recommendations</span>
              {recommendations.length > 0 && (
                <span className="rounded-full bg-teal-100 px-1.5 py-0.5 text-xs font-bold text-teal-800">
                  {recommendations.length}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("knowledge_graph")}
              className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg py-2 transition ${
                activeTab === "knowledge_graph"
                  ? "bg-white text-purple-800 shadow-sm font-bold"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Share2 className="h-3.5 w-3.5 text-purple-600" />
              <span>Knowledge Graph</span>
            </button>
          </div>
        )}

        {/* ============================================================== */}
        {/* TAB 1: RECOMMENDATIONS (DEFAULT & ONLY VIEW FOR PATIENT) */}
        {/* ============================================================== */}
        {activeTab === "recommendations" && (
          <div className="mt-4 space-y-3.5">
            {/* Header / Filter bar */}
            <div className="flex flex-col gap-2.5">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600">
                  {recommendationMode === "personalized" ? (
                    <Sparkles className="h-3.5 w-3.5 text-teal-600" />
                  ) : (
                    <ShieldCheck className="h-3.5 w-3.5 text-teal-600" />
                  )}
                  {recommendationMode === "personalized"
                    ? "Updated from your data"
                    : "Approved by Care Team"}
                </span>
                <span className="text-xs font-medium text-slate-400">
                  {filteredRecommendations.length} of {recommendations.length}{" "}
                  {recommendations.length === 1 ? "item" : "items"}
                </span>
              </div>
              {recommendationMode === "personalized" && recommendationsUpdatedAt && (
                <p className="-mt-1 text-xs text-slate-400">
                  Last recalculated {recommendationsUpdatedAt}
                </p>
              )}

              {/* Search input if multiple recommendations */}
              {recommendations.length > 2 && (
                <div className="relative">
                  <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-2.5 pointer-events-none" />
                  <input
                    type="text"
                    value={recSearch}
                    onChange={(e) => setRecSearch(e.target.value)}
                    placeholder="Search recommendations…"
                    aria-label="Search recommendations"
                    className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-xl placeholder-slate-400 text-slate-700 focus:outline-none focus:ring-1 focus:ring-teal-500 focus:bg-white transition"
                  />
                </div>
              )}

              {/* Category Filter Chips */}
              {recCategories.length > 1 && (
                <div className="flex flex-wrap gap-1">
                  <button
                    type="button"
                    onClick={() => setRecCategoryFilter("all")}
                    className={`rounded-lg px-2 py-0.5 text-xs font-semibold transition ${
                      recCategoryFilter === "all"
                        ? "bg-teal-700 text-white"
                        : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                    }`}
                  >
                    All
                  </button>
                  {recCategories.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setRecCategoryFilter(cat)}
                      className={`rounded-lg px-2 py-0.5 text-xs font-semibold transition ${
                        recCategoryFilter === cat
                          ? "bg-teal-700 text-white"
                          : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Recommendations List */}
            {filteredRecommendations.length > 0 ? (
              <div
                className={`space-y-3 overflow-y-auto pr-1 ${
                  isExtended
                    ? "max-h-[640px] grid grid-cols-1 md:grid-cols-2 gap-3 space-y-0"
                    : "max-h-[520px]"
                }`}
              >
                {filteredRecommendations.map((rec) => {
                  const isExpanded = !!expandedRecs[rec.id];
                  return (
                    <article
                      key={rec.id}
                      className="rounded-2xl border border-teal-100/90 bg-teal-50/20 p-3.5 transition hover:border-teal-300 hover:bg-teal-50/40"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <span className="rounded-full bg-teal-100/70 px-2 py-0.5 text-xs font-bold text-teal-800">
                          {rec.category || "Clinical"}
                        </span>
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                          {recommendationMode === "personalized" ? (
                            <Sparkles className="h-3 w-3" />
                          ) : (
                            <CheckCircle2 className="h-3 w-3" />
                          )}
                          {recommendationMode === "personalized" ? "Data-based" : "Approved"}
                        </span>
                      </div>

                      <h3 className="mt-2 text-xs font-bold text-slate-900 leading-snug">
                        {rec.title}
                      </h3>
                      <p className="mt-1.5 text-xs text-slate-600 leading-relaxed">
                        {rec.patientMessage}
                      </p>

                      {isExpanded &&
                        (rec.rationale ||
                          rec.timing ||
                          rec.basis?.length ||
                          rec.knowledgeLinks?.length) && (
                          <div className="mt-2.5 rounded-xl border border-slate-200/80 bg-white p-2.5 text-xs leading-relaxed text-slate-600">
                            {rec.timing && (
                              <>
                                <p className="font-semibold text-slate-700">When:</p>
                                <p className="mt-0.5 text-slate-500">{rec.timing}</p>
                              </>
                            )}
                            {rec.rationale && (
                              <>
                                <p className="mt-1.5 font-semibold text-slate-700">
                                  {recommendationMode === "personalized"
                                    ? "Why it is suggested:"
                                    : "Clinical rationale:"}
                                </p>
                                <p className="mt-0.5 text-slate-500">{rec.rationale}</p>
                              </>
                            )}
                            {!!rec.basis?.length && (
                              <ul className="mt-1.5 list-disc space-y-0.5 pl-4 text-slate-500">
                                {rec.basis.map((item, index) => (
                                  <li key={`${rec.id}-basis-${index}`}>{item}</li>
                                ))}
                              </ul>
                            )}
                            {!!rec.knowledgeLinks?.length && (
                              <p className="mt-1.5 text-purple-700">
                                Related to {rec.knowledgeLinks.length} reviewed Knowledge Graph
                                relationship{rec.knowledgeLinks.length === 1 ? "" : "s"}.
                              </p>
                            )}
                            {rec.priority && (
                              <p className="mt-1 text-xs font-medium text-teal-700">
                                Priority: {rec.priority}
                              </p>
                            )}
                          </div>
                        )}

                      <div className="mt-3 flex items-center justify-between border-t border-teal-100/60 pt-2 text-xs text-slate-400">
                        <span>
                          {recommendationMode === "personalized"
                            ? "Updates with your forecast"
                            : "Shared by your care team"}
                        </span>
                        <button
                          type="button"
                          onClick={() => toggleRecExpand(rec.id)}
                          className="inline-flex items-center gap-0.5 font-semibold text-teal-700 hover:text-teal-900"
                        >
                          {isExpanded ? "Less" : "Details"}
                          {isExpanded ? (
                            <ChevronUp className="h-3 w-3" />
                          ) : (
                            <ChevronDown className="h-3 w-3" />
                          )}
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-200 bg-slate-50/50 py-10 px-4 text-center">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-50 text-teal-600">
                  <Lightbulb className="h-5 w-5" />
                </div>
                <h3 className="mt-3 text-xs font-bold text-slate-800">No recommendations yet</h3>
                <p className="mt-1 text-xs leading-relaxed text-slate-500">
                  When your clinician reviews your glucose levels and publishes advice, it will
                  appear here.
                </p>
              </div>
            )}

            {doctorControlsSlot && (
              <div className="rounded-2xl border border-clinical-border bg-clinical-ground/60 p-3">
                {doctorControlsSlot}
              </div>
            )}

            {pendingReviewNotice && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-900">
                {pendingReviewNotice}
              </div>
            )}

            <div className="rounded-xl bg-slate-50 border border-slate-100 p-2.5 text-xs leading-relaxed text-slate-600 flex items-start gap-2">
              <Info className="h-3.5 w-3.5 text-teal-600 shrink-0 mt-0.5" />
              <span>
                {recommendationMode === "personalized"
                  ? "These automated suggestions are generated from recorded glucose data and forecasts. Confirm any care changes with your clinician."
                  : "These items are agreed upon with your clinician to support daily lifestyle and glucose monitoring."}
              </span>
            </div>
          </div>
        )}

        {/* ============================================================== */}
        {/* TAB 2: UNIFIED PATIENT EVIDENCE & KG (DOCTOR OR READ-ONLY PATIENT) */}
        {/* ============================================================== */}
        {activeTab === "knowledge_graph" && canViewKnowledgeGraph && (
          <PatientKnowledgeGraphPanel
            patient={patient}
            patientId={patientId}
            viewerRole={viewerRole}
            isExtended={isExtended}
            onToggleExtend={() => setIsExtended((prev) => !prev)}
            refreshTrigger={kgRefreshTrigger}
            onDraftRecommendation={
              viewerRole === "doctor" && onDraftRecommendation
                ? handleDraftFromEvidence
                : undefined
            }
          />
        )}
      </div>
    </aside>
  );
}

export default PatientRightSidebar;
