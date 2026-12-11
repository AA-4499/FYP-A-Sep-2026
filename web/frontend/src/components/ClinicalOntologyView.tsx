import React, { useEffect, useMemo, useRef, useState } from "react";
import cytoscape, { type Core, type ElementDefinition } from "cytoscape";
import {
  ArrowRight,
  BookOpen,
  ClipboardList,
  ExternalLink,
  FilePlus2,
  Maximize2,
  Network,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Workflow,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { getSupabaseClient } from "../lib/supabase";
import { getKnowledgeGraphApiUrl } from "../lib/knowledgeGraphApi";
import { KnowledgeGraphChangesView } from "./KnowledgeGraphChangesView";

export type OntologyTabId = "concepts" | "sources" | "changes";

type ClinicalNode = {
  id: string;
  name: string;
  category: string;
  description: string;
  sourceRefs: string[];
  scope: string;
  schemaVersion: string;
};

type ClinicalEdge = {
  id: string;
  source: string;
  target: string;
  sourceName: string;
  targetName: string;
  predicate: string;
  label: string;
  sourceRefs: string[];
  evidenceNote: string;
  evidenceStatus: string;
  evidenceType: string;
  scope: string;
  schemaVersion: string;
};

type ClinicalGraphResponse = {
  source: string;
  scope: string;
  stats: { totalNodes: number; totalEdges: number; reviewedEdges: number; candidateEdges: number };
  nodes: ClinicalNode[];
  edges: ClinicalEdge[];
};

type LiteratureSource = {
  ref: string;
  authors: string;
  title: string;
  publication: string;
  year: number | null;
  details?: string | null;
  doi?: string | null;
  url?: string | null;
  kind?: string | null;
  v1_usage?: string | null;
  note?: string | null;
  projectCitationAsSupplied?: string | null;
  firstPublishedOnlineYear?: number | null;
};

type LiteratureSourcesResponse = {
  source: string;
  version: string;
  sha256: string;
  totalReferences: number;
  references: LiteratureSource[];
};

async function requestOntologyApi<T>(path: string, signal?: AbortSignal): Promise<T> {
  const client = getSupabaseClient();
  if (!client) {
    throw new Error("Supabase authentication is not configured. Sign in with an authorised Doctor account.");
  }
  const { data, error } = await client.auth.getSession();
  if (error) throw new Error(error.message);
  if (!data.session) {
    throw new Error("Sign in with an authorised Doctor account to view the shared clinical ontology.");
  }
  const apiBase = getKnowledgeGraphApiUrl();
  const response = await fetch(apiBase + path, {
    method: "GET",
    signal,
    headers: {
      Authorization: "Bearer " + data.session.access_token,
      Accept: "application/json",
    },
  });
  const contentType = response.headers.get("content-type") || "";
  const payload = contentType.includes("application/json") ? await response.json() : {};
  if (!response.ok) {
    const detail = typeof payload.error === "string" ? payload.error : "Request failed (" + response.status + ").";
    throw new Error(detail);
  }
  return payload as T;
}

function conceptGroup(name: string, category: string): string {
  const value = (category + " " + name).toLowerCase();
  if (/disease|condition|complication|diabetes|hypoglyc|hyperglyc|clinical state|crisis/.test(value)) return "condition";
  if (/monitor|metric|measurement|hba1c|glucose|cgm|cbg|c-peptide|indicator|egfr|bmi/.test(value)) return "monitoring";
  if (/treatment|medication|insulin|lifestyle|nutrition|diet|exercise|activity|management|therapy|risk factor/.test(value)) return "care";
  return "concept";
}

export const ClinicalOntologyView: React.FC = () => {
  const graphContainerRef = useRef<HTMLDivElement | null>(null);
  const cyRef = useRef<Core | null>(null);
  const [activeTab, setActiveTab] = useState<OntologyTabId>("concepts");
  const [clinicalGraph, setClinicalGraph] = useState<ClinicalGraphResponse | null>(null);
  const [clinicalGraphLoading, setClinicalGraphLoading] = useState(false);
  const [clinicalGraphError, setClinicalGraphError] = useState("");
  const [sources, setSources] = useState<LiteratureSourcesResponse | null>(null);
  const [sourcesLoading, setSourcesLoading] = useState(false);
  const [sourcesError, setSourcesError] = useState("");
  const [sourceSearch, setSourceSearch] = useState("");
  const [selectedNodeId, setSelectedNodeId] = useState("");
  const [search, setSearch] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);
  const [proposalSeedConcept, setProposalSeedConcept] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    setClinicalGraphLoading(true);
    setClinicalGraphError("");
    void requestOntologyApi<ClinicalGraphResponse>("/api/doctor/knowledge-graph", controller.signal)
      .then((result) => {
        if (!active) return;
        if (!Array.isArray(result.nodes) || !Array.isArray(result.edges)) {
          throw new Error("The clinical ontology response has an unexpected structure.");
        }
        setClinicalGraph(result);
      })
      .catch((error: unknown) => {
        if (!active || controller.signal.aborted) return;
        setClinicalGraph(null);
        setClinicalGraphError(error instanceof Error ? error.message : "The shared clinical ontology could not be loaded.");
      })
      .finally(() => {
        if (active && !controller.signal.aborted) setClinicalGraphLoading(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [refreshKey]);

  useEffect(() => {
    if (activeTab !== "sources") return undefined;
    const controller = new AbortController();
    let active = true;
    setSourcesLoading(true);
    setSourcesError("");
    void requestOntologyApi<LiteratureSourcesResponse>("/api/doctor/knowledge-graph/sources", controller.signal)
      .then((result) => {
        if (!active) return;
        if (!Array.isArray(result.references) || result.references.length !== result.totalReferences) {
          throw new Error("The literature source response has an unexpected structure.");
        }
        setSources(result);
      })
      .catch((error: unknown) => {
        if (!active || controller.signal.aborted) return;
        setSources(null);
        setSourcesError(error instanceof Error ? error.message : "The literature bibliography could not be loaded.");
      })
      .finally(() => {
        if (active && !controller.signal.aborted) setSourcesLoading(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [activeTab, refreshKey]);

  const nodes = useMemo(
    () =>
      (clinicalGraph?.nodes || []).map((node) => ({
        id: node.id,
        label: node.name,
        category: node.category || "Clinical concept",
        description: node.description || "No description is stored for this concept.",
        details: [
          { label: "Category", value: node.category || "Uncategorised" },
          { label: "Source references", value: (node.sourceRefs || []).join(", ") || "Not recorded" },
          { label: "Scope", value: node.scope || "Type 2 Diabetes" },
          { label: "Schema version", value: node.schemaVersion || "t2dm-medical-kg-v1" },
        ],
      })),
    [clinicalGraph],
  );

  const edges = useMemo(
    () =>
      (clinicalGraph?.edges || []).map((edge) => ({
        id: edge.id,
        source: edge.source,
        target: edge.target,
        label: edge.label || edge.predicate.toLowerCase().replace(/_/g, " "),
        status: edge.evidenceStatus || "unspecified",
        sourceRefs: edge.sourceRefs || [],
        evidenceNote: edge.evidenceNote || "",
      })),
    [clinicalGraph],
  );

  const filteredNodes = useMemo(() => {
    const query = search.trim().toLowerCase();
    return query
      ? nodes.filter((node) => (node.label + " " + node.category).toLowerCase().includes(query))
      : nodes;
  }, [nodes, search]);

  const visibleIds = useMemo(() => new Set(filteredNodes.map((node) => node.id)), [filteredNodes]);
  const visibleEdges = useMemo(
    () => edges.filter((edge) => visibleIds.has(edge.source) && visibleIds.has(edge.target)),
    [edges, visibleIds],
  );
  const selectedNode =
    filteredNodes.find((node) => node.id === selectedNodeId) ||
    filteredNodes[0] ||
    nodes.find((node) => node.id === selectedNodeId) ||
    nodes[0];
  const connectedEdges = selectedNode
    ? edges.filter((edge) => edge.source === selectedNode.id || edge.target === selectedNode.id)
    : [];

  useEffect(() => {
    if (activeTab !== "concepts" || !graphContainerRef.current) return undefined;
    const elements: ElementDefinition[] = [
      ...nodes.map((node) => ({
        data: {
          id: node.id,
          label: node.label,
          group: conceptGroup(node.label, node.category),
        },
      })),
      ...edges.map((edge) => ({
        data: {
          id: edge.id,
          source: edge.source,
          target: edge.target,
          label: edge.label,
          status: edge.status,
        },
      })),
    ];
    const cy = cytoscape({
      container: graphContainerRef.current,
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
            padding: "12px",
            label: "data(label)",
            color: "#0f172a",
            "font-size": 10,
            "font-weight": 600,
            "text-wrap": "wrap",
            "text-max-width": "105px",
            "text-valign": "center",
            "text-halign": "center",
          },
        },
        { selector: 'node[group = "condition"]', style: { "background-color": "#fff7ed", "border-color": "#fdba74", color: "#9a3412" } },
        { selector: 'node[group = "monitoring"]', style: { "background-color": "#ecfeff", "border-color": "#67e8f9", color: "#155e75" } },
        { selector: 'node[group = "care"]', style: { "background-color": "#f0fdf4", "border-color": "#86efac", color: "#166534" } },
        { selector: "node.is-selected", style: { "border-color": "#0d9488", "border-width": 4, "overlay-color": "#14b8a6", "overlay-opacity": 0.13, "overlay-padding": 6 } },
        {
          selector: "edge",
          style: {
            width: 1.4,
            "line-color": "#cbd5e1",
            "target-arrow-color": "#94a3b8",
            "target-arrow-shape": "triangle",
            "curve-style": "bezier",
            label: "data(label)",
            "font-size": 7,
            color: "#64748b",
            "text-rotation": "autorotate",
            "text-background-color": "#ffffff",
            "text-background-opacity": 0.9,
            "text-background-padding": "2px",
          },
        },
        { selector: 'edge[status = "candidate_for_review"]', style: { "line-style": "dashed", "line-color": "#f59e0b", "target-arrow-color": "#f59e0b" } },
        { selector: 'edge[status = "reviewed"]', style: { "line-color": "#0f766e", "target-arrow-color": "#0f766e" } },
      ],
      layout: { name: "cose", animate: false, fit: true, padding: 30, nodeRepulsion: 8500, idealEdgeLength: 115, gravity: 0.25, numIter: 500 },
      minZoom: 0.4,
      maxZoom: 2.4,
      wheelSensitivity: 0.18,
    });
    cyRef.current = cy;
    cy.on("tap", "node", (event) => setSelectedNodeId(event.target.id()));
    return () => {
      cy.destroy();
      cyRef.current = null;
    };
  }, [activeTab, nodes, edges]);

  useEffect(() => {
    const cy = cyRef.current;
    if (!cy || activeTab !== "concepts") return;
    cy.nodes().forEach((node) => {
      const show = visibleIds.has(node.id());
      node.style("display", show ? "element" : "none");
    });
    cy.edges().forEach((edge) => {
      const show = visibleIds.has(edge.data("source")) && visibleIds.has(edge.data("target"));
      edge.style("display", show ? "element" : "none");
    });
    const visible = cy.elements().filter((element) => element.style("display") !== "none");
    if (visible.length) cy.fit(visible, 32);
  }, [activeTab, search, visibleIds, nodes, edges]);

  useEffect(() => {
    const cy = cyRef.current;
    if (!cy || activeTab !== "concepts") return;
    cy.nodes().removeClass("is-selected");
    const activeId = selectedNode?.id || "";
    if (activeId && visibleIds.has(activeId)) {
      cy.getElementById(activeId).addClass("is-selected");
    }
  }, [activeTab, visibleIds, selectedNode?.id]);

  const filteredSources = useMemo(() => {
    const query = sourceSearch.trim().toLocaleLowerCase();
    if (!sources || !query) return sources?.references ?? [];
    return sources.references.filter((source) =>
      [source.ref, source.authors, source.title, source.publication, source.year, source.doi, source.kind, source.v1_usage].some(
        (value) => String(value ?? "").toLocaleLowerCase().includes(query),
      ),
    );
  }, [sources, sourceSearch]);

  const sourceUsage = useMemo(() => {
    const result = new Map<string, { concepts: string[]; relationships: string[] }>();
    for (const source of sources?.references ?? []) result.set(source.ref, { concepts: [], relationships: [] });
    for (const node of clinicalGraph?.nodes ?? []) {
      for (const ref of node.sourceRefs ?? []) {
        const item = result.get(ref);
        if (item && !item.concepts.includes(node.name)) item.concepts.push(node.name);
      }
    }
    for (const edge of clinicalGraph?.edges ?? []) {
      for (const ref of edge.sourceRefs ?? []) {
        const item = result.get(ref);
        const label = edge.sourceName + " —" + edge.predicate + "→ " + edge.targetName;
        if (item && !item.relationships.includes(label)) item.relationships.push(label);
      }
    }
    return result;
  }, [sources, clinicalGraph]);

  const currentLoading = activeTab === "concepts" ? clinicalGraphLoading : activeTab === "sources" ? sourcesLoading : false;
  const currentError = activeTab === "concepts" ? clinicalGraphError : activeTab === "sources" ? sourcesError : "";

  const zoomBy = (factor: number) => {
    const cy = cyRef.current;
    if (!cy) return;
    const minZoom = typeof cy.minZoom === "function" ? cy.minZoom() : 0.4;
    const maxZoom = typeof cy.maxZoom === "function" ? cy.maxZoom() : 2.4;
    const next = Math.max(minZoom, Math.min(maxZoom, cy.zoom() * factor));
    if (typeof cy.width === "function" && typeof cy.height === "function") {
      cy.zoom({ level: next, renderedPosition: { x: cy.width() / 2, y: cy.height() / 2 } });
    } else {
      cy.zoom(next);
    }
  };

  const handleFitGraphView = () => {
    const cy = cyRef.current;
    if (!cy) return;
    cy.fit(cy.elements(":visible"), 32);
  };

  const handleResetGraphView = () => {
    setSearch("");
    setSelectedNodeId(nodes[0]?.id || "");
    const cy = cyRef.current;
    if (cy) {
      cy.nodes().style("display", "element");
      cy.edges().style("display", "element");
      cy.fit(cy.elements(), 32);
    }
  };

  return (
    <section className="space-y-5" data-testid="clinical-ontology-view">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-teal-200 bg-teal-50 px-2.5 py-1 text-xs font-bold text-teal-800">
              <Network className="h-3.5 w-3.5" />
              Shared Clinical Ontology
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700">
              <ShieldCheck className="h-3.5 w-3.5 text-teal-700" />
              Proposal-first governance · No PHI stored
            </span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">Clinical Ontology</h1>
          <p className="mt-1 max-w-2xl text-sm leading-6 text-slate-500">
            Explore reusable Type 2 Diabetes clinical concepts in Neo4j Aura, inspect peer-reviewed literature citations, and submit governed ontology change proposals. For patient-specific graphs and evidence analysis, open a patient workspace.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setRefreshKey((value) => value + 1)}
            disabled={currentLoading}
            className="inline-flex items-center gap-2 rounded-xl border border-teal-200 bg-teal-50 px-4 py-2.5 text-xs font-semibold text-teal-800 hover:bg-teal-100 disabled:opacity-50"
          >
            <RefreshCw className={"h-4 w-4 " + (currentLoading ? "motion-safe:animate-spin" : "")} />
            Refresh ontology
          </button>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <span className="text-xs font-semibold text-slate-400">Clinical concepts</span>
          <p className="mt-2 text-2xl font-bold text-slate-900">{clinicalGraph?.stats.totalNodes ?? 0}</p>
          <p className="mt-1 text-xs text-slate-500">Reusable :MedicalConcept nodes in Aura</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <span className="text-xs font-semibold text-slate-400">Ontology relationships</span>
          <p className="mt-2 text-2xl font-bold text-slate-900">{clinicalGraph?.stats.totalEdges ?? 0}</p>
          <p className="mt-1 text-xs text-slate-500">
            {clinicalGraph?.stats.reviewedEdges ?? 0} reviewed · {clinicalGraph?.stats.candidateEdges ?? 0} candidates
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <span className="text-xs font-semibold text-slate-400">Governance mode</span>
          <p className="mt-2 text-base font-bold text-teal-900">Proposal &amp; Review</p>
          <p className="mt-1 text-xs text-slate-500">All clinician updates go through audited review</p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200" role="tablist" aria-label="Clinical ontology sections">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "concepts"}
          onClick={() => setActiveTab("concepts")}
          className={
            "inline-flex items-center gap-2 border-b-2 px-4 py-3 text-sm font-semibold " +
            (activeTab === "concepts" ? "border-teal-600 text-teal-800" : "border-transparent text-slate-500 hover:text-slate-800")
          }
        >
          <Network className="h-4 w-4" />
          Clinical Concepts
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "sources"}
          onClick={() => setActiveTab("sources")}
          className={
            "inline-flex items-center gap-2 border-b-2 px-4 py-3 text-sm font-semibold " +
            (activeTab === "sources" ? "border-teal-600 text-teal-800" : "border-transparent text-slate-500 hover:text-slate-800")
          }
        >
          <BookOpen className="h-4 w-4" />
          Literature Sources
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "changes"}
          onClick={() => setActiveTab("changes")}
          className={
            "inline-flex items-center gap-2 border-b-2 px-4 py-3 text-sm font-semibold " +
            (activeTab === "changes" ? "border-teal-600 text-teal-800" : "border-transparent text-slate-500 hover:text-slate-800")
          }
        >
          <ClipboardList className="h-4 w-4" />
          Change Proposals
        </button>
      </div>

      {currentError && (
        <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
          {currentError}
        </div>
      )}

      {activeTab === "changes" ? (
        <KnowledgeGraphChangesView
          initialConceptName={proposalSeedConcept}
          onClearInitialConcept={() => setProposalSeedConcept("")}
          onGraphSynced={() => setRefreshKey((v) => v + 1)}
        />
      ) : activeTab === "sources" ? (
        <div className="space-y-4">
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-slate-900">Literature source registry</h2>
                <p className="mt-1 max-w-3xl text-xs leading-5 text-slate-500">
                  Full citation metadata resolved from the checked-in project bibliography. Source IDs are matched against the sourceRefs stored on shared clinical concepts and relationships.
                </p>
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-600">
                <BookOpen className="h-3.5 w-3.5" /> Read only
              </span>
            </div>
            <label className="relative mt-4 block">
              <Search className="absolute left-3 top-3 h-3.5 w-3.5 text-slate-400" />
              <input
                value={sourceSearch}
                onChange={(event) => setSourceSearch(event.target.value)}
                placeholder="Search reference ID, author, title, journal, DOI or source type…"
                className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-9 pr-3 text-sm outline-none focus:border-teal-500"
              />
            </label>
            {sources && (
              <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
                <span>{sources.totalReferences} bibliography entries</span>
                <span>Registry version {sources.version}</span>
                <span className="break-all">SHA-256 {sources.sha256}</span>
              </div>
            )}
          </section>
          {sourcesLoading && (
            <div role="status" className="rounded-2xl border border-slate-200 bg-white p-5 text-sm text-slate-500">
              Loading literature sources…
            </div>
          )}
          {sources && !sourcesLoading && (
            <div className="space-y-3">
              <p className="text-xs text-slate-500">
                {filteredSources.length} of {sources.totalReferences} sources shown
              </p>
              {filteredSources.map((source) => {
                const usage = sourceUsage.get(source.ref) ?? { concepts: [], relationships: [] };
                const publisherUrl = source.url || (source.doi ? "https://doi.org/" + source.doi : "");
                return (
                  <article key={source.ref} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded-md bg-slate-100 px-2 py-1 text-xs font-bold text-slate-700">{source.ref}</span>
                          {source.kind && <span className="text-xs text-slate-500">{source.kind}</span>}
                        </div>
                        <h3 className="mt-2 text-sm font-bold leading-6 text-slate-900">{source.title}</h3>
                        <p className="mt-1 text-xs leading-5 text-slate-600">{source.authors}</p>
                        <p className="mt-1 text-xs leading-5 text-slate-500">
                          {source.publication}
                          {source.year ? " · " + source.year : ""}
                          {source.details ? " · " + source.details : ""}
                        </p>
                      </div>
                      {publisherUrl && (
                        <a
                          href={publisherUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex shrink-0 items-center gap-1.5 text-xs font-semibold text-teal-700 hover:underline"
                        >
                          Open source <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      )}
                    </div>
                    <div className="mt-4 grid gap-3 sm:grid-cols-2">
                      <div className="rounded-xl bg-slate-50 p-3">
                        <p className="text-xs font-semibold tracking-wide text-slate-500">DOI</p>
                        <p className="mt-1 break-all text-xs text-slate-700">{source.doi || "Not recorded"}</p>
                      </div>
                      <div className="rounded-xl bg-slate-50 p-3">
                        <p className="text-xs font-semibold tracking-wide text-slate-500">KG v1 usage</p>
                        <p className="mt-1 text-xs text-slate-700">
                          {source.v1_usage ? source.v1_usage.replace(/_/g, " ") : "Not specified"}
                        </p>
                      </div>
                    </div>
                    {source.note && (
                      <p className="mt-3 rounded-xl border border-amber-100 bg-amber-50/60 p-3 text-xs leading-5 text-slate-700">
                        {source.note}
                      </p>
                    )}
                    {source.projectCitationAsSupplied && (
                      <p className="mt-3 text-xs leading-5 text-slate-500">
                        Project citation as supplied: {source.projectCitationAsSupplied}
                      </p>
                    )}
                    <div className="mt-4 border-t border-slate-100 pt-3">
                      <div className="flex flex-wrap gap-4 text-xs text-slate-500">
                        <span>{usage.concepts.length} concepts reference this source</span>
                        <span>{usage.relationships.length} relationships reference this source</span>
                      </div>
                      {usage.concepts.length > 0 && (
                        <p className="mt-2 text-xs leading-5 text-slate-600">
                          <span className="font-semibold">Concepts:</span> {usage.concepts.join(" · ")}
                        </p>
                      )}
                      {usage.relationships.length > 0 && (
                        <p className="mt-2 text-xs leading-5 text-slate-600">
                          <span className="font-semibold">Relationships:</span> {usage.relationships.slice(0, 8).join(" · ")}
                          {usage.relationships.length > 8 ? " · …" : ""}
                        </p>
                      )}
                      {usage.concepts.length === 0 && usage.relationships.length === 0 && (
                        <p className="mt-2 text-xs text-slate-500">
                          No matching sourceRefs were found in the graph response currently loaded.
                        </p>
                      )}
                    </div>
                  </article>
                );
              })}
              {filteredSources.length === 0 && (
                <div className="rounded-2xl border border-dashed border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
                  No sources match this search.
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.7fr)_minmax(280px,0.8fr)]">
          <section className="min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="flex flex-col gap-3 border-b border-slate-100 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-sm font-bold text-slate-900">Shared Type 2 Diabetes concept graph</h2>
                <p className="mt-1 text-xs leading-5 text-slate-500">
                  Solid teal edges denote reviewed evidence; dashed amber edges denote candidate relationships awaiting curation.
                </p>
              </div>
              <label className="relative block">
                <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
                <input
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Filter clinical concepts…"
                  aria-label="Filter clinical concepts"
                  className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-8 pr-3 text-xs outline-none focus:border-teal-500 sm:w-56"
                />
              </label>
            </div>
            <div className="relative">
              <div
                ref={graphContainerRef}
                role="img"
                aria-label="Interactive shared clinical concept graph"
                className="h-[450px] w-full bg-slate-50/70 sm:h-[520px]"
              />
              <div className="absolute top-3 right-3 z-10 flex items-center gap-1 rounded-xl border border-slate-200/90 bg-white/95 p-1 shadow-sm backdrop-blur-sm">
                <button
                  type="button"
                  onClick={() => zoomBy(1.25)}
                  aria-label="Zoom in"
                  title="Zoom in"
                  className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition"
                >
                  <ZoomIn className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => zoomBy(0.8)}
                  aria-label="Zoom out"
                  title="Zoom out"
                  className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition"
                >
                  <ZoomOut className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={handleFitGraphView}
                  aria-label="Fit graph"
                  title="Fit graph"
                  className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition"
                >
                  <Maximize2 className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={handleResetGraphView}
                  aria-label="Reset graph"
                  title="Reset graph"
                  className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>
              </div>
              {(clinicalGraphLoading || nodes.length === 0) && (
                <div className="absolute inset-0 z-20 flex items-center justify-center bg-white/70 p-6 text-center text-sm text-slate-500">
                  {clinicalGraphLoading
                    ? "Loading clinical ontology…"
                    : "No clinical concepts were returned. Seed the shared clinical concept graph in Neo4j Aura."}
                </div>
              )}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 px-4 py-3">
              <span className="text-xs text-slate-500">
                {filteredNodes.length} concepts visible · {visibleEdges.length} connecting relationships
              </span>
              <button
                type="button"
                onClick={handleResetGraphView}
                className="text-xs font-semibold text-teal-800 hover:underline"
              >
                Reset view
              </button>
            </div>
          </section>

          <aside className="space-y-4">
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-start justify-between gap-2">
                <h2 className="text-base font-bold text-slate-900">{selectedNode?.label || "Select a concept"}</h2>
                {selectedNode && (
                  <button
                    type="button"
                    onClick={() => {
                      setProposalSeedConcept(selectedNode.label);
                      setActiveTab("changes");
                    }}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-teal-200 bg-teal-50 px-2.5 py-1 text-xs font-semibold text-teal-800 hover:bg-teal-100"
                  >
                    <FilePlus2 className="h-3.5 w-3.5" />
                    Propose update
                  </button>
                )}
              </div>
              <p className="mt-2 text-xs leading-5 text-slate-600">
                {selectedNode?.description || "Select a graph concept to inspect its definition and literature citations."}
              </p>
              <div className="mt-4 space-y-2">
                {(selectedNode?.details || []).map((detail) => (
                  <div key={detail.label} className="rounded-xl bg-slate-50 px-3 py-2.5">
                    <p className="text-xs font-medium text-slate-500">{detail.label}</p>
                    <p className="mt-1 break-words text-xs font-semibold text-slate-800">{detail.value}</p>
                  </div>
                ))}
              </div>
            </section>
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900">Connected relationships</h3>
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-bold text-slate-600">{connectedEdges.length}</span>
              </div>
              <div className="mt-3 max-h-80 space-y-2 overflow-y-auto pr-1">
                {connectedEdges.map((edge) => {
                  const otherId = edge.source === selectedNode?.id ? edge.target : edge.source;
                  const other = nodes.find((node) => node.id === otherId);
                  return (
                    <button
                      key={edge.id}
                      type="button"
                      onClick={() => {
                        setSelectedNodeId(otherId);
                        const cy = cyRef.current;
                        const element = cy?.getElementById(otherId);
                        if (cy && element && element.length > 0) {
                          cy.center(element);
                          cy.zoom(Math.min(1.1, cy.maxZoom()));
                        }
                      }}
                      className="flex w-full items-center justify-between gap-3 rounded-xl border border-slate-100 px-3 py-2.5 text-left transition hover:border-teal-200 hover:bg-teal-50/60"
                    >
                      <span className="min-w-0">
                        <span className="block text-xs font-semibold text-slate-800">{edge.label}</span>
                        <span className="mt-1 block truncate text-xs text-slate-500">{other?.label || otherId}</span>
                        <span
                          className={
                            "mt-1 inline-block rounded-full px-2 py-0.5 text-[10px] font-bold " +
                            (edge.status === "reviewed"
                              ? "bg-emerald-50 text-emerald-800"
                              : "bg-amber-50 text-amber-800")
                          }
                        >
                          {edge.status.replace(/_/g, " ")}
                        </span>
                        {edge.sourceRefs.length > 0 && (
                          <span className="mt-1 block text-xs text-slate-500">Sources: {edge.sourceRefs.join(", ")}</span>
                        )}
                        {edge.evidenceNote && (
                          <span className="mt-1 block text-xs leading-4 text-slate-500">{edge.evidenceNote}</span>
                        )}
                      </span>
                      <ArrowRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                    </button>
                  );
                })}
                {connectedEdges.length === 0 && (
                  <p className="rounded-xl bg-slate-50 px-3 py-3 text-xs text-slate-500">
                    No relationships connect to this concept.
                  </p>
                )}
              </div>
            </section>
          </aside>
        </div>
      )}

      <div className="flex flex-col gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-xs leading-5 text-slate-500">
          <span className="font-semibold text-slate-700">Ontology boundary:</span> Neo4j Aura stores reusable clinical concepts only. Direct unguarded mutations are disabled; changes flow through audited proposals.
        </p>
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-400">
          <Workflow className="h-3.5 w-3.5" /> Neo4j Aura · Supabase Governance
        </span>
      </div>
    </section>
  );
};

export default ClinicalOntologyView;
