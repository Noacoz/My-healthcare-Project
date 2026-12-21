"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { useActionFeedback } from "@/components/feedback/DashboardFeedbackProvider";

import { updateLabOrderProgress } from "@/lib/actions/clinical.actions";

type LabOrder = {
  $id: string;
  patientName: string;
  doctorName: string;
  appointmentId: string;
  testName: string;
  testCode: string;
  priority: string;
  status: string;
  clinicalQuestion: string;
  instructions: string;
  orderedAt: string;
  resultSummary: string;
  resultUrgency: string;
  cancellationReason: string;
};

type Draft = {
  resultSummary: string;
  resultDetails: string;
  resultUrgency: "routine" | "urgent";
  cancellationReason: string;
};

const emptyDraft: Draft = {
  resultSummary: "",
  resultDetails: "",
  resultUrgency: "routine",
  cancellationReason: "",
};

function dateLabel(value: string) {
  const date = new Date(value);
  return Number.isFinite(date.getTime())
    ? date.toLocaleString()
    : "Date unavailable";
}

export function AdminLabOrderManager({
  ready,
  orders,
  reason,
  total,
  truncated,
}: {
  ready: boolean;
  orders: LabOrder[];
  total: number;
  truncated: boolean;
  reason?: string;
}) {
  const router = useRouter();
  const { notify } = useActionFeedback();
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [pendingId, setPendingId] = useState("");
  const [feedback, setFeedback] = useState<Record<string, { message: string; error: boolean }>>({});

  const draftFor = (id: string) => drafts[id] || emptyDraft;
  const patchDraft = (id: string, patch: Partial<Draft>) => {
    setDrafts((current) => ({
      ...current,
      [id]: { ...emptyDraft, ...current[id], ...patch },
    }));
  };

  const updateOrder = async (
    order: LabOrder,
    status: "collected" | "processing" | "result_ready" | "cancelled",
  ) => {
    const draft = draftFor(order.$id);

    if (status === "cancelled" && draft.cancellationReason.trim().length < 3) {
      setFeedback((current) => ({
        ...current,
        [order.$id]: {
          message: "Enter a cancellation reason of at least three characters.",
          error: true,
        },
      }));
      return;
    }

    if (
      status === "result_ready" &&
      (draft.resultSummary.trim().length < 3 || draft.resultDetails.trim().length < 3)
    ) {
      setFeedback((current) => ({
        ...current,
        [order.$id]: {
          message: "Enter both a result summary and the verified report details.",
          error: true,
        },
      }));
      return;
    }

    setPendingId(order.$id);
    setFeedback((current) => ({ ...current, [order.$id]: { message: "", error: false } }));

    try {
      const result = await updateLabOrderProgress({
        labOrderId: order.$id,
        status,
        ...(status === "cancelled"
          ? { cancellationReason: draft.cancellationReason }
          : {}),
        ...(status === "result_ready"
          ? {
              resultSummary: draft.resultSummary,
              resultDetails: draft.resultDetails,
              resultUrgency: draft.resultUrgency,
            }
          : {}),
      });

      if (!result.success) {
        setFeedback((current) => ({
          ...current,
          [order.$id]: { message: result.error, error: true },
        }));
        notify({ variant: "error", title: "Laboratory order not updated", message: result.error });
        return;
      }

      const confirmationTitle = status === "collected" ? "Sample marked collected" : status === "processing" ? "Sample processing started" : status === "result_ready" ? "Lab result submitted for review" : "Lab order cancelled";
      notify({ variant: result.warning ? "warning" : "success", title: confirmationTitle, message: result.warning || result.message });
      setFeedback((current) => ({
        ...current,
        [order.$id]: {
          message: result.warning || result.message,
          error: Boolean(result.warning),
        },
      }));
      router.refresh();
    } catch {
      setFeedback((current) => ({
        ...current,
        [order.$id]: {
          message: "The laboratory order could not be updated. Refresh the queue and try again.",
          error: true,
        },
      }));
      notify({ variant: "error", title: "Laboratory order not updated", message: "Refresh the queue and try again." });
    } finally {
      setPendingId("");
    }
  };

  if (!ready) {
    return (
      <section className="rounded-2xl border border-amber-900/70 bg-amber-950/20 p-5">
        <h2 className="font-semibold text-amber-100">Laboratory workflow unavailable</h2>
        <p role="status" className="mt-2 text-sm leading-6 text-amber-100/80">
          {reason || "The laboratory workflow is not configured yet."}
        </p>
      </section>
    );
  }

  return (
    <section className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold">Laboratory work queue</h2>
          <p className="mt-1 text-sm leading-6 text-dark-700">
            Record sample collection and processing, then enter the verified report. Only the ordering doctor can review and release results to the patient.
          </p>
        </div>
        <span className="rounded-full border border-dark-500 px-3 py-1 text-xs text-dark-600">
          Showing {orders.length} of {total} active orders
        </span>
      </header>

      {truncated && (
        <p role="status" className="rounded-lg border border-amber-900/70 bg-amber-950/20 p-3 text-sm text-amber-100/80">
          This queue view is showing the oldest 100 active orders. Additional orders exist; process the oldest entries or use the Appwrite administration view to inspect the remaining queue.
        </p>
      )}

      {orders.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-dark-500 p-8 text-center text-sm text-dark-700">
          No laboratory orders are currently awaiting clinic processing.
        </p>
      ) : (
        <div className="space-y-4">
          {orders.map((order) => {
            const draft = draftFor(order.$id);
            const pending = pendingId === order.$id;
            const statusLabel = order.status.replaceAll("_", " ");

            return (
              <article key={order.$id} className="rounded-2xl border border-dark-400 bg-dark-200 p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="text-lg font-semibold">{order.testName}</h3>
                    {order.testCode && <p className="mt-1 text-xs text-dark-600">Code: {order.testCode}</p>}
                    <p className="mt-2 text-sm text-dark-700">
                      Patient: {order.patientName} · Ordering doctor: {order.doctorName}
                    </p>
                    <p className="mt-1 text-xs text-dark-600">
                      Ordered {dateLabel(order.orderedAt)} · Appointment reference {order.appointmentId}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full border border-dark-500 px-3 py-1 text-xs capitalize text-dark-600">
                      {statusLabel}
                    </span>
                    <span className={
                      "rounded-full border px-3 py-1 text-xs capitalize " +
                      (order.priority === "urgent"
                        ? "border-amber-700 bg-amber-950/20 text-amber-200"
                        : "border-dark-500 text-dark-600")
                    }>
                      {order.priority} priority
                    </span>
                  </div>
                </div>

                {order.clinicalQuestion && (
                  <p className="mt-3 text-sm leading-5 text-dark-700">
                    Clinical question: {order.clinicalQuestion}
                  </p>
                )}
                {order.instructions && (
                  <p className="mt-2 text-sm leading-5 text-dark-700">
                    Collection/preparation instructions: {order.instructions}
                  </p>
                )}

                {order.status === "requested" && (
                  <div className="mt-4 flex flex-wrap items-end gap-3 border-t border-dark-400 pt-4">
                    <button
                      type="button"
                      onClick={() => updateOrder(order, "collected")}
                      disabled={pending}
                      className="rounded-lg bg-green-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                    >
                      {pending ? "Updating..." : "Mark sample collected"}
                    </button>
                    <label className="min-w-[240px] flex-1 space-y-1 text-xs text-dark-600">
                      <span>Cancellation reason</span>
                      <input
                        value={draft.cancellationReason}
                        onChange={(event) => patchDraft(order.$id, { cancellationReason: event.target.value })}
                        maxLength={500}
                        className="shad-input w-full rounded-lg border p-2"
                        placeholder="Reason required before cancellation"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => updateOrder(order, "cancelled")}
                      disabled={pending || draft.cancellationReason.trim().length < 3}
                      className="rounded-lg border border-red-800 px-4 py-2 text-sm font-semibold text-red-200 disabled:opacity-50"
                    >
                      Cancel order
                    </button>
                  </div>
                )}

                {order.status === "collected" && (
                  <div className="mt-4 flex flex-wrap items-end gap-3 border-t border-dark-400 pt-4">
                    <button
                      type="button"
                      onClick={() => updateOrder(order, "processing")}
                      disabled={pending}
                      className="rounded-lg bg-green-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                    >
                      {pending ? "Updating..." : "Start processing"}
                    </button>
                    <label className="min-w-[240px] flex-1 space-y-1 text-xs text-dark-600">
                      <span>Cancellation reason (only before processing starts)</span>
                      <input
                        value={draft.cancellationReason}
                        onChange={(event) => patchDraft(order.$id, { cancellationReason: event.target.value })}
                        maxLength={500}
                        className="shad-input w-full rounded-lg border p-2"
                        placeholder="Reason required before cancellation"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => updateOrder(order, "cancelled")}
                      disabled={pending || draft.cancellationReason.trim().length < 3}
                      className="rounded-lg border border-red-800 px-4 py-2 text-sm font-semibold text-red-200 disabled:opacity-50"
                    >
                      Cancel order
                    </button>
                  </div>
                )}

                {order.status === "processing" && (
                  <div className="mt-4 space-y-3 border-t border-dark-400 pt-4">
                    <p className="text-sm font-semibold">Enter laboratory report</p>
                    <label className="block space-y-1 text-xs text-dark-600">
                      <span>Result summary</span>
                      <input
                        value={draft.resultSummary}
                        onChange={(event) => patchDraft(order.$id, { resultSummary: event.target.value })}
                        maxLength={1000}
                        className="shad-input w-full rounded-lg border p-3"
                        placeholder="Concise factual summary"
                      />
                    </label>
                    <label className="block space-y-1 text-xs text-dark-600">
                      <span>Result details, units and reference information where provided by the laboratory</span>
                      <textarea
                        value={draft.resultDetails}
                        onChange={(event) => patchDraft(order.$id, { resultDetails: event.target.value })}
                        maxLength={10000}
                        rows={5}
                        className="shad-textArea w-full rounded-lg border p-3"
                        placeholder="Enter the verified laboratory report. Do not add an interpretation or diagnosis unless it is part of the verified report."
                      />
                    </label>
                    <label className="block max-w-xs space-y-1 text-xs text-dark-600">
                      <span>Laboratory urgency flag</span>
                      <select
                        value={draft.resultUrgency}
                        onChange={(event) => patchDraft(order.$id, { resultUrgency: event.target.value as Draft["resultUrgency"] })}
                        className="shad-input w-full rounded-lg border p-3"
                      >
                        <option value="routine">Routine</option>
                        <option value="urgent">Urgent — requires prompt clinician review</option>
                      </select>
                    </label>
                    <p className="rounded-lg border border-amber-900/70 bg-amber-950/20 p-3 text-xs leading-5 text-amber-100/80">
                      Saving this report sends it to the ordering doctor for review. It remains hidden from the patient until that doctor records a review.
                    </p>
                    <button
                      type="button"
                      onClick={() => updateOrder(order, "result_ready")}
                      disabled={pending || draft.resultSummary.trim().length < 3 || draft.resultDetails.trim().length < 3}
                      className="rounded-lg bg-green-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                    >
                      {pending ? "Saving report..." : "Save report for doctor review"}
                    </button>
                  </div>
                )}

                {order.status === "result_ready" && (
                  <div className="mt-4 rounded-lg border border-amber-900/70 bg-amber-950/20 p-3 text-sm text-amber-100/80">
                    Report entered {order.resultSummary ? "— " + order.resultSummary : ""}. It is awaiting review by {order.doctorName}; the patient cannot see it yet.
                  </div>
                )}

                {feedback[order.$id]?.message && (
                  <p
                    role={feedback[order.$id].error ? "alert" : "status"}
                    className={"mt-3 text-sm " + (feedback[order.$id].error ? "text-red-400" : "text-green-400")}
                  >
                    {feedback[order.$id].message}
                  </p>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
