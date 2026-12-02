import { getSupabaseClient } from "./supabase";

export interface SupabaseActivityItem {
  code: string;
  label: string;
  compendium_code: string;
  met: number;
  intensity: string;
}

export interface SupabaseInsulinItem {
  code: string;
  label: string;
  onset_minutes: number;
  peak_minutes: number;
  duration_minutes: number;
}

let cachedActivities: SupabaseActivityItem[] | null = null;
let cachedInsulins: SupabaseInsulinItem[] | null = null;

export async function fetchWhatIfActivityCatalog(): Promise<SupabaseActivityItem[]> {
  if (cachedActivities) return cachedActivities;
  const client = getSupabaseClient();
  if (!client) return [];
  const { data, error } = await client
    .from("whatif_activity_catalog")
    .select("code, label, compendium_code, met, intensity")
    .order("sort_order", { ascending: true });
  if (error || !data) return [];
  cachedActivities = data as SupabaseActivityItem[];
  return cachedActivities;
}

export async function fetchWhatIfInsulinFormulations(): Promise<SupabaseInsulinItem[]> {
  if (cachedInsulins) return cachedInsulins;
  const client = getSupabaseClient();
  if (!client) return [];
  const { data, error } = await client
    .from("whatif_insulin_formulations")
    .select("code, label, onset_minutes, peak_minutes, duration_minutes")
    .order("sort_order", { ascending: true });
  if (error || !data) return [];
  cachedInsulins = data as SupabaseInsulinItem[];
  return cachedInsulins;
}
