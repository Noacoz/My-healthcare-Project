import { SchedulingRulesForm } from "@/components/admin/SchedulingRulesForm";
import { PasskeyModal } from "@/components/PasskeyModal";
import { getClinicSchedulingRulesForAdmin } from "@/lib/actions/scheduling-rules.actions";
import { requireAdminPermission } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function AdminSchedulingPage() {
  try {
    await requireAdminPermission("scheduling:manage");
  } catch {
    return <PasskeyModal />;
  }
  const result = await getClinicSchedulingRulesForAdmin();
  return (
    <main className="mx-auto w-full max-w-5xl space-y-7 px-5 py-8 md:p-10">
      <header className="space-y-2">
        <p className="text-sm font-medium uppercase tracking-[0.18em] text-green-400">Administration</p>
        <h1 className="text-3xl font-bold tracking-tight">Clinic scheduling rules</h1>
        <p className="max-w-3xl text-sm leading-6 text-dark-700">Configure booking notice, appointment spacing, daily capacity, cancellation expectations, reminders and cancellation waitlist behaviour. Existing bookings are never changed automatically.</p>
      </header>
      <SchedulingRulesForm initialRules={result.rules} ready={result.ready} reason={result.reason} />
    </main>
  );
}
