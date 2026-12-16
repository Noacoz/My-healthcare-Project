import { redirect } from "next/navigation";

import { DashboardShell } from "@/components/dashboard/DashboardShell";
import { DoctorAvailabilityManager } from "@/components/doctor/DoctorAvailabilityManager";
import { getDoctorAvailability } from "@/lib/actions/availability.actions";
import { requireDoctor, isCrossRoleAccount } from "@/lib/auth";
import { getClinicSchedulingRules } from "@/lib/clinic-scheduling-rules";

export const dynamic = "force-dynamic";

export default async function DoctorAvailabilityPage() {
  const account = await requireDoctor().catch(() => redirect("/doctor/login"));
  const [availability, rules] = await Promise.all([getDoctorAvailability(), getClinicSchedulingRules()]);
  return <DashboardShell role="doctor" crossRoleAccess={isCrossRoleAccount(account)} patientUserId={account.$id}>
    <main className="mx-auto w-full max-w-6xl space-y-6 p-5 md:p-10">
      <header><p className="text-sm uppercase tracking-[0.18em] text-green-400">Clinical workspace</p><h1 className="mt-2 text-3xl font-bold">Availability & time off</h1><p className="mt-2 text-sm text-dark-700">Publish appointment windows, block leave and review existing availability without leaving this page.</p></header>
      <DoctorAvailabilityManager ready={availability.ready} windows={availability.windows as Array<{ $id: string; startAt: string | Date; endAt: string | Date; status: "available" | "unavailable" | "cancelled"; note?: string }>} reason={availability.reason} timezone={rules.timezone} />
    </main>
  </DashboardShell>;
}
