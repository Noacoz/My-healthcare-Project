"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import {
  acceptDoctorAppointment,
  declineDoctorAppointment,
  declinePatientTimeRequest,
  proposeDoctorAppointmentTime,
} from "@/lib/actions/doctor-appointment.actions";
import { getTimeZoneDisplayLabel, parseDateTimeLocalInTimeZone } from "@/lib/timezone";

function explainActionError(error: unknown) {
  const code = error instanceof Error ? error.message : "";
  const messages: Record<string, string> = {
    DOCTOR_AVAILABILITY_NOT_CONFIGURED: "The doctor availability calendar is not provisioned yet. Ask the administrator to complete the operations schema setup.",
    DOCTOR_PROFILE_INACTIVE: "Your doctor profile is inactive. Ask an administrator to verify your profile before changing appointments.",
    DOCTOR_PROFILE_NOT_FOUND: "Your verified doctor profile could not be found. Ask an administrator to review the doctor registry.",
    DOCTOR_NOT_AVAILABLE: "That time is outside your published availability. Choose a time inside an available window.",
    DOCTOR_TIME_CONFLICT: "That time overlaps another active appointment. Choose a different time.",
    APPOINTMENT_SCHEDULE_CONFLICT: "That time was just reserved by another booking. Refresh availability and choose a different time.",
    APPOINTMENT_STATE_CONFLICT: "Someone changed this appointment while you were viewing it. Refresh the page and review the latest status.",
    PATIENT_TIME_CONFLICT: "The patient already has another appointment during that time. Choose a different time.",
    CLINIC_MINIMUM_NOTICE: "That time is too soon under the clinic booking notice policy.",
    CLINIC_MAX_ADVANCE: "That date is outside the clinic booking window.",
    CLINIC_SLOT_INTERVAL: "Choose a start time that matches the clinic's booking interval.",
    CLINIC_DAILY_LIMIT: "The clinic's daily appointment capacity has been reached for that date.",
  };
  return messages[code] || (error instanceof Error ? error.message : "The appointment action could not be completed.");
}

export function DoctorAppointmentControls({
  appointmentId,
  status,
  rescheduleStatus,
  timezone,
}: {
  appointmentId: string;
  status: string;
  rescheduleStatus?: string | null;
  timezone: string;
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
      setError(explainActionError(cause));
    } finally { setBusy(false); }
  }

  async function declineRequest() {
    if (!window.confirm("Decline the patient's requested time? The original appointment will remain unchanged.")) return;
    setBusy(true); setError(""); setMessage("");
    try {
      const result = await declinePatientTimeRequest(appointmentId);
      if (!result.success) { setError(result.error); return; }
      setMessage("The requested time was declined. The original appointment remains unchanged.");
      router.refresh();
    } catch (cause) {
      setError(explainActionError(cause));
    } finally { setBusy(false); }
  }

  async function declineBooking() {
    if (!window.confirm("Decline this appointment request and release its time?")) return;
    setBusy(true); setError(""); setMessage("");
    try {
      const result = await declineDoctorAppointment(appointmentId);
      if (!result.success) { setError(result.error); return; }
      setMessage("The booking was declined and the patient was notified.");
      router.refresh();
    } catch (cause) {
      setError(explainActionError(cause));
    } finally { setBusy(false); }
  }

  async function propose(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setError(""); setMessage("");
    try {
      const proposedSchedule = parseDateTimeLocalInTimeZone(dateTime, timezone);
      if (!proposedSchedule) { setError("Enter a valid time in the clinic timezone."); return; }
      const result = await proposeDoctorAppointmentTime({ appointmentId, proposedSchedule, reason });
      if (!result.success) { setError(result.error); return; }
      setDateTime(""); setReason("");
      setMessage("Alternative time sent to the patient. The original booking remains unchanged until the patient responds.");
      router.refresh();
    } catch (cause) {
      setError(explainActionError(cause));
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
      {rescheduleStatus === "patient_requested" && <button type="button" onClick={declineRequest} disabled={busy} className="ml-2 rounded-lg border border-amber-800 px-3 py-2 text-sm text-amber-200 disabled:opacity-50">Decline requested time</button>}
      {status === "pending" && !rescheduleStatus && <button type="button" onClick={declineBooking} disabled={busy} className="ml-2 rounded-lg border border-red-800 px-3 py-2 text-sm text-red-300 disabled:opacity-50">Decline booking</button>}
      <details className="rounded-lg border border-dark-500 p-3">
        <summary className="cursor-pointer text-sm font-semibold text-amber-200">
          {status === "pending" ? "Propose another time" : "Reschedule appointment"}
        </summary>
        <form onSubmit={propose} className="mt-3 grid gap-3">
          <label className="grid gap-1 text-xs text-dark-700">
            Alternative date and time ({timezone})
            <input required type="datetime-local" value={dateTime} onChange={event => setDateTime(event.target.value)}
              className="shad-input rounded-lg border p-3 text-sm" />
            <span className="text-[11px] text-dark-600">
              {dateTime && parseDateTimeLocalInTimeZone(dateTime, timezone)
                ? "Selected time zone: " + getTimeZoneDisplayLabel(parseDateTimeLocalInTimeZone(dateTime, timezone)!, timezone)
                : "Enter a time in the clinic's configured time zone."}
            </span>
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
