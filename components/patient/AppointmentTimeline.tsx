"use client";

import { useState } from "react";

import { getPatientAppointmentTimeline } from "@/lib/actions/clinic-operations.actions";

type TimelineAppointment = {
  $id: string;
  schedule: string | Date;
  status: string;
  $createdAt?: string;
  proposedSchedule?: string | Date | null;
  rescheduleStatus?: string | null;
  rescheduleReason?: string | null;
  cancellationReason?: string | null;
};

type AuditEvent = {
  $id: string;
  $createdAt: string;
  actorRole: string;
  action: string;
  summary?: string;
};

function format(value: string | Date) {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toLocaleString() : "Date unavailable";
}

function label(action: string) {
  const labels: Record<string, string> = {
    "appointment.requested": "Appointment request submitted",
    "appointment.accepted": "Doctor confirmed the appointment",
    "appointment.scheduled": "Appointment scheduled by the clinic",
    "appointment.alternative_requested": "You requested a different time",
    "appointment.time_proposed": "Doctor proposed a different time",
    "appointment.proposal_accepted": "You accepted the proposed time",
    "appointment.proposal_declined": "You declined the proposed time",
    "appointment.cancelled": "Appointment cancelled",
    "appointment.completed": "Appointment marked completed",
    "appointment.no_show": "Appointment marked as no-show",
  };
  return labels[action] || action.replaceAll(".", " ").replaceAll("_", " ");
}

export function AppointmentTimeline({ appointment }: { appointment: TimelineAppointment }) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [events, setEvents] = useState<AuditEvent[]>([]);
  const [error, setError] = useState("");

  async function toggle() {
    const next = !open;
    setOpen(next);
    if (!next || loaded || loading) return;
    setLoading(true);
    setError("");
    try {
      const result = await getPatientAppointmentTimeline(appointment.$id);
      setEvents(result as unknown as AuditEvent[]);
      setLoaded(true);
    } catch {
      setError("The detailed appointment history could not be loaded.");
    } finally {
      setLoading(false);
    }
  }

  const timeline = [
    ...(appointment.$createdAt ? [{ id: "created", title: "Appointment request created", date: appointment.$createdAt, detail: "Your request was recorded by CarePulse." }] : []),
    ...events.map(event => ({ id: event.$id, title: label(event.action), date: event.$createdAt, detail: event.summary || "Recorded by " + event.actorRole })),
  ];

  return <section className="rounded-xl border border-dark-400 bg-dark-300 p-4">
    <button type="button" onClick={toggle} aria-expanded={open} className="flex w-full items-center justify-between gap-3 text-left text-sm font-semibold text-green-300">
      <span>Appointment timeline</span><span aria-hidden="true">{open ? "−" : "+"}</span>
    </button>
    {open && <div className="mt-4">
      {loading ? <p role="status" className="text-sm text-dark-700">Loading appointment history…</p> : error ? <p role="alert" className="text-sm text-red-400">{error}</p> : <>
        <ol className="space-y-4 border-l border-dark-500 pl-4">
          {timeline.map(event => <li key={event.id} className="relative">
            <span className="absolute -left-[21px] top-1 h-3 w-3 rounded-full bg-green-500" />
            <p className="text-sm font-medium">{event.title}</p>
            <p className="mt-1 text-xs text-dark-600">{format(event.date)}</p>
            <p className="mt-1 text-xs leading-5 text-dark-700">{event.detail}</p>
          </li>)}
          <li className="relative">
            <span className="absolute -left-[21px] top-1 h-3 w-3 rounded-full border border-dark-500 bg-dark-300" />
            <p className="text-sm font-medium">Current appointment status: {appointment.status.replaceAll("_", " ")}</p>
            <p className="mt-1 text-xs text-dark-600">Scheduled for {format(appointment.schedule)}</p>
          </li>
          {appointment.rescheduleStatus && appointment.proposedSchedule && <li className="relative">
            <span className="absolute -left-[21px] top-1 h-3 w-3 rounded-full bg-amber-500" />
            <p className="text-sm font-medium">Time-change decision pending</p>
            <p className="mt-1 text-xs text-dark-600">Proposed {format(appointment.proposedSchedule)}</p>
            {appointment.rescheduleReason && <p className="mt-1 text-xs text-dark-700">{appointment.rescheduleReason}</p>}
          </li>}
          {appointment.cancellationReason && <li className="relative"><p className="text-xs text-red-300">Cancellation reason: {appointment.cancellationReason}</p></li>}
        </ol>
        {timeline.length === 0 && <p className="text-xs text-dark-600">No historical audit events are available for this appointment yet.</p>}
      </>}
    </div>}
  </section>;
}
