"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { reviewLabOrderResult } from "@/lib/actions/clinical.actions";

export function ReviewLabResultButton({ labOrderId }: { labOrderId: string }) {
  const router = useRouter();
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
          return;
        }
        setMessage(result.message);
        router.refresh();
      }).catch(() => setError("The laboratory result could not be reviewed."));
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
