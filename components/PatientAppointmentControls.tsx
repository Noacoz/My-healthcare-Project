"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { useActionFeedback } from "@/components/feedback/DashboardFeedbackProvider";
import { updatePatientAppointment } from "@/lib/actions/patient-appointment.actions";
import { parseDateTimeLocalInTimeZone } from "@/lib/timezone";

type ActionMode = "closed" | "reschedule" | "cancel";

export function PatientAppointmentControls({
  appointmentId,
  timezone,
  approvalWorkflowEnabled = false,
}: {
  appointmentId: string;
  timezone: string;
  approvalWorkflowEnabled?: boolean;
}) {
  const router = useRouter();
  const { notify } = useActionFeedback();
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
        ...(approvalWorkflowEnabled ? { reason: rescheduleReason } : {}),
      });

      setMode("closed");
      setSchedule("");
      setRescheduleReason("");
      notify({
        variant: "success",
        title: approvalWorkflowEnabled ? "Time-change request submitted" : "Time change requested",
        message: approvalWorkflowEnabled
          ? "Your current appointment remains unchanged until an administrator reviews your request."
          : "Your current appointment stays in place until the doctor responds.",
      });
      router.refresh();
    } catch (submitError) {
      const message = submitError instanceof Error
        ? submitError.message
        : "The appointment could not be rescheduled.";
      setError(message);
      notify({ variant: "error", title: "Time change not requested", message });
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
      notify({
        variant: "success",
        title: approvalWorkflowEnabled ? "Cancellation request submitted" : "Appointment cancelled",
        message: approvalWorkflowEnabled
          ? "Your current appointment remains unchanged until an administrator reviews your request."
          : "Your cancellation has been recorded and the clinic has been notified.",
      });
      router.refresh();
    } catch (submitError) {
      const message = submitError instanceof Error
        ? submitError.message
        : "The appointment could not be cancelled.";
      setError(message);
      notify({ variant: "error", title: "Appointment not cancelled", message });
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
            Cancel
          </button>
        </div>
      )}

      {mode === "reschedule" && (
        <form onSubmit={submitReschedule} className="space-y-3 rounded-xl border border-dark-500 bg-dark-400 p-4">
          <p className="text-xs leading-5 text-dark-700">
            {approvalWorkflowEnabled
              ? "This sends a time-change request to the clinic. Your current appointment remains unchanged until an administrator approves it."
              : "This sends a change request to your doctor. Your current appointment remains unchanged until the doctor confirms the new time."}
          </p>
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
          {approvalWorkflowEnabled && (
            <label className="block space-y-2 text-sm text-dark-700">
              <span>Reason for requesting a different time</span>
              <textarea
                required
                minLength={2}
                maxLength={500}
                value={rescheduleReason}
                onChange={(event) => setRescheduleReason(event.target.value)}
                className="shad-textArea min-h-20 w-full rounded-md border p-3"
              />
            </label>
          )}
          {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={pending || (approvalWorkflowEnabled && rescheduleReason.trim().length < 2)}
              className="rounded-lg bg-green-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
            >
              {pending ? "Sending request..." : approvalWorkflowEnabled ? "Submit time-change request" : "Send time request"}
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
            <span>{approvalWorkflowEnabled ? "Reason for cancellation request" : "Reason for cancellation"}</span>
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
              {pending ? "Submitting..." : approvalWorkflowEnabled ? "Submit cancellation request" : "Confirm cancellation"}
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
