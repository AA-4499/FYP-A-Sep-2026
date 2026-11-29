import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { ChevronDown, PanelRightClose, RefreshCw, Settings, User as UserIcon } from "lucide-react";
import { getSupabaseClient } from "../lib/supabase";
import { loadPatientDashboard } from "../lib/patientDashboard";
import type { PatientDashboardData } from "../lib/patientDashboard";
import type { NavigationModule } from "../types";
import { LabResultsView } from "./LabResultsView";
import { FontSizeSettings } from "./FontSizeSettings";
import { ErrorBoundary } from "./ErrorBoundary";
import { Sidebar } from "./Sidebar";
import { ProfileSettingsView } from "./ProfileSettingsView";
import { HealthReportsSection } from "./HealthReportsSection";
import { GlucoseCalendarBar } from "./GlucoseCalendarBar";
import {
  RecordedMonitoring,
  RecordedReport,
} from "./ClinicalWorkspace";
import { RiskSimulationView } from "./RiskSimulationView";
import { mapClinicalRecord } from "../lib/clinicalData";
import { readClinicalRows } from "../lib/supabaseRows";
import { PatientHomeView } from "./PatientHomeView";
import { PatientRightSidebar } from "./PatientRightSidebar";
import { listPredictionResults } from "../lib/predictionResults";
import type { GlucoseForecast } from "../lib/forecast";
import { buildPatientRecommendations, type PatientKnowledgeGraph } from "../lib/patientRecommendations";
import { loadPatientKnowledgeGraph } from "../lib/patientKnowledgeGraph";
import {
  avatarColorClass,
  formatWorkspaceTitle,
  loadMyProfile,
  profileInitials,
  type UserProfilePreference,
} from "../lib/profilePreferences";
import {
  enqueueAutoRecommendations,
  listPatientRecommendations,
  mapStoredToSidebarRecommendation,
  type StoredRecommendation,
} from "../lib/recommendationsApi";

const card =
  "rounded-2xl border border-clinical-border bg-clinical-surface p-5 shadow-clinical-card sm:p-6";
const pages = new Set<NavigationModule>([
  "patient_home",
  "patient_profile",
  "patient_monitoring",
  "patient_digital_twin",
  "patient_reports",
  "patient_settings",
  "patient_lab_results",
]);

