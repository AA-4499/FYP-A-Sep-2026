import React, { useEffect, useMemo, useState } from "react";
import { AlertCircle, BookOpen, CheckCircle2, Clock3, FilePlus2, RefreshCw, ShieldCheck } from "lucide-react";
import { getSupabaseClient } from "../lib/supabase";
import { getKnowledgeGraphApiUrl } from "../lib/knowledgeGraphApi";

type TargetType = "concept" | "relationship" | "source";
type Operation = "create" | "update" | "retire";
type Decision = "under_review" | "approved" | "rejected" | "changes_requested";

type Proposal = {
  id: string;
  submitted_by: string;
  target_type: TargetType;
  operation: Operation;
  target_key: string;
  proposed_payload: Record<string, unknown>;
  change_reason: string;
  status: string;
  reviewed_by?: string | null;
  review_note?: string | null;
  created_at: string;
};

type ProposalsResponse = { proposals: Proposal[]; canReview: boolean; canCurate?: boolean; userId: string };
type ReviewResponse = { proposal: Proposal; published?: boolean; neo4jSynced?: boolean };

export interface KnowledgeGraphChangesViewProps {
  initialConceptName?: string;
  onClearInitialConcept?: () => void;
  onGraphSynced?: () => void;
}

const ALLOWED_PREDICATES = [
  "ASSOCIATED_WITH",
  "RISK_FACTOR_FOR",
  "CONTRIBUTES_TO",
  "ASSESSES",
  "MONITORS",
  "MEASURES",
  "REGULATES",
  "USED_FOR_DIAGNOSIS_OF",
  "USED_IN_TREATMENT_OF",
  "INFORMS_MANAGEMENT_OF",
  "SUPPORTS_ASSESSMENT_OF",
  "SUPPORTS_CALCULATION_OF",
  "USED_TO_ASSESS",
  "ALTERNATIVE_MARKER_FOR",
  "IS_A",
] as const;

const inputClass = "mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-800 outline-none focus:border-teal-500";
const labelClass = "block text-xs font-semibold text-slate-600";

