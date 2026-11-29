/** Header for the Doctor dashboard and Patient workspace. */
import React, { useState } from "react";
import {
  Search,
  User,
  ChevronDown,
  KeyRound,
  Database,
  Settings,
} from "lucide-react";
import type { Patient } from "../types";
import { DoctorNotificationsBell } from "./DoctorNotificationsBell";
import type { StoredRecommendation } from "../lib/recommendationsApi";
import {
  avatarColorClass,
  formatWorkspaceTitle,
  profileInitials,
  type AvatarColor,
} from "../lib/profilePreferences";

interface TopBarProps {
  mode: "patient" | "doctor";
  showPatientSearch?: boolean;
  currentPatient: Patient | undefined;
  patientsList: Patient[];
  isSupabaseConnected: boolean;
  isLoadingDatabase?: boolean;
  onSelectPatient: (patientId: string) => void;
  onSwitchMode: (mode: "patient" | "doctor") => void;
  onOpenAuth: () => void;
  isDemo: boolean;
  onOpenSupabaseModal: () => void;
  userDisplayName?: string;
  userAvatarColor?: AvatarColor;
  onOpenProfile?: () => void;
  onOpenSettings?: () => void;
  pendingRecommendations?: StoredRecommendation[];
  onOpenPatientFromAlert?: (patientId: string) => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  mode,
  currentPatient,
  showPatientSearch = true,
  patientsList,
  isSupabaseConnected,
  isLoadingDatabase = false,
  onSelectPatient,
  onOpenAuth,
  isDemo,
  userDisplayName,
  userAvatarColor = "teal",
  onOpenProfile,
  onOpenSettings,
  pendingRecommendations = [],
  onOpenPatientFromAlert,
}) => {
  const [searchQuery, setSearchQuery] = useState("");
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [isProfileMenuOpen, setIsProfileMenuOpen] = useState(false);
  const roleLabel = mode === "doctor" ? "Doctor" : "Patient";
  const displayName = (userDisplayName || "").trim() || roleLabel;
  const workspaceTitle = formatWorkspaceTitle(userDisplayName, mode);

  const filtered = patientsList.filter(
    (p) =>
      p.id.toLowerCase().includes(searchQuery.toLowerCase()) ||
      p.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      p.displayId.toLowerCase().includes(searchQuery.toLowerCase()),
  );

  return (
    <header className="bg-clinical-surface rounded-2xl border border-clinical-border shadow-clinical-card p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
      {/* Left: Mode Context */}
      {mode === "doctor" && !showPatientSearch ? (
        <p className="text-sm font-semibold text-clinical-secondary">{workspaceTitle}</p>
      ) : mode === "doctor" || !currentPatient ? (
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <div className="relative w-full sm:w-64 xl:w-80">
            <Search className="w-3.5 h-3.5 text-clinical-faint absolute left-3 top-2.5 pointer-events-none" />
            <input
              type="text"
              aria-label="Search patient records"
              placeholder="Search patients…"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setIsDropdownOpen(true);
              }}
              onFocus={() => setIsDropdownOpen(true)}
              className="w-full pl-9 pr-3 py-1.5 text-xs bg-clinical-ground border border-clinical-border rounded-lg text-clinical-ink placeholder-clinical-faint focus:outline-none focus:ring-1 focus:ring-clinical-primary focus:bg-clinical-surface transition"
            />

            {/* Dropdown list if searching or opened */}
            {isDropdownOpen && (
              <div className="absolute top-10 left-0 w-full min-w-64 bg-clinical-surface rounded-xl shadow-clinical-dropdown border border-clinical-border py-1.5 z-50 text-xs">
                <div className="px-3 py-1 border-b border-clinical-borderSubtle text-xs font-medium text-clinical-muted flex items-center justify-between">
                  <span>Patient Cohort Records</span>
                  {isSupabaseConnected && (
                    <span className="text-emerald-600 font-bold">Supabase</span>
                  )}
                </div>
                <div className="max-h-52 overflow-y-auto">
                  {filtered.map((p) => (
                    <button
                      key={p.id}
                      onClick={() => {
                        onSelectPatient(p.id);
                        setIsDropdownOpen(false);
                        setSearchQuery("");
                      }}
                      className="w-full text-left px-3 py-2 flex items-center justify-between hover:bg-slate-50 transition text-slate-700"
                    >
                      <div className="flex items-center gap-2">
                        <span className="w-6 h-6 rounded-full bg-blue-50 text-blue-700 flex items-center justify-center text-[10px] font-bold">
                          {p.avatarInitials}
                        </span>
                        <div>
                          <div className="flex items-center gap-1.5">
                            <strong className="text-slate-900">{p.name}</strong>
                            {p.hasContinuousCGM && (
                              <span className="px-1.5 py-0.5 rounded text-[8px] font-bold bg-blue-50 text-blue-700 border border-blue-200">
                                CGM recorded
                              </span>
                            )}
                          </div>
                          <span className="text-[10px] text-slate-400">
                            {p.id}
                          </span>
                        </div>
                      </div>
                      <span className="text-[10px] text-slate-500 font-semibold">
                        HbA1c:{" "}
                        {Number.isFinite(p.hba1c)
                          ? p.hba1c + "%"
                          : "Not recorded"}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      ) : (
        /* Patient Mode Left Profile */
        <div className="flex items-center gap-3.5">
          <div className="w-10 h-10 rounded-full bg-blue-100 text-blue-700 font-bold flex items-center justify-center text-xs shrink-0">
            {currentPatient.avatarInitials}
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-sm sm:text-base font-bold text-slate-900 leading-tight">
                {currentPatient.name}
              </h2>
              {currentPatient.hasContinuousCGM ? (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                  <span>Recorded CGM</span>
                </span>
              ) : (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-slate-100 text-slate-600 border border-slate-200">
                  Admission Labs Only
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              {currentPatient.condition || "Condition not recorded"}
              {Number.isFinite(currentPatient.age)
                ? ", age " + currentPatient.age
                : ""}
              {Number.isFinite(currentPatient.bmi)
                ? ", BMI " + currentPatient.bmi
                : ""}
            </p>
          </div>
        </div>
      )}

      {/* Right Controls */}
      <div className="flex items-center gap-2 sm:gap-3 self-end sm:self-auto">
        {/* Read-only connection status indicator */}
        <div
          className={`px-2.5 py-1.5 rounded-xl border text-xs font-semibold flex items-center gap-1.5 ${
            isSupabaseConnected
              ? "bg-emerald-50 border-emerald-200 text-emerald-700"
              : isLoadingDatabase
                ? "bg-amber-50 border-amber-200 text-amber-700"
                : "bg-slate-50 border-slate-200 text-slate-600"
          }`}
        >
          <Database
            className={`w-3.5 h-3.5 ${
              isSupabaseConnected
                ? "text-emerald-600"
                : isLoadingDatabase
                  ? "text-amber-600"
                  : "text-slate-400"
            }`}
          />
          <span className="text-xs">
            {isSupabaseConnected
              ? "Connected"
              : isLoadingDatabase
                ? "Connecting…"
                : "Offline"}
          </span>
        </div>

        {/* Doctor Notifications Bell (Right-hand side with red dot) */}
        {!isDemo && (
          <DoctorNotificationsBell
            patients={patientsList}
            pendingRecommendations={pendingRecommendations}
            onOpenPatient={(patientId) => {
              if (onOpenPatientFromAlert) onOpenPatientFromAlert(patientId);
              else onSelectPatient(patientId);
            }}
          />
        )}

        {/* Workspace profile menu */}
        <div className="relative">
          <button
            onClick={() => setIsProfileMenuOpen(!isProfileMenuOpen)}
            aria-label={`${displayName} workspace menu`}
            aria-expanded={isProfileMenuOpen}
            className="flex items-center gap-2 pl-2 pr-2.5 py-1 rounded-xl hover:bg-slate-50 transition border border-transparent hover:border-slate-200"
          >
            <div className={`w-7 h-7 rounded-full flex items-center justify-center font-bold text-xs ${avatarColorClass(userAvatarColor)}`}>
              {profileInitials(displayName, roleLabel[0])}
            </div>
            <div className="text-left hidden sm:block">
              <span className="block text-xs font-bold text-slate-900 leading-tight">
                {displayName}
              </span>
            </div>
            <ChevronDown className="w-3 h-3 text-slate-400" />
          </button>

          {isProfileMenuOpen && (
            <div className="absolute right-0 top-10 w-52 bg-clinical-surface rounded-xl shadow-clinical-dropdown border border-clinical-border py-1.5 z-50 text-xs space-y-1">
              <div className="px-3 py-1.5 border-b border-clinical-borderSubtle">
                <strong className="block text-clinical-ink font-bold truncate">
                  {workspaceTitle}
                </strong>
                <span className="text-xs text-clinical-muted">
                  {isDemo
                    ? "Sample dashboard preview"
                    : "Connected clinical records"}
                </span>
              </div>
              {onOpenProfile && !isDemo && (
                <button
                  onClick={() => {
                    onOpenProfile();
                    setIsProfileMenuOpen(false);
                  }}
                  className="w-full text-left px-3 py-2 hover:bg-clinical-subtleBg flex items-center gap-2 text-clinical-secondary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-clinical-primary"
                >
                  <User className="w-3.5 h-3.5 text-clinical-primary" />
                  <span>My profile</span>
                </button>
              )}
              {onOpenSettings && (
                <button
                  onClick={() => {
                    onOpenSettings();
                    setIsProfileMenuOpen(false);
                  }}
                  className="w-full text-left px-3 py-2 hover:bg-clinical-subtleBg flex items-center gap-2 text-clinical-secondary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-clinical-primary"
                >
                  <Settings className="w-3.5 h-3.5 text-clinical-primary" />
                  <span>Settings</span>
                </button>
              )}
              {isDemo && (
                <button
                  onClick={() => {
                    onOpenAuth();
                    setIsProfileMenuOpen(false);
                  }}
                  className="w-full text-left px-3 py-2 hover:bg-clinical-subtleBg flex items-center gap-2 text-clinical-secondary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-clinical-primary"
                >
                  <KeyRound className="w-3.5 h-3.5 text-clinical-primary" />
                  <span>Sign in / Register</span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Backdrop */}
      {(isDropdownOpen || isProfileMenuOpen) && (
        <div
          className="fixed inset-0 z-40"
          onClick={() => {
            setIsDropdownOpen(false);
            setIsProfileMenuOpen(false);
          }}
        />
      )}
    </header>
  );
};
