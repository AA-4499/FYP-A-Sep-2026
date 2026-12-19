import React, { useEffect, useRef, useState } from "react";
import { BookOpen, Check, Pencil, Plus, Trash2, X } from "lucide-react";
import {
  createDoctorRecommendation,
  deleteDoctorRecommendation,
  updateDoctorRecommendation,
  type StoredRecommendation,
} from "../lib/recommendationsApi";
import type { RecommendationDraftFromEvidence } from "./PatientKnowledgeGraphPanel";

interface DoctorRecommendationManagerProps {
  patientId: string;
  items: StoredRecommendation[];
  onRefresh: () => Promise<void> | void;
  draftSeed?: RecommendationDraftFromEvidence | null;
  onDraftConsumed?: () => void;
}

const CATEGORIES = ["Monitoring", "Nutrition", "Activity", "Medication", "Lifestyle"];
const PRIORITIES = ["For review", "Routine", "Urgent"];

export function DoctorRecommendationManager({
  patientId,
  items,
  onRefresh,
  draftSeed,
  onDraftConsumed,
}: DoctorRecommendationManagerProps) {
  const [showAdd, setShowAdd] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");
  const [rationale, setRationale] = useState("");
  const [category, setCategory] = useState("Monitoring");
  const [priority, setPriority] = useState("Routine");
  const [evidenceSourceRefs, setEvidenceSourceRefs] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const prevPatientIdRef = useRef(patientId);
  const formRef = useRef<HTMLFormElement | null>(null);

  const resetForm = () => {
    setTitle("");
    setMessage("");
    setRationale("");
    setCategory("Monitoring");
    setPriority("Routine");
    setEvidenceSourceRefs([]);
    setEditingId(null);
    setShowAdd(false);
    setError("");
    onDraftConsumed?.();
  };

  useEffect(() => {
    if (prevPatientIdRef.current === patientId) return;
    prevPatientIdRef.current = patientId;
    setTitle("");
    setMessage("");
    setRationale("");
    setCategory("Monitoring");
    setPriority("Routine");
    setEvidenceSourceRefs([]);
    setEditingId(null);
    setShowAdd(false);
    setError("");
  }, [patientId]);

  useEffect(() => {
    if (!draftSeed) return;
    setEditingId(null);
    setShowAdd(true);
    setTitle(draftSeed.title || "");
    setMessage(draftSeed.patientMessage || "");
    const refs = Array.isArray(draftSeed.sourceRefs) ? draftSeed.sourceRefs.filter(Boolean) : [];
    const baseRationale = (draftSeed.rationale || "").trim();
    const hasRefsInRationale = refs.length === 0 || refs.every((ref) => baseRationale.includes(ref));
    setRationale(
      hasRefsInRationale
        ? baseRationale
        : `${baseRationale}${baseRationale ? " · " : ""}Sources: ${refs.join(", ")}`,
    );
    setCategory(CATEGORIES.includes(draftSeed.category) ? draftSeed.category : "Monitoring");
    setPriority(PRIORITIES.includes(draftSeed.priority) ? draftSeed.priority : "For review");
    setEvidenceSourceRefs(refs);
    setError("");
    formRef.current?.scrollIntoView?.({ behavior: "smooth", block: "nearest" });
  }, [draftSeed]);

  const startEdit = (item: StoredRecommendation) => {
    setEditingId(item.id);
    setShowAdd(true);
    setTitle(item.title);
    setMessage(item.patient_message);
    setRationale(item.rationale || "");
    setCategory(item.category || "Monitoring");
    setPriority(item.priority || "Routine");
    setEvidenceSourceRefs([]);
    setError("");
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !message.trim()) return;
    setBusy(true);
    setError("");
    try {
      if (editingId) {
        await updateDoctorRecommendation(editingId, {
          title: title.trim(),
          patient_message: message.trim(),
          rationale: rationale.trim(),
          category,
          priority,
        });
      } else {
        await createDoctorRecommendation({
          patient_id: patientId,
          title,
          patient_message: message,
          rationale,
          category,
          priority,
          status: "approved",
        });
      }
      resetForm();
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save recommendation.");
    } finally {
      setBusy(false);
    }
  };

  const handleReview = async (id: string, status: "approved" | "rejected") => {
    setBusy(true);
    setError("");
    try {
      await updateDoctorRecommendation(id, { status });
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update status.");
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (id: string) => {
    setBusy(true);
    setError("");
    try {
      await deleteDoctorRecommendation(id);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete recommendation.");
    } finally {
      setBusy(false);
    }
  };

  const pending = items.filter((i) => i.status === "pending_review");
  const approved = items.filter((i) => i.status === "approved");

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-bold text-clinical-ink">
          Doctor Review &amp; Management
        </span>
        <button
          type="button"
          onClick={() => (showAdd ? resetForm() : setShowAdd(true))}
          className="inline-flex items-center gap-1 rounded-lg bg-clinical-primary px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-clinical-primaryHover"
        >
          <Plus className="h-3.5 w-3.5" />
          {showAdd ? "Close" : "Add"}
        </button>
      </div>

      {error && (
        <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-2 text-xs text-rose-700">
          {error}
        </p>
      )}

      {showAdd && (
        <form ref={formRef} onSubmit={handleSave} className="rounded-xl border border-clinical-border bg-clinical-ground p-3 space-y-2.5" data-testid="doctor-recommendation-form">
          <div className="flex flex-wrap items-center justify-between gap-1.5 text-xs font-semibold text-clinical-ink">
            <span>
              {editingId
                ? "Edit recommendation"
                : draftSeed?.draftProvider === "openai"
                ? "AI-generated draft — Doctor review required"
                : "New doctor recommendation"}
            </span>
            {!editingId && evidenceSourceRefs.length > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full border border-teal-200 bg-teal-50 px-2 py-0.5 text-[10px] font-bold text-teal-800">
                <BookOpen className="h-3 w-3" />
                KG Evidence {evidenceSourceRefs.join(", ")}
              </span>
            )}
          </div>
          {!editingId && draftSeed?.draftProvider === "openai" && (
            <p className="rounded-lg border border-indigo-200 bg-indigo-50/70 px-2.5 py-2 text-[11px] leading-4 text-indigo-900" data-testid="ai-recommendation-review-notice">
              AI-generated from reviewed Knowledge Graph evidence. Verify the clinical meaning and source references, edit as needed, and publish only after your review.
            </p>
          )}
          <input
            type="text"
            required
            placeholder="Title (e.g. Review glucose monitoring pattern)"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="w-full rounded-lg border border-clinical-border bg-white px-2.5 py-1.5 text-xs"
          />
          <textarea
            required
            rows={2}
            placeholder="Message shown to patient…"
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            className="w-full rounded-lg border border-clinical-border bg-white px-2.5 py-1.5 text-xs"
          />
          <input
            type="text"
            placeholder="Clinical rationale (optional)"
            value={rationale}
            onChange={(e) => setRationale(e.target.value)}
            className="w-full rounded-lg border border-clinical-border bg-white px-2.5 py-1.5 text-xs"
          />
          <div className="grid grid-cols-2 gap-2">
            <select value={category} onChange={(e) => setCategory(e.target.value)} className="rounded-lg border border-clinical-border bg-white px-2 py-1.5 text-xs">
              {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
            <select value={priority} onChange={(e) => setPriority(e.target.value)} className="rounded-lg border border-clinical-border bg-white px-2 py-1.5 text-xs">
              {PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
          </div>
          <div className="flex justify-end gap-1.5">
            <button type="button" onClick={resetForm} className="rounded-lg border border-clinical-border bg-white px-2.5 py-1 text-xs text-clinical-secondary">
              Cancel
            </button>
            <button type="submit" disabled={busy} className="rounded-lg bg-clinical-primary px-3 py-1 text-xs font-semibold text-white disabled:opacity-50">
              {busy ? "Saving…" : editingId ? "Save changes" : "Publish"}
            </button>
          </div>
        </form>
      )}

      {/* Pending approval queue */}
      {pending.length > 0 && (
        <div className="space-y-2">
          <div className="text-xs font-semibold text-amber-800">
            Pending Doctor Approval ({pending.length})
          </div>
          {pending.map((item) => (
            <div key={item.id} className="rounded-xl border border-amber-200 bg-amber-50/70 p-3 space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-bold text-clinical-ink">{item.title}</div>
                  <p className="mt-0.5 text-xs text-clinical-secondary">{item.patient_message}</p>
                </div>
                <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-800">
                  Auto
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleReview(item.id, "approved")}
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-700"
                >
                  <Check className="h-3 w-3" />
                  Approve
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => startEdit(item)}
                  className="inline-flex items-center gap-1 rounded-lg border border-clinical-border bg-white px-2 py-1 text-xs font-medium text-clinical-secondary hover:bg-clinical-subtleBg"
                >
                  <Pencil className="h-3 w-3" />
                  Edit
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleReview(item.id, "rejected")}
                  className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2 py-1 text-xs font-medium text-rose-700 hover:bg-rose-50"
                >
                  <X className="h-3 w-3" />
                  Reject
                </button>
                <button
                  type="button"
                  disabled={busy}
                  aria-label={`Delete ${item.title}`}
                  onClick={() => handleDelete(item.id)}
                  className="ml-auto rounded-lg p-1 text-clinical-muted hover:text-rose-600"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Approved recommendations with Edit & Delete */}
      {approved.length > 0 && (
        <div className="space-y-2">
          <div className="text-xs font-semibold text-emerald-800">
            Approved &amp; Visible to Patient ({approved.length})
          </div>
          {approved.map((item) => (
            <div key={item.id} className="rounded-xl border border-clinical-border bg-white p-3 space-y-1.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-bold text-clinical-ink">{item.title}</div>
                  <p className="mt-0.5 text-xs text-clinical-secondary">{item.patient_message}</p>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    aria-label={`Edit ${item.title}`}
                    onClick={() => startEdit(item)}
                    className="rounded-lg p-1 text-clinical-muted hover:text-clinical-primary"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete ${item.title}`}
                    onClick={() => handleDelete(item.id)}
                    className="rounded-lg p-1 text-clinical-muted hover:text-rose-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
