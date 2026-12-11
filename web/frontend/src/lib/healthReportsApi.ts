import { getSupabaseClient } from "./supabase";

export interface PatientHealthReport {
  id: string;
  patient_id: string;
  report_date: string;
  report_type: string;
  title: string;
  clinic_name: string | null;
  summary_metrics: Record<string, string | number>;
  notes: string | null;
  file_path: string | null;
  file_name: string | null;
  file_mime: string | null;
  verified_by_doctor: boolean;
  verified_at: string | null;
  created_at: string;
}

export const REPORT_TYPES = [
  "General Health Checkup",
  "Blood Test / HbA1c",
  "Lipid Panel",
  "Renal / Kidney Panel",
  "Clinic Summary",
] as const;

export async function listHealthReports(patientId: string): Promise<PatientHealthReport[]> {
  const client = getSupabaseClient();
  if (!client || !patientId) return [];
  const { data, error } = await client
    .from("patient_health_reports")
    .select("*")
    .eq("patient_id", patientId)
    .order("report_date", { ascending: false })
    .order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  return (data || []) as PatientHealthReport[];
}

export async function uploadHealthReport(input: {
  patient_id: string;
  report_date: string;
  report_type: string;
  title: string;
  clinic_name?: string;
  summary_metrics?: Record<string, string | number>;
  notes?: string;
  file?: File | null;
  verified_by_doctor?: boolean;
}): Promise<PatientHealthReport> {
  const client = getSupabaseClient();
  if (!client) throw new Error("Supabase is not configured.");
  const { data: userData } = await client.auth.getUser();
  const uid = userData.user?.id ?? null;
  if (!uid) throw new Error("Sign in to upload health reports.");

  let file_path: string | null = null;
  let file_name: string | null = null;
  let file_mime: string | null = null;

  if (input.file) {
    const safeName = input.file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
    file_path = `${input.patient_id}/${Date.now()}_${safeName}`;
    file_name = input.file.name;
    file_mime = input.file.type || "application/octet-stream";
    const { error: uploadError } = await client.storage
      .from("patient-reports")
      .upload(file_path, input.file, { contentType: file_mime, upsert: false });
    if (uploadError) throw new Error(`File upload failed: ${uploadError.message}`);
  }

  const verified = Boolean(input.verified_by_doctor);
  const { data, error } = await client
    .from("patient_health_reports")
    .insert({
      patient_id: input.patient_id,
      report_date: input.report_date || new Date().toISOString().slice(0, 10),
      report_type: input.report_type || "General Health Checkup",
      title: input.title.trim(),
      clinic_name: input.clinic_name?.trim() || null,
      summary_metrics: input.summary_metrics || {},
      notes: input.notes?.trim() || null,
      file_path,
      file_name,
      file_mime,
      verified_by_doctor: verified,
      verified_by: verified ? uid : null,
      verified_at: verified ? new Date().toISOString() : null,
      uploaded_by: uid,
    })
    .select("*")
    .single();
  if (error) throw new Error(error.message);
  return data as PatientHealthReport;
}

export async function getHealthReportUrl(filePath: string): Promise<string> {
  const client = getSupabaseClient();
  if (!client) throw new Error("Supabase is not configured.");
  const { data, error } = await client.storage
    .from("patient-reports")
    .createSignedUrl(filePath, 120);
  if (error || !data?.signedUrl) throw new Error(error?.message || "Could not open file.");
  return data.signedUrl;
}

export async function verifyHealthReport(id: string): Promise<void> {
  const client = getSupabaseClient();
  if (!client) throw new Error("Supabase is not configured.");
  const { data: userData } = await client.auth.getUser();
  const { error } = await client
    .from("patient_health_reports")
    .update({
      verified_by_doctor: true,
      verified_by: userData.user?.id ?? null,
      verified_at: new Date().toISOString(),
    })
    .eq("id", id);
  if (error) throw new Error(error.message);
}

export async function deleteHealthReport(id: string, filePath?: string | null): Promise<void> {
  const client = getSupabaseClient();
  if (!client) throw new Error("Supabase is not configured.");
  if (filePath) {
    await client.storage.from("patient-reports").remove([filePath]).catch(() => {});
  }
  const { error } = await client.from("patient_health_reports").delete().eq("id", id);
  if (error) throw new Error(error.message);
}

export async function logPatientGlucoseEntry(input: {
  patient_id: string;
  date: string;
  cgm?: number | null;
  cbg?: number | null;
  dietary_intake?: string;
  insulin_sc?: string;
}): Promise<void> {
  const client = getSupabaseClient();
  if (!client) throw new Error("Supabase is not configured.");
  const { error } = await client.rpc("log_patient_glucose_entry", {
    p_patient_id: input.patient_id,
    p_date: input.date,
    p_cgm: input.cgm ?? null,
    p_cbg: input.cbg ?? null,
    p_dietary_intake: input.dietary_intake?.trim() || null,
    p_insulin_sc: input.insulin_sc?.trim() || null,
  });
  if (error) throw new Error(error.message);
}

export async function doctorUpdatePatientSummary(input: {
  patient_id: string;
  hba1c_pct?: number | null;
  weight_kg?: number | null;
  bmi?: number | null;
  fasting_glucose_mg_dl?: number | null;
  hypoglycemic_agents?: string;
  comorbidities?: string;
}): Promise<void> {
  const client = getSupabaseClient();
  if (!client) throw new Error("Supabase is not configured.");
  // Convert % HbA1c to mmol/mol for patient_summary storage: (HbA1c% - 2.15) * 10.929
  const hba1cMmol =
    typeof input.hba1c_pct === "number" && Number.isFinite(input.hba1c_pct)
      ? Number(((input.hba1c_pct - 2.15) * 10.929).toFixed(1))
      : null;
  const { error } = await client.rpc("doctor_update_patient_summary", {
    p_patient_id: input.patient_id,
    p_hba1c_mmol: hba1cMmol,
    p_weight_kg: input.weight_kg ?? null,
    p_bmi: input.bmi ?? null,
    p_fasting_glucose: input.fasting_glucose_mg_dl ?? null,
    p_hypoglycemic_agents: input.hypoglycemic_agents?.trim() || null,
    p_comorbidities: input.comorbidities?.trim() || null,
  });
  if (error) throw new Error(error.message);
}
