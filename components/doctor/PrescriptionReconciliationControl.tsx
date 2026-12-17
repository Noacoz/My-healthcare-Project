"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { updatePrescriptionStatus } from "@/lib/actions/clinical.actions";

type FinalStatus = "completed" | "discontinued";

export function PrescriptionReconciliationControl({
  prescriptionId,
  initialStatus,
  reconciliationReady,
}: {
  prescriptionId: string;
  initialStatus: string;
  reconciliationReady: boolean;
}) {
  const router = useRouter();
  const [status, setStatus] = useState(initialStatus);
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState<FinalStatus | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const reconcile = async (nextStatus: FinalStatus) => {
    if (reason.trim().length < 3) {
      setError("Enter a short reason before changing the prescription status.");
      return;
    }

    setPending(nextStatus);
    setError("");
    setMessage("");

    try {
      const result = await updatePrescriptionStatus({
        prescriptionId,
        status: nextStatus,
        reason: reason.trim(),
      });

      if (!result.success) {
        setError(result.error);
        return;
      }

      setStatus(result.status);
      setMessage(result.message);
      setReason("");
      if (result.warning) setError(result.warning);
      router.refresh();
    } catch {
      setError("The prescription status could not be updated. Please try again.");
    } finally {
      setPending(null);
    }
  };

  if (status !== "active") {
    return (
      <span className="inline-flex rounded-full border border-dark-500 px-2 py-1 text-xs capitalize text-dark-600">
        {status}
      </span>
    );
  }

  if (!reconciliationReady) {
    return (
      <p className="mt-3 text-xs leading-5 text-amber-200">
        Prescription reconciliation is not configured yet. The current medication status is unchanged.
      </p>
    );
  }

  return (
    <div className="mt-3 space-y-2 border-t border-dark-500 pt-3">
      <label className="block space-y-1 text-xs text-dark-600">
        <span>Reason for completing or discontinuing this prescription</span>
        <textarea
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          maxLength={500}
          rows={2}
          className="shad-textArea w-full rounded-lg border p-2 text-sm"
          placeholder="Record the reason discussed with the patient."
          disabled={pending !== null}
        />
      </label>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => reconcile("completed")}
          disabled={pending !== null || reason.trim().length < 3}
          className="rounded-lg border border-green-800 px-3 py-2 text-xs font-semibold text-green-300 disabled:opacity-50"
        >
          {pending === "completed" ? "Saving..." : "Mark completed"}
        </button>
        <button
          type="button"
          onClick={() => reconcile("discontinued")}
          disabled={pending !== null || reason.trim().length < 3}
          className="rounded-lg border border-red-800 px-3 py-2 text-xs font-semibold text-red-200 disabled:opacity-50"
        >
          {pending === "discontinued" ? "Saving..." : "Discontinue"}
        </button>
      </div>
      {error && <p role="alert" className="text-xs text-red-400">{error}</p>}
      {message && <p role="status" className="text-xs text-green-400">{message}</p>}
      <p className="text-xs leading-5 text-dark-600">
        Only the original prescribing doctor can make this final status change. It does not renew or alter the prescribed dose.
      </p>
    </div>
  );
}
