"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { updatePatientAppointment } from "@/lib/actions/patient-appointment.actions";
import { parseDateTimeLocalInTimeZone } from "@/lib/timezone";

type ActionMode = "closed" | "reschedule" | "cancel";

export function PatientAppointmentControls({
  appointmentId,
  timezone,
}: {
  appointmentId: string;
  timezone: string;
}) {
  const router = useRouter();
  const [mode, setMode] = useState<ActionMode>("closed");
  const [schedule, setSchedule] = useState("");
  const [reason, setReason] = useState("");
  const [rescheduleReason, setRescheduleReason] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  const close = () => {
    setMode("closed");
    setError("");
  };

  const submitReschedule = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPending(true);
    setError("");

    try {
      const selectedDate = parseDateTimeLocalInTimeZone(schedule, timezone);

      if (!selectedDate || !Number.isFinite(selectedDate.getTime())) {
        throw new Error("Choose a valid date and time.");
      }

      await updatePatientAppointment({
        appointmentId,
        type: "reschedule",
        schedule: selectedDate,
        reason: rescheduleReason,
      });

      setMode("closed");
      setSchedule("");
      setRescheduleReason("");
      router.refresh();
    } catch (submitError) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : "The appointment could not be rescheduled."
      );
    } finally {
      setPending(false);
    }
  };

  const submitCancellation = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPending(true);
    setError("");

    try {
      await updatePatientAppointment({
        appointmentId,
        type: "cancel",
        cancellationReason: reason,
      });

      setMode("closed");
      setReason("");
      router.refresh();
    } catch (submitError) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : "The appointment could not be cancelled."
      );
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="mt-4 space-y-3">
      {mode === "closed" && (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setMode("reschedule")}
            className="rounded-lg border border-dark-500 px-3 py-2 text-sm font-medium text-dark-700 transition hover:border-green-500 hover:text-white"
          >
            Request a different time
          </button>
          <button
            type="button"
            onClick={() => setMode("cancel")}
            className="rounded-lg border border-red-900 px-3 py-2 text-sm font-medium text-red-300 transition hover:bg-red-950"
          >
            Request cancellation
          </button>
        </div>
      )}

      {mode === "reschedule" && (
        <form onSubmit={submitReschedule} className="space-y-3 rounded-xl border border-dark-500 bg-dark-400 p-4">
          <p className="text-xs leading-5 text-dark-700">This sends a change request to the clinic. Your current appointment remains unchanged until an administrator approves the new time.</p>
          <label className="block space-y-2 text-sm text-dark-700">
            <span>Preferred date and time ({timezone})</span>
            <input
              type="datetime-local"
              required
              value={schedule}
              onChange={(event) => setSchedule(event.target.value)}
              className="shad-input w-full rounded-md border p-3"
            />
          </label>
          <label className="block space-y-2 text-sm text-dark-700">
            <span>Reason for requesting a new time</span>
            <textarea required minLength={2} maxLength={500} value={rescheduleReason}
              onChange={(event) => setRescheduleReason(event.target.value)}
              className="shad-textArea min-h-20 w-full rounded-md border p-3" />
          </label>
          {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={pending || rescheduleReason.trim().length < 2}
              className="rounded-lg bg-green-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
            >
              {pending ? "Submitting request..." : "Submit time-change request"}
            </button>
            <button
              type="button"
              onClick={close}
              disabled={pending}
              className="rounded-lg border border-dark-500 px-4 py-2 text-sm text-dark-700 disabled:opacity-50"
            >
              Keep current booking
            </button>
          </div>
        </form>
      )}

      {mode === "cancel" && (
        <form onSubmit={submitCancellation} className="space-y-3 rounded-xl border border-dark-500 bg-dark-400 p-4">
          <label className="block space-y-2 text-sm text-dark-700">
            <span>Reason for cancellation request</span>
            <textarea
              required
              minLength={2}
              maxLength={500}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              className="shad-textArea min-h-24 w-full rounded-md border p-3"
              placeholder="Tell us why you need to cancel."
            />
          </label>
          {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={pending}
              className="rounded-lg bg-red-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
            >
              {pending ? "Submitting request..." : "Submit cancellation request"}
            </button>
            <button
              type="button"
              onClick={close}
              disabled={pending}
              className="rounded-lg border border-dark-500 px-4 py-2 text-sm text-dark-700 disabled:opacity-50"
            >
              Keep appointment
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
