"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import {
  requestAnotherAppointmentTime,
  respondToDoctorAppointmentProposal,
} from "@/lib/actions/doctor-appointment.actions";

export function PatientAppointmentNegotiation({
  appointmentId,
  proposedSchedule,
  rescheduleStatus,
  rescheduleReason,
  editable,
}: {
  appointmentId: string;
  proposedSchedule?: string | Date | null;
  rescheduleStatus?: string | null;
  rescheduleReason?: string | null;
  editable: boolean;
}) {
  const router = useRouter();
  const [dateTime, setDateTime] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function respond(response: "accept" | "decline") {
    setBusy(true); setError(""); setMessage("");
    try {
      const result = await respondToDoctorAppointmentProposal(appointmentId, response);
      if (!result.success) { setError(result.error); return; }
      setMessage(response === "accept" ? "You accepted the new time. Your appointment is confirmed." : "You declined the proposed time. You can request another date below.");
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Your response could not be saved.");
    } finally { setBusy(false); }
  }

  async function request(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setError(""); setMessage("");
    try {
      const result = await requestAnotherAppointmentTime({
        appointmentId,
        proposedSchedule: new Date(dateTime),
        reason,
      });
      if (!result.success) { setError(result.error); return; }
      setDateTime(""); setReason("");
      setMessage("Your requested time has been sent to the doctor. It is not confirmed yet.");
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Your requested time could not be sent.");
    } finally { setBusy(false); }
  }

  return (
    <div className="mt-4 space-y-3 rounded-xl border border-amber-800/60 bg-amber-950/15 p-4">
      {rescheduleStatus === "doctor_proposed" && proposedSchedule && (
        <div>
          <p className="text-sm font-semibold text-amber-200">Your doctor suggested a different time</p>
          <p className="mt-1 text-sm text-white">{new Date(String(proposedSchedule)).toLocaleString()}</p>
          {rescheduleReason && <p className="mt-1 text-xs leading-5 text-dark-700">Reason: {rescheduleReason}</p>}
          <p className="mt-2 text-xs text-dark-700">Your original booking remains unchanged until you accept this proposal.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" disabled={busy} onClick={() => respond("accept")}
              className="rounded-lg bg-green-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">Accept new time</button>
            <button type="button" disabled={busy} onClick={() => respond("decline")}
              className="rounded-lg border border-amber-700 px-4 py-2 text-sm font-semibold text-amber-200 disabled:opacity-50">Decline</button>
          </div>
        </div>
      )}
      {rescheduleStatus === "patient_requested" && (
        <p className="text-sm text-amber-200">Your alternative-time request is waiting for the doctor.</p>
      )}
      {editable && rescheduleStatus !== "patient_requested" && (
        <details>
          <summary className="cursor-pointer text-sm font-semibold text-green-300">Request a different date or time</summary>
          <form onSubmit={request} className="mt-3 grid gap-3">
            <label className="grid gap-1 text-xs text-dark-700">
              Preferred date and time
              <input required type="datetime-local" value={dateTime} onChange={event => setDateTime(event.target.value)}
                className="shad-input rounded-lg border p-3 text-sm" />
            </label>
            <label className="grid gap-1 text-xs text-dark-700">
              Reason
              <textarea required minLength={2} maxLength={500} value={reason} onChange={event => setReason(event.target.value)}
                className="shad-input rounded-lg border p-3 text-sm" rows={2} />
            </label>
            <button disabled={busy} className="rounded-lg border border-green-700 px-4 py-2 text-sm font-semibold text-green-200 disabled:opacity-50">
              {busy ? "Sending…" : "Send request to doctor"}
            </button>
          </form>
        </details>
      )}
      {error && <p role="alert" className="text-xs text-red-300">{error}</p>}
      {message && <p role="status" className="text-xs text-green-300">{message}</p>}
    </div>
  );
}
