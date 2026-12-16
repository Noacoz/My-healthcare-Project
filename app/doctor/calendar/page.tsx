import { redirect } from "next/navigation";

import { DashboardShell } from "@/components/dashboard/DashboardShell";
import { DoctorCalendar } from "@/components/doctor/DoctorCalendar";
import { getDoctorPortalData } from "@/lib/actions/portal.actions";
import { getClinicSchedulingRules } from "@/lib/clinic-scheduling-rules";
import { requireDoctor, isCrossRoleAccount } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function DoctorCalendarPage() {
  const account = await requireDoctor().catch(() => redirect("/doctor/login"));
  const [data, rules] = await Promise.all([getDoctorPortalData(), getClinicSchedulingRules()]);
  return (
    <DashboardShell role="doctor" crossRoleAccess={isCrossRoleAccount(account)} patientUserId={account.$id}>
      <main className="mx-auto w-full max-w-7xl space-y-6 p-5 md:p-10">
        <header>
          <p className="text-sm uppercase tracking-[0.18em] text-green-400">Clinical workspace</p>
          <h1 className="mt-2 text-3xl font-bold">Calendar</h1>
          <p className="mt-2 text-sm text-dark-700">A weekly view of appointments assigned to your verified doctor profile.</p>
        </header>
        {!data.ready ? (
          <p role="status" className="rounded-xl border border-amber-900 bg-amber-950/30 p-4 text-sm text-amber-100">{data.reason}</p>
        ) : (
          <DoctorCalendar key={rules.timezone} timeZone={rules.timezone} appointments={data.calendarAppointments as unknown as Array<{
            $id: string; schedule: string | Date; status: string; reason?: string;
            durationMinutes?: number; patient?: { name?: string } | string | null;
            rescheduleStatus?: string | null; proposedSchedule?: string | Date | null;
          }>} />
        )}
      </main>
    </DashboardShell>
  );
}
