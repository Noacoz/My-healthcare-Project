import { ReviewLabResultButton } from "@/components/doctor/ReviewLabResultButton";

type DoctorLabOrder = {
  $id: string;
  patientId?: string;
  appointmentId?: string;
  testName?: string;
  priority?: string;
  status?: string;
  resultSummary?: string;
  resultDetails?: string;
  resultEnteredAt?: string;
};

export function DoctorLabReviewPanel({
  orders,
  ready,
  reason,
}: {
  orders: DoctorLabOrder[];
  ready: boolean;
  reason?: string;
}) {
  const reviewQueue = orders.filter((order) => order.status === "result_ready");

  return (
    <section className="space-y-4 rounded-2xl border border-dark-400 bg-dark-200 p-5 md:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-green-400">Clinical workflow</p>
          <h2 className="mt-1 text-lg font-semibold">Laboratory results awaiting your review</h2>
          <p className="mt-1 text-sm leading-6 text-dark-700">Only results from your own orders are shown. Review is required before the patient can access a result.</p>
        </div>
        {ready && <span className="rounded-full border border-dark-500 px-3 py-1 text-xs text-dark-600">{reviewQueue.length} awaiting review</span>}
      </div>

      {!ready ? (
        <p role="status" className="rounded-xl border border-amber-900/70 bg-amber-950/20 p-4 text-sm leading-6 text-amber-100/80">{reason || "Laboratory review is not configured yet."}</p>
      ) : reviewQueue.length === 0 ? (
        <p className="rounded-xl border border-dashed border-dark-500 p-5 text-center text-sm text-dark-700">No laboratory results are waiting for your review.</p>
      ) : (
        <div className="grid gap-3 lg:grid-cols-2">
          {reviewQueue.map((order) => (
            <article key={order.$id} className="rounded-xl border border-dark-400 bg-dark-300 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-semibold">{order.testName || "Laboratory test"}</h3>
                <span className={order.priority === "urgent" ? "rounded-full bg-red-950 px-2.5 py-1 text-xs text-red-200" : "rounded-full bg-dark-400 px-2.5 py-1 text-xs text-dark-600"}>{order.priority === "urgent" ? "Urgent" : "Routine"}</span>
              </div>
              <p className="mt-2 text-xs text-dark-600">Patient ref: {String(order.patientId || "").slice(-8) || "Unavailable"} · Encounter ref: {String(order.appointmentId || "").slice(-8) || "Unavailable"}</p>
              {order.resultEnteredAt && <p className="mt-1 text-xs text-dark-600">Result entered {new Date(order.resultEnteredAt).toLocaleString()}</p>}
              {order.resultSummary && <p className="mt-3 text-sm leading-6 text-dark-700">{order.resultSummary}</p>}
              {order.resultDetails && <details className="mt-3"><summary className="cursor-pointer text-xs font-semibold text-green-300">View full result details</summary><p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-dark-700">{order.resultDetails}</p></details>}
              <div className="mt-4"><ReviewLabResultButton labOrderId={order.$id} /></div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
