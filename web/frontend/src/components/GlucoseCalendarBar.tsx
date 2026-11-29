import React, { useMemo, useState } from "react";
import { CalendarDays, AlertCircle, CheckCircle2 } from "lucide-react";
import type { Patient } from "../types";

interface DayBucket {
  isoDate: string;
  weekday: string;
  dayNum: string;
  monthShort: string;
  count: number;
  mean: number | null;
  min: number | null;
  max: number | null;
  status: "missing" | "low" | "high" | "in_range";
}

function toIsoDateUTC(ts: number): string {
  const d = new Date(ts);
  return d.toISOString().slice(0, 10);
}

export function GlucoseCalendarBar({ patient }: { patient: Patient }) {
  const [selectedDay, setSelectedDay] = useState<string | null>(null);

  const days = useMemo<DayBucket[]>(() => {
    const readings = (patient.cgmReadings || []).filter((r) => Number.isFinite(r.cgm));
    const grouped = new Map<string, number[]>();
    let latestTs = Date.now();
    if (readings.length > 0) {
      latestTs = Math.max(...readings.map((r) => r.timestamp || Date.parse(r.date) || 0));
      if (!Number.isFinite(latestTs) || latestTs <= 0) latestTs = Date.now();
    }
    for (const r of readings) {
      const ts = r.timestamp || Date.parse(r.date);
      if (!Number.isFinite(ts)) continue;
      const key = toIsoDateUTC(ts);
      const list = grouped.get(key) ?? [];
      list.push(r.cgm);
      grouped.set(key, list);
    }

    const endDate = new Date(toIsoDateUTC(latestTs) + "T12:00:00Z");
    const result: DayBucket[] = [];
    for (let offset = 13; offset >= 0; offset--) {
      const d = new Date(endDate.getTime() - offset * 86400000);
      const isoDate = d.toISOString().slice(0, 10);
      const vals = grouped.get(isoDate) ?? [];
      const count = vals.length;
      const min = count ? Math.min(...vals) : null;
      const max = count ? Math.max(...vals) : null;
      const mean = count ? vals.reduce((a, b) => a + b, 0) / count : null;
      const status: DayBucket["status"] =
        count === 0
          ? "missing"
          : (min as number) < 70
            ? "low"
            : (max as number) > 180
              ? "high"
              : "in_range";
      result.push({
        isoDate,
        weekday: d.toLocaleDateString("en-MY", { weekday: "short", timeZone: "UTC" }),
        dayNum: d.toLocaleDateString("en-MY", { day: "2-digit", timeZone: "UTC" }),
        monthShort: d.toLocaleDateString("en-MY", { month: "short", timeZone: "UTC" }),
        count,
        mean,
        min,
        max,
        status,
      });
    }
    return result;
  }, [patient.cgmReadings]);

  const recordedDays = days.filter((d) => d.count > 0).length;
  const missingDays = days.length - recordedDays;
  const activeBucket = days.find((d) => d.isoDate === selectedDay) ?? null;

  return (
    <section className="rounded-2xl border border-clinical-border bg-clinical-surface p-5 shadow-clinical-card space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-clinical-primarySubtle text-clinical-primary">
            <CalendarDays className="h-4 w-4" />
          </span>
          <div>
            <h2 className="text-base font-bold text-clinical-ink">
              14-Day Glucose Coverage Calendar
            </h2>
            <p className="text-xs text-clinical-muted">
              {recordedDays} of 14 days recorded
              {missingDays > 0 ? ` · ${missingDays} missing day${missingDays === 1 ? "" : "s"} detected` : " · Complete 14-day coverage"}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs text-clinical-secondary">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
            In range
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-amber-500" />
            High (&gt;180)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-rose-500" />
            Low (&lt;70)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full border border-dashed border-slate-400 bg-slate-100" />
            No data
          </span>
        </div>
      </div>

      <div className="grid grid-cols-7 gap-2 md:grid-cols-[repeat(14,minmax(0,1fr))]">
        {days.map((day) => {
          const isSelected = selectedDay === day.isoDate;
          const style =
            day.status === "missing"
              ? "border-dashed border-slate-300 bg-slate-50 text-slate-400 hover:border-slate-400"
              : day.status === "low"
                ? "border-rose-200 bg-rose-50 text-rose-800 hover:border-rose-400"
                : day.status === "high"
                  ? "border-amber-200 bg-amber-50 text-amber-900 hover:border-amber-400"
                  : "border-emerald-200 bg-emerald-50 text-emerald-900 hover:border-emerald-400";
          return (
            <button
              key={day.isoDate}
              type="button"
              onClick={() => setSelectedDay(isSelected ? null : day.isoDate)}
              aria-pressed={isSelected}
              title={`${day.isoDate}: ${day.count ? `${day.count} readings` : "No glucose data"}`}
              className={`flex flex-col items-center justify-center rounded-xl border px-1.5 py-2 text-center transition ${style} ${
                isSelected ? "ring-2 ring-clinical-primary ring-offset-1" : ""
              }`}
            >
              <span className="text-xs font-medium opacity-80">{day.weekday}</span>
              <span className="text-sm font-bold leading-tight mt-0.5">{day.dayNum}</span>
              <span className="text-xs opacity-75 mt-0.5">
                {day.count === 0 ? "None" : `${Math.round(day.mean || 0)}`}
              </span>
            </button>
          );
        })}
      </div>

      {activeBucket && (
        <div
          className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-3 text-xs ${
            activeBucket.count === 0
              ? "border-dashed border-slate-300 bg-slate-50 text-slate-700"
              : "border-clinical-border bg-clinical-ground text-clinical-ink"
          }`}
        >
          <div className="flex items-center gap-2">
            {activeBucket.count === 0 ? (
              <AlertCircle className="h-4 w-4 text-slate-500 shrink-0" />
            ) : (
              <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
            )}
            <span>
              <strong>
                {activeBucket.weekday}, {activeBucket.dayNum} {activeBucket.monthShort} ({activeBucket.isoDate}):
              </strong>{" "}
              {activeBucket.count === 0
                ? "No glucose readings recorded on this day. Use 'Log glucose / meal' below to fill this gap."
                : `${activeBucket.count} readings · Mean ${activeBucket.mean?.toFixed(1)} mg/dL · Range ${activeBucket.min?.toFixed(0)}–${activeBucket.max?.toFixed(0)} mg/dL`}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setSelectedDay(null)}
            className="text-xs font-semibold text-clinical-primary hover:underline"
          >
            Close
          </button>
        </div>
      )}
    </section>
  );
}
