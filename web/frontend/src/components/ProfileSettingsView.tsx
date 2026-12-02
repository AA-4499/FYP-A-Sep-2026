import React, { useEffect, useState } from "react";
import { Check, User } from "lucide-react";
import {
  AVATAR_COLOR_OPTIONS,
  avatarColorClass,
  profileInitials,
  saveMyProfile,
  type AvatarColor,
  type UserProfilePreference,
} from "../lib/profilePreferences";

interface ProfileSettingsViewProps {
  profile: UserProfilePreference | null;
  roleLabel: "Doctor" | "Patient";
  onProfileUpdated: (next: UserProfilePreference) => void;
  extraMeta?: { label: string; value: string }[];
}

export function ProfileSettingsView({
  profile,
  roleLabel,
  onProfileUpdated,
  extraMeta = [],
}: ProfileSettingsViewProps) {
  const [name, setName] = useState(profile?.full_name || "");
  const [color, setColor] = useState<AvatarColor>(profile?.avatar_color || "teal");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [savedNotice, setSavedNotice] = useState("");

  useEffect(() => {
    if (profile) {
      setName(profile.full_name || "");
      setColor(profile.avatar_color || "teal");
    }
  }, [profile]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setSavedNotice("");
    setSaving(true);
    try {
      const updated = await saveMyProfile({ full_name: name, avatar_color: color });
      onProfileUpdated(updated);
      setSavedNotice("Profile saved. Your workspace name and icon have been updated.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update profile.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="rounded-2xl border border-clinical-border bg-clinical-surface p-5 shadow-clinical-card sm:p-6 space-y-5">
      <div className="flex items-center gap-4">
        <div
          className={`flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl text-lg font-bold shadow-sm ${avatarColorClass(color)}`}
        >
          {profileInitials(name || profile?.full_name, roleLabel[0])}
        </div>
        <div className="min-w-0">
          <h1 className="text-xl font-bold text-clinical-ink">My Profile</h1>
          <p className="text-xs text-clinical-muted mt-0.5">
            Personalize how your name and icon appear across your {roleLabel.toLowerCase()} workspace.
          </p>
        </div>
      </div>

      {extraMeta.length > 0 && (
        <dl className="grid gap-3 rounded-xl border border-clinical-borderSubtle bg-clinical-ground p-4 text-xs sm:grid-cols-2">
          {extraMeta.map((item) => (
            <div key={item.label}>
              <dt className="text-clinical-muted">{item.label}</dt>
              <dd className="mt-1 font-semibold text-clinical-ink break-words">{item.value}</dd>
            </div>
          ))}
        </dl>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="block text-xs font-semibold text-clinical-secondary">
            Display name
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={roleLabel === "Doctor" ? "e.g. Andy Doctor" : "e.g. Alex Tan"}
              className="mt-1.5 w-full max-w-md rounded-xl border border-clinical-border bg-white px-3.5 py-2.5 text-sm text-clinical-ink outline-none focus:border-clinical-primary focus:ring-2 focus:ring-clinical-primary/20"
            />
          </label>
          <p className="mt-1 text-xs text-clinical-muted">
            Preview header: <strong className="text-clinical-ink">{(name.trim() || roleLabel) + "'s workspace"}</strong>
          </p>
        </div>

        <div>
          <span className="block text-xs font-semibold text-clinical-secondary mb-2">
            Profile icon colour
          </span>
          <div className="flex flex-wrap gap-2">
            {AVATAR_COLOR_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setColor(opt.id)}
                aria-pressed={color === opt.id}
                className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-medium transition ${
                  color === opt.id
                    ? "border-clinical-primary bg-clinical-primarySubtle text-clinical-primary"
                    : "border-clinical-border bg-white text-clinical-secondary hover:bg-clinical-subtleBg"
                }`}
              >
                <span className={`flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold ${opt.bg}`}>
                  {color === opt.id ? <Check className="h-3 w-3" /> : <User className="h-3 w-3" />}
                </span>
                <span>{opt.label}</span>
              </button>
            ))}
          </div>
        </div>

        {error && (
          <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700">
            {error}
          </p>
        )}
        {savedNotice && (
          <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-700">
            {savedNotice}
          </p>
        )}

        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-2 rounded-xl bg-clinical-primary px-4 py-2.5 text-xs font-semibold text-white hover:bg-clinical-primaryHover disabled:opacity-50 transition"
        >
          {saving ? "Saving…" : "Save profile"}
        </button>
      </form>
    </section>
  );
}
