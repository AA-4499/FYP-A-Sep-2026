import { getSupabaseClient } from "./supabase";
import type { Patient } from "../types";
import type { ClinicalRecommendation } from "../data/knowledgeGraphDemoData";

export type RecommendationStatus = "pending_review" | "approved" | "rejected";
export type RecommendationSource = "auto_generated" | "doctor_authored";

export interface StoredRecommendation {
  id: string;
  patient_id: string;
  title: string;
  patient_message: string;
  rationale: string | null;
  category: string;
  priority: string;
  timing: string | null;
  source: RecommendationSource;
  status: RecommendationStatus;
  source_fingerprint: string | null;
  doctor_note: string | null;
  created_by: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface HighRiskGlucoseAlert {
  id: string;
  patientId: string;
  patientName: string;
  direction: "high" | "low";
  glucoseMgDl: number;
  recordedAt: string;
  dateLabel: string;
  timeLabel: string;
}

export function mapStoredToSidebarRecommendation(
  row: StoredRecommendation,
): ClinicalRecommendation & {
  timing?: string;
  source?: RecommendationSource;
  reviewStatus?: RecommendationStatus;
  doctorNote?: string;
} {
  return {
    id: row.id,
    patientId: row.patient_id,
    title: row.title,
    patientMessage: row.patient_message,
    rationale: row.rationale || row.doctor_note || "Reviewed by your care team.",
    category: (row.category as ClinicalRecommendation["category"]) || "Monitoring",
    priority: (row.priority as ClinicalRecommendation["priority"]) || "Routine",
    status: row.status === "approved" ? "published" : row.status === "rejected" ? "declined" : "pending_review",
    publishedAt: row.reviewed_at || row.updated_at || row.created_at,
    timing: row.timing || undefined,
    source: row.source,
    reviewStatus: row.status,
    doctorNote: row.doctor_note || undefined,
  };
}

export async function listPatientRecommendations(patientId: string): Promise<StoredRecommendation[]> {
  const client = getSupabaseClient();
  if (!client || !patientId) return [];
  const { data, error } = await client
    .from("patient_recommendations")
    .select("*")
    .eq("patient_id", patientId)
    .order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  return (data || []) as StoredRecommendation[];
}

export async function listPendingRecommendationsForDoctor(): Promise<StoredRecommendation[]> {
  const client = getSupabaseClient();
  if (!client) return [];
  const { data, error } = await client
    .from("patient_recommendations")
    .select("*")
    .eq("status", "pending_review")
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) throw new Error(error.message);
  return (data || []) as StoredRecommendation[];
}

export async function enqueueAutoRecommendations(
  patientId: string,
  recommendations: (ClinicalRecommendation & { timing?: string })[],
): Promise<void> {
  const client = getSupabaseClient();
  if (!client || !patientId || !recommendations.length) return;
  const { data: userData } = await client.auth.getUser();
  const uid = userData.user?.id ?? null;
  if (!uid) return;
  const rows = recommendations.map((rec) => ({
    patient_id: patientId,
    title: rec.title,
    patient_message: rec.patientMessage,
    rationale: rec.rationale || null,
    category: rec.category || "Monitoring",
    priority: rec.priority || "Routine",
    timing: rec.timing || null,
    source: "auto_generated" as const,
    status: "pending_review" as const,
    source_fingerprint: `auto:${rec.id}:${rec.title.slice(0, 60)}`,
    created_by: uid,
  }));
  await client
    .from("patient_recommendations")
    .upsert(rows, { onConflict: "patient_id,source_fingerprint", ignoreDuplicates: true });
}

