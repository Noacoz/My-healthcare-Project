"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

import { useTenantConfig } from "@/components/tenant/TenantConfigProvider";
import { getTenantIntlLocale } from "@/lib/tenant-locale.mjs";
import { parseDateTimeLocalInTimeZone } from "@/lib/timezone";

type CalendarAppointment = {
  $id: string;
  schedule: string | Date;
  status: string;
  primaryPhysician?: string;
  reason?: string;
  patient?: { name?: string } | string | null;
  durationMinutes?: number;
  rescheduleStatus?: string | null;
  proposedSchedule?: string | Date | null;
};

type ViewMode = "month" | "week" | "day";

function dateKeyInZone(date: Date, timezone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return values.year + "-" + values.month + "-" + values.day;
}

function datePartsInZone(date: Date, timezone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(date);
  return Object.fromEntries(parts.map(part => [part.type, part.value]));
}

function localNoonInZone(year: number, month: number, day: number, timezone: string) {
  const local = String(year).padStart(4, "0") + "-" + String(month).padStart(2, "0") + "-" +
    String(day).padStart(2, "0") + "T12:00";
  return parseDateTimeLocalInTimeZone(local, timezone) || new Date();
}

function todayInZone(timezone: string) {
  const values = datePartsInZone(new Date(), timezone);
  return localNoonInZone(Number(values.year), Number(values.month), Number(values.day), timezone);
}

function addDays(date: Date, days: number) {
  return new Date(date.getTime() + days * 24 * 60 * 60 * 1000);
}

function mondayOf(date: Date, timezone: string) {
  const weekday = new Intl.DateTimeFormat("en-US", { timeZone: timezone, weekday: "short" }).format(date);
  const weekdayIndex = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(weekday);
  return addDays(date, -((weekdayIndex + 6) % 7));
}

function formatTime(value: string | Date, timezone: string, locale?: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Invalid time"
    : date.toLocaleTimeString(locale, { timeZone: timezone, hour: "2-digit", minute: "2-digit" });
}

function formatDate(date: Date, timezone: string, options: Intl.DateTimeFormatOptions, locale?: string) {
  return date.toLocaleDateString(locale, { ...options, timeZone: timezone });
}

function statusClass(status: string) {
  if (status === "scheduled") return "border-green-700/70 bg-green-950/40 text-green-200";
  if (status === "pending") return "border-amber-700/70 bg-amber-950/40 text-amber-200";
  if (status === "cancelled") return "border-red-800/70 bg-red-950/30 text-red-200";
  return "border-dark-500 bg-dark-300 text-dark-700";
}

