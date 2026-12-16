"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import {
  acceptDoctorAppointment,
  proposeDoctorAppointmentTime,
} from "@/lib/actions/doctor-appointment.actions";

export function DoctorAppointmentControls({
  appointmentId,
  status,
  rescheduleStatus,
}: {
  appointmentId: string;
  status: string;
  rescheduleStatus?: string | null;
}) {
  const router = useRouter();
  const [dateTime, setDateTime] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function accept() {
    setBusy(true); setError(""); setMessage("");
    try {
      const result = await acceptDoctorAppointment(appointmentId);
      if (!result.success) { setError(result.error); return; }
      setMessage("Appointment confirmed and patient notified.");
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The appointment could not be confirmed.");
    } finally { setBusy(false); }
  }

  async function propose(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setError(""); setMessage("");
    try {
      const result = await proposeDoctorAppointmentTime({
        appointmentId,
        proposedSchedule: new Date(dateTime),
        reason,
      });
      if (!result.success) { setError(result.error); return; }
      setDateTime(""); setReason("");
      setMessage("Alternative time sent to the patient. The original booking remains unchanged until the patient responds.");
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The alternative time could not be sent.");
    } finally { setBusy(false); }
  }

  if (rescheduleStatus === "doctor_proposed") {
    return <p className="text-xs text-amber-300">Waiting for the patient to respond to your proposed time.</p>;
  }

  return (
    <div className="w-full max-w-xl space-y-3">
      {(status === "pending" || rescheduleStatus === "patient_requested") && (
        <button type="button" onClick={accept} disabled={busy}
          className="rounded-lg bg-green-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
          {busy ? "Working…" : rescheduleStatus === "patient_requested" ? "Accept requested time" : "Accept appointment"}
        </button>
      )}
      <details className="rounded-lg border border-dark-500 p-3">
        <summary className="cursor-pointer text-sm font-semibold text-amber-200">
          {status === "pending" ? "Propose another time" : "Reschedule appointment"}
        </summary>
        <form onSubmit={propose} className="mt-3 grid gap-3">
          <label className="grid gap-1 text-xs text-dark-700">
            Alternative date and time
            <input required type="datetime-local" value={dateTime} onChange={event => setDateTime(event.target.value)}
              className="shad-input rounded-lg border p-3 text-sm" />
          </label>
          <label className="grid gap-1 text-xs text-dark-700">
            Reason for the change
            <textarea required minLength={2} maxLength={500} value={reason} onChange={event => setReason(event.target.value)}
              className="shad-input rounded-lg border p-3 text-sm" rows={2} />
          </label>
          <button disabled={busy} className="rounded-lg border border-amber-700 px-4 py-2 text-sm font-semibold text-amber-200 disabled:opacity-50">
            {busy ? "Sending…" : "Send proposed time"}
          </button>
        </form>
      </details>
      {error && <p role="alert" className="text-xs text-red-300">{error}</p>}
      {message && <p role="status" className="text-xs text-green-300">{message}</p>}
    </div>
  );
}