export async function createDoctorRecommendation(input: {
  patient_id: string;
  title: string;
  patient_message: string;
  rationale?: string;
  category: string;
  priority: string;
  timing?: string;
  status?: RecommendationStatus;
}): Promise<StoredRecommendation> {
  const client = getSupabaseClient();
  if (!client) throw new Error("Supabase is not configured.");
  const { data: userData } = await client.auth.getUser();
  const uid = userData.user?.id ?? null;
  const status = input.status ?? "approved";
  const now = new Date().toISOString();
  const { data, error } = await client
    .from("patient_recommendations")
    .insert({
      patient_id: input.patient_id,
      title: input.title.trim(),
      patient_message: input.patient_message.trim(),
      rationale: input.rationale?.trim() || null,
      category: input.category,
      priority: input.priority,
      timing: input.timing?.trim() || null,
      source: "doctor_authored",
      status,
      created_by: uid,
      reviewed_by: status === "approved" ? uid : null,
      reviewed_at: status === "approved" ? now : null,
      updated_at: now,
    })
    .select("*")
    .single();
  if (error) throw new Error(error.message);
  return data as StoredRecommendation;
}

export async function updateDoctorRecommendation(
  id: string,
  patch: Partial<{
    title: string;
    patient_message: string;
    rationale: string;
    category: string;
    priority: string;
    timing: string;
    doctor_note: string;
    status: RecommendationStatus;
  }>,
): Promise<StoredRecommendation> {
  const client = getSupabaseClient();
  if (!client) throw new Error("Supabase is not configured.");
  const { data: userData } = await client.auth.getUser();
  const uid = userData.user?.id ?? null;
  const now = new Date().toISOString();
  const payload: Record<string, unknown> = {
    ...patch,
    updated_at: now,
  };
  if (patch.status === "approved" || patch.status === "rejected") {
    payload.reviewed_by = uid;
    payload.reviewed_at = now;
  }
  const { data, error } = await client
    .from("patient_recommendations")
    .update(payload)
    .eq("id", id)
    .select("*")
    .single();
  if (error) throw new Error(error.message);
  return data as StoredRecommendation;
}

export async function deleteDoctorRecommendation(id: string): Promise<void> {
  const client = getSupabaseClient();
  if (!client) throw new Error("Supabase is not configured.");
  const { error } = await client.from("patient_recommendations").delete().eq("id", id);
  if (error) throw new Error(error.message);
}

/**
 * Scans assigned patients' recorded CGM readings for out-of-range high (>180 mg/dL)
 * or low (<70 mg/dL) risk episodes, returning the most recent high-risk event per patient.
 */
export function buildHighRiskGlucoseAlerts(patients: Patient[]): HighRiskGlucoseAlert[] {
  const alerts: HighRiskGlucoseAlert[] = [];
  for (const patient of patients) {
    const readings = (patient.cgmReadings || []).filter((r) => Number.isFinite(r.cgm));
    if (!readings.length) continue;
    const sorted = [...readings].sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
    const lowEvent = sorted.find((r) => r.cgm < 70);
    const highEvent = sorted.find((r) => r.cgm > 180);
    const candidate =
      lowEvent && highEvent
        ? (lowEvent.timestamp || 0) >= (highEvent.timestamp || 0)
          ? lowEvent
          : highEvent
        : lowEvent || highEvent;
    if (!candidate) continue;
    const parsed = new Date(candidate.date || candidate.timestamp);
    const validDate = !Number.isNaN(parsed.getTime());
    const dateLabel = validDate
      ? parsed.toLocaleDateString("en-MY", {
          day: "2-digit",
          month: "short",
          year: "numeric",
          timeZone: "Asia/Kuala_Lumpur",
        })
      : String(candidate.date || "Recorded");
    const timeLabel = validDate
      ? parsed.toLocaleTimeString("en-MY", {
          hour: "2-digit",
          minute: "2-digit",
          hour12: true,
          timeZone: "Asia/Kuala_Lumpur",
        })
      : "";
    alerts.push({
      id: `${patient.id}:${candidate.date}:${Math.round(candidate.cgm)}`,
      patientId: patient.id,
      patientName: patient.name || patient.id,
      direction: candidate.cgm < 70 ? "low" : "high",
      glucoseMgDl: Math.round(candidate.cgm),
      recordedAt: candidate.date || new Date(candidate.timestamp).toISOString(),
      dateLabel,
      timeLabel,
    });
  }
  return alerts.sort((a, b) => (a.direction === "low" ? -1 : 1) - (b.direction === "low" ? -1 : 1) || b.glucoseMgDl - a.glucoseMgDl);
}
