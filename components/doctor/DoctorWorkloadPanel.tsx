"use client";

import { useMemo } from "react";

import { parseDateTimeLocalInTimeZone } from "@/lib/timezone";

type WorkItem = { $id: string; schedule: string | Date; status: string; durationMinutes?: number };

function dateKey(date: Date, timezone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return values.year + "-" + values.month + "-" + values.day;
}

function clinicToday(timezone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map(part => [part.type, Number(part.value)]));
  return parseDateTimeLocalInTimeZone(String(values.year).padStart(4, "0") + "-" + String(values.month).padStart(2, "0") + "-" + String(values.day).padStart(2, "0") + "T12:00", timezone) || new Date();
}

export function DoctorWorkloadPanel({
  appointments,
  timezone = "Africa/Nairobi",
  dailyCap = 0,
}: {
  appointments: WorkItem[];
  timezone?: string;
  dailyCap?: number;
}) {
  const days = useMemo(() => {
    const today = clinicToday(timezone);
    return Array.from({ length: 7 }, (_, index) => {
      const date = new Date(today.getTime() + index * 24 * 60 * 60 * 1000);
      const key = dateKey(date, timezone);
      const items = appointments.filter(item => {
        const scheduled = new Date(item.schedule);
        return Number.isFinite(scheduled.getTime()) &&
          dateKey(scheduled, timezone) === key &&
          ["pending", "scheduled"].includes(item.status);
      });
      const minutes = items.reduce((sum, item) => {
        const duration = Number(item.durationMinutes);
        return sum + (Number.isInteger(duration) && duration >= 5 && duration <= 480 ? duration : 30);
      }, 0);
      return { date, items, minutes };
    });
  }, [appointments, timezone]);

  const active = appointments.filter(item => ["pending", "scheduled"].includes(item.status));
  const pending = active.filter(item => item.status === "pending").length;
  const confirmed = active.filter(item => item.status === "scheduled").length;
  const totalMinutes = days.reduce((sum, day) => sum + day.minutes, 0);
  const maxMinutes = Math.max(60, ...days.map(day => day.minutes));

  return (
    <section id="workload" className="space-y-4 rounded-2xl border border-dark-400 bg-dark-200 p-5 md:p-6">
      <div><h2 className="text-xl font-semibold">Workload and capacity overview</h2><p className="mt-1 text-sm text-dark-700">Operational estimates for the next seven clinic days. Times and day boundaries use {timezone}.</p></div>
      <div className="grid gap-3 sm:grid-cols-3">
        <article className="rounded-xl border border-dark-400 bg-dark-300 p-4"><p className="text-xs text-dark-600">Awaiting review</p><p className="mt-2 text-2xl font-bold tabular-nums">{pending}</p></article>
        <article className="rounded-xl border border-dark-400 bg-dark-300 p-4"><p className="text-xs text-dark-600">Confirmed visits</p><p className="mt-2 text-2xl font-bold tabular-nums">{confirmed}</p></article>
        <article className="rounded-xl border border-dark-400 bg-dark-300 p-4"><p className="text-xs text-dark-600">Estimated booked time · 7 days</p><p className="mt-2 text-2xl font-bold tabular-nums">{Math.floor(totalMinutes / 60)}h {totalMinutes % 60}m</p></article>
      </div>
      <div className="space-y-3">
        {days.map(day => {
          const percent = Math.min(100, Math.round(day.minutes / maxMinutes * 100));
          const busy = (dailyCap > 0 && day.items.length >= dailyCap) || day.items.length >= 12 || day.minutes >= 480;
          return <div key={dateKey(day.date, timezone)} className="grid grid-cols-[76px_minmax(0,1fr)_76px] items-center gap-3">
            <div><p className="text-xs font-semibold">{day.date.toLocaleDateString([], { timeZone: timezone, weekday: "short" })}</p><p className="text-[11px] text-dark-600">{day.date.toLocaleDateString([], { timeZone: timezone, month: "short", day: "numeric" })}</p></div>
            <div><div className="h-2.5 overflow-hidden rounded-full bg-dark-400"><div className="h-full rounded-full bg-green-500" style={{ width: percent + "%" }} /></div><p className="mt-1 text-[10px] text-dark-600">{day.items.length} active appointment{day.items.length === 1 ? "" : "s"}{busy ? " · High workload" : ""}{dailyCap > 0 ? " · Cap " + dailyCap : ""}</p></div>
            <p className="text-right text-xs tabular-nums text-dark-700">{Math.floor(day.minutes / 60)}h {day.minutes % 60}m</p>
          </div>;
        })}
      </div>
      <p className="border-t border-dark-400 pt-3 text-[11px] leading-5 text-dark-600">Duration uses each appointment&apos;s saved duration; records without a valid duration are estimated at 30 minutes. Pending requests are included because they occupy potential capacity. The dashboard uses up to 500 recent and upcoming appointment records returned for this doctor.</p>
    </section>
  );
}
