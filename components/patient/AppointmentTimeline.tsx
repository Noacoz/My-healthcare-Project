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

function format(value: string | Date) {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toLocaleString() : "Date unavailable";
}

export function AppointmentTimeline({ appointment }: { appointment: TimelineAppointment }) {
  const events = [
    { label: "Booking request created", date: appointment.$createdAt ? format(appointment.$createdAt) : "Recorded in your appointment history", done: true },
    { label: "Appointment time", date: format(appointment.schedule), done: ["scheduled", "completed", "no_show"].includes(appointment.status) },
    ...(appointment.rescheduleStatus ? [{ label: appointment.rescheduleStatus === "doctor_proposed" ? "Doctor proposed a new time" : "You requested a different time", date: appointment.proposedSchedule ? format(appointment.proposedSchedule) : "Awaiting schedule details", done: true }] : []),
    ...(appointment.status === "completed" ? [{ label: "Visit completed", date: "Marked complete by the clinic", done: true }] : []),
    ...(appointment.status === "cancelled" ? [{ label: "Appointment cancelled", date: appointment.cancellationReason || "Cancellation recorded", done: true }] : []),
    ...(appointment.status === "no_show" ? [{ label: "Marked as no-show", date: "Contact the clinic if this is incorrect", done: true }] : []),
  ];
  return <details className="rounded-xl border border-dark-400 bg-dark-300 p-4">
    <summary className="cursor-pointer text-sm font-semibold text-green-300">View appointment timeline</summary>
    <ol className="mt-4 space-y-4 border-l border-dark-500 pl-4">
      {events.map((event, index) => <li key={event.label + index} className="relative">
        <span className={event.done ? "absolute -left-[21px] top-1 h-3 w-3 rounded-full bg-green-500" : "absolute -left-[21px] top-1 h-3 w-3 rounded-full border border-dark-500 bg-dark-300"} />
        <p className="text-sm font-medium">{event.label}</p><p className="mt-1 text-xs text-dark-600">{event.date}</p>
      </li>)}
    </ol>
  </details>;
}
