"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { useActionFeedback } from "@/components/feedback/DashboardFeedbackProvider";
import { respondToDoctorAppointmentProposal } from "@/lib/actions/doctor-appointment.actions";
import { formatInTimeZone } from "@/lib/timezone";

export function PatientAppointmentNegotiation({
  appointmentId,
  proposedSchedule,
  rescheduleStatus,
  rescheduleReason,
  editable,
  timezone,
}: {
  appointmentId: string;
  proposedSchedule?: string | Date | null;
  rescheduleStatus?: string | null;
  rescheduleReason?: string | null;
  editable: boolean;
  timezone: string;
}) {
  const router = useRouter();
  const { notify } = useActionFeedback();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function respond(response: "accept" | "decline") {
    setBusy(true); setError(""); setMessage("");
    try {
      const result = await respondToDoctorAppointmentProposal(appointmentId, response);
      if (!result.success) { setError(result.error); return; }
      setMessage(response === "accept"
        ? "You accepted the new time. Your appointment is confirmed."
        : "You declined the proposed time. Use the appointment change request above to suggest another date.");
      notify({ variant: "success", title: response === "accept" ? "New appointment time accepted" : "Proposed time declined", message: response === "accept" ? "Your appointment now uses the confirmed time." : "Your original appointment remains unchanged." });
      router.refresh();
    } catch (cause) {
      const code = cause instanceof Error ? cause.message : "";
      setError(code === "APPOINTMENT_SCHEDULE_CONFLICT"
        ? "That time was just reserved by another booking. Refresh your appointments and choose another time."
        : code === "APPOINTMENT_STATE_CONFLICT"
        ? "This appointment changed while you were responding. Refresh your appointments and review the latest proposal."
        : code === "PATIENT_TIME_CONFLICT"
        ? "You already have another appointment at that time. Request a different date from your doctor."
        : code === "DOCTOR_TIME_CONFLICT"
          ? "That time has just been booked by another patient. Request a different date."
          : cause instanceof Error ? cause.message : "Your response could not be saved.");
      notify({ variant: "error", title: "Your response was not saved", message: cause instanceof Error ? cause.message : "Refresh your appointments and try again." });
    } finally { setBusy(false); }
  }

  if (rescheduleStatus === "patient_requested") {
    return <div className="mt-4 rounded-xl border border-amber-800/60 bg-amber-950/15 p-4">
      <p className="text-sm text-amber-200">Your alternative-time request is waiting for the doctor. Your existing appointment has not been changed.</p>
      {proposedSchedule && <p className="mt-1 text-xs text-dark-700">Requested: {formatInTimeZone(String(proposedSchedule), timezone)}</p>}
    </div>;
  }

  if (rescheduleStatus !== "doctor_proposed" || !proposedSchedule) return null;

  return (
    <div className="mt-4 space-y-3 rounded-xl border border-amber-800/60 bg-amber-950/15 p-4">
      <div>
        <p className="text-sm font-semibold text-amber-200">Your doctor suggested a different time</p>
        <p className="mt-1 text-sm text-white">{formatInTimeZone(String(proposedSchedule), timezone)}</p>
        {rescheduleReason && <p className="mt-1 text-xs leading-5 text-dark-700">Reason: {rescheduleReason}</p>}
        <p className="mt-2 text-xs text-dark-700">Your original booking remains unchanged until you accept this proposal.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy} onClick={() => respond("accept")}
          className="rounded-lg bg-green-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">Accept new time</button>
        <button type="button" disabled={busy} onClick={() => respond("decline")}
          className="rounded-lg border border-amber-700 px-4 py-2 text-sm font-semibold text-amber-200 disabled:opacity-50">Decline</button>
      </div>
      {editable && <p className="text-xs text-dark-600">If you decline, use the appointment change request above to suggest another date.</p>}
      {error && <p role="alert" className="text-xs text-red-300">{error}</p>}
      {message && <p role="status" className="text-xs text-green-300">{message}</p>}
    </div>
  );
}
