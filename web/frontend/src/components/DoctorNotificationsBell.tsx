import React, { useMemo, useState } from "react";
import { AlertTriangle, Bell, CheckCheck, Sparkles } from "lucide-react";
import type { Patient } from "../types";
import {
  buildHighRiskGlucoseAlerts,
  type StoredRecommendation,
} from "../lib/recommendationsApi";

interface DoctorNotificationsBellProps {
  patients: Patient[];
  pendingRecommendations: StoredRecommendation[];
  onOpenPatient: (patientId: string) => void;
}

const DISMISSED_KEY = "dt_doctor_read_alerts_v1";

function loadDismissed(): Set<string> {
  try {
    const raw = typeof window !== "undefined" ? localStorage.getItem(DISMISSED_KEY) : null;
    return raw ? new Set(JSON.parse(raw)) : new Set();
  } catch {
    return new Set();
  }
}

export function DoctorNotificationsBell({
  patients,
  pendingRecommendations,
  onOpenPatient,
}: DoctorNotificationsBellProps) {
  const [open, setOpen] = useState(false);
  const [dismissed, setDismissed] = useState<Set<string>>(() => loadDismissed());

  const patientNameMap = useMemo(() => {
    const map = new Map<string, string>();
    patients.forEach((p) => map.set(p.id, p.name || p.id));
    return map;
  }, [patients]);

  const highRiskAlerts = useMemo(() => buildHighRiskGlucoseAlerts(patients), [patients]);

  const unreadPendingCount = pendingRecommendations.length;
  const unreadRiskCount = highRiskAlerts.filter((a) => !dismissed.has(a.id)).length;
  const totalUnread = unreadPendingCount + unreadRiskCount;

  const markAllRiskRead = () => {
    const next = new Set(dismissed);
    highRiskAlerts.forEach((a) => next.add(a.id));
    setDismissed(next);
    try {
      localStorage.setItem(DISMISSED_KEY, JSON.stringify([...next]));
    } catch {
      // Ignore storage quota errors
    }
  };

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-label={`Doctor notifications (${totalUnread} unread)`}
        aria-expanded={open}
        className="relative flex h-9 w-9 items-center justify-center rounded-xl border border-clinical-border bg-clinical-surface text-clinical-secondary hover:bg-clinical-subtleBg hover:text-clinical-ink transition"
      >
        <Bell className="h-4 w-4" />
        {totalUnread > 0 && (
          <span
            aria-hidden="true"
            className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white ring-2 ring-white"
          >
            {totalUnread > 9 ? "9+" : totalUnread}
          </span>
        )}
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div className="absolute right-0 top-11 z-50 w-80 sm:w-96 rounded-2xl border border-clinical-border bg-clinical-surface shadow-clinical-dropdown overflow-hidden">
            <div className="flex items-center justify-between border-b border-clinical-borderSubtle px-4 py-3">
              <div>
                <h3 className="text-xs font-bold text-clinical-ink">Clinical Notifications</h3>
                <p className="text-xs text-clinical-muted">
                  {unreadPendingCount} pending approval · {unreadRiskCount} glucose alerts
                </p>
              </div>
              {unreadRiskCount > 0 && (
                <button
                  type="button"
                  onClick={markAllRiskRead}
                  className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-clinical-primary hover:bg-clinical-primarySubtle"
                >
                  <CheckCheck className="h-3.5 w-3.5" />
                  Mark read
                </button>
              )}
            </div>

            <div className="max-h-96 overflow-y-auto divide-y divide-clinical-borderSubtle">
              {/* Section 1: Pending Recommendations */}
              <div className="p-3 space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-clinical-secondary">
                  <Sparkles className="h-3.5 w-3.5 text-amber-600" />
                  <span>Pending Recommendation Approvals ({pendingRecommendations.length})</span>
                </div>
                {pendingRecommendations.length === 0 ? (
                  <p className="text-xs text-clinical-muted py-1">
                    All auto-generated patient recommendations have been reviewed.
                  </p>
                ) : (
                  pendingRecommendations.slice(0, 8).map((rec) => {
                    const pName = patientNameMap.get(rec.patient_id) || rec.patient_id;
                    return (
                      <button
                        key={rec.id}
                        type="button"
                        onClick={() => {
                          onOpenPatient(rec.patient_id);
                          setOpen(false);
                        }}
                        className="w-full rounded-xl border border-amber-200 bg-amber-50/60 p-2.5 text-left hover:bg-amber-50 transition"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-clinical-ink">
                            New recommendation for {pName}
                          </span>
                          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                            Pending
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-clinical-secondary line-clamp-2">
                          {rec.title}
                        </p>
                      </button>
                    );
                  })
                )}
              </div>

              {/* Section 2: High-Risk Out-of-Range Glucose Alerts */}
              <div className="p-3 space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-clinical-secondary">
                  <AlertTriangle className="h-3.5 w-3.5 text-rose-600" />
                  <span>High-Risk Glucose Alerts ({highRiskAlerts.length})</span>
                </div>
                {highRiskAlerts.length === 0 ? (
                  <p className="text-xs text-clinical-muted py-1">
                    No assigned patients currently show out-of-range glucose episodes.
                  </p>
                ) : (
                  highRiskAlerts.slice(0, 10).map((alert) => {
                    const isRead = dismissed.has(alert.id);
                    const isLow = alert.direction === "low";
                    return (
                      <button
                        key={alert.id}
                        type="button"
                        onClick={() => {
                          onOpenPatient(alert.patientId);
                          setOpen(false);
                        }}
                        className={`w-full rounded-xl border p-2.5 text-left transition ${
                          isRead
                            ? "border-clinical-borderSubtle bg-white opacity-75 hover:opacity-100"
                            : isLow
                              ? "border-rose-200 bg-rose-50/70 hover:bg-rose-50"
                              : "border-amber-200 bg-amber-50/50 hover:bg-amber-50"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-clinical-ink">
                            {alert.patientName}
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              isLow
                                ? "bg-rose-100 text-rose-800"
                                : "bg-amber-100 text-amber-800"
                            }`}
                          >
                            {isLow ? "Low" : "High"} · {alert.glucoseMgDl} mg/dL
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-clinical-muted">
                          {isLow ? "Below 70 mg/dL target" : "Above 180 mg/dL target"} ·{" "}
                          <strong className="text-clinical-secondary">
                            {alert.dateLabel} {alert.timeLabel}
                          </strong>
                        </p>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
