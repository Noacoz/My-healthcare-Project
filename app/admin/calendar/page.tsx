import { redirect } from "next/navigation";

import { DashboardShell } from "@/components/dashboard/DashboardShell";
import { DoctorCalendar } from "@/components/doctor/DoctorCalendar";
import { getClinicCalendarData } from "@/lib/actions/clinic-operations.actions";
import { requireAdmin } from "@/lib/auth";
import { getClinicSchedulingRules } from "@/lib/clinic-scheduling-rules";

export const dynamic = "force-dynamic";

export default async function AdminCalendarPage() {
  await requireAdmin().catch(() => redirect("/"));
  const [data, rules] = await Promise.all([getClinicCalendarData(), getClinicSchedulingRules()]);
  return <DashboardShell role="admin">
    <main className="mx-auto w-full max-w-7xl space-y-6 p-5 md:p-10">
      <header><p className="text-sm uppercase tracking-[0.18em] text-green-400">Administration</p><h1 className="mt-2 text-3xl font-bold">Clinic calendar</h1><p className="mt-2 text-sm text-dark-700">Clinic-wide view of active bookings. Access is restricted to administrators.</p></header>
      <DoctorCalendar key={rules.timezone} clinicWide timeZone={rules.timezone} appointments={data.appointments as unknown as Array<{
        $id: string; schedule: string | Date; status: string; reason?: string;
        durationMinutes?: number; primaryPhysician?: string;
        patient?: { name?: string } | string | null;
      }>} />
      <p className="text-xs text-dark-600">Showing {data.appointments.length} appointment records{data.truncated ? " (first 500; results are truncated)" : ""}. Cancelled and completed records are excluded from the calendar.</p>
    </main>
  </DashboardShell>;
}
