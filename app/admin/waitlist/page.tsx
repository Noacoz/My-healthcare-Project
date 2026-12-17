import { WaitlistOperationsTable } from "@/components/appointments/WaitlistOperationsTable";
import { PasskeyModal } from "@/components/PasskeyModal";
import { getAdminAppointmentWaitlist } from "@/lib/actions/waitlist.actions";
import { requireAdminPermission } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function AdminWaitlistPage() {
  try { await requireAdminPermission("appointments:manage"); } catch { return <PasskeyModal />; }
  const result = await getAdminAppointmentWaitlist();
  return <main className="mx-auto w-full max-w-7xl space-y-6 px-5 py-8 md:p-10">
    <header><p className="text-sm uppercase tracking-[0.18em] text-green-400">Administration</p><h1 className="mt-2 text-3xl font-bold">Cancellation waitlist</h1><p className="mt-2 text-sm text-dark-700">Clinic-wide view of active and completed waitlist requests. Patients must explicitly accept an offer before a new booking is created.</p></header>
    <WaitlistOperationsTable entries={result.entries as never[]} ready={result.ready} />
  </main>;
}
