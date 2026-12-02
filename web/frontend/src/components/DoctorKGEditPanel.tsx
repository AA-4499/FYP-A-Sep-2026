import React, { useState } from "react";
import { Plus, Trash2, GitBranchPlus } from "lucide-react";

const PREDICATES = [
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
];

interface DoctorKGEditPanelProps {
  existingConcepts: string[];
  onSaveConcept: (payload: { name: string; category: string; description: string; sourceRefs: string }) => Promise<void>;
  onSaveRelationship: (payload: { sourceName: string; predicate: string; targetName: string; evidenceNote: string; sourceRefs: string }) => Promise<void>;
  onDeleteConcept: (name: string) => Promise<void>;
}

export function DoctorKGEditPanel({
  existingConcepts,
  onSaveConcept,
  onSaveRelationship,
  onDeleteConcept,
}: DoctorKGEditPanelProps) {
  const [name, setName] = useState("");
  const [category, setCategory] = useState("Biomarker");
  const [description, setDescription] = useState("");
  const [conceptRefs, setConceptRefs] = useState("");

  const [sourceName, setSourceName] = useState(existingConcepts[0] || "");
  const [predicate, setPredicate] = useState(PREDICATES[0]);
  const [targetName, setTargetName] = useState(existingConcepts[1] || "");
  const [evidenceNote, setEvidenceNote] = useState("");
  const [relRefs, setRelRefs] = useState("");

  const [deleteTarget, setDeleteTarget] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const run = async (action: () => Promise<void>, successMessage: string) => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await action();
      setNotice(successMessage);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Knowledge graph update failed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-clinical-primaryBorder bg-clinical-primarySubtle/50 p-3.5 text-xs text-clinical-secondary">
        <strong className="text-clinical-primary">Doctor Clinical Ontology Editor (Live Neo4j Aura Sync):</strong>{" "}
        Add or update medical concepts and clinical relationships directly in Neo4j Aura. Patient personal identifiers are never stored in Neo4j.
      </div>

      {error && (
        <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-700">
          {notice}
        </p>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        {/* Form 1: Add / Edit Clinical Concept */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              await onSaveConcept({ name, category, description, sourceRefs: conceptRefs });
              setName("");
              setDescription("");
              setConceptRefs("");
            }, `Saved concept "${name.trim()}" to Neo4j Aura.`);
          }}
          className="rounded-2xl border border-clinical-border bg-white p-4 space-y-3"
        >
          <div className="flex items-center gap-2 text-xs font-bold text-clinical-ink">
            <Plus className="h-4 w-4 text-clinical-primary" />
            Add or update clinical concept
          </div>
          <label className="block text-xs text-clinical-secondary">
            Concept name
            <input
              type="text"
              required
              placeholder="e.g. Postprandial Hyperglycemia"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="mt-1 w-full rounded-lg border border-clinical-border px-3 py-2 text-xs"
            />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-xs text-clinical-secondary">
              Category
              <input
                type="text"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="Biomarker / Risk Factor / Treatment"
                className="mt-1 w-full rounded-lg border border-clinical-border px-3 py-2 text-xs"
              />
            </label>
            <label className="block text-xs text-clinical-secondary">
              Source refs (optional)
              <input
                type="text"
                value={conceptRefs}
                onChange={(e) => setConceptRefs(e.target.value)}
                placeholder="e.g. [1], [4]"
                className="mt-1 w-full rounded-lg border border-clinical-border px-3 py-2 text-xs"
              />
            </label>
          </div>
          <label className="block text-xs text-clinical-secondary">
            Clinical description
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Brief clinical definition and relevance to T2DM…"
              className="mt-1 w-full rounded-lg border border-clinical-border px-3 py-2 text-xs"
            />
          </label>
          <button
            type="submit"
            disabled={busy || !name.trim()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-clinical-primary px-3.5 py-2 text-xs font-semibold text-white hover:bg-clinical-primaryHover disabled:opacity-50"
          >
            <Plus className="h-3.5 w-3.5" />
            {busy ? "Syncing…" : "Save concept to Neo4j"}
          </button>
        </form>

        {/* Form 2: Add / Update Clinical Relationship */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              await onSaveRelationship({
                sourceName,
                predicate,
                targetName,
                evidenceNote,
                sourceRefs: relRefs,
              });
              setEvidenceNote("");
              setRelRefs("");
            }, `Saved relationship ${sourceName} → ${predicate} → ${targetName} to Neo4j Aura.`);
          }}
          className="rounded-2xl border border-clinical-border bg-white p-4 space-y-3"
        >
          <div className="flex items-center gap-2 text-xs font-bold text-clinical-ink">
            <GitBranchPlus className="h-4 w-4 text-clinical-primary" />
            Add or update clinical relationship
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-xs text-clinical-secondary">
              Source concept
              <input
                list="kg-concept-list"
                required
                value={sourceName}
                onChange={(e) => setSourceName(e.target.value)}
                placeholder="Select or type concept"
                className="mt-1 w-full rounded-lg border border-clinical-border px-3 py-2 text-xs"
              />
            </label>
            <label className="block text-xs text-clinical-secondary">
              Target concept
              <input
                list="kg-concept-list"
                required
                value={targetName}
                onChange={(e) => setTargetName(e.target.value)}
                placeholder="Select or type concept"
                className="mt-1 w-full rounded-lg border border-clinical-border px-3 py-2 text-xs"
              />
            </label>
          </div>
          <datalist id="kg-concept-list">
            {existingConcepts.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-xs text-clinical-secondary">
              Relationship type
              <select
                value={predicate}
                onChange={(e) => setPredicate(e.target.value)}
                className="mt-1 w-full rounded-lg border border-clinical-border bg-white px-3 py-2 text-xs"
              >
                {PREDICATES.map((p) => (
                  <option key={p} value={p}>{p}</option>
                ))}
              </select>
            </label>
            <label className="block text-xs text-clinical-secondary">
              Source refs (optional)
              <input
                type="text"
                value={relRefs}
                onChange={(e) => setRelRefs(e.target.value)}
                placeholder="e.g. [2], [7]"
                className="mt-1 w-full rounded-lg border border-clinical-border px-3 py-2 text-xs"
              />
            </label>
          </div>
          <label className="block text-xs text-clinical-secondary">
            Evidence note
            <textarea
              rows={2}
              value={evidenceNote}
              onChange={(e) => setEvidenceNote(e.target.value)}
              placeholder="Clinical rationale or guideline citation…"
              className="mt-1 w-full rounded-lg border border-clinical-border px-3 py-2 text-xs"
            />
          </label>
          <button
            type="submit"
            disabled={busy || !sourceName.trim() || !targetName.trim()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-clinical-primary px-3.5 py-2 text-xs font-semibold text-white hover:bg-clinical-primaryHover disabled:opacity-50"
          >
            <GitBranchPlus className="h-3.5 w-3.5" />
            {busy ? "Syncing…" : "Save relationship to Neo4j"}
          </button>
        </form>
      </div>

      {/* Retire / Delete Concept */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!deleteTarget.trim()) return;
          void run(async () => {
            await onDeleteConcept(deleteTarget.trim());
            setDeleteTarget("");
          }, `Removed concept "${deleteTarget.trim()}" from Neo4j Aura.`);
        }}
        className="flex flex-wrap items-end gap-3 rounded-2xl border border-rose-200/80 bg-rose-50/40 p-4"
      >
        <label className="flex-1 min-w-52 text-xs text-clinical-secondary">
          Retire / remove clinical concept from Neo4j
          <select
            value={deleteTarget}
            onChange={(e) => setDeleteTarget(e.target.value)}
            className="mt-1 w-full rounded-lg border border-clinical-border bg-white px-3 py-2 text-xs"
          >
            <option value="">Select concept to remove…</option>
            {existingConcepts.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
        </label>
        <button
          type="submit"
          disabled={busy || !deleteTarget}
          className="inline-flex items-center gap-1.5 rounded-xl border border-rose-300 bg-white px-3.5 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
        >
          <Trash2 className="h-3.5 w-3.5" />
          Remove concept
        </button>
      </form>
    </div>
  );
}
