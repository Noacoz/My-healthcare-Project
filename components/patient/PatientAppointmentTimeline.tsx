"use client";

import { useEffect, useMemo, useState } from "react";

import { formatInTimeZone } from "@/lib/timezone";

type TimelineItem = {
  $id: string;
  schedule: string | Date;
  status: string;
  primaryPhysician: string;
  reason: string;
  proposedSchedule?: string | Date | null;
  rescheduleStatus?: string | null;
  rescheduleReason?: string | null;
  cancellationReason?: string | null;
};

type Filter = "all" | "upcoming" | "past" | "needs_action";

function formatDate(value: string | Date, timezone: string) {
  return formatInTimeZone(value, timezone, {
    weekday: "short", month: "short", day: "numeric", year: "numeric",
    hour: "numeric", minute: "2-digit",
  });
}

function label(status: string) {
  return status.replaceAll("_", " ").replace(/\b\w/g, character => character.toUpperCase());
}

export function PatientAppointmentTimeline({ appointments, timezone }: { appointments: TimelineItem[]; timezone: string }) {
  const [filter, setFilter] = useState<Filter>("all");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [now, setNow] = useState(0);

  useEffect(() => {
    const timer = window.setTimeout(() => setNow(Date.now()), 0);
    return () => window.clearTimeout(timer);
  }, []);

  const rows = useMemo(() => [...appointments]
    .filter(item => {
      const future = new Date(item.schedule).getTime() >= now;
      if (filter === "upcoming") return future && !["cancelled", "completed", "no_show"].includes(item.status);
      if (filter === "past") return !future || ["cancelled", "completed", "no_show"].includes(item.status);
      if (filter === "needs_action") return item.status === "pending" || Boolean(item.rescheduleStatus);
      return true;
    })
    .sort((a, b) => new Date(b.schedule).getTime() - new Date(a.schedule).getTime()), [appointments, filter, now]);

  const counts = {
    all: appointments.length,
    upcoming: appointments.filter(item => new Date(item.schedule).getTime() >= now && !["cancelled", "completed", "no_show"].includes(item.status)).length,
    past: appointments.filter(item => new Date(item.schedule).getTime() < now || ["cancelled", "completed", "no_show"].includes(item.status)).length,
    needs_action: appointments.filter(item => item.status === "pending" || Boolean(item.rescheduleStatus)).length,
  };

  return (
    <section className="space-y-4 rounded-2xl border border-dark-400 bg-dark-200 p-5 md:p-6">
      <div><h2 className="text-xl font-semibold">Your care timeline</h2><p className="mt-1 text-sm text-dark-700">A chronological record of requests, confirmed visits, changes and outcomes available in your portal.</p></div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Filter appointment timeline">
        {(["all", "upcoming", "past", "needs_action"] as const).map(value => <button key={value} type="button" onClick={() => setFilter(value)} aria-pressed={filter === value} className={filter === value ? "rounded-lg bg-green-700 px-3 py-2 text-xs font-semibold text-white" : "rounded-lg border border-dark-500 px-3 py-2 text-xs text-dark-700"}>{label(value)} ({counts[value]})</button>)}
      </div>
      {rows.length === 0 ? <p className="rounded-xl border border-dashed border-dark-500 p-6 text-center text-sm text-dark-700">No appointments match this timeline filter.</p> :
        <ol className="relative ml-2 space-y-4 border-l border-dark-500 pl-5">
          {rows.map(item => <li key={item.$id} className="relative">
            <span aria-hidden="true" className={"absolute -left-[26px] top-2 h-3 w-3 rounded-full border-2 " + (item.status === "scheduled" ? "border-green-400 bg-green-900" : item.status === "cancelled" ? "border-red-400 bg-red-950" : "border-amber-300 bg-amber-950")} />
            <article className="rounded-xl border border-dark-400 bg-dark-300 p-4">
              <div className="flex flex-wrap items-start justify-between gap-2"><div><p className="text-xs text-dark-600">{formatDate(item.schedule, timezone)}</p><h3 className="mt-1 font-semibold">Dr. {item.primaryPhysician}</h3></div><span className="rounded-full border border-dark-500 px-2.5 py-1 text-[11px]">{label(item.status)}</span></div>
              <p className="mt-2 text-sm text-dark-700">{item.reason}</p>
              {item.rescheduleStatus && item.proposedSchedule && <div className="mt-3 rounded-lg border border-amber-800/70 bg-amber-950/20 p-3"><p className="text-xs font-semibold text-amber-200">{item.rescheduleStatus === "doctor_proposed" ? "Doctor proposed a new time" : "You requested a new time"}</p><p className="mt-1 text-sm">{formatDate(item.proposedSchedule, timezone)}</p>{item.rescheduleReason && <p className="mt-1 text-xs text-dark-600">{item.rescheduleReason}</p>}</div>}
              {item.cancellationReason && <p className="mt-2 text-xs text-red-300">Cancellation reason: {item.cancellationReason}</p>}
              <button type="button" onClick={() => setExpanded(expanded === item.$id ? null : item.$id)} aria-expanded={expanded === item.$id} className="mt-3 text-xs font-semibold text-green-300 hover:text-green-200">{expanded === item.$id ? "Hide details" : "View details"}</button>
              {expanded === item.$id && <dl className="mt-3 grid gap-2 border-t border-dark-400 pt-3 text-xs sm:grid-cols-2"><div><dt className="text-dark-600">Appointment reference</dt><dd className="mt-1 break-all font-mono">{item.$id}</dd></div><div><dt className="text-dark-600">Current status</dt><dd className="mt-1">{label(item.status)}</dd></div></dl>}
            </article>
          </li>)}
        </ol>}
    </section>
  );
}