async function requestApi<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const client = getSupabaseClient();
  if (!client) throw new Error("Supabase authentication is not configured.");
  const { data, error } = await client.auth.getSession();
  if (error) throw new Error(error.message);
  if (!data.session) throw new Error("Sign in with an authorised account to manage KG proposals.");
  const base = getKnowledgeGraphApiUrl();
  if (!base) throw new Error("The Python backend is not configured.");
  const response = await fetch(base + path, {
    method,
    headers: {
      Authorization: "Bearer " + data.session.access_token,
      Accept: "application/json",
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(typeof payload.error === "string" ? payload.error : "Request failed (" + response.status + ").");
  return payload as T;
}

function cleanFields(source: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(source).filter(([, value]) =>
    value !== undefined && value !== null && value !== ""
  ));
}

function refsFromText(value: string): string[] {
  return value.split(/[,\s]+/).map(item => item.trim()).filter(Boolean);
}

function statusStyle(status: string): string {
  if (status === "approved") return "border-emerald-200 bg-emerald-50 text-emerald-800";
  if (status === "rejected") return "border-rose-200 bg-rose-50 text-rose-800";
  if (status === "changes_requested") return "border-amber-200 bg-amber-50 text-amber-800";
  return "border-slate-200 bg-slate-50 text-slate-700";
}

export function KnowledgeGraphChangesView({
  initialConceptName,
  onClearInitialConcept,
  onGraphSynced,
}: KnowledgeGraphChangesViewProps = {}) {
  const [targetType, setTargetType] = useState<TargetType>("relationship");
  const [operation, setOperation] = useState<Operation>("create");
  const [targetKey, setTargetKey] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [noticeTone, setNoticeTone] = useState<"success" | "warn">("success");
  const [syncStateByProposal, setSyncStateByProposal] = useState<Record<string, "synced" | "skipped">>({});
  const [canReview, setCanReview] = useState(false);
  const [currentUserId, setCurrentUserId] = useState("");
  const [proposals, setProposals] = useState<Proposal[]>([]);
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});

  const [concept, setConcept] = useState({ name: "", category: "", description: "", sourceRefs: "", scope: "Type 2 Diabetes" });
  const [relationship, setRelationship] = useState({ from: "", predicate: "ASSOCIATED_WITH", to: "", sourceRefs: "", evidenceNote: "", evidenceType: "literature" });
  const [source, setSource] = useState({ ref: "", authors: "", title: "", publication: "", year: "", doi: "", url: "", kind: "research article", note: "" });

  useEffect(() => {
    if (!initialConceptName) return;
    setTargetType("concept");
    setOperation("update");
    setTargetKey(initialConceptName);
    setConcept({ name: "", category: "", description: "", sourceRefs: "", scope: "" });
    onClearInitialConcept?.();
  }, [initialConceptName, onClearInitialConcept]);

  async function loadProposals() {
    setLoading(true);
    setError("");
    try {
      const result = await requestApi<ProposalsResponse>("/api/doctor/knowledge-graph/proposals");
      setProposals(Array.isArray(result.proposals) ? result.proposals : []);
      setCanReview(result.canReview === true);
      setCurrentUserId(result.userId || "");
    } catch (failure) {
      setProposals([]);
      setError(failure instanceof Error ? failure.message : "Proposals could not be loaded.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void loadProposals(); }, []);

  const proposedPayload = useMemo(() => {
    if (operation === "retire") return {};
    if (targetType === "concept") {
      const parsedRefs = refsFromText(concept.sourceRefs);
      return cleanFields({
        name: concept.name.trim(),
        category: concept.category.trim(),
        description: concept.description.trim(),
        sourceRefs: parsedRefs.length > 0 ? parsedRefs : undefined,
        scope: concept.scope.trim() || (operation === "create" ? "Type 2 Diabetes" : undefined),
      });
    }
    if (targetType === "relationship") {
      return cleanFields({
        from: relationship.from.trim(),
        relationship: relationship.predicate.trim(),
        to: relationship.to.trim(),
        sourceRefs: refsFromText(relationship.sourceRefs),
        evidenceNote: relationship.evidenceNote.trim(),
        evidenceType: relationship.evidenceType.trim(),
        scope: "Type 2 Diabetes",
        schemaVersion: "t2dm-medical-kg-v1",
      });
    }
    return cleanFields({
      ref: source.ref.trim(),
      authors: source.authors.trim(),
      title: source.title.trim(),
      publication: source.publication.trim(),
      year: source.year.trim() ? Number(source.year) : undefined,
      doi: source.doi.trim(),
      url: source.url.trim(),
      kind: source.kind.trim(),
      note: source.note.trim(),
    });
  }, [operation, targetType, concept, relationship, source]);

  async function submitProposal(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    setNoticeTone("success");
    const resolvedTargetKey =
      targetKey.trim() ||
      (targetType === "relationship" && relationship.from.trim() && relationship.to.trim()
        ? `${relationship.from.trim()}|${relationship.predicate.trim()}|${relationship.to.trim()}`
        : targetType === "concept"
        ? concept.name.trim()
        : source.ref.trim());
    try {
      await requestApi("/api/doctor/knowledge-graph/proposals", "POST", {
        targetType,
        operation,
        targetKey: resolvedTargetKey,
        proposedPayload,
        reason: reason.trim(),
      });
      setNotice("Your proposal was saved for review. The published graph was not changed.");
      setTargetKey("");
      setReason("");
      setConcept({ name: "", category: "", description: "", sourceRefs: "", scope: operation === "create" ? "Type 2 Diabetes" : "" });
      setRelationship({ from: "", predicate: "ASSOCIATED_WITH", to: "", sourceRefs: "", evidenceNote: "", evidenceType: "literature" });
      setSource({ ref: "", authors: "", title: "", publication: "", year: "", doi: "", url: "", kind: "research article", note: "" });
      await loadProposals();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "The proposal could not be submitted.");
    } finally {
      setBusy(false);
    }
  }

  async function decide(proposal: Proposal, decision: Decision) {
    const note = (reviewNotes[proposal.id] || "").trim();
    if (!note) {
      setError("Enter a review note before recording a decision.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    setNoticeTone("success");
    try {
      const response = await requestApi<ReviewResponse>(
        "/api/doctor/knowledge-graph/proposals/" + encodeURIComponent(proposal.id) + "/review",
        "POST",
        { decision, note },
      );
      if (decision === "approved") {
        if (response.neo4jSynced) {
          setNoticeTone("success");
          setNotice("Proposal approved and synced to Neo4j Aura.");
          setSyncStateByProposal(prev => ({ ...prev, [proposal.id]: "synced" }));
          onGraphSynced?.();
        } else if (proposal.target_type === "source") {
          setNoticeTone("success");
          setNotice("Literature source proposal approved and recorded in the governance log.");
        } else {
          setNoticeTone("warn");
          setNotice("Proposal approved in governance log, but Neo4j Aura sync was skipped or unavailable.");
          setSyncStateByProposal(prev => ({ ...prev, [proposal.id]: "skipped" }));
        }
      } else {
        setNoticeTone("success");
        setNotice("Review decision saved.");
      }
      await loadProposals();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "The review decision could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  const pendingCount = proposals.filter(item => ["submitted", "under_review", "changes_requested"].includes(item.status)).length;

  return (
    <div className="space-y-5">
      <section className="rounded-2xl border border-teal-100 bg-teal-50/70 p-4">
        <div className="flex items-start gap-3">
          <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-teal-700" />
          <div>
            <h2 className="text-sm font-bold text-teal-950">Proposal-first ontology governance</h2>
            <p className="mt-1 text-xs leading-5 text-teal-900">
              Doctors submit concept, relationship, and literature source proposals with supporting bibliography citations. An explicitly appointed KG reviewer verifies the evidence (self-review is blocked), and approved concept or relationship updates synchronize to Neo4j Aura.
            </p>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap gap-2 text-[10px] font-semibold">
          <span className="rounded-full border border-teal-200 bg-white px-2.5 py-1 text-teal-800">Draft proposals</span>
          <span className="rounded-full border border-teal-200 bg-white px-2.5 py-1 text-teal-800">Peer review required</span>
          <span className="rounded-full border border-teal-200 bg-white px-2.5 py-1 text-teal-800">Governed Aura sync on approval</span>
        </div>
      </section>

      {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"><AlertCircle className="mr-2 inline h-4 w-4" />{error}</div>}
      {notice && (
        <div
          role="status"
          className={
            "rounded-xl border p-3 text-sm " +
            (noticeTone === "warn"
              ? "border-amber-200 bg-amber-50 text-amber-900"
              : "border-emerald-200 bg-emerald-50 text-emerald-800")
          }
        >
          {noticeTone === "warn" ? (
            <AlertCircle className="mr-2 inline h-4 w-4" />
          ) : (
            <CheckCircle2 className="mr-2 inline h-4 w-4" />
          )}
          {notice}
        </div>
      )}

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900">Submit a change proposal</h2>
            <p className="mt-1 text-xs text-slate-500">The proposal will be stored separately from the published knowledge graph.</p>
          </div>
          <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[10px] font-semibold text-slate-600">Doctor access</span>
        </div>
        <form onSubmit={submitProposal} className="mt-4 space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="text-xs font-semibold text-slate-600">What are you changing?
              <select className={inputClass} value={targetType} onChange={e => setTargetType(e.target.value as TargetType)}>
                <option value="concept">Medical concept</option>
                <option value="relationship">Relationship</option>
                <option value="source">Literature source</option>
              </select>
            </label>
            <label className="text-xs font-semibold text-slate-600">Action
              <select
                className={inputClass}
                value={operation}
                onChange={e => {
                  const nextOp = e.target.value as Operation;
                  setOperation(nextOp);
                  if (nextOp === "create" && !concept.scope) {
                    setConcept(v => ({ ...v, scope: "Type 2 Diabetes" }));
                  } else if (nextOp === "update" && concept.scope === "Type 2 Diabetes") {
                    setConcept(v => ({ ...v, scope: "" }));
                  }
                }}
              >
                <option value="create">Propose new</option>
                <option value="update">Propose correction</option>
                <option value="retire">Propose retirement</option>
              </select>
            </label>
            <label className="text-xs font-semibold text-slate-600">Target key
              <input required={operation === "retire" || operation === "update"} className={inputClass} value={targetKey} onChange={e => setTargetKey(e.target.value)} placeholder={targetType === "concept" ? "e.g. Obesity" : targetType === "source" ? "e.g. [17]" : "From|PREDICATE|To"} />
            </label>
          </div>

          {operation !== "retire" && targetType === "concept" && (
            <div className="grid gap-3 sm:grid-cols-2">
              <label className={labelClass}>Concept name<input className={inputClass} value={concept.name} onChange={e => setConcept(v => ({ ...v, name: e.target.value }))} placeholder={operation === "update" ? "Leave blank to keep existing name" : "e.g. Postprandial Hyperglycemia"} /></label>
              <label className={labelClass}>Category<input className={inputClass} value={concept.category} onChange={e => setConcept(v => ({ ...v, category: e.target.value }))} placeholder="Disease, Measurement, Treatment…" /></label>
              <label className={labelClass + " sm:col-span-2"}>Description<textarea className={inputClass} rows={2} value={concept.description} onChange={e => setConcept(v => ({ ...v, description: e.target.value }))} /></label>
              <label className={labelClass}>Source IDs, comma separated<input className={inputClass} value={concept.sourceRefs} onChange={e => setConcept(v => ({ ...v, sourceRefs: e.target.value }))} placeholder={operation === "update" ? "Leave blank to preserve existing citations" : "[1], [17]"} /></label>
              <label className={labelClass}>Scope<input className={inputClass} value={concept.scope} onChange={e => setConcept(v => ({ ...v, scope: e.target.value }))} placeholder="Type 2 Diabetes" /></label>
            </div>
          )}

          {operation !== "retire" && targetType === "relationship" && (
            <div className="grid gap-3 sm:grid-cols-2">
              <label className={labelClass}>From concept<input className={inputClass} value={relationship.from} onChange={e => setRelationship(v => ({ ...v, from: e.target.value }))} /></label>
              <label className={labelClass}>Relationship predicate
                <select className={inputClass} value={relationship.predicate} onChange={e => setRelationship(v => ({ ...v, predicate: e.target.value }))}>
                  {ALLOWED_PREDICATES.map(pred => <option key={pred} value={pred}>{pred}</option>)}
                </select>
              </label>
              <label className={labelClass}>To concept<input className={inputClass} value={relationship.to} onChange={e => setRelationship(v => ({ ...v, to: e.target.value }))} /></label>
              <label className={labelClass}>Source IDs, comma separated<input className={inputClass} required value={relationship.sourceRefs} onChange={e => setRelationship(v => ({ ...v, sourceRefs: e.target.value }))} placeholder="[1], [17]" /></label>
              <label className={labelClass + " sm:col-span-2"}>Evidence note<textarea className={inputClass} required rows={3} value={relationship.evidenceNote} onChange={e => setRelationship(v => ({ ...v, evidenceNote: e.target.value }))} /></label>
            </div>
          )}

          {operation !== "retire" && targetType === "source" && (
            <div className="grid gap-3 sm:grid-cols-2">
              <label className={labelClass}>Reference ID<input className={inputClass} value={source.ref} onChange={e => setSource(v => ({ ...v, ref: e.target.value }))} placeholder="[17]" /></label>
              <label className={labelClass}>Authors<input className={inputClass} value={source.authors} onChange={e => setSource(v => ({ ...v, authors: e.target.value }))} /></label>
              <label className={labelClass + " sm:col-span-2"}>Title<input className={inputClass} value={source.title} onChange={e => setSource(v => ({ ...v, title: e.target.value }))} /></label>
              <label className={labelClass}>Journal / publisher<input className={inputClass} value={source.publication} onChange={e => setSource(v => ({ ...v, publication: e.target.value }))} /></label>
              <label className={labelClass}>Publication year<input type="number" className={inputClass} value={source.year} onChange={e => setSource(v => ({ ...v, year: e.target.value }))} /></label>
              <label className={labelClass}>DOI<input className={inputClass} value={source.doi} onChange={e => setSource(v => ({ ...v, doi: e.target.value }))} /></label>
              <label className={labelClass}>Publisher URL<input type="url" className={inputClass} value={source.url} onChange={e => setSource(v => ({ ...v, url: e.target.value }))} /></label>
              <label className={labelClass + " sm:col-span-2"}>Reviewer note<textarea className={inputClass} rows={2} value={source.note} onChange={e => setSource(v => ({ ...v, note: e.target.value }))} /></label>
            </div>
          )}

          {operation === "retire" && (
            <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900">
              Submitting a retirement proposal leaves Neo4j Aura unchanged until a KG reviewer checks dependencies and approves its removal from the active ontology.
            </p>
          )}
          <label className={labelClass}>Reason and supporting context<textarea required className={inputClass} rows={3} value={reason} onChange={e => setReason(e.target.value)} placeholder="Explain why this change is needed and what evidence supports it." /></label>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-[11px] text-slate-500">Source IDs must match entries in the project bibliography.</p>
            <button type="submit" disabled={busy} className="inline-flex items-center gap-2 rounded-xl bg-teal-700 px-4 py-2.5 text-xs font-bold text-white hover:bg-teal-800 disabled:opacity-50">
              <FilePlus2 className="h-4 w-4" />{busy ? "Saving…" : "Submit proposal"}
            </button>
          </div>
        </form>
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><h2 className="text-base font-bold text-slate-900">{canReview ? "Review queue" : "My proposals"}</h2><p className="mt-1 text-xs text-slate-500">{pendingCount} awaiting a final decision · {proposals.length} visible</p></div>
          <button type="button" onClick={() => void loadProposals()} disabled={loading || busy} className="inline-flex items-center gap-2 text-xs font-semibold text-teal-700 disabled:opacity-50"><RefreshCw className={"h-3.5 w-3.5 " + (loading ? "motion-safe:animate-spin" : "")} />Refresh</button>
        </div>
        {loading && <p role="status" className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-500">Loading proposals…</p>}
        {!loading && proposals.length === 0 && <p className="rounded-xl border border-dashed border-slate-200 bg-white p-6 text-sm text-slate-500">No proposals are available. Submit a change above, or check back after a Doctor submits one.</p>}
        {proposals.map(proposal => (
          <article key={proposal.id} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-md bg-slate-100 px-2 py-1 text-xs font-semibold text-slate-600">{proposal.target_type}</span>
                <span className="text-sm font-semibold text-slate-900">{proposal.operation} · {proposal.target_key}</span>
              </div>
              <span className={"rounded-full border px-2.5 py-1 text-xs font-medium " + statusStyle(proposal.status)}>{proposal.status.replace(/_/g, " ")}</span>
            </div>
            <p className="mt-3 text-xs leading-5 text-slate-600">{proposal.change_reason}</p>
            {Object.keys(proposal.proposed_payload || {}).length > 0 && <pre className="mt-3 overflow-x-auto rounded-xl bg-slate-50 p-3 text-[11px] leading-5 text-slate-700">{JSON.stringify(proposal.proposed_payload, null, 2)}</pre>}
            {proposal.review_note && <p className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs leading-5 text-slate-700"><strong>Reviewer note:</strong> {proposal.review_note}</p>}
            {canReview && proposal.submitted_by !== currentUserId && ["submitted", "under_review", "changes_requested"].includes(proposal.status) && (
              <div className="mt-4 border-t border-slate-100 pt-4">
                <label className={labelClass}>Review decision note<textarea className={inputClass} rows={2} value={reviewNotes[proposal.id] || ""} onChange={e => setReviewNotes(v => ({ ...v, [proposal.id]: e.target.value }))} placeholder="Explain the evidence check and reason for your decision." /></label>
                <div className="mt-3 flex flex-wrap gap-2">
                  {([
                    ["under_review", "Take for review"],
                    ["changes_requested", "Request changes"],
                    ["rejected", "Reject"],
                    ["approved", "Approve & sync"],
                  ] as [Decision, string][]).map(([decision, label]) => (
                    <button key={decision} type="button" disabled={busy} onClick={() => void decide(proposal, decision)} className="rounded-lg border border-slate-200 px-3 py-2 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">{label}</button>
                  ))}
                </div>
              </div>
            )}
            {proposal.status === "approved" && (
              syncStateByProposal[proposal.id] === "skipped" ? (
                <p className="mt-3 flex items-center gap-2 text-[11px] font-semibold text-amber-800">
                  <AlertCircle className="h-4 w-4" />
                  Approved in governance log · Neo4j Aura sync pending or unavailable.
                </p>
              ) : (
                <p className="mt-3 flex items-center gap-2 text-[11px] font-semibold text-emerald-700">
                  <CheckCircle2 className="h-4 w-4" />
                  {proposal.target_type === "source"
                    ? "Approved and recorded in the bibliography governance log."
                    : syncStateByProposal[proposal.id] === "synced"
                    ? "Approved by reviewer and synchronized to Neo4j Aura."
                    : "Approved by KG reviewer."}
                </p>
              )
            )}
          </article>
        ))}
      </section>

      <p className="flex items-start gap-2 rounded-xl border border-slate-200 bg-white p-3 text-[11px] leading-5 text-slate-500">
        <Clock3 className="mt-0.5 h-4 w-4 shrink-0" />
        All ontology changes are audited in Supabase before publication. Direct unguarded Aura mutations are disabled for clinicians.
      </p>
    </div>
  );
}

export default KnowledgeGraphChangesView;
