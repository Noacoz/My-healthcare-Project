"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { setAdminAppointmentOutcome } from "@/lib/actions/appointment.actions";

export function AppointmentOutcomeControls({
  appointmentId,
  schedule,
}: {
  appointmentId: string;
  schedule: Date | string;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [canRecordOutcome, setCanRecordOutcome] = useState(false);

  useEffect(() => {
    const scheduledAt = new Date(schedule).getTime();

    if (!Number.isFinite(scheduledAt)) {
      setCanRecordOutcome(false);
      return;
    }

    let timeoutId: number | undefined;

    const updateAvailability = () => {
      const remaining = scheduledAt - Date.now();

      if (remaining <= 0) {
        setCanRecordOutcome(true);
        return;
      }

      timeoutId = window.setTimeout(
        updateAvailability,
        Math.min(remaining, 2_147_483_647)
      );
    };

    updateAvailability();

    return () => {
      if (timeoutId !== undefined) {
        window.clearTimeout(timeoutId);
      }
    };
  }, [schedule]);

  if (!canRecordOutcome) {
    return null;
  }

  const update = async (outcome: "completed" | "no_show") => {
    setPending(true);
    setError("");

    try {
      const result = await setAdminAppointmentOutcome(appointmentId, outcome);

      if (!result.success) {
        setError(result.error);
        return;
      }

      router.refresh();
    } catch {
      setError("The appointment outcome could not be saved.");
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="flex flex-col items-start gap-2">
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={pending}
          onClick={() => update("completed")}
          className="rounded-lg border border-green-800 px-3 py-2 text-xs font-semibold text-green-300 hover:bg-green-950 disabled:opacity-50"
        >
          Complete
        </button>
        <button
          type="button"
          disabled={pending}
          onClick={() => update("no_show")}
          className="rounded-lg border border-orange-900 px-3 py-2 text-xs font-semibold text-orange-300 hover:bg-orange-950 disabled:opacity-50"
        >
          No-show
        </button>
      </div>
      {error && <p role="alert" className="max-w-44 text-xs text-red-400">{error}</p>}
    </div>
  );
}
