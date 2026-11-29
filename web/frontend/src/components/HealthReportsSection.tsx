import React, { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  ExternalLink,
  FileUp,
  Plus,
  Stethoscope,
  Trash2,
} from "lucide-react";
import {
  deleteHealthReport,
  doctorUpdatePatientSummary,
  getHealthReportUrl,
  listHealthReports,
  logPatientGlucoseEntry,
  REPORT_TYPES,
  uploadHealthReport,
  verifyHealthReport,
  type PatientHealthReport,
} from "../lib/healthReportsApi";

interface HealthReportsSectionProps {
  patientId: string;
  isDoctor?: boolean;
  onClinicalDataLogged?: () => void;
}

export function HealthReportsSection({
  patientId,
  isDoctor = false,
  onClinicalDataLogged,
}: HealthReportsSectionProps) {
  const [reports, setReports] = useState<PatientHealthReport[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  // Upload report form state
  const [showUpload, setShowUpload] = useState(false);
  const [title, setTitle] = useState("");
  const [reportType, setReportType] = useState<string>(REPORT_TYPES[0]);
  const [reportDate, setReportDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [clinicName, setClinicName] = useState("");
  const [keyMetricLabel, setKeyMetricLabel] = useState("");
  const [keyMetricValue, setKeyMetricValue] = useState("");
  const [notes, setNotes] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);

  // Quick glucose/meal log form state
  const [showLog, setShowLog] = useState(false);
  const [logGlucose, setLogGlucose] = useState("");
  const [logMeal, setLogMeal] = useState("");
  const [logDate, setLogDate] = useState(() => new Date().toISOString().slice(0, 16));

  // Doctor clinical summary update state
  const [showSummaryEdit, setShowSummaryEdit] = useState(false);
  const [editHba1c, setEditHba1c] = useState("");
  const [editWeight, setEditWeight] = useState("");
  const [editBmi, setEditBmi] = useState("");
  const [editMeds, setEditMeds] = useState("");

  const refresh = useCallback(async () => {
    if (!patientId) return;
    setLoading(true);
    setError("");
    try {
      setReports(await listHealthReports(patientId));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load health reports.");
    } finally {
      setLoading(false);
    }
  }, [patientId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const metrics: Record<string, string> = {};
      if (keyMetricLabel.trim() && keyMetricValue.trim()) {
        metrics[keyMetricLabel.trim()] = keyMetricValue.trim();
      }
      await uploadHealthReport({
        patient_id: patientId,
        report_date: reportDate,
        report_type: reportType,
        title,
        clinic_name: clinicName,
        summary_metrics: metrics,
        notes,
        file,
        verified_by_doctor: isDoctor,
      });
      setTitle("");
      setClinicName("");
      setKeyMetricLabel("");
      setKeyMetricValue("");
      setNotes("");
      setFile(null);
      setShowUpload(false);
      setNotice("Health report saved.");
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save report.");
    } finally {
      setBusy(false);
    }
  };

  const handleLogReading = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const parsed = logGlucose.trim() ? Number(logGlucose) : null;
      if (parsed !== null && (!Number.isFinite(parsed) || parsed < 20 || parsed > 600)) {
        throw new Error("Glucose reading must be between 20 and 600 mg/dL.");
      }
      await logPatientGlucoseEntry({
        patient_id: patientId,
        date: logDate.replace("T", " "),
        cbg: parsed,
        cgm: parsed,
        dietary_intake: logMeal,
      });
      setLogGlucose("");
      setLogMeal("");
      setShowLog(false);
      setNotice("Glucose / meal entry logged to your clinical history.");
      onClinicalDataLogged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not log reading.");
    } finally {
      setBusy(false);
    }
  };

  const handleSummaryUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await doctorUpdatePatientSummary({
        patient_id: patientId,
        hba1c_pct: editHba1c.trim() ? Number(editHba1c) : null,
        weight_kg: editWeight.trim() ? Number(editWeight) : null,
        bmi: editBmi.trim() ? Number(editBmi) : null,
        hypoglycemic_agents: editMeds,
      });
      setEditHba1c("");
      setEditWeight("");
      setEditBmi("");
      setEditMeds("");
      setShowSummaryEdit(false);
      setNotice("Patient clinical summary updated.");
      onClinicalDataLogged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update clinical summary.");
    } finally {
      setBusy(false);
    }
  };

  const openFile = async (filePath: string) => {
    try {
      const url = await getHealthReportUrl(filePath);
      window.open(url, "_blank", "noopener,noreferrer");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not open attachment.");
    }
  };

  return (
    <section className="rounded-2xl border border-clinical-border bg-clinical-surface p-5 shadow-clinical-card space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-clinical-ink">
            Health Checkup Reports &amp; Daily Log
          </h2>
          <p className="text-xs text-clinical-muted mt-0.5">
            Keep traditional lab/clinic reports (PDF or image) and new daily glucose logs in one clean place.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => {
              setShowLog((v) => !v);
              setShowUpload(false);
              setShowSummaryEdit(false);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-clinical-border bg-white px-3 py-2 text-xs font-semibold text-clinical-secondary hover:bg-clinical-subtleBg"
          >
            <Plus className="h-3.5 w-3.5" />
            Log glucose / meal
          </button>
          <button
            type="button"
            onClick={() => {
              setShowUpload((v) => !v);
              setShowLog(false);
              setShowSummaryEdit(false);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-clinical-primary px-3 py-2 text-xs font-semibold text-white hover:bg-clinical-primaryHover"
          >
            <FileUp className="h-3.5 w-3.5" />
            Add health report
          </button>
          {isDoctor && (
            <button
              type="button"
              onClick={() => {
                setShowSummaryEdit((v) => !v);
                setShowUpload(false);
                setShowLog(false);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-clinical-primaryBorder bg-clinical-primarySubtle px-3 py-2 text-xs font-semibold text-clinical-primary hover:bg-teal-100/60"
            >
              <Stethoscope className="h-3.5 w-3.5" />
              Update labs / meds
            </button>
          )}
        </div>
      </div>

      {error && (
        <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs text-rose-700">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs text-emerald-700">
          {notice}
        </p>
      )}

      {/* Quick Daily Glucose / Meal Log */}
      {showLog && (
        <form onSubmit={handleLogReading} className="rounded-xl border border-clinical-border bg-clinical-ground p-4 space-y-3">
          <div className="text-xs font-bold text-clinical-ink">Log a new reading or meal</div>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="text-xs text-clinical-secondary">
              Date &amp; time
              <input
                type="datetime-local"
                value={logDate}
                onChange={(e) => setLogDate(e.target.value)}
                required
                className="mt-1 w-full rounded-lg border border-clinical-border bg-white px-3 py-2 text-xs"
              />
            </label>
            <label className="text-xs text-clinical-secondary">
              Glucose (mg/dL)
              <input
                type="number"
                step="1"
                min="20"
                max="600"
                placeholder="e.g. 128"
                value={logGlucose}
                onChange={(e) => setLogGlucose(e.target.value)}
                className="mt-1 w-full rounded-lg border border-clinical-border bg-white px-3 py-2 text-xs"
              />
            </label>
            <label className="text-xs text-clinical-secondary">
              Meal / note (optional)
              <input
                type="text"
                placeholder="e.g. Chicken rice, 30 min walk"
                value={logMeal}
                onChange={(e) => setLogMeal(e.target.value)}
                className="mt-1 w-full rounded-lg border border-clinical-border bg-white px-3 py-2 text-xs"
              />
            </label>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowLog(false)} className="rounded-lg border border-clinical-border px-3 py-1.5 text-xs text-clinical-secondary">
              Cancel
            </button>
            <button type="submit" disabled={busy} className="rounded-lg bg-clinical-primary px-3.5 py-1.5 text-xs font-semibold text-white disabled:opacity-50">
              {busy ? "Saving…" : "Save entry"}
            </button>
          </div>
        </form>
      )}

      {/* Doctor Clinical Summary Editor */}
      {isDoctor && showSummaryEdit && (
        <form onSubmit={handleSummaryUpdate} className="rounded-xl border border-clinical-primaryBorder bg-clinical-primarySubtle/40 p-4 space-y-3">
          <div className="text-xs font-bold text-clinical-ink">Update recorded clinical summary (leave blank to keep existing)</div>
          <div className="grid gap-3 sm:grid-cols-4">
            <label className="text-xs text-clinical-secondary">
              HbA1c (%)
              <input type="number" step="0.1" min="3" max="20" placeholder="e.g. 6.8" value={editHba1c} onChange={(e) => setEditHba1c(e.target.value)} className="mt-1 w-full rounded-lg border border-clinical-border bg-white px-3 py-2 text-xs" />
            </label>
            <label className="text-xs text-clinical-secondary">
              Weight (kg)
              <input type="number" step="0.1" min="20" max="250" placeholder="e.g. 72.5" value={editWeight} onChange={(e) => setEditWeight(e.target.value)} className="mt-1 w-full rounded-lg border border-clinical-border bg-white px-3 py-2 text-xs" />
            </label>
            <label className="text-xs text-clinical-secondary">
              BMI (kg/m²)
              <input type="number" step="0.1" min="10" max="70" placeholder="e.g. 25.4" value={editBmi} onChange={(e) => setEditBmi(e.target.value)} className="mt-1 w-full rounded-lg border border-clinical-border bg-white px-3 py-2 text-xs" />
            </label>
            <label className="text-xs text-clinical-secondary">
              Medications
              <input type="text" placeholder="e.g. Metformin 500mg" value={editMeds} onChange={(e) => setEditMeds(e.target.value)} className="mt-1 w-full rounded-lg border border-clinical-border bg-white px-3 py-2 text-xs" />
            </label>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowSummaryEdit(false)} className="rounded-lg border border-clinical-border bg-white px-3 py-1.5 text-xs text-clinical-secondary">
              Cancel
            </button>
            <button type="submit" disabled={busy} className="rounded-lg bg-clinical-primary px-3.5 py-1.5 text-xs font-semibold text-white disabled:opacity-50">
              {busy ? "Updating…" : "Update summary"}
            </button>
          </div>
        </form>
      )}

      {/* Upload Traditional Health Report Form */}
      {showUpload && (
        <form onSubmit={handleUpload} className="rounded-xl border border-clinical-border bg-clinical-ground p-4 space-y-3">
          <div className="text-xs font-bold text-clinical-ink">Add traditional health / lab report</div>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="text-xs text-clinical-secondary">
              Report title
              <input type="text" required placeholder="e.g. Annual Blood Checkup" value={title} onChange={(e) => setTitle(e.target.value)} className="mt-1 w-full rounded-lg border border-clinical-border bg-white px-3 py-2 text-xs" />
            </label>
            <label className="text-xs text-clinical-secondary">
              Report type
              <select value={reportType} onChange={(e) => setReportType(e.target.value)} className="mt-1 w-full rounded-lg border border-clinical-border bg-white px-3 py-2 text-xs">
                {REPORT_TYPES.map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
            </label>
            <label className="text-xs text-clinical-secondary">
              Report date
              <input type="date" required value={reportDate} onChange={(e) => setReportDate(e.target.value)} className="mt-1 w-full rounded-lg border border-clinical-border bg-white px-3 py-2 text-xs" />
            </label>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="text-xs text-clinical-secondary">
              Clinic / Hospital (optional)
              <input type="text" placeholder="e.g. Kuching Specialist" value={clinicName} onChange={(e) => setClinicName(e.target.value)} className="mt-1 w-full rounded-lg border border-clinical-border bg-white px-3 py-2 text-xs" />
            </label>
            <label className="text-xs text-clinical-secondary">
              Highlight metric (optional)
              <input type="text" placeholder="e.g. Blood Pressure" value={keyMetricLabel} onChange={(e) => setKeyMetricLabel(e.target.value)} className="mt-1 w-full rounded-lg border border-clinical-border bg-white px-3 py-2 text-xs" />
            </label>
            <label className="text-xs text-clinical-secondary">
              Metric value (optional)
              <input type="text" placeholder="e.g. 122/78 mmHg" value={keyMetricValue} onChange={(e) => setKeyMetricValue(e.target.value)} className="mt-1 w-full rounded-lg border border-clinical-border bg-white px-3 py-2 text-xs" />
            </label>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-xs text-clinical-secondary">
              Attachment (PDF / JPG / PNG)
              <input
                type="file"
                accept=".pdf,image/png,image/jpeg,image/webp"
                onChange={(e) => setFile(e.target.files?.[0] || null)}
                className="mt-1 block w-full text-xs text-clinical-secondary file:mr-2 file:rounded-lg file:border-0 file:bg-clinical-primarySubtle file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-clinical-primary"
              />
            </label>
            <label className="text-xs text-clinical-secondary">
              Short note (optional)
              <input type="text" placeholder="e.g. Doctor advised recheck in 3 months" value={notes} onChange={(e) => setNotes(e.target.value)} className="mt-1 w-full rounded-lg border border-clinical-border bg-white px-3 py-2 text-xs" />
            </label>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowUpload(false)} className="rounded-lg border border-clinical-border px-3 py-1.5 text-xs text-clinical-secondary">
              Cancel
            </button>
            <button type="submit" disabled={busy} className="rounded-lg bg-clinical-primary px-3.5 py-1.5 text-xs font-semibold text-white disabled:opacity-50">
              {busy ? "Uploading…" : "Save report"}
            </button>
          </div>
        </form>
      )}

      {/* Clean, concise reports list */}
      {loading ? (
        <p className="text-xs text-clinical-muted py-2">Loading health reports…</p>
      ) : reports.length === 0 ? (
        <div className="rounded-xl border border-dashed border-clinical-border p-4 text-xs text-clinical-muted">
          No traditional health reports uploaded yet. Click <strong>Add health report</strong> to attach a blood test, clinic summary, or checkup PDF.
        </div>
      ) : (
        <div className="space-y-2">
          {reports.map((rep) => {
            const metricEntries = Object.entries(rep.summary_metrics || {});
            return (
              <div
                key={rep.id}
                className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-clinical-borderSubtle bg-clinical-ground/60 p-3.5"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-bold text-clinical-ink">{rep.title}</span>
                    <span className="rounded-full bg-white border border-clinical-border px-2 py-0.5 text-[11px] text-clinical-secondary">
                      {rep.report_type}
                    </span>
                    <span className="text-xs text-clinical-muted">{rep.report_date}</span>
                    {rep.verified_by_doctor && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                        <CheckCircle2 className="h-3 w-3" />
                        Verified
                      </span>
                    )}
                  </div>
                  {(rep.clinic_name || rep.notes || metricEntries.length > 0) && (
                    <p className="text-xs text-clinical-secondary">
                      {[
                        rep.clinic_name,
                        ...metricEntries.map(([k, v]) => `${k}: ${v}`),
                        rep.notes,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {rep.file_path && (
                    <button
                      type="button"
                      onClick={() => openFile(rep.file_path!)}
                      className="inline-flex items-center gap-1 rounded-lg border border-clinical-border bg-white px-2.5 py-1.5 text-xs font-medium text-clinical-primary hover:bg-clinical-primarySubtle"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      View file
                    </button>
                  )}
                  {isDoctor && !rep.verified_by_doctor && (
                    <button
                      type="button"
                      onClick={async () => {
                        await verifyHealthReport(rep.id);
                        await refresh();
                      }}
                      className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100"
                    >
                      Verify
                    </button>
                  )}
                  {(isDoctor || !rep.verified_by_doctor) && (
                    <button
                      type="button"
                      aria-label={`Delete ${rep.title}`}
                      onClick={async () => {
                        await deleteHealthReport(rep.id, rep.file_path);
                        await refresh();
                      }}
                      className="rounded-lg border border-clinical-border bg-white p-1.5 text-clinical-muted hover:text-rose-600 hover:border-rose-200"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
