"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { useActionFeedback } from "@/components/feedback/DashboardFeedbackProvider";
import { reviewAppointmentChangeRequest } from "@/lib/actions/appointment-request.actions";
import { formatInTimeZone } from "@/lib/timezone";

type RequestItem = {
  $id: string;
  appointmentId: string;
  requestType: "cancel" | "reschedule";
  currentSchedule: string;
  requestedSchedule?: string | null;
  currentAppointmentStatus: string;
  reason: string;
  $createdAt: string;
};

export function AdminAppointmentChangeRequests({
  requests,
  timezone,
  ready,
}: {
  requests: RequestItem[];
  timezone: string;
  ready: boolean;
}) {
  const router = useRouter();
  const { notify } = useActionFeedback();
  const [busyId, setBusyId] = useState("");
  const [error, setError] = useState("");
  const [reviewReasons, setReviewReasons] = useState<Record<string, string>>({});

  async function decide(requestId: string, decision: "approve" | "reject") {
    setBusyId(requestId);
    setError("");
    try {
      const result = await reviewAppointmentChangeRequest({
        requestId,
        decision,
        ...(decision === "reject" ? { reviewReason: reviewReasons[requestId] || "" } : {}),
      });
      if (!result.success) {
        setError(result.error);
        notify({ variant: "error", title: "Request not reviewed", message: result.error });
        return;
      }
      notify({
        variant: "success",
        title: decision === "approve" ? "Appointment request approved" : "Appointment request rejected",
        message: result.warning || result.message,
      });
      router.refresh();
    } catch {
      const message = "The request could not be reviewed. Refresh and try again.";
      setError(message);
      notify({ variant: "error", title: "Request not reviewed", message });
    } finally {
      setBusyId("");
    }
  }

  if (!ready) {
    return (
      <p role="status" className="rounded-xl border border-amber-900/70 bg-amber-950/20 p-4 text-sm text-amber-100">
        Administrator-approved appointment changes are enabled in this environment, but the private request table is not ready. No appointment has been changed.
      </p>
    );
  }

  return (
    <section className="rounded-2xl border border-dark-400 bg-dark-200 p-5 md:p-6">
      <div className="mb-4">
        <h2 className="text-xl font-semibold">Patient cancellation and reschedule requests</h2>
        <p className="mt-1 text-sm text-dark-700">
          Review each request. An approved reschedule is checked against the shared booking locks before the appointment is changed.
          Rejection leaves the current booking untouched.
        </p>
      </div>
      {error && <p role="alert" className="mb-3 text-sm text-red-300">{error}</p>}
      {requests.length === 0 ? (
        <p className="rounded-xl border border-dashed border-dark-500 p-5 text-sm text-dark-700">
          No patient change requests are awaiting review.
        </p>
      ) : (
        <div className="divide-y divide-dark-400">
          {requests.map((item) => (
            <article key={item.$id} className="space-y-3 py-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-semibold">{item.requestType === "cancel" ? "Cancellation request" : "Reschedule request"}</p>
                  <p className="text-xs text-dark-600">Submitted {formatInTimeZone(item.$createdAt, timezone)}</p>
                </div>
                <span className="rounded-full border border-amber-800 px-3 py-1 text-xs text-amber-200">Pending review</span>
              </div>
              <dl className="grid gap-2 text-sm sm:grid-cols-2">
                <div>
                  <dt className="text-xs text-dark-600">Current appointment</dt>
                  <dd>{formatInTimeZone(item.currentSchedule, timezone)} · {item.currentAppointmentStatus}</dd>
                </div>
                {item.requestedSchedule && (
                  <div>
                    <dt className="text-xs text-dark-600">Requested time</dt>
                    <dd>{formatInTimeZone(item.requestedSchedule, timezone)}</dd>
                  </div>
                )}
                <div>
                  <dt className="text-xs text-dark-600">Appointment reference</dt>
                  <dd className="font-mono text-xs">{item.appointmentId}</dd>
                </div>
              </dl>
              <p className="text-sm text-dark-700">Reason: {item.reason}</p>
              <label className="block space-y-1 text-xs text-dark-600">
                Review reason (required when rejecting)
                <textarea
                  value={reviewReasons[item.$id] || ""}
                  onChange={(event) => setReviewReasons(previous => ({ ...previous, [item.$id]: event.target.value }))}
                  maxLength={500}
                  className="shad-textArea min-h-16 w-full rounded-lg border p-3 text-sm"
                />
              </label>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busyId === item.$id}
                  onClick={() => decide(item.$id, "approve")}
                  className="rounded-lg bg-green-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                >
                  {busyId === item.$id ? "Saving..." : "Approve"}
                </button>
                <button
                  type="button"
                  disabled={busyId === item.$id || (reviewReasons[item.$id] || "").trim().length < 2}
                  onClick={() => decide(item.$id, "reject")}
                  className="rounded-lg border border-red-900 px-4 py-2 text-sm font-semibold text-red-300 disabled:opacity-50"
                >
                  Reject
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
