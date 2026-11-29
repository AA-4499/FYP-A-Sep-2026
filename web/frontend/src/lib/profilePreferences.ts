import { getSupabaseClient } from "./supabase";

export type AvatarColor = "teal" | "blue" | "indigo" | "emerald" | "amber" | "rose" | "slate";

export interface UserProfilePreference {
  id: string;
  full_name: string;
  email: string;
  avatar_color: AvatarColor;
  role: string;
  department?: string | null;
  patient_id?: string | null;
}

export const AVATAR_COLOR_OPTIONS: { id: AvatarColor; label: string; bg: string; ring: string }[] = [
  { id: "teal", label: "Teal", bg: "bg-teal-600 text-white", ring: "ring-teal-500" },
  { id: "blue", label: "Blue", bg: "bg-blue-600 text-white", ring: "ring-blue-500" },
  { id: "indigo", label: "Indigo", bg: "bg-indigo-600 text-white", ring: "ring-indigo-500" },
  { id: "emerald", label: "Emerald", bg: "bg-emerald-600 text-white", ring: "ring-emerald-500" },
  { id: "amber", label: "Amber", bg: "bg-amber-600 text-white", ring: "ring-amber-500" },
  { id: "rose", label: "Rose", bg: "bg-rose-600 text-white", ring: "ring-rose-500" },
  { id: "slate", label: "Slate", bg: "bg-slate-800 text-white", ring: "ring-slate-600" },
];

export function avatarColorClass(color?: string | null): string {
  return AVATAR_COLOR_OPTIONS.find((item) => item.id === color)?.bg ?? "bg-teal-600 text-white";
}

export function profileInitials(name?: string | null, fallback = "U"): string {
  const cleaned = (name || "").replace(/^Dr\.?\s+/i, "").trim();
  if (!cleaned) return fallback;
  const parts = cleaned.split(/[\s.@_-]+/).filter(Boolean);
  return parts.slice(0, 2).map((p) => p[0]).join("").toUpperCase() || fallback;
}

export function formatWorkspaceTitle(displayName?: string | null, role: "doctor" | "patient" = "doctor"): string {
  const trimmed = (displayName || "").trim();
  if (!trimmed) return role === "doctor" ? "Doctor workspace" : "Patient workspace";
  return `${trimmed}'s workspace`;
}

export async function loadMyProfile(): Promise<UserProfilePreference | null> {
  const client = getSupabaseClient();
  if (!client) return null;
  const { data: userData } = await client.auth.getUser();
  const user = userData.user;
  if (!user) return null;
  const { data } = await client
    .from("profiles")
    .select("id, full_name, avatar_color, role, department, patient_id")
    .eq("id", user.id)
    .maybeSingle();
  const fallbackName =
    (typeof user.user_metadata?.full_name === "string" && user.user_metadata.full_name.trim()) ||
    user.email?.split("@")[0] ||
    "User";
  return {
    id: user.id,
    full_name: (data?.full_name as string) || fallbackName,
    email: user.email || "",
    avatar_color: ((data?.avatar_color as AvatarColor) || "teal"),
    role: (data?.role as string) || "patient",
    department: (data?.department as string | null) ?? null,
    patient_id: (data?.patient_id as string | null) ?? null,
  };
}

export async function saveMyProfile(input: {
  full_name: string;
  avatar_color: AvatarColor;
}): Promise<UserProfilePreference> {
  const client = getSupabaseClient();
  if (!client) throw new Error("Supabase is not configured.");
  const trimmed = input.full_name.trim();
  if (!trimmed) throw new Error("Display name cannot be empty.");
  const { data, error } = await client.rpc("update_my_profile", {
    p_full_name: trimmed,
    p_avatar_color: input.avatar_color,
  });
  if (error) throw new Error(error.message);
  await client.auth.updateUser({ data: { full_name: trimmed, avatar_color: input.avatar_color } }).catch(() => {});
  const { data: userData } = await client.auth.getUser();
  const row = (data || {}) as Record<string, unknown>;
  return {
    id: String(row.id || userData.user?.id || ""),
    full_name: String(row.full_name || trimmed),
    email: userData.user?.email || "",
    avatar_color: ((row.avatar_color as AvatarColor) || input.avatar_color),
    role: String(row.role || ""),
    department: (row.department as string | null) ?? null,
    patient_id: (row.patient_id as string | null) ?? null,
  };
}