export function PatientWorkspace({
  user,
  error: authError,
  onExit,
}: {
  user: User;
  error: string;
  onExit: () => void;
}) {
  const [page, setPage] = useState<NavigationModule>(() => {
    const saved =
      typeof window !== "undefined"
        ? localStorage.getItem("dt_patient_active_page")
        : null;
    return saved && saved !== "patient_recommendations" && pages.has(saved as NavigationModule)
      ? (saved as NavigationModule)
      : "patient_home";
  });
  const [data, setData] = useState<PatientDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const hasLoadedDashboard = useRef(false);
  const [isRightSidebarOpen, setIsRightSidebarOpen] = useState(true);
  const [latestForecast, setLatestForecast] = useState<GlucoseForecast | null>(null);
  const [forecastUpdatedAt, setForecastUpdatedAt] = useState<string | null>(null);
  const [knowledgeGraph, setKnowledgeGraph] = useState<PatientKnowledgeGraph | null>(null);
  const [digitalTwinInitialTab, setDigitalTwinInitialTab] = useState<"forecast" | "events">("forecast");
  const [recommendationsUpdatedAt, setRecommendationsUpdatedAt] = useState(() => new Date().toLocaleTimeString());
  useEffect(() => {
    let cancelled = false;
    if (!hasLoadedDashboard.current) setLoading(true);
    setError("");
    const client = getSupabaseClient();
    if (!client) {
      setError("Unable to connect to your account. Please try again.");
      setLoading(false);
      return;
    }
    void loadPatientDashboard(client, user.id)
      .then(async (result) => {
        if (result.profile.patient_id) {
          result = {
            ...result,
            readings: await readClinicalRows(
              client,
              "patient_detail",
              result.profile.patient_id,
            ),
          };
        }
        if (!cancelled) {
          hasLoadedDashboard.current = true;
          setData(result);
        }
      })
      .catch((failure) => {
        if (!cancelled && !hasLoadedDashboard.current)
          setError(
            failure instanceof Error
              ? failure.message
              : "Unable to load your dashboard.",
          );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [user.id, retry]);
  useEffect(() => {
    const refreshWhenActive = () => {
      if (document.visibilityState === "visible") setRetry(value => value + 1);
    };
    const timer = window.setInterval(refreshWhenActive, 60_000);
    window.addEventListener("focus", refreshWhenActive);
    document.addEventListener("visibilitychange", refreshWhenActive);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refreshWhenActive);
      document.removeEventListener("visibilitychange", refreshWhenActive);
    };
  }, []);
  const name =
    data?.profile.full_name?.trim() ||
    (typeof user.user_metadata?.full_name === "string"
      ? user.user_metadata.full_name.trim()
      : "") ||
    "Patient";
  const recordId = data?.profile.patient_id;
  const patient = useMemo(
    () =>
      data
        ? {
            ...mapClinicalRecord(
              { ...data.summary, "Patient Number": recordId ?? "" },
              data.readings,
            ),
            name,
          }
        : null,
    [data, recordId, name],
  );
  useEffect(() => {
    let cancelled = false;
    setLatestForecast(null);
    setForecastUpdatedAt(null);
    if (!patient) return () => { cancelled = true; };
    void listPredictionResults(patient.id, 0).then(rows => {
      if (cancelled || !rows[0]) return;
      const saved = rows[0];
      setLatestForecast(saved.scenario ? { ...saved.output, ...saved.scenario } : saved.output);
      setForecastUpdatedAt(saved.created_at);
    }).catch(() => { /* Recommendations can still use current readings without saved forecasts. */ });
    return () => { cancelled = true; };
  }, [patient?.id, retry]);

  useEffect(() => {
    let cancelled = false;
    setKnowledgeGraph(null);
    if (!patient || patient.dataSource !== "supabase") return () => { cancelled = true; };
    void loadPatientKnowledgeGraph(patient).then(graph => { if (!cancelled) setKnowledgeGraph(graph); }).catch(() => { if (!cancelled) setKnowledgeGraph(null); });
    return () => { cancelled = true; };
  }, [patient?.id, patient?.condition, retry]);

  const [myProfile, setMyProfile] = useState<UserProfilePreference | null>(null);
  const [approvedRecs, setApprovedRecs] = useState<StoredRecommendation[]>([]);
  const [isProfileMenuOpen, setIsProfileMenuOpen] = useState(false);

  useEffect(() => {
    loadMyProfile().then(setMyProfile).catch(() => {});
  }, [user.id]);

  const handleForecastUpdate = useCallback((forecast: GlucoseForecast | null, updatedAt: string | null) => {
    setLatestForecast(forecast);
    setForecastUpdatedAt(updatedAt);
  }, []);
  const recommendations = useMemo(() => patient ? buildPatientRecommendations({
    patient,
    forecast: latestForecast,
    knowledgeGraph,
    forecastSavedAt: forecastUpdatedAt,
  }) : [], [patient, latestForecast, knowledgeGraph, forecastUpdatedAt]);

  useEffect(() => {
    if (!patient?.id) {
      setApprovedRecs([]);
      return;
    }
    listPatientRecommendations(patient.id).then(setApprovedRecs).catch(() => {});
  }, [patient?.id, retry]);

  useEffect(() => {
    if (!patient?.id || !recommendations.length) return;
    enqueueAutoRecommendations(patient.id, recommendations)
      .then(() => listPatientRecommendations(patient.id).then(setApprovedRecs))
      .catch(() => {});
  }, [patient?.id, recommendations]);

  const approvedSidebarRecommendations = useMemo(
    () => approvedRecs.filter((r) => r.status === "approved").map(mapStoredToSidebarRecommendation),
    [approvedRecs],
  );
  const displayName = myProfile?.full_name || name;

  useEffect(() => {
    setRecommendationsUpdatedAt(new Date().toLocaleTimeString());
  }, [patient, latestForecast, knowledgeGraph, forecastUpdatedAt]);
  const navigate = (module: NavigationModule, twinTab: "forecast" | "events" = "forecast") => {
    const aliases: Partial<Record<NavigationModule, NavigationModule>> = {
      monitoring: "patient_monitoring",
      digital_twin: "patient_digital_twin",
      reports: "patient_reports",
      patient_dashboard: "patient_home",
    };
    const next = aliases[module] ?? module;
    if (pages.has(next)) {
      if (next === "patient_digital_twin") setDigitalTwinInitialTab(twinTab);
      setPage(next);
      if (typeof window !== "undefined") {
        localStorage.setItem("dt_patient_active_page", next);
      }
    }
  };
  const condition =
    typeof data?.summary?.["Type of Diabetes"] === "string"
      ? data.summary["Type of Diabetes"]
      : "";
  return (
    <div className="min-h-screen bg-clinical-ground p-3 font-sans text-slate-900 sm:p-5 lg:p-7">
      <div className="mx-auto flex max-w-[1680px] flex-col items-start gap-5 lg:flex-row lg:gap-6">
        <Sidebar
          mode="patient"
          activeModule={page}
          onSelectModule={navigate}
          currentPatientName={displayName}
          onSignOut={onExit}
          selfService
        />
        <main className="w-full min-w-0 flex-1 space-y-5">
          <header className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200/90 bg-white p-3.5 shadow-sm sm:flex-row sm:items-center sm:p-4">
            <div className="flex min-w-0 items-center gap-3">
              <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-xs font-bold ${avatarColorClass(myProfile?.avatar_color || "blue")}`}>
                {profileInitials(displayName, "P")}
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-sm font-bold leading-tight sm:text-base">
                    {formatWorkspaceTitle(displayName, "patient")}
                  </h1>
                  {patient?.hasContinuousCGM && (
                    <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-xs font-bold text-emerald-700">
                      CGM readings available
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-xs text-slate-500">
                  {condition || "Your personal health dashboard"}
                  {patient && Number.isFinite(patient.bmi)
                    ? ` · BMI ${patient.bmi}`
                    : ""}
                </p>
                {recordId && (
                  <p className="mt-1 break-all text-xs font-semibold text-clinical-primary">
                    Patient No. {recordId}
                  </p>
                )}
              </div>
            </div>
            <div className="flex items-center gap-2.5 self-end sm:self-auto">
              <button
                disabled={loading}
                onClick={() => setRetry((value) => value + 1)}
                className="flex items-center gap-1.5 rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-600 disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
                />
                Refresh
              </button>
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setIsProfileMenuOpen((prev) => !prev)}
                  aria-label={`${displayName} workspace menu`}
                  aria-expanded={isProfileMenuOpen}
                  className="flex items-center gap-2 rounded-xl border border-transparent px-2 py-1 hover:border-slate-200 hover:bg-slate-50 transition"
                >
                  <span className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold ${avatarColorClass(myProfile?.avatar_color || "blue")}`}>
                    {profileInitials(displayName, "P")}
                  </span>
                  <span className="text-left hidden sm:block">
                    <span className="block text-xs font-bold text-slate-900">{displayName}</span>
                  </span>
                  <ChevronDown className="h-3 w-3 text-slate-400" />
                </button>
                {isProfileMenuOpen && (
                  <>
                    <div className="fixed inset-0 z-40" onClick={() => setIsProfileMenuOpen(false)} />
                    <div className="absolute right-0 top-10 z-50 w-52 rounded-xl border border-clinical-border bg-clinical-surface py-1.5 shadow-clinical-dropdown text-xs space-y-1">
                      <div className="border-b border-clinical-borderSubtle px-3 py-1.5">
                        <strong className="block truncate font-bold text-clinical-ink">
                          {formatWorkspaceTitle(displayName, "patient")}
                        </strong>
                        <span className="text-xs text-clinical-muted break-all">{user.email}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          navigate("patient_profile");
                          setIsProfileMenuOpen(false);
                        }}
                        className="flex w-full items-center gap-2 px-3 py-2 text-left text-clinical-secondary hover:bg-clinical-subtleBg"
                      >
                        <UserIcon className="h-3.5 w-3.5 text-clinical-primary" />
                        <span>My profile</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          navigate("patient_settings");
                          setIsProfileMenuOpen(false);
                        }}
                        className="flex w-full items-center gap-2 px-3 py-2 text-left text-clinical-secondary hover:bg-clinical-subtleBg"
                      >
                        <Settings className="h-3.5 w-3.5 text-clinical-primary" />
                        <span>Settings</span>
                      </button>
                    </div>
                  </>
                )}
              </div>
            </div>
          </header>
          <ErrorBoundary key={page}>
          {page === "patient_settings" && <FontSizeSettings />}
          {authError && (
            <p
              role="alert"
              className="rounded-xl bg-rose-50 p-4 text-sm text-rose-700"
            >
              {authError}
            </p>
          )}
          {loading ? (
            <section className={card} role="status">
              Loading your dashboard…
            </section>
          ) : error ? (
            <section role="alert" className={`${card} border-rose-200`}>
              <h2 className="font-semibold">Your dashboard is unavailable</h2>
              <p className="mt-2 text-sm text-slate-600">{error}</p>
            </section>
          ) : (
            data &&
            patient && (
              <>
                {!recordId && (
                  <section className="rounded-2xl border border-blue-100 bg-blue-50 p-4">
                    <h2 className="text-sm font-semibold text-blue-900">
                      Your dashboard is ready
                    </h2>
                    <p className="mt-1 text-xs leading-relaxed text-blue-800">
                      Your Patient Number is being set up. Refresh shortly; if
                      it is still missing, contact your administrator.
                    </p>
                  </section>
                )}
                {recordId && !data.summary && (
                  <section
                    role="status"
                    className="rounded-2xl border border-amber-100 bg-amber-50 p-4 text-sm text-amber-900"
                  >
                    Your linked health summary is not available. Please contact
                    your care team.
                  </section>
                )}
                {page === "patient_home" && (
                  <PatientHomeView patient={patient} onNavigate={navigate} />
                )}
                {page === "patient_profile" && (
                  <ProfileSettingsView
                    profile={myProfile}
                    roleLabel="Patient"
                    onProfileUpdated={setMyProfile}
                    extraMeta={[
                      { label: "Email", value: user.email || "Not provided" },
                      { label: "Role", value: "Patient" },
                      { label: "Patient Number", value: recordId || "Being set up" },
                      {
                        label: "Care team doctor",
                        value:
                          data.assigned_doctor?.full_name?.trim() ||
                          (data.assigned_doctor?.id
                            ? `Doctor account ${data.assigned_doctor.id}`
                            : null) ||
                          "Not assigned",
                      },
                    ]}
                  />
                )}
                {page === "patient_monitoring" && (
                  <div className="space-y-5">
                    <GlucoseCalendarBar patient={patient} />
                    <RecordedMonitoring
                      patient={patient}
                      onNavigate={navigate}
                      allowPatientSelection={false}
                    />
                    <HealthReportsSection
                      patientId={patient.id}
                      isDoctor={false}
                      onClinicalDataLogged={() => setRetry((v) => v + 1)}
                    />
                  </div>
                )}
                {page === "patient_lab_results" && <LabResultsView key={patient.id} patient={patient} />}
                {page === "patient_reports" && (
                  <RecordedReport patient={patient} />
                )}
                {page === "patient_digital_twin" && (
                  <RiskSimulationView
                    key={patient.id}
                    patient={patient}
                    onNavigate={navigate}
                    initialTab={digitalTwinInitialTab}
                    onForecastUpdate={handleForecastUpdate}
                  />
                )}
              </>
            )
          )}
          </ErrorBoundary>
        </main>
        {!isRightSidebarOpen ? (
          <div className="flex justify-end shrink-0 lg:sticky lg:top-5 lg:block">
            <button
              type="button"
              onClick={() => setIsRightSidebarOpen(true)}
              aria-label="Show right sidebar"
              className="flex h-10 w-10 items-center justify-center rounded-2xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 shadow-sm transition"
            >
              <PanelRightClose size={18} className="rotate-180" />
            </button>
          </div>
        ) : (
          <PatientRightSidebar
            patient={patient}
            patientId={recordId || patient?.id}
            recommendations={approvedSidebarRecommendations}
            recommendationMode="care_team"
            recommendationsUpdatedAt={recommendationsUpdatedAt}
            canViewKnowledgeGraph={true}
            pendingReviewNotice={
              recommendations.length > 0 && approvedSidebarRecommendations.length === 0
                ? "New suggestions from your latest glucose data have been sent to your doctor for review and will appear here once approved."
                : undefined
            }
            onNavigate={navigate}
            isOpen={isRightSidebarOpen}
            onClose={() => setIsRightSidebarOpen(false)}
          />
        )}
      </div>
    </div>
  );
}
