"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

type CalendarAppointment = {
  $id: string;
  schedule: string | Date;
  status: string;
  reason?: string;
  durationMinutes?: number;
  patient?: { name?: string } | string | null;
  primaryPhysician?: string;
  rescheduleStatus?: string | null;
  proposedSchedule?: string | Date | null;
};

const DAY_MS = 24 * 60 * 60 * 1000;

function safeDate(value: string | Date) {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date : null;
}

function dateKey(value: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(value);
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return values.year + "-" + values.month + "-" + values.day;
}

function clinicMidnight(value: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(value);
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return new Date(Date.UTC(Number(values.year), Number(values.month) - 1, Number(values.day)));
}

function startOfClinicWeek(value: Date, timeZone: string) {
  const date = clinicMidnight(value, timeZone);
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
  return date;
}

function sameClinicDay(a: Date, b: Date, timeZone: string) {
  return dateKey(a, timeZone) === dateKey(b, "UTC");
}

export function DoctorCalendar({
  appointments,
  clinicWide = false,
  timeZone = "Africa/Nairobi",
}: {
  appointments: CalendarAppointment[];
  clinicWide?: boolean;
  timeZone?: string;
}) {
  const router = useRouter();
  const [weekOffset, setWeekOffset] = useState(0);
  const [selectedDay, setSelectedDay] = useState(() => clinicMidnight(new Date(), timeZone));

  useEffect(() => {
    setSelectedDay(clinicMidnight(new Date(), timeZone));
  }, [timeZone]);

  useEffect(() => {
    const interval = window.setInterval(() => router.refresh(), 60_000);
    return () => window.clearInterval(interval);
  }, [router]);

  const weekStart = useMemo(() => {
    const start = startOfClinicWeek(new Date(), timeZone);
    start.setUTCDate(start.getUTCDate() + weekOffset * 7);
    return start;
  }, [weekOffset, timeZone]);

  const days = useMemo(() => Array.from({ length: 7 }, (_, index) => {
    const day = new Date(weekStart);
    day.setUTCDate(day.getUTCDate() + index);
    return day;
  }), [weekStart]);

  const activeAppointments = useMemo(() => appointments
    .filter(item => ["pending", "scheduled"].includes(item.status))
    .map(item => ({ ...item, date: safeDate(item.schedule) }))
    .filter((item): item is typeof item & { date: Date } => item.date !== null)
    .sort((a, b) => a.date.getTime() - b.date.getTime()), [appointments]);

  const selectedAppointments = activeAppointments.filter(item => sameClinicDay(item.date, selectedDay, timeZone));
  const weekEnd = new Date(weekStart.getTime() + 6 * DAY_MS);
  const patientName = (patient: CalendarAppointment["patient"]) =>
    patient && typeof patient === "object" && patient.name ? patient.name : "Patient details unavailable";

  return (
    <section className="space-y-5 rounded-2xl border border-dark-400 bg-dark-200 p-5 md:p-6" aria-label="Appointment calendar">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold">Appointment calendar</h2>
          <p className="mt-1 text-sm text-dark-700">{clinicWide ? "Clinic-wide bookings across active doctors." : "Your assigned bookings."} Times are shown in the clinic time zone ({timeZone}).</p>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => { setWeekOffset(value => value - 1); setSelectedDay(day => new Date(day.getTime() - 7 * DAY_MS)); }} className="rounded-lg border border-dark-500 px-3 py-2 text-sm hover:border-green-500" aria-label="Previous week">←</button>
          <button type="button" onClick={() => { setWeekOffset(0); setSelectedDay(clinicMidnight(new Date(), timeZone)); }} className="rounded-lg border border-dark-500 px-3 py-2 text-sm hover:border-green-500">Today</button>
          <button type="button" onClick={() => { setWeekOffset(value => value + 1); setSelectedDay(day => new Date(day.getTime() + 7 * DAY_MS)); }} className="rounded-lg border border-dark-500 px-3 py-2 text-sm hover:border-green-500" aria-label="Next week">→</button>
        </div>
      </div>
      <p className="text-sm font-medium">{weekStart.toLocaleDateString(undefined, { timeZone: "UTC", month: "long", day: "numeric" })} – {weekEnd.toLocaleDateString(undefined, { timeZone: "UTC", month: "long", day: "numeric", year: "numeric" })}</p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
        {days.map(day => {
          const count = activeAppointments.filter(item => sameClinicDay(item.date, day, timeZone)).length;
          const active = sameClinicDay(day, selectedDay, "UTC");
          return <button key={day.toISOString()} type="button" onClick={() => setSelectedDay(day)}
            aria-pressed={active}
            className={active ? "rounded-xl border border-green-500 bg-green-950/40 p-3 text-left" : "rounded-xl border border-dark-400 bg-dark-300 p-3 text-left hover:border-dark-600"}>
            <span className="block text-xs text-dark-700">{day.toLocaleDateString(undefined, { timeZone: "UTC", weekday: "short" })}</span>
            <span className="mt-1 block text-lg font-semibold">{day.getUTCDate()}</span>
            <span className="mt-1 block text-xs text-dark-600">{count} {count === 1 ? "visit" : "visits"}</span>
          </button>;
        })}
      </div>
      <div className="space-y-3">
        <h3 className="font-semibold">{selectedDay.toLocaleDateString(undefined, { timeZone: "UTC", weekday: "long", month: "long", day: "numeric" })}</h3>
        {selectedAppointments.length === 0 ? <p className="rounded-xl border border-dashed border-dark-500 p-6 text-center text-sm text-dark-700">No active appointments on this day.</p> :
          selectedAppointments.map(item => <article key={item.$id} className="flex flex-col gap-3 rounded-xl border border-dark-400 bg-dark-300 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="font-semibold">{item.date.toLocaleTimeString([], { timeZone, hour: "2-digit", minute: "2-digit" })} · {patientName(item.patient)}{clinicWide && item.primaryPhysician ? " · Dr. " + item.primaryPhysician : ""}</p>
              <p className="mt-1 text-sm text-dark-700">{item.reason || "Appointment"} · {Number(item.durationMinutes) > 0 ? item.durationMinutes + " min" : "Duration not recorded"}</p>
              {item.rescheduleStatus && <p className="mt-1 text-xs text-amber-300">{item.rescheduleStatus === "doctor_proposed" ? "Waiting for patient response" : "Patient requested a time change"}</p>}
            </div>
            <span className={item.status === "pending" ? "rounded-full border border-amber-800 px-3 py-1 text-xs text-amber-200" : "rounded-full border border-green-800 px-3 py-1 text-xs text-green-200"}>{item.status === "pending" ? "Pending" : "Confirmed"}</span>
          </article>)}
      </div>
      <p className="text-xs text-dark-600">This calendar refreshes automatically every minute. Use the Appointments page to accept requests, propose a new time or record visit outcomes.</p>
    </section>
  );
}
