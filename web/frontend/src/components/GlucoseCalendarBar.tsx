import React, { useMemo, useState } from "react";
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  AlertCircle,
  CheckCircle2,
  Utensils,
  Syringe,
  Clock,
} from "lucide-react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { Patient, CGMReading } from "../types";
import { CLINICAL_TIMEZONE, formatClinicalTime } from "../lib/dateFormat";

type ViewMode = "day" | "week" | "month";

interface DayBucket {
  isoDate: string;
  weekday: string;
  dayNum: number;
  dayLabel: string;
  monthShort: string;
  count: number;
  mealCount: number;
  insulinCount: number;
  mean: number | null;
  min: number | null;
  max: number | null;
  tirPct: number | null;
  tarPct: number | null;
  tbrPct: number | null;
  status: "missing" | "low" | "high" | "in_range" | "upcoming";
}

function toMytIsoDate(ts: number): string {
  // Format YYYY-MM-DD in Asia/Kuala_Lumpur (MYT, UTC+8)
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: CLINICAL_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(ts));
  const y = parts.find((p) => p.type === "year")?.value ?? "2026";
  const m = parts.find((p) => p.type === "month")?.value ?? "01";
  const d = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${y}-${m}-${d}`;
}

function addDaysIso(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays, 12, 0, 0));
  return dt.toISOString().slice(0, 10);
}

function getWeekStartIso(isoDate: string): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  const mondayOffset = (dt.getUTCDay() + 6) % 7;
  return addDaysIso(isoDate, -mondayOffset);
}

function formatIsoShort(isoDate: string): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12, 0, 0)).toLocaleDateString("en-MY", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

function buildBucket(
  isoDate: string,
  rows: CGMReading[],
  todayIso: string,
): DayBucket {
  const [y, m, d] = isoDate.split("-").map(Number);
  const midUtc = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  const vals = rows.map((r) => r.cgm).filter((v) => Number.isFinite(v));
  const count = vals.length;
  const mealCount = rows.filter((r) => Boolean(r.diet && r.diet.trim())).length;
  const insulinCount = rows.filter((r) => Boolean(r.insulin && r.insulin.trim())).length;

  const min = count ? Math.min(...vals) : null;
  const max = count ? Math.max(...vals) : null;
  const mean = count ? vals.reduce((a, b) => a + b, 0) / count : null;

  const inRange = vals.filter((v) => v >= 70 && v <= 180).length;
  const above = vals.filter((v) => v > 180).length;
  const below = vals.filter((v) => v < 70).length;

  const tirPct = count ? Math.round((inRange / count) * 100) : null;
  const tarPct = count ? Math.round((above / count) * 100) : null;
  const tbrPct = count ? Math.round((below / count) * 100) : null;

  let status: DayBucket["status"] = "missing";
  if (count === 0) {
    status = isoDate > todayIso ? "upcoming" : "missing";
  } else if ((min as number) < 70) {
    status = "low";
  } else if ((max as number) > 180) {
    status = "high";
  } else {
    status = "in_range";
  }

  return {
    isoDate,
    weekday: midUtc.toLocaleDateString("en-MY", { weekday: "short", timeZone: "UTC" }),
    dayNum: d,
    dayLabel: String(d).padStart(2, "0"),
    monthShort: midUtc.toLocaleDateString("en-MY", { month: "short", timeZone: "UTC" }),
    count,
    mealCount,
    insulinCount,
    mean,
    min,
    max,
    tirPct,
    tarPct,
    tbrPct,
    status,
  };
}

export function GlucoseCalendarBar({ patient }: { patient: Patient }) {
  const todayIso = useMemo(() => toMytIsoDate(Date.now()), []);

  const { grouped, earliestIso, latestIso } = useMemo(() => {
    const map = new Map<string, CGMReading[]>();
    let minIso = todayIso;
    let maxIso = todayIso;
    const readings = (patient.cgmReadings || []).filter((r) => Number.isFinite(r.cgm) && r.cgm > 0);
    if (readings.length > 0) {
      minIso = "9999-12-31";
      maxIso = "0000-01-01";
      for (const r of readings) {
        const ts = r.timestamp || Date.parse(r.date);
        if (!Number.isFinite(ts)) continue;
        const iso = toMytIsoDate(ts);
        if (iso < minIso) minIso = iso;
        if (iso > maxIso) maxIso = iso;
        const list = map.get(iso) ?? [];
        list.push(r);
        map.set(iso, list);
      }
      if (minIso === "9999-12-31") minIso = todayIso;
      if (maxIso === "0000-01-01") maxIso = todayIso;
    }
    return { grouped: map, earliestIso: minIso, latestIso: maxIso };
  }, [patient.cgmReadings, todayIso]);

  const [viewMode, setViewMode] = useState<ViewMode>("week");
  const [cursorDate, setCursorDate] = useState<string>(() => latestIso);
  const [selectedDay, setSelectedDay] = useState<string | null>(null);

  // Keep cursor synced if switching to a patient with a different latest date
  React.useEffect(() => {
    setCursorDate(latestIso);
    setSelectedDay(null);
  }, [patient.id, latestIso]);

  const cursorMonth = cursorDate.slice(0, 7);

  const shiftDate = (deltaDays: number) => {
    setCursorDate((prev) => addDaysIso(prev, deltaDays));
    setSelectedDay(null);
  };

  const shiftMonth = (delta: number) => {
    const [y, m] = cursorMonth.split("-").map(Number);
    const dt = new Date(Date.UTC(y, m - 1 + delta, 1, 12, 0, 0));
    setCursorDate(dt.toISOString().slice(0, 10));
    setSelectedDay(null);
  };

  const periodTitle = useMemo(() => {
    if (viewMode === "day") {
      const [y, m, d] = cursorDate.split("-").map(Number);
      return new Date(Date.UTC(y, m - 1, d, 12, 0, 0)).toLocaleDateString("en-MY", {
        weekday: "short",
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: "UTC",
      });
    }
    if (viewMode === "week") {
      const start = getWeekStartIso(cursorDate);
      const end = addDaysIso(start, 6);
      const [sy, sm, sd] = start.split("-").map(Number);
      const [ey, em, ed] = end.split("-").map(Number);
      const startLabel = new Date(Date.UTC(sy, sm - 1, sd, 12, 0, 0)).toLocaleDateString("en-MY", {
        day: "numeric",
        month: "short",
        ...(sy !== ey ? { year: "numeric" } : {}),
        timeZone: "UTC",
      });
      const endLabel = formatIsoShort(end);
      return `${startLabel} – ${endLabel}`;
    }
    const [y, m] = cursorMonth.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, 15, 12, 0, 0)).toLocaleDateString("en-MY", {
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    });
  }, [viewMode, cursorDate, cursorMonth]);

  const isLatestPeriod =
    viewMode === "day"
      ? cursorDate === latestIso
      : viewMode === "week"
        ? getWeekStartIso(cursorDate) === getWeekStartIso(latestIso)
        : cursorMonth === latestIso.slice(0, 7);

  const { visibleDays, leadingPad } = useMemo(() => {
    if (viewMode === "day") {
      return {
        visibleDays: [buildBucket(cursorDate, grouped.get(cursorDate) ?? [], todayIso)],
        leadingPad: 0,
      };
    }
    if (viewMode === "week") {
      const weekStart = getWeekStartIso(cursorDate);
      const list: DayBucket[] = [];
      for (let offset = 0; offset < 7; offset++) {
        const iso = addDaysIso(weekStart, offset);
        list.push(buildBucket(iso, grouped.get(iso) ?? [], todayIso));
      }
      return { visibleDays: list, leadingPad: 0 };
    }

    const [y, m] = cursorMonth.split("-").map(Number);
    const firstUtc = new Date(Date.UTC(y, m - 1, 1, 12, 0, 0));
    const daysInMonth = new Date(Date.UTC(y, m, 0, 12, 0, 0)).getUTCDate();
    // Monday = 0 .. Sunday = 6
    const jsDay = firstUtc.getUTCDay();
    const mondayOffset = (jsDay + 6) % 7;

    const list: DayBucket[] = [];
    for (let day = 1; day <= daysInMonth; day++) {
      const iso = `${cursorMonth}-${String(day).padStart(2, "0")}`;
      list.push(buildBucket(iso, grouped.get(iso) ?? [], todayIso));
    }
    return { visibleDays: list, leadingPad: mondayOffset };
  }, [viewMode, cursorDate, cursorMonth, grouped, todayIso]);

  // Summary metrics for the active window
  const summary = useMemo(() => {
    const relevant = visibleDays.filter((d) => d.status !== "upcoming");
    const active = relevant.filter((d) => d.count > 0);
    const missing = relevant.filter((d) => d.status === "missing").length;

    const allVals: number[] = [];
    for (const d of active) {
      for (const r of grouped.get(d.isoDate) ?? []) {
        if (Number.isFinite(r.cgm)) allVals.push(r.cgm);
      }
    }
    const mean = allVals.length
      ? allVals.reduce((a, b) => a + b, 0) / allVals.length
      : null;
    const tir = allVals.length
      ? Math.round((allVals.filter((v) => v >= 70 && v <= 180).length / allVals.length) * 100)
      : null;

    // Consecutive recorded days ending at latestIso
    let streak = 0;
    let probe = latestIso;
    while ((grouped.get(probe)?.length ?? 0) > 0 && streak < 365) {
      streak++;
      probe = addDaysIso(probe, -1);
    }

    return {
      recordedCount: active.length,
      totalRelevant: relevant.length,
      missingCount: missing,
      mean,
      tir,
      streak,
    };
  }, [visibleDays, grouped, latestIso]);

  const inspectedDay = viewMode === "day" ? cursorDate : selectedDay;
  const activeBucket = visibleDays.find((d) => d.isoDate === inspectedDay) ?? null;

  const selectedDayDetails = useMemo(() => {
    if (!inspectedDay) return { points: [], events: [] };
    const raw = [...(grouped.get(inspectedDay) ?? [])]
      .filter((r) => Number.isFinite(r.timestamp || Date.parse(r.date)))
      .sort(
        (a, b) => (a.timestamp || Date.parse(a.date)) - (b.timestamp || Date.parse(b.date)),
      );
    const points: Array<{
      timestamp: number;
      timeShort: string;
      timeLabel: string;
      cgm: number | null;
      diet: string;
      insulin: string;
    }> = [];
    raw.forEach((r, index) => {
      const ts = r.timestamp || Date.parse(r.date);
      if (index > 0) {
        const prevTs = raw[index - 1].timestamp || Date.parse(raw[index - 1].date);
        if (ts - prevTs > 30 * 60 * 1000) {
          points.push({
            timestamp: ts - 1,
            timeShort: "",
            timeLabel: "",
            cgm: null,
            diet: "",
            insulin: "",
          });
        }
      }
      const timeShort = new Date(ts).toLocaleTimeString("en-GB", {
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
        timeZone: CLINICAL_TIMEZONE,
      });
      points.push({
        timestamp: ts,
        timeShort,
        timeLabel: formatClinicalTime(ts),
        cgm: Number(r.cgm.toFixed(1)),
        diet: r.diet?.trim() || "",
        insulin: r.insulin?.trim() || "",
      });
    });
    const events: { id: string; time: string; kind: "meal" | "insulin"; text: string }[] = [];
    raw.forEach((r, idx) => {
      const ts = r.timestamp || Date.parse(r.date);
      const time = formatClinicalTime(ts) || r.date;
      if (r.diet && r.diet.trim()) {
        events.push({ id: `m-${idx}`, time, kind: "meal", text: r.diet.trim() });
      }
      if (r.insulin && r.insulin.trim()) {
        events.push({ id: `i-${idx}`, time, kind: "insulin", text: r.insulin.trim() });
      }
    });
    return { points, events };
  }, [inspectedDay, grouped]);

  return (
    <section className="rounded-2xl border border-clinical-border bg-clinical-surface p-5 shadow-clinical-card space-y-4">
      {/* Header + Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-clinical-primarySubtle text-clinical-primary">
            <CalendarDays className="h-5 w-5" />
          </span>
          <div>
            <h2 className="text-base font-bold text-clinical-ink">
              Glucose Coverage &amp; Daily Tracking Calendar
            </h2>
            <p className="text-xs text-clinical-muted">
              Continues updating daily as new CGM, meal, and insulin entries are recorded ({earliestIso} to {latestIso})
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* View Mode Toggle */}
          <div className="inline-flex rounded-xl border border-clinical-border bg-clinical-ground p-1 text-xs">
            {(
              [
                ["day", "Day"],
                ["week", "Week"],
                ["month", "Month"],
              ] as const
            ).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                onClick={() => {
                  setViewMode(mode);
                  if (mode === "day" && selectedDay) {
                    setCursorDate(selectedDay);
                  }
                  setSelectedDay(null);
                }}
                aria-pressed={viewMode === mode}
                className={`rounded-lg px-3 py-1.5 font-semibold transition ${
                  viewMode === mode
                    ? "bg-white text-clinical-primary shadow-sm"
                    : "text-clinical-secondary hover:text-clinical-ink"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Period Navigation */}
          <div className="inline-flex items-center gap-1 rounded-xl border border-clinical-border bg-white px-2 py-1 text-xs">
            <button
              type="button"
              onClick={() =>
                viewMode === "month"
                  ? shiftMonth(-1)
                  : shiftDate(viewMode === "week" ? -7 : -1)
              }
              aria-label={`Previous ${viewMode}`}
              className="rounded-lg p-1 text-clinical-secondary hover:bg-clinical-subtleBg"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="min-w-28 text-center font-bold text-clinical-ink">
              {periodTitle}
            </span>
            <button
              type="button"
              onClick={() =>
                viewMode === "month"
                  ? shiftMonth(1)
                  : shiftDate(viewMode === "week" ? 7 : 1)
              }
              aria-label={`Next ${viewMode}`}
              className="rounded-lg p-1 text-clinical-secondary hover:bg-clinical-subtleBg"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
            {!isLatestPeriod && (
              <button
                type="button"
                onClick={() => {
                  setCursorDate(latestIso);
                  setSelectedDay(null);
                }}
                className="ml-1 rounded-lg bg-clinical-primarySubtle px-2 py-1 text-xs font-semibold text-clinical-primary"
              >
                Latest
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Summary KPI Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-clinical-borderSubtle bg-clinical-ground px-3.5 py-2.5">
          <div className="text-xs text-clinical-muted">Days recorded</div>
          <div className="mt-0.5 text-sm font-bold text-clinical-ink">
            {summary.recordedCount} of {summary.totalRelevant} days
            {summary.missingCount > 0 && (
              <span className="ml-1.5 text-xs font-medium text-rose-600">
                ({summary.missingCount} missing)
              </span>
            )}
          </div>
        </div>
        <div className="rounded-xl border border-clinical-borderSubtle bg-clinical-ground px-3.5 py-2.5">
          <div className="text-xs text-clinical-muted">Period Time in Range</div>
          <div className="mt-0.5 text-sm font-bold text-clinical-ink">
            {summary.tir !== null ? `${summary.tir}% (70–180 mg/dL)` : "No data"}
          </div>
        </div>
        <div className="rounded-xl border border-clinical-borderSubtle bg-clinical-ground px-3.5 py-2.5">
          <div className="text-xs text-clinical-muted">Period Mean Glucose</div>
          <div className="mt-0.5 text-sm font-bold text-clinical-ink">
            {summary.mean !== null ? `${summary.mean.toFixed(1)} mg/dL` : "No data"}
          </div>
        </div>
        <div className="rounded-xl border border-clinical-borderSubtle bg-clinical-ground px-3.5 py-2.5">
          <div className="text-xs text-clinical-muted">Latest Logging Streak</div>
          <div className="mt-0.5 text-sm font-bold text-clinical-ink">
            {summary.streak} consecutive day{summary.streak === 1 ? "" : "s"}
          </div>
        </div>
      </div>

      {/* Legend */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-clinical-secondary">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
            In range (70–180)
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
            No glucose data
          </span>
        </div>
        {viewMode !== "day" && (
          <span className="text-xs text-clinical-muted">
            Click any day to inspect readings, TIR %, meals, and insulin logs
          </span>
        )}
      </div>

      {/* Calendar Grid */}
      {viewMode === "month" ? (
        <div className="space-y-1.5">
          <div className="grid grid-cols-7 gap-1.5 text-center text-xs font-semibold text-clinical-muted">
            {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((wd) => (
              <div key={wd} className="py-1">{wd}</div>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-1.5">
            {Array.from({ length: leadingPad }).map((_, idx) => (
              <div key={`pad-${idx}`} className="min-h-20 rounded-xl bg-clinical-ground/40" />
            ))}
            {visibleDays.map((day) => {
              const isSelected = selectedDay === day.isoDate;
              const isLatest = day.isoDate === latestIso;
              const cellStyle =
                day.status === "upcoming"
                  ? "border-clinical-borderSubtle bg-clinical-ground/50 text-clinical-faint"
                  : day.status === "missing"
                    ? "border-dashed border-slate-300 bg-slate-50 text-slate-500 hover:border-slate-400"
                    : day.status === "low"
                      ? "border-rose-200 bg-rose-50/70 text-rose-900 hover:border-rose-400"
                      : day.status === "high"
                        ? "border-amber-200 bg-amber-50/70 text-amber-950 hover:border-amber-400"
                        : "border-emerald-200 bg-emerald-50/70 text-emerald-950 hover:border-emerald-400";

              return (
                <button
                  key={day.isoDate}
                  type="button"
                  onClick={() => setSelectedDay(isSelected ? null : day.isoDate)}
                  aria-pressed={isSelected}
                  className={`flex min-h-20 flex-col justify-between rounded-xl border p-2 text-left transition ${cellStyle} ${
                    isSelected ? "ring-2 ring-clinical-primary ring-offset-1" : ""
                  }`}
                >
                  <div className="flex items-center justify-between gap-1 w-full">
                    <span className="text-xs font-bold">{day.dayNum}</span>
                    {isLatest && (
                      <span className="rounded-full bg-clinical-primary px-1.5 py-0.5 text-[10px] font-semibold text-white leading-none">
                        Latest
                      </span>
                    )}
                    {!isLatest && day.count > 0 && (
                      <span className="text-xs opacity-70">{day.count}x</span>
                    )}
                  </div>

                  {day.count > 0 ? (
                    <div className="space-y-1 w-full">
                      <div className="flex items-baseline justify-between gap-1">
                        <span className="text-sm font-bold leading-none">
                          {Math.round(day.mean || 0)}
                        </span>
                        <span className="text-xs opacity-75">
                          {day.tirPct}% TIR
                        </span>
                      </div>
                      {/* Mini TIR composition bar */}
                      <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-black/10">
                        <div className="bg-rose-500" style={{ width: `${day.tbrPct ?? 0}%` }} />
                        <div className="bg-emerald-500" style={{ width: `${day.tirPct ?? 0}%` }} />
                        <div className="bg-amber-500" style={{ width: `${day.tarPct ?? 0}%` }} />
                      </div>
                      {(day.mealCount > 0 || day.insulinCount > 0) && (
                        <div className="flex items-center gap-2 text-xs opacity-75">
                          {day.mealCount > 0 && (
                            <span className="inline-flex items-center gap-0.5">
                              <Utensils className="h-3 w-3" />
                              {day.mealCount}
                            </span>
                          )}
                          {day.insulinCount > 0 && (
                            <span className="inline-flex items-center gap-0.5">
                              <Syringe className="h-3 w-3" />
                              {day.insulinCount}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  ) : (
                    <span className="text-xs opacity-70">
                      {day.status === "upcoming" ? "—" : "No data"}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      ) : viewMode === "week" ? (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-7">
          {visibleDays.map((day) => {
            const isSelected = selectedDay === day.isoDate;
            const isLatest = day.isoDate === latestIso;
            const style =
              day.status === "upcoming"
                ? "border-clinical-borderSubtle bg-clinical-ground/50 text-clinical-faint"
                : day.status === "missing"
                  ? "border-dashed border-slate-300 bg-slate-50 text-slate-500 hover:border-slate-400"
                  : day.status === "low"
                    ? "border-rose-200 bg-rose-50 text-rose-900 hover:border-rose-400"
                    : day.status === "high"
                      ? "border-amber-200 bg-amber-50 text-amber-950 hover:border-amber-400"
                      : "border-emerald-200 bg-emerald-50 text-emerald-950 hover:border-emerald-400";
            return (
              <button
                key={day.isoDate}
                type="button"
                onClick={() => setSelectedDay(isSelected ? null : day.isoDate)}
                aria-pressed={isSelected}
                className={`flex flex-col justify-between rounded-xl border p-2.5 text-left transition ${style} ${
                  isSelected ? "ring-2 ring-clinical-primary ring-offset-1" : ""
                }`}
              >
                <div className="flex items-center justify-between gap-1 text-xs">
                  <span className="font-semibold">{day.weekday}</span>
                  <div className="flex items-center gap-1">
                    {isLatest && (
                      <span className="rounded-full bg-clinical-primary px-1.5 py-0.5 text-[10px] font-semibold text-white leading-none">
                        Latest
                      </span>
                    )}
                    <span>{day.dayLabel} {day.monthShort}</span>
                  </div>
                </div>
                {day.count > 0 ? (
                  <div className="mt-2 space-y-1.5">
                    <div className="text-sm font-bold">{Math.round(day.mean || 0)} mg/dL</div>
                    <div className="text-xs opacity-80">{day.count} readings · {day.tirPct}% TIR</div>
                    <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-black/10">
                      <div className="bg-rose-500" style={{ width: `${day.tbrPct ?? 0}%` }} />
                      <div className="bg-emerald-500" style={{ width: `${day.tirPct ?? 0}%` }} />
                      <div className="bg-amber-500" style={{ width: `${day.tarPct ?? 0}%` }} />
                    </div>
                    {(day.mealCount > 0 || day.insulinCount > 0) && (
                      <div className="flex items-center gap-2 text-xs opacity-75">
                        {day.mealCount > 0 && (
                          <span className="inline-flex items-center gap-0.5">
                            <Utensils className="h-3 w-3" />
                            {day.mealCount}
                          </span>
                        )}
                        {day.insulinCount > 0 && (
                          <span className="inline-flex items-center gap-0.5">
                            <Syringe className="h-3 w-3" />
                            {day.insulinCount}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="mt-3 text-xs opacity-75">
                    {day.status === "upcoming" ? "—" : "No glucose data"}
                  </div>
                )}
              </button>
            );
          })}
        </div>
      ) : null}

      {/* Selected Day Inspector: Line Graph + Meals & Insulin Timeline */}
      {activeBucket && (
        <div
          className={`rounded-2xl border p-4 space-y-4 ${
            activeBucket.count === 0
              ? "border-dashed border-slate-300 bg-slate-50 text-slate-700"
              : "border-clinical-border bg-clinical-ground text-clinical-ink"
          }`}
        >
          <div className="flex flex-wrap items-start justify-between gap-3 text-xs">
            <div className="flex items-start gap-2.5">
              {activeBucket.count === 0 ? (
                <AlertCircle className="h-4 w-4 text-slate-500 shrink-0 mt-0.5" />
              ) : (
                <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
              )}
              <div className="space-y-0.5">
                <div className="text-sm font-bold text-clinical-ink">
                  {activeBucket.weekday}, {activeBucket.dayLabel} {activeBucket.monthShort} ({activeBucket.isoDate})
                </div>
                {activeBucket.count === 0 ? (
                  <p className="text-clinical-muted">
                    {activeBucket.status === "upcoming"
                      ? "Upcoming calendar day — new readings logged on this date will appear here automatically."
                      : "No glucose readings recorded on this day. Go to My health → Log glucose / meal to fill this gap."}
                  </p>
                ) : (
                  <p className="text-clinical-secondary">
                    {activeBucket.count} CGM readings · Mean <strong>{activeBucket.mean?.toFixed(1)} mg/dL</strong> · Range{" "}
                    <strong>{activeBucket.min?.toFixed(0)}–{activeBucket.max?.toFixed(0)} mg/dL</strong> · Time in Range{" "}
                    <strong>{activeBucket.tirPct}%</strong>
                  </p>
                )}
              </div>
            </div>
            {viewMode !== "day" && (
              <button
                type="button"
                onClick={() => setSelectedDay(null)}
                className="rounded-lg border border-clinical-border bg-white px-2.5 py-1 text-xs font-semibold text-clinical-primary hover:bg-clinical-subtleBg"
              >
                Close
              </button>
            )}
          </div>

          {activeBucket.count > 0 && (
            <div className="grid gap-4 lg:grid-cols-3">
              {/* Daily CGM Line Graph */}
              <div className="rounded-xl border border-clinical-border bg-white p-3.5 lg:col-span-2">
                <div className="mb-2 flex items-center justify-between text-xs">
                  <span className="font-bold text-clinical-ink">24-Hour Glucose Curve (MYT)</span>
                  <span className="text-clinical-muted">Target range: 70–180 mg/dL</span>
                </div>
                <div className="h-56 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={selectedDayDetails.points} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                      <CartesianGrid vertical={false} stroke="#f1f5f9" />
                      <ReferenceArea y1={70} y2={180} fill="#ccfbf1" fillOpacity={0.55} />
                      <ReferenceLine y={70} stroke="#14b8a6" strokeDasharray="4 4" />
                      <ReferenceLine y={180} stroke="#14b8a6" strokeDasharray="4 4" />
                      <XAxis
                        dataKey="timestamp"
                        type="number"
                        domain={["dataMin", "dataMax"]}
                        tickCount={4}
                        minTickGap={32}
                        tick={{ fontSize: 11, fill: "#64748b" }}
                        axisLine={false}
                        tickLine={false}
                        tickFormatter={(timestamp) =>
                          new Intl.DateTimeFormat("en-GB", {
                            timeZone: CLINICAL_TIMEZONE,
                            hour: "2-digit",
                            minute: "2-digit",
                            hour12: false,
                          }).format(Number(timestamp))
                        }
                      />
                      <YAxis
                        domain={[0, (maximum: number) => Math.max(250, Math.ceil(maximum / 50) * 50)]}
                        tick={{ fontSize: 11, fill: "#64748b" }}
                        tickLine={false}
                        axisLine={false}
                      />
                      <Tooltip
                        content={({ active, payload }) => {
                          if (!active || !payload?.length) return null;
                          const pt = payload[0].payload as {
                            timeLabel: string;
                            cgm: number | null;
                            diet: string;
                            insulin: string;
                          };
                          if (pt.cgm === null || pt.cgm === undefined) return null;
                          return (
                            <div className="rounded-xl border border-clinical-border bg-white p-2.5 text-xs shadow-md space-y-1">
                              <div className="font-bold text-clinical-ink">{pt.timeLabel} MYT · {pt.cgm} mg/dL</div>
                              {pt.diet && <div className="text-teal-700">Meal: {pt.diet}</div>}
                              {pt.insulin && <div className="text-blue-700">Insulin: {pt.insulin}</div>}
                            </div>
                          );
                        }}
                      />
                      <Line
                        type="linear"
                        dataKey="cgm"
                        stroke="#0f766e"
                        strokeWidth={2.5}
                        dot={selectedDayDetails.points.length === 1 ? { r: 4 } : false}
                        activeDot={{ r: 4 }}
                        connectNulls={false}
                        isAnimationActive={false}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Meals & Insulin Taken on Selected Day */}
              <div className="rounded-xl border border-clinical-border bg-white p-3.5 flex flex-col">
                <div className="mb-2 flex items-center justify-between text-xs">
                  <span className="font-bold text-clinical-ink">Meals &amp; Insulin Log</span>
                  <span className="text-clinical-muted">{selectedDayDetails.events.length} entries</span>
                </div>
                {selectedDayDetails.events.length === 0 ? (
                  <p className="text-xs text-clinical-muted py-4">
                    No meal or insulin entries were recorded on this day.
                  </p>
                ) : (
                  <div className="max-h-56 overflow-y-auto space-y-2 pr-1">
                    {selectedDayDetails.events.map((ev) => (
                      <div
                        key={ev.id}
                        className={`rounded-xl border p-2.5 text-xs ${
                          ev.kind === "meal"
                            ? "border-teal-200 bg-teal-50/60 text-teal-950"
                            : "border-blue-200 bg-blue-50/60 text-blue-950"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 font-semibold">
                          <span className="inline-flex items-center gap-1">
                            {ev.kind === "meal" ? (
                              <Utensils className="h-3.5 w-3.5 text-teal-700" />
                            ) : (
                              <Syringe className="h-3.5 w-3.5 text-blue-700" />
                            )}
                            {ev.kind === "meal" ? "Meal" : "Insulin"}
                          </span>
                          <span className="inline-flex items-center gap-1 text-clinical-muted font-medium">
                            <Clock className="h-3 w-3" />
                            {ev.time}
                          </span>
                        </div>
                        <p className="mt-1 text-xs leading-snug">{ev.text}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
