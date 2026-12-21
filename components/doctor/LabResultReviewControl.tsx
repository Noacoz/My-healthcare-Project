"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { useActionFeedback } from "@/components/feedback/DashboardFeedbackProvider";
import { reviewLabOrderResult } from "@/lib/actions/clinical.actions";

export function LabResultReviewControl({
  labOrderId,
}: {
  labOrderId: string;
}) {
  const router = useRouter();
  const { notify } = useActionFeedback();
  const [confirm, setConfirm] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const review = async () => {
    if (!confirm) {
      setConfirm(true);
      setError("");
      return;
    }

    setPending(true);
    setError("");
    setMessage("");

    try {
      const result = await reviewLabOrderResult(labOrderId);

      if (!result.success) {
        setError(result.error);
        notify({ variant: "error", title: "Laboratory result not released", message: result.error });
        return;
      }

      setMessage(result.message);
      if (result.warning) {
        setError(result.warning);
        notify({ variant: "warning", title: "Result released with a follow-up warning", message: result.warning });
      } else {
        notify({ variant: "success", title: "Laboratory result reviewed", message: result.message });
      }
      setConfirm(false);
      router.refresh();
    } catch {
      setError("The laboratory result could not be reviewed. Please try again.");
      notify({ variant: "error", title: "Laboratory review failed", message: "Refresh and try again." });
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="mt-3 space-y-2 border-t border-dark-500 pt-3">
      {confirm && (
        <p className="rounded-lg border border-amber-800 bg-amber-950/20 p-3 text-xs leading-5 text-amber-100/90">
          Confirm that you have reviewed the laboratory report and are ready to release it to the patient portal. The patient will be able to see the result details after this action.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={review}
          disabled={pending}
          className="rounded-lg bg-green-700 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"
        >
          {pending
            ? "Saving review..."
            : confirm
              ? "Confirm review and release"
              : "Review result"}
        </button>
        {confirm && (
          <button
            type="button"
            onClick={() => setConfirm(false)}
            disabled={pending}
            className="rounded-lg border border-dark-500 px-3 py-2 text-xs font-semibold text-dark-700 disabled:opacity-50"
          >
            Cancel
          </button>
        )}
      </div>
      {error && <p role="alert" className="text-xs text-red-400">{error}</p>}
      {message && <p role="status" className="text-xs text-green-400">{message}</p>}
    </div>
  );
}
