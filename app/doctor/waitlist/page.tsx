import { redirect } from "next/navigation";

import { WaitlistOperationsTable } from "@/components/appointments/WaitlistOperationsTable";
import { DashboardShell } from "@/components/dashboard/DashboardShell";
import { getDoctorAppointmentWaitlist } from "@/lib/actions/waitlist.actions";
import { isCrossRoleAccount, requireDoctor } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function DoctorWaitlistPage() {
  const account = await requireDoctor().catch(() => redirect("/doctor/login"));
  const result = await getDoctorAppointmentWaitlist();
  return <DashboardShell role="doctor" crossRoleAccess={isCrossRoleAccount(account)} patientUserId={account.$id}>
    <main className="mx-auto w-full max-w-7xl space-y-6 p-5 md:p-10">
      <header><p className="text-sm uppercase tracking-[0.18em] text-green-400">Clinical workspace</p><h1 className="mt-2 text-3xl font-bold">Cancellation waitlist</h1><p className="mt-2 text-sm text-dark-700">Review patients waiting for a released appointment slot. Offers are sent automatically when a matching cancellation is available.</p></header>
      <WaitlistOperationsTable entries={result.entries as never[]} ready={result.ready} />
    </main>
  </DashboardShell>;
}
