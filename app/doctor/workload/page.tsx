import { redirect } from "next/navigation";

import { DashboardShell } from "@/components/dashboard/DashboardShell";
import { getDoctorPortalData } from "@/lib/actions/portal.actions";
import { getClinicSchedulingRules } from "@/lib/clinic-scheduling-rules";
import { requireDoctor, isCrossRoleAccount } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function DoctorWorkloadPage() {
  const account = await requireDoctor().catch(() => redirect("/doctor/login"));
  const [data, clinicRules] = await Promise.all([getDoctorPortalData(), getClinicSchedulingRules()]);
  if (!data.ready) {
    return <DashboardShell role="doctor" crossRoleAccess={isCrossRoleAccount(account)} patientUserId={account.$id}>
      <main className="mx-auto max-w-5xl p-8"><h1 className="text-3xl font-bold">Workload</h1><p role="status" className="mt-4 rounded-xl border border-amber-900 bg-amber-950/30 p-4 text-amber-100">{data.reason}</p></main>
    </DashboardShell>;
  }

  const appointments = data.calendarAppointments as unknown as Array<{
    $id: string; schedule: string | Date; status: string; durationMinutes?: number;
  }>;
  const now = new Date();
  const todayStart = new Date(now); todayStart.setHours(0, 0, 0, 0);
  const tomorrow = new Date(todayStart); tomorrow.setDate(tomorrow.getDate() + 1);
  const weekEnd = new Date(todayStart); weekEnd.setDate(weekEnd.getDate() + 7);
  const valid = appointments.map(row => ({ ...row, at: new Date(String(row.schedule)) }))
    .filter(row => Number.isFinite(row.at.getTime()));
  const dateKey = (date: Date) => date.toLocaleDateString("en-CA", { timeZone: clinicRules.timezone });
  const todayKey = dateKey(now);
  const weekEndKey = dateKey(weekEnd);
  const active = valid.filter(row => ["pending", "scheduled"].includes(row.status));
  const today = active.filter(row => dateKey(row.at) === todayKey);
  const nextWeek = active.filter(row => dateKey(row.at) > todayKey && dateKey(row.at) <= weekEndKey);
  const cancelled = (data.appointments as unknown as Array<{ status: string }>).filter(row => row.status === "cancelled").length;
  const duration = (row: typeof active[number]) => Number.isInteger(row.durationMinutes) && Number(row.durationMinutes) >= 5 && Number(row.durationMinutes) <= 480 ? Number(row.durationMinutes)  : clinicRules.defaultDurationMinutes;
  const bookedMinutes = today.reduce((sum, row) => sum + duration(row), 0);
  const weekdays = Array.from({ length: 7 }, (_, index) => {
    const day = new Date(todayStart); day.setDate(day.getDate() + index);
    return { day, count: active.filter(row => dateKey(row.at) === dateKey(day)).length };
  });

  return <DashboardShell role="doctor" crossRoleAccess={isCrossRoleAccount(account)} patientUserId={account.$id}>
    <main className="mx-auto w-full max-w-7xl space-y-7 p-5 md:p-10">
      <header><p className="text-sm uppercase tracking-[0.18em] text-green-400">Clinical workspace</p><h1 className="mt-2 text-3xl font-bold">Workload overview</h1><p className="mt-2 text-sm text-dark-700">A transparent view of your assigned appointments and near-term demand.</p></header>
      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <article className="rounded-2xl border border-dark-400 bg-dark-200 p-5"><p className="text-sm text-dark-700">Today</p><p className="mt-2 text-3xl font-bold">{today.length}</p><p className="mt-1 text-xs text-dark-600">{Math.floor(bookedMinutes / 60)}h {bookedMinutes % 60}m scheduled estimate</p></article>
        <article className="rounded-2xl border border-dark-400 bg-dark-200 p-5"><p className="text-sm text-dark-700">Next 7 days</p><p className="mt-2 text-3xl font-bold">{today.length + nextWeek.length}</p><p className="mt-1 text-xs text-dark-600">Pending and confirmed visits</p></article>
        <article className="rounded-2xl border border-dark-400 bg-dark-200 p-5"><p className="text-sm text-dark-700">Awaiting decision</p><p className="mt-2 text-3xl font-bold">{valid.filter(row => row.status === "pending").length}</p><p className="mt-1 text-xs text-dark-600">Booking requests</p></article>
        <article className="rounded-2xl border border-dark-400 bg-dark-200 p-5"><p className="text-sm text-dark-700">Cancelled</p><p className="mt-2 text-3xl font-bold">{cancelled}</p><p className="mt-1 text-xs text-dark-600">In the latest appointment sample</p></article>
      </section>
      <section className="rounded-2xl border border-dark-400 bg-dark-200 p-5 md:p-6">
        <h2 className="text-xl font-semibold">Daily demand</h2><p className="mt-1 text-sm text-dark-700">Active appointment count by day, including today. Clinic time zone: {clinicRules.timezone}.</p>
        <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
          {weekdays.map(({ day, count }) => <article key={day.toISOString()} className="rounded-xl border border-dark-400 bg-dark-300 p-3"><p className="text-xs text-dark-700">{day.toLocaleDateString(undefined, { weekday: "short" })}</p><p className="mt-2 text-2xl font-semibold">{count}</p><p className="text-xs text-dark-600">{day.toLocaleDateString(undefined, { day: "numeric", month: "short" })}</p></article>)}
        </div>
      </section>
      <p className="text-xs leading-5 text-dark-600">Data scope: latest {appointments.length} appointments returned for your verified doctor profile (maximum 100). Duration uses the appointment&apos;s stored duration or the clinic default of {clinicRules.defaultDurationMinutes} minutes. The current Appwrite appointment status schema tracks pending, scheduled and cancelled only. This is an operational snapshot, not a measure of clinical outcomes or a complete historical productivity score.</p>
    </main>
  </DashboardShell>;
}
