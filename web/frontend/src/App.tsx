/** Clinical workspace. Database facts and research simulations have separate views. */
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PanelRightClose } from "lucide-react";
import { LabResultsView } from "./components/LabResultsView";
import { FontSizeSettings } from "./components/FontSizeSettings";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { Sidebar } from "./components/Sidebar";
import { TopBar } from "./components/TopBar";
import { AuthGateway } from "./components/AuthGateway";
import { SupabaseConfigModal } from "./components/SupabaseConfigModal";
import { RiskSimulationView } from "./components/RiskSimulationView";
import { PatientHomeView } from "./components/PatientHomeView";
import { PatientRightSidebar, type SidebarTab } from "./components/PatientRightSidebar";
import type { RecommendationDraftFromEvidence } from "./components/PatientKnowledgeGraphPanel";
import { ProfileSettingsView } from "./components/ProfileSettingsView";
import { HealthReportsSection } from "./components/HealthReportsSection";
import { DoctorRecommendationManager } from "./components/DoctorRecommendationManager";
import { createDemoRecommendations } from "./data/knowledgeGraphDemoData";
import { buildPatientRecommendations, type PatientKnowledgeGraph } from "./lib/patientRecommendations";
import { loadPatientKnowledgeGraph } from "./lib/patientKnowledgeGraph";
import { listPredictionResults } from "./lib/predictionResults";
import type { GlucoseForecast } from "./lib/forecast";
import {
  formatWorkspaceTitle,
  loadMyProfile,
  type UserProfilePreference,
} from "./lib/profilePreferences";
import {
  enqueueAutoRecommendations,
  listPatientRecommendations,
  listPendingRecommendationsForDoctor,
  mapStoredToSidebarRecommendation,
  type StoredRecommendation,
} from "./lib/recommendationsApi";
import {
  CohortOverview,
  PatientRegistry,
  RecordedMonitoring,
  RecordedReport,
} from "./components/ClinicalWorkspace";
import { fetchSupabasePatients, getSupabaseClient, clearSupabasePatientCache } from "./lib/supabase";
import { fetchDoctorAssignedPatientIds } from './lib/doctorAssignments';
import { DEMO_PATIENTS } from "./data/patientsData";
import type { NavigationModule, Patient, UserRole } from "./types";

const ClinicalOntologyView = React.lazy(async () => ({
  default: (await import("./components/ClinicalOntologyView")).ClinicalOntologyView,
}));

export const App: React.FC = () => (
  <AuthGateway
    renderWorkspace={(role, preview, onExit) =>
      role === "doctor" || role === "patient" ? (
        <Workspace
          key={`${role}-${preview}`}
          initialRole={role}
          isPreview={preview}
          onExit={onExit}
        />
      ) : null
    }
  />
);

