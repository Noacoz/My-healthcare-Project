"use client";

import { useRouter } from "next/navigation";
import { useActionFeedback } from "@/components/feedback/DashboardFeedbackProvider";
import { useState, useTransition } from "react";

import { reviewLabOrderResult } from "@/lib/actions/clinical.actions";

export function ReviewLabResultButton({ labOrderId }: { labOrderId: string }) {
  const router = useRouter();
  const { notify } = useActionFeedback();
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  function review() {
    setMessage("");
    setError("");
    startTransition(() => {
      void reviewLabOrderResult(labOrderId).then((result) => {
        if (!result.success) {
          setError(result.error);
          notify({ variant: "error", title: "Laboratory result not released", message: result.error });
          return;
        }
        setMessage(result.message);
        notify({ variant: "success", title: "Laboratory result reviewed", message: "The result is now released according to the clinic workflow." });
        router.refresh();
      }).catch(() => {
        setError("The laboratory result could not be reviewed.");
        notify({ variant: "error", title: "Laboratory result not reviewed", message: "Refresh the queue and try again." });
      });
    });
  }

  return (
    <div className="flex flex-col items-start gap-2">
      <button type="button" onClick={review} disabled={pending} className="rounded-lg bg-green-600 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">
        {pending ? "Reviewing…" : "Review and release"}
      </button>
      {message && <p role="status" className="max-w-xs text-xs text-green-300">{message}</p>}
      {error && <p role="alert" className="max-w-xs text-xs text-red-300">{error}</p>}
    </div>
  );
}
