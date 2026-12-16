"use client";

import { useMemo } from "react";

import { parseDateTimeLocalInTimeZone } from "@/lib/timezone";

type Doctor = { id: string; name: string; specialty?: string; department?: string };
type Appointment = { $id: string; doctorId?: string; schedule: string | Date; status: string; durationMinutes?: number };

function dayKey(date: Date, timezone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return values.year + "-" + values.month + "-" + values.day;
}

function nextClinicDays(timezone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map(part => [part.type, Number(part.value)]));
  const today = parseDateTimeLocalInTimeZone(String(values.year).padStart(4, "0") + "-" + String(values.month).padStart(2, "0") + "-" + String(values.day).padStart(2, "0") + "T12:00", timezone) || new Date();
  return Array.from({ length: 7 }, (_, index) => {
    const date = new Date(today.getTime() + index * 24 * 60 * 60 * 1000);
    return { date, key: dayKey(date, timezone) };
  });
}

export function ClinicWorkloadPanel({
  doctors, appointments, timezone, dailyCap, truncated,
}: {
  doctors: Doctor[];
  appointments: Appointment[];
  timezone: string;
  dailyCap: number;
  truncated: boolean;
}) {
  const workload = useMemo(() => {
    const days = nextClinicDays(timezone);
    return doctors.map(doctor => {
      const active = appointments.filter(item =>
        item.doctorId === doctor.id && ["pending", "scheduled"].includes(item.status)
      );
      const pending = active.filter(item => item.status === "pending").length;
      const confirmed = active.filter(item => item.status === "scheduled").length;
      const daily = days.map(day => {
        const items = active.filter(item => dayKey(new Date(item.schedule), timezone) === day.key);
        const minutes = items.reduce((sum, item) => {
          const duration = Number(item.durationMinutes);
          return sum + (Number.isInteger(duration) && duration >= 5 && duration <= 480 ? duration : 30);
        }, 0);
        return { ...day, count: items.length, minutes };
      });
      return {
        ...doctor,
        pending,
        confirmed,
        total: active.length,
        minutes: daily.reduce((sum, day) => sum + day.minutes, 0),
        daily,
      };
    }).sort((left, right) => right.total - left.total || left.name.localeCompare(right.name));
  }, [doctors, appointments, timezone]);

  const maxDailyCount = Math.max(1, ...workload.flatMap(doctor => doctor.daily.map(day => day.count)));
  const totalActive = workload.reduce((sum, doctor) => sum + doctor.total, 0);
  const totalPending = workload.reduce((sum, doctor) => sum + doctor.pending, 0);
  const totalMinutes = workload.reduce((sum, doctor) => sum + doctor.minutes, 0);

  return (
    <section className="space-y-5 rounded-2xl border border-dark-400 bg-dark-200 p-5 md:p-6">
      <header>
        <h2 className="text-xl font-semibold">Clinic-wide doctor workload</h2>
        <p className="mt-1 text-sm text-dark-700">Active pending and confirmed appointments across the next seven clinic days. All day boundaries use {timezone}.</p>
      </header>
      <div className="grid gap-3 sm:grid-cols-3">
        <article className="rounded-xl border border-dark-400 bg-dark-300 p-4"><p className="text-xs text-dark-600">Active appointments</p><p className="mt-2 text-2xl font-bold tabular-nums">{totalActive}</p></article>
        <article className="rounded-xl border border-dark-400 bg-dark-300 p-4"><p className="text-xs text-dark-600">Awaiting doctor review</p><p className="mt-2 text-2xl font-bold tabular-nums">{totalPending}</p></article>
        <article className="rounded-xl border border-dark-400 bg-dark-300 p-4"><p className="text-xs text-dark-600">Estimated booked time</p><p className="mt-2 text-2xl font-bold tabular-nums">{Math.floor(totalMinutes / 60)}h {totalMinutes % 60}m</p></article>
      </div>
      {workload.length === 0 ? <p className="rounded-xl border border-dashed border-dark-500 p-6 text-center text-sm text-dark-700">No active doctor profiles are available for workload reporting.</p> :
        <div className="space-y-3">
          {workload.map(doctor => <article key={doctor.id} className="rounded-xl border border-dark-400 bg-dark-300 p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div><h3 className="font-semibold">{doctor.name}</h3><p className="mt-1 text-xs text-dark-600">{doctor.specialty || "Specialty not set"}{doctor.department ? " · " + doctor.department : ""}</p></div>
              <div className="text-right text-xs"><p><strong className="tabular-nums">{doctor.total}</strong> active</p><p className="mt-1 text-dark-600">{doctor.pending} pending · {doctor.confirmed} confirmed</p></div>
            </div>
            <div className="mt-4 grid grid-cols-7 gap-2">
              {doctor.daily.map(day => {
                const percent = dailyCap > 0 ? Math.min(100, Math.round(day.count / dailyCap * 100)) : Math.round(day.count / maxDailyCount * 100);
                const atCap = dailyCap > 0 && day.count >= dailyCap;
                return <div key={day.key} className="min-w-0 text-center">
                  <p className="text-[10px] font-semibold text-dark-600">{day.date.toLocaleDateString([], { timeZone: timezone, weekday: "short" })}</p>
                  <div className="mt-2 h-2 overflow-hidden rounded-full bg-dark-400"><div className="h-full rounded-full bg-green-500" style={{ width: percent + "%" }} /></div>
                  <p className={"mt-1 text-xs tabular-nums " + (atCap ? "text-amber-300" : "text-dark-700")}>{day.count}</p>
                  <p className="text-[9px] text-dark-600">{Math.floor(day.minutes / 60)}h{day.minutes % 60 ? " " + day.minutes % 60 + "m" : ""}</p>
                </div>;
              })}
            </div>
            {dailyCap > 0 && doctor.daily.some(day => day.count >= dailyCap) && <p className="mt-3 text-xs text-amber-300">At or above the configured daily appointment cap on at least one day.</p>}
          </article>)}
        </div>}
      {truncated && <p role="status" className="rounded-lg border border-amber-800 bg-amber-950/20 p-3 text-xs text-amber-100">This workload uses the latest 500 appointment records returned by the clinic calendar. It is a recent-record view, not a complete historical workload report.</p>}
      <p className="text-[11px] leading-5 text-dark-600">Duration uses each saved appointment duration; missing or invalid durations are estimated at 30 minutes. Pending bookings are included because they may occupy capacity. Bars are relative activity unless the clinic has configured a daily appointment cap.</p>
    </section>
  );
}