function Workspace({
  initialRole,
  isPreview,
  onExit,
}: {
  initialRole: Exclude<UserRole, "admin">;
  isPreview: boolean;
  onExit: () => void;
}) {
  const [mode, setMode] = useState<Exclude<UserRole, "admin">>(initialRole);
  // AuthGateway routes verified admin accounts to AdminWorkspace.
  const canViewPredictions = !isPreview && initialRole === "doctor";
  const canViewKnowledgeGraph = !isPreview && initialRole === "doctor";
  const [doctorPage, setDoctorPage] = useState<NavigationModule>(() => {
    const saved =
      typeof window !== "undefined"
        ? localStorage.getItem("dt_doctor_active_page")
        : null;
    const allowedDoctorPages = new Set<string>([
      "doctor_overview",
      "doctor_patients",
      "doctor_profile",
      "doctor_reports",
      "doctor_settings",
      ...(canViewKnowledgeGraph ? ["doctor_knowledge_graph"] : []),
    ]);
    return saved && allowedDoctorPages.has(saved)
      ? (saved as NavigationModule)
      : "doctor_overview";
  });
  const [patientPage, setPatientPage] = useState<NavigationModule>(() => {
    const saved =
      typeof window !== "undefined"
        ? localStorage.getItem("dt_patient_active_page")
        : null;
    return saved === "patient_recommendations" || saved === "patient_knowledge_graph"
      ? "patient_home"
      : (saved as NavigationModule) || "patient_home";
  });
  const [patients, setPatients] = useState<Patient[]>([]);
  const [selectedId, setSelectedId] = useState<string>(() => {
    return typeof window !== "undefined"
      ? localStorage.getItem("dt_selected_patient_id") || ""
      : "";
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [loadedAt, setLoadedAt] = useState("");
  const [connectionOpen, setConnectionOpen] = useState(false);
  const [myProfile, setMyProfile] = useState<UserProfilePreference | null>(null);
  const [pendingDoctorRecs, setPendingDoctorRecs] = useState<StoredRecommendation[]>([]);
  const [storedPatientRecs, setStoredPatientRecs] = useState<StoredRecommendation[]>([]);
  const revision = useRef(0);

  const refreshDoctorNotifications = useCallback(async () => {
    if (isPreview || initialRole !== "doctor") return;
    try {
      setPendingDoctorRecs(await listPendingRecommendationsForDoctor());
    } catch {
      // Non-blocking notification fetch
    }
  }, [isPreview, initialRole]);

  useEffect(() => {
    if (isPreview) return;
    loadMyProfile().then(setMyProfile).catch(() => {});
    void refreshDoctorNotifications();
  }, [isPreview, refreshDoctorNotifications]);
  const refresh = useCallback(async () => {
    const request = ++revision.current;
    setLoading(true);
    setError("");
    clearSupabasePatientCache();
    try {
      const assignedIds = initialRole === 'doctor' && !isPreview
        ? new Set(await fetchDoctorAssignedPatientIds(getSupabaseClient())) : undefined;
      let records = await fetchSupabasePatients(assignedIds);
      if (records.length === 0 && isPreview) {
        records = DEMO_PATIENTS;
      }
      if (request !== revision.current) return;
      setPatients(records);
      setSelectedId((previous) =>
        records.some((p) => p.id === previous)
          ? previous
          : (records[0]?.id ?? ""),
      );
      setLoadedAt(new Date().toLocaleTimeString());
    } catch (failure) {
      if (request !== revision.current) return;
      if (isPreview) {
        setPatients(DEMO_PATIENTS);
        setSelectedId((previous) =>
          DEMO_PATIENTS.some((p) => p.id === previous)
            ? previous
            : (DEMO_PATIENTS[0]?.id ?? ""),
        );
        setLoadedAt(new Date().toLocaleTimeString());
        setError("");
      } else {
        setPatients([]);
        setSelectedId("");
        setError(failure instanceof Error ? failure.message : "Unable to load clinical records.");
      }
    } finally {
      if (request === revision.current) setLoading(false);
    }
  }, [initialRole, isPreview]);
  useEffect(() => {
    void refresh();
    return () => {
      revision.current++;
    };
  }, [refresh]);
  useEffect(() => {
    const refreshWhenActive = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    const timer = window.setInterval(refreshWhenActive, 60_000);
    window.addEventListener("focus", refreshWhenActive);
    document.addEventListener("visibilitychange", refreshWhenActive);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refreshWhenActive);
      document.removeEventListener("visibilitychange", refreshWhenActive);
    };
  }, [refresh]);
  const patient = patients.find((p) => p.id === selectedId);
  const [patientRightSidebarOpen, setPatientRightSidebarOpen] = useState(true);
  const [sidebarTabRequest, setSidebarTabRequest] = useState<{ tab: SidebarTab; nonce: number } | null>(null);
  const [recommendationDraft, setRecommendationDraft] = useState<RecommendationDraftFromEvidence | null>(null);
  const [digitalTwinInitialTab, setDigitalTwinInitialTab] = useState<"forecast" | "events">("forecast");

  useEffect(() => {
    setRecommendationDraft(null);
  }, [selectedId]);
  const [latestForecast, setLatestForecast] = useState<GlucoseForecast | null>(null);
  const [forecastSavedAt, setForecastSavedAt] = useState<string | null>(null);
  const [patientKnowledgeGraph, setPatientKnowledgeGraph] = useState<PatientKnowledgeGraph | null>(null);
  const [recommendationsUpdatedAt, setRecommendationsUpdatedAt] = useState(() => new Date().toLocaleString());

  useEffect(() => {
    let cancelled = false;
    setLatestForecast(null);
    setForecastSavedAt(null);
    setPatientKnowledgeGraph(null);
    if (!patient) return () => { cancelled = true; };
    void listPredictionResults(patient.id, 0).then(rows => {
      if (cancelled || !rows[0]) return;
      const saved = rows[0];
      setLatestForecast(saved.scenario ? { ...saved.output, ...saved.scenario } : saved.output);
      setForecastSavedAt(saved.created_at);
    }).catch(() => { /* Recorded-data recommendations remain available without saved predictions. */ });
    const controller = new AbortController();
    void loadPatientKnowledgeGraph(patient, controller.signal)
      .then(graph => { if (!cancelled) setPatientKnowledgeGraph(graph); })
      .catch(() => { if (!cancelled) setPatientKnowledgeGraph(null); });
    return () => { cancelled = true; controller.abort(); };
  }, [patient?.id, patient?.condition, loadedAt, refresh]);

  const personalizedRecommendations = useMemo(() => patient ? buildPatientRecommendations({
    patient,
    forecast: latestForecast,
    forecastSavedAt,
    knowledgeGraph: patientKnowledgeGraph,
  }) : [], [patient, latestForecast, forecastSavedAt, patientKnowledgeGraph]);
  useEffect(() => {
    setRecommendationsUpdatedAt(new Date().toLocaleString());
  }, [patient, latestForecast, patientKnowledgeGraph, forecastSavedAt]);
  const handleForecastUpdate = useCallback((forecast: GlucoseForecast | null, updatedAt: string | null) => {
    setLatestForecast(forecast);
    setForecastSavedAt(updatedAt);
  }, []);

  const refreshPatientRecommendations = useCallback(async () => {
    if (isPreview || !patient?.id) {
      setStoredPatientRecs([]);
      return;
    }
    try {
      const rows = await listPatientRecommendations(patient.id);
      setStoredPatientRecs(rows);
      await refreshDoctorNotifications();
    } catch {
      // Non-blocking
    }
  }, [isPreview, patient?.id, refreshDoctorNotifications]);

  useEffect(() => {
    void refreshPatientRecommendations();
  }, [refreshPatientRecommendations]);

  useEffect(() => {
    if (isPreview || !patient?.id || !personalizedRecommendations.length) return;
    enqueueAutoRecommendations(patient.id, personalizedRecommendations)
      .then(() => refreshPatientRecommendations())
      .catch(() => {});
  }, [isPreview, patient?.id, personalizedRecommendations, refreshPatientRecommendations]);

  const approvedSidebarRecommendations = useMemo(() => {
    if (isPreview) return personalizedRecommendations;
    return storedPatientRecs
      .filter((r) => r.status === "approved")
      .map(mapStoredToSidebarRecommendation);
  }, [isPreview, personalizedRecommendations, storedPatientRecs]);

  const patientRecommendations = useMemo(() => {
    if (!patient?.id) return [];
    if (isPreview) {
      return createDemoRecommendations(patient.id).map((item) => ({
        ...item,
        status: "published" as const,
        publishedAt: new Date().toISOString(),
      }));
    }
    return approvedSidebarRecommendations;
  }, [patient?.id, isPreview, approvedSidebarRecommendations]);

  const openPatient = (id: string) => {
    setSelectedId(id);
    if (typeof window !== "undefined") {
      localStorage.setItem("dt_selected_patient_id", id);
    }
    setMode("patient");
    setPatientPage("patient_home");
  };
  const openPatientEvidence = (id: string) => {
    openPatient(id);
    setPatientRightSidebarOpen(true);
    setSidebarTabRequest({ tab: "knowledge_graph", nonce: Date.now() });
  };
  const navigate = (page: NavigationModule) => {
    if (page === "doctor_monitoring") return;
    if (page === "doctor_knowledge_graph" && !canViewKnowledgeGraph) return;
    if (page.startsWith("doctor_")) {
      setMode("doctor");
      setDoctorPage(page);
      if (typeof window !== "undefined") {
        localStorage.setItem("dt_doctor_active_page", page);
      }
    } else {
      setMode("patient");
      setPatientPage(page);
      if (typeof window !== "undefined") {
        localStorage.setItem("dt_patient_active_page", page);
      }
    }
  };
  const backToDoctor = () => {
    setMode("doctor");
    setDoctorPage("doctor_overview");
  };
  const page = mode === "doctor" ? doctorPage : patientPage;
  const settings = page === "doctor_settings" || page === "patient_settings";
  const overview = page === "doctor_overview";
  return (
    <div className="min-h-screen bg-clinical-ground p-3 font-sans text-slate-900 sm:p-5 lg:p-7">
      <div className="mx-auto flex max-w-[1700px] flex-col items-start gap-5 lg:flex-row lg:gap-6">
        <Sidebar
          mode={mode}
          activeModule={page}
          onSelectModule={navigate}
          workspaceTitle={formatWorkspaceTitle(myProfile?.full_name, "doctor")}
          currentPatientName={patient?.name}
          onReturnToCareTeam={backToDoctor}
          onSignOut={onExit}
          signOutLabel={isPreview ? "Exit preview" : "Sign out"}
          canViewPredictions={canViewPredictions}
          canViewKnowledgeGraph={canViewKnowledgeGraph}
        />
        <main className="w-full min-w-0 flex-1 space-y-5">
          <TopBar
            mode={mode}
            currentPatient={patient}
            patientsList={patients}
            isSupabaseConnected={!!loadedAt && !error}
            isLoadingDatabase={loading}
            onSelectPatient={openPatient}
            showPatientSearch={!overview && page !== "doctor_patients"}
            onSwitchMode={(next) => {
              setMode(next);
              if (next === "doctor") setDoctorPage("doctor_overview");
              else setPatientPage("patient_home");
            }}
            onOpenAuth={onExit}
            isDemo={isPreview}
            onOpenSupabaseModal={() => setConnectionOpen(true)}
            userDisplayName={myProfile?.full_name}
            userAvatarColor={myProfile?.avatar_color}
            onOpenProfile={() => navigate("doctor_profile")}
            onOpenSettings={() => navigate(mode === "doctor" ? "doctor_settings" : "patient_settings")}
            pendingRecommendations={pendingDoctorRecs}
            onOpenPatientFromAlert={(pid) => {
              openPatient(pid);
              setPatientRightSidebarOpen(true);
            }}
          />
          <ErrorBoundary key={page}>
          <div className="flex flex-wrap items-center justify-between gap-3 px-1 text-xs text-slate-500">
            <span>
              {loading
                ? "Loading clinical records…"
                : error
                  ? "Database records unavailable"
                  : initialRole === 'doctor' && !isPreview ? `${patients.length} patients assigned by Admin` : `${patients.length} accessible records`}
              {isPreview ? " · Preview" : ""}
            </span>
            <button
              disabled={loading}
              onClick={() => refresh()}
              className="font-semibold underline underline-offset-2 disabled:opacity-50"
            >
              Refresh
            </button>
          </div>
          {isPreview && !loading && !error && patients.length === 0 && (
            <section
              data-testid="preview-signin-required"
              className="rounded-2xl border border-blue-200 bg-blue-50 p-5 text-blue-950"
            >
              <h2 className="text-sm font-bold">
                Patient data requires sign-in
              </h2>
              <p className="mt-2 text-xs leading-relaxed">
                No clinical records are visible in this preview. Sign in with an
                authorized Doctor or Admin account to view the cohort. Patient
                accounts can view only their own linked record. An empty
                response does not mean that the database has no patient data.
              </p>
              <button
                type="button"
                onClick={onExit}
                className="mt-4 rounded-xl bg-blue-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-blue-700"
              >
                Sign in to view patient data
              </button>
            </section>
          )}
          {error && (
            <div
              role="alert"
              className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800"
            >
              {error}
            </div>
          )}
          {!patient && !overview && !settings && page !== "doctor_knowledge_graph" && (
            <section
              role="status"
              className="rounded-2xl border border-slate-200 bg-white p-8"
            >
              <h1 className="text-lg font-bold">
                {loading
                  ? "Loading patient records"
                  : "No patient records available"}
              </h1>
              <p className="mt-3 text-sm text-slate-500">
                {loading
                  ? "Retrieving all available pages from the clinical database."
                  : isPreview
                    ? "This preview cannot display records hidden by database permissions. Use the sign-in button above to access your authorized records."
                    : "No records are visible to this account. Check the account's role and record assignment, then refresh. No sample medical values will be substituted."}
              </p>
            </section>
          )}
          {overview && (
            <CohortOverview
              patients={patients}
              onOpen={openPatient}
            />
          )}
          {page === "doctor_knowledge_graph" && canViewKnowledgeGraph && (
            <React.Suspense
              fallback={
                <section role="status" className="rounded-2xl bg-white p-6 text-sm text-slate-500">
                  Loading Clinical Ontology…
                </section>
              }
            >
              <ClinicalOntologyView />
            </React.Suspense>
          )}
          {page === "doctor_profile" && (
            <ProfileSettingsView
              profile={myProfile}
              roleLabel="Doctor"
              onProfileUpdated={setMyProfile}
              extraMeta={[
                { label: "Email", value: myProfile?.email || "Not provided" },
                { label: "Role", value: "Doctor" },
                { label: "Department", value: myProfile?.department || "General Care" },
                { label: "Assigned patients", value: String(patients.length) },
              ]}
            />
          )}
          {settings && <FontSizeSettings />}
          {settings && (
            <section className="rounded-2xl border border-clinical-border bg-clinical-surface p-6 shadow-clinical-card">
              <h1 className="text-xl font-bold text-clinical-ink">Workspace status</h1>
              <p className="mt-2 text-xs text-clinical-muted">
                Clinical records sync automatically with your authorized care-team account.
              </p>
              <dl className="mt-5 grid gap-5 text-xs sm:grid-cols-2">
                <div>
                  <dt className="text-clinical-muted">Last successful refresh</dt>
                  <dd className="mt-1.5 font-semibold text-clinical-ink">
                    {loadedAt || "Not connected"}
                  </dd>
                </div>
                <div>
                  <dt className="text-clinical-muted">Data provenance</dt>
                  <dd className="mt-1.5 font-semibold text-clinical-ink">
                    Measured, calculated, predicted, simulated
                  </dd>
                </div>
              </dl>
            </section>
          )}
          {patient && (
            <>
              {page === "doctor_patients" && (
                <PatientRegistry
                  patients={patients}
                  currentPatient={patient}
                  onSelectPatient={setSelectedId}
                  onOpenRecord={openPatient}
                  onOpenEvidence={canViewKnowledgeGraph ? openPatientEvidence : undefined}
                />
              )}
              {["patient_dashboard", "patient_home"].includes(page) && (
                <PatientHomeView
                  patient={patient}
                  onNavigate={navigate}
                  sharedRecommendations={patientRecommendations}
                  canViewPredictions={canViewPredictions}
                />
              )}
              {page === "patient_profile" && (
                <RecordedReport patient={patient} />
              )}
              {[
                "patient_monitoring",
                "monitoring",
              ].includes(page) && (
                <div className="space-y-5">
                  <RecordedMonitoring
                    key={patient.id}
                    patient={patient}
                    onNavigate={navigate}
                  />
                  {!isPreview && (
                    <HealthReportsSection
                      patientId={patient.id}
                      isDoctor={initialRole === "doctor"}
                      onClinicalDataLogged={refresh}
                    />
                  )}
                </div>
              )}
              {["patient_digital_twin", "digital_twin"].includes(page) && (
                <RiskSimulationView
                  key={patient.id}
                  patient={patient}
                  canViewPhysiology={!isPreview && initialRole === "doctor"}
                  onNavigate={navigate}
                  initialTab={digitalTwinInitialTab}
                  onForecastUpdate={handleForecastUpdate}
                />
              )}
              {["doctor_reports", "patient_reports", "reports"].includes(
                page,
              ) && <RecordedReport patient={patient} />}
              {page === "patient_lab_results" && <LabResultsView key={patient.id} patient={patient} />}
            </>
          )}
          </ErrorBoundary>
        </main>
        {mode === "patient" && (
          !patientRightSidebarOpen ? (
            <div className="flex justify-end shrink-0 lg:sticky lg:top-5 lg:block">
              <button
                type="button"
                onClick={() => setPatientRightSidebarOpen(true)}
                aria-label="Show right sidebar"
                className="flex h-10 w-10 items-center justify-center rounded-2xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 shadow-sm transition"
              >
                <PanelRightClose size={18} className="rotate-180" />
              </button>
            </div>
          ) : (
            <PatientRightSidebar
              patient={patient || null}
              patientId={patient?.id}
              recommendations={approvedSidebarRecommendations}
              recommendationMode="care_team"
              recommendationsUpdatedAt={recommendationsUpdatedAt}
              canViewKnowledgeGraph={canViewKnowledgeGraph}
              kgRefreshTrigger={forecastSavedAt ?? undefined}
              onNavigate={navigate}
              isOpen={patientRightSidebarOpen}
              onClose={() => setPatientRightSidebarOpen(false)}
              requestedTab={sidebarTabRequest}
              onDraftRecommendation={(draft) => {
                setPatientRightSidebarOpen(true);
                setRecommendationDraft(draft);
              }}
              doctorControlsSlot={
                !isPreview && initialRole === "doctor" && patient?.id ? (
                  <DoctorRecommendationManager
                    patientId={patient.id}
                    items={storedPatientRecs}
                    onRefresh={refreshPatientRecommendations}
                    draftSeed={recommendationDraft}
                    onDraftConsumed={() => setRecommendationDraft(null)}
                  />
                ) : undefined
              }
            />
          )
        )}
      </div>
      <SupabaseConfigModal
        isOpen={connectionOpen}
        onClose={() => setConnectionOpen(false)}
        onConfigSaved={refresh}
      />
    </div>
  );
}
export default App;
