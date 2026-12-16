import { redirect } from "next/navigation";

import { ClinicSchedulingRulesForm } from "@/components/admin/ClinicSchedulingRulesForm";
import { DashboardShell } from "@/components/dashboard/DashboardShell";
import { getAdminClinicSchedulingRules } from "@/lib/actions/clinic-operations.actions";
import { requireAdmin } from "@/lib/auth";
import { DEFAULT_CLINIC_RULES } from "@/lib/clinic-scheduling-rules";

export const dynamic = "force-dynamic";

export default async function AdminSchedulingPage() {
  const account = await requireAdmin().catch(() => redirect("/"));
  const rules = await getAdminClinicSchedulingRules().catch(() => DEFAULT_CLINIC_RULES);
  return <DashboardShell role="admin">
    <main className="mx-auto w-full max-w-7xl space-y-6 p-5 md:p-10">
      <header><p className="text-sm uppercase tracking-[0.18em] text-green-400">Administration</p><h1 className="mt-2 text-3xl font-bold">Clinic scheduling rules</h1><p className="mt-2 max-w-3xl text-sm leading-6 text-dark-700">Configure booking lead time, cancellation cutoffs, slot spacing, doctor workload limits, waitlist and reminders.</p></header>
      <ClinicSchedulingRulesForm initial={rules as typeof DEFAULT_CLINIC_RULES} />
    </main>
  </DashboardShell>;
}