export function AppointmentCalendar({
  appointments,
  heading = "Live appointment calendar",
  refreshEveryMs = 60000,
  timezone = "Africa/Nairobi",
}: {
  appointments: CalendarAppointment[];
  heading?: string;
  refreshEveryMs?: number;
  timezone?: string;
}) {
  const router = useRouter();
  const tenantConfig = useTenantConfig();
  const displayLocale = getTenantIntlLocale(tenantConfig.locale.language, tenantConfig.enabled);
  const [anchor, setAnchor] = useState(() => todayInZone(timezone));
  const [view, setView] = useState<ViewMode>("week");
  const [showCancelled, setShowCancelled] = useState(false);

  useEffect(() => {
    const timer = window.setInterval(() => {
      router.refresh();
    }, Math.max(30000, refreshEveryMs));
    return () => window.clearInterval(timer);
  }, [router, refreshEveryMs]);

  const visibleDates = useMemo(() => {
    if (view === "day") return [anchor];
    if (view === "week") return Array.from({ length: 7 }, (_, index) => addDays(mondayOf(anchor, timezone), index));
    const values = datePartsInZone(anchor, timezone);
    const first = localNoonInZone(Number(values.year), Number(values.month), 1, timezone);
    return Array.from({ length: 42 }, (_, index) => addDays(mondayOf(first, timezone), index));
  }, [anchor, view, timezone]);

  const filtered = useMemo(
    () => appointments.filter(item => showCancelled || item.status !== "cancelled"),
    [appointments, showCancelled]
  );

  const grouped = useMemo(() => {
    const result = new Map<string, CalendarAppointment[]>();
    for (const date of visibleDates) result.set(dateKeyInZone(date, timezone), []);
    for (const item of filtered) {
      const time = new Date(item.schedule);
      if (Number.isFinite(time.getTime())) result.get(dateKeyInZone(time, timezone))?.push(item);
    }
    result.forEach(items => {
      items.sort((a, b) => new Date(a.schedule).getTime() - new Date(b.schedule).getTime());
    });
    return result;
  }, [filtered, visibleDates, timezone]);

  const move = (direction: number) => setAnchor(current => {
    if (view !== "month") return addDays(current, direction * (view === "week" ? 7 : 1));
    const values = datePartsInZone(current, timezone);
    const monthDate = new Date(Date.UTC(Number(values.year), Number(values.month) - 1 + direction, 15));
    return localNoonInZone(monthDate.getUTCFullYear(), monthDate.getUTCMonth() + 1, 15, timezone);
  });

  const formatDisplayDate = (date: Date, timezoneValue: string, options: Intl.DateTimeFormatOptions) => formatDate(date, timezoneValue, options, displayLocale);
  const formatDisplayTime = (value: string | Date, timezoneValue: string) => formatTime(value, timezoneValue, displayLocale);

  const label = view === "month"
    ? formatDisplayDate(anchor, timezone, { month: "long", year: "numeric" })
    : view === "week"
      ? formatDisplayDate(mondayOf(anchor, timezone), timezone, { month: "short", day: "numeric" }) + " – " +
        formatDisplayDate(addDays(mondayOf(anchor, timezone), 6), timezone, { month: "short", day: "numeric", year: "numeric" })
      : formatDisplayDate(anchor, timezone, { weekday: "long", month: "long", day: "numeric", year: "numeric" });

  return (
    <section className="space-y-4 rounded-2xl border border-dark-400 bg-dark-200 p-5 md:p-6" aria-label={heading}>
      <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-center">
        <div>
          <h2 className="text-xl font-semibold">{heading}</h2>
          <p className="mt-1 text-xs text-dark-600">Auto-refreshes every minute · Clinic timezone: {timezone}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => move(-1)} className="rounded-lg border border-dark-500 px-3 py-2 text-sm" aria-label="Previous period">‹</button>
          <button type="button" onClick={() => setAnchor(todayInZone(timezone))} className="rounded-lg border border-dark-500 px-3 py-2 text-sm">Today</button>
          <button type="button" onClick={() => move(1)} className="rounded-lg border border-dark-500 px-3 py-2 text-sm" aria-label="Next period">›</button>
          <div className="flex rounded-lg border border-dark-500 p-1" role="group" aria-label="Calendar view">
            {(["day", "week", "month"] as const).map(mode => (
              <button key={mode} type="button" onClick={() => setView(mode)} aria-pressed={view === mode}
                className={view === mode ? "rounded-md bg-green-700 px-3 py-1.5 text-xs font-semibold text-white" : "rounded-md px-3 py-1.5 text-xs text-dark-700"}>
                {mode[0].toUpperCase() + mode.slice(1)}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="font-medium">{label}</p>
        <label className="flex items-center gap-2 text-xs text-dark-600">
          <input type="checkbox" checked={showCancelled} onChange={event => setShowCancelled(event.target.checked)} />
          Include cancelled
        </label>
      </div>

      {view !== "day" && (
        <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-semibold uppercase tracking-wide text-dark-600">
          {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map(day => <div key={day} className="py-2">{day}</div>)}
        </div>
      )}

      <div className={view === "day" ? "grid gap-3" : "grid grid-cols-7 gap-1"}>
        {visibleDates.map(date => {
          const key = dateKeyInZone(date, timezone);
          const items = grouped.get(key) || [];
          const inMonth = formatDisplayDate(date, timezone, { month: "2-digit", year: "numeric" }) === formatDisplayDate(anchor, timezone, { month: "2-digit", year: "numeric" });
          const maxItems = view === "month" ? 3 : 30;
          return (
            <div key={key} className={(view === "month" && !inMonth ? "opacity-40 " : "") +
              (view === "day" ? "rounded-xl border border-dark-400 p-3" : "min-h-24 rounded-lg border border-dark-400 p-1.5 md:min-h-32 md:p-2")}>
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-semibold text-dark-700">
                  {view === "day" ? formatDisplayDate(date, timezone, { weekday: "long", month: "short", day: "numeric" }) : formatDisplayDate(date, timezone, { day: "numeric" })}
                </span>
                <span className="text-[10px] text-dark-600">{items.length || ""}</span>
              </div>
              <div className="space-y-1.5">
                {items.slice(0, maxItems).map(item => (
                  <article key={item.$id} className={"rounded-md border px-2 py-1.5 text-[11px] " + statusClass(item.status)} title={item.reason || "Appointment"}>
                    <p className="font-semibold tabular-nums">{formatDisplayTime(item.schedule, timezone)} · {item.status.replaceAll("_", " ")}</p>
                    <p className="mt-0.5 truncate">
                      {item.patient && typeof item.patient === "object"
                        ? item.patient.name || "Patient"
                        : item.primaryPhysician ? "Dr. " + item.primaryPhysician : "Appointment"}
                    </p>
                    {item.rescheduleStatus && <p className="mt-0.5 truncate text-amber-300">{item.rescheduleStatus === "doctor_proposed" ? "Patient response pending" : "Doctor response pending"}</p>}
                  </article>
                ))}
                {items.length > maxItems && <p className="px-1 text-[10px] text-dark-600">+{items.length - maxItems} more</p>}
              </div>
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-dark-400 pt-3 text-xs text-dark-600">
        <p>{filtered.length} appointments in current data · {appointments.length - filtered.length} cancelled hidden</p>
        <p>Auto-refresh active · Next refresh within one minute</p>
      </div>
      {appointments.length === 0 && <p className="rounded-lg border border-dashed border-dark-500 p-5 text-center text-sm text-dark-700">No appointment records are available yet.</p>}
    </section>
  );
}
