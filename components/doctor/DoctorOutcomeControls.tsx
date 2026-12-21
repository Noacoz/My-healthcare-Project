"use client";

import { useRouter } from "next/navigation";
import { useActionFeedback } from "@/components/feedback/DashboardFeedbackProvider";
import { useEffect, useState } from "react";

import { setDoctorAppointmentOutcome } from "@/lib/actions/clinical.actions";

export function DoctorOutcomeControls({
  appointmentId,
  schedule,
}: {
  appointmentId: string;
  schedule: Date | string;
}) {
  const router = useRouter();
  const { notify } = useActionFeedback();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [eligibleSchedule, setEligibleSchedule] = useState<string | null>(null);

  useEffect(() => {
    const scheduleKey = String(schedule);
    const scheduledAt = new Date(schedule).getTime();

    if (!Number.isFinite(scheduledAt)) {
      return;
    }

    let timeoutId: number | undefined;

    const updateAvailability = () => {
      const remaining = scheduledAt - Date.now();

      if (remaining <= 0) {
        setEligibleSchedule(scheduleKey);
        return;
      }

      timeoutId = window.setTimeout(
        updateAvailability,
        Math.min(remaining, 2_147_483_647)
      );
    };

    timeoutId = window.setTimeout(
      updateAvailability,
      Math.max(0, Math.min(scheduledAt - Date.now(), 2_147_483_647))
    );

    return () => {
      if (timeoutId !== undefined) {
        window.clearTimeout(timeoutId);
      }
    };
  }, [schedule]);

  if (eligibleSchedule !== String(schedule)) {
    return null;
  }

  const update = async (outcome: "completed" | "no_show") => {
    setPending(true);
    setError("");

    try {
      const result = await setDoctorAppointmentOutcome(appointmentId, outcome);

      if (!result.success) {
        setError(result.error);
        notify({ variant: "error", title: "Appointment outcome not saved", message: result.error });
        return;
      }

      notify({ variant: "success", title: outcome === "completed" ? "Visit completed" : "No-show recorded", message: "The appointment record has been updated and the patient has been notified." });
      router.refresh();
    } catch {
      setError("The appointment outcome could not be saved.");
      notify({ variant: "error", title: "Appointment outcome not saved", message: "Try again after refreshing the appointment." });
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={pending}
          onClick={() => update("completed")}
          className="rounded-lg border border-green-800 px-3 py-2 text-xs font-semibold text-green-300 hover:bg-green-950 disabled:opacity-50"
        >
          Complete visit
        </button>
        <button
          type="button"
          disabled={pending}
          onClick={() => update("no_show")}
          className="rounded-lg border border-orange-900 px-3 py-2 text-xs font-semibold text-orange-300 hover:bg-orange-950 disabled:opacity-50"
        >
          Mark no-show
        </button>
      </div>
      {error && <p role="alert" className="max-w-64 text-xs text-red-400">{error}</p>}
    </div>
  );
}
