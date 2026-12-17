import { AdminLabOrderManager } from "@/components/admin/AdminLabOrderManager";
import { PasskeyModal } from "@/components/PasskeyModal";
import { getAdminLabOrderInbox } from "@/lib/actions/clinical.actions";
import { requireAdminPermission } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function AdminLaboratoryPage() {
  try {
    await requireAdminPermission("lab:manage");
  } catch {
    return <PasskeyModal />;
  }

  const inbox = await getAdminLabOrderInbox();

  return (
    <main className="mx-auto w-full max-w-7xl space-y-7 px-5 py-8 md:p-10">
      <header className="space-y-2">
        <p className="text-sm font-medium uppercase tracking-[0.18em] text-green-400">
          Clinic operations
        </p>
        <h1 className="text-3xl font-bold tracking-tight">Laboratory</h1>
        <p className="max-w-3xl text-sm leading-6 text-dark-700">
          Track requested tests, sample collection and processing, and enter verified reports for the ordering doctor. Patient result release remains under the ordering doctor&apos;s control.
        </p>
      </header>

      <section className="grid gap-3 rounded-2xl border border-dark-400 bg-dark-200 p-4 sm:grid-cols-3">
        <div>
          <p className="text-xs uppercase tracking-wide text-dark-600">Active queue</p>
          <p className="mt-2 text-2xl font-bold tabular-nums">
            {inbox.ready ? inbox.total : "—"}
          </p>
        </div>
        <div className="sm:col-span-2">
          <p className="text-xs font-semibold text-dark-600">Result release policy</p>
          <p className="mt-2 text-sm leading-5 text-dark-700">
            Reports entered by clinic staff are not visible to patients until the original ordering doctor records a review.
          </p>
        </div>
      </section>

      <AdminLabOrderManager
        ready={inbox.ready}
        orders={inbox.orders}
        total={inbox.ready ? inbox.total : 0}
        truncated={inbox.ready ? inbox.truncated : false}
        reason={inbox.reason}
      />
    </main>
  );
}
