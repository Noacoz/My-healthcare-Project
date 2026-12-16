import { redirect } from "next/navigation";

import { AppointmentCalendar } from "@/components/appointments/AppointmentCalendar";
import { DashboardShell } from "@/components/dashboard/DashboardShell";
import { AssignedPatientClinicalContext } from "@/components/doctor/AssignedPatientClinicalContext";
import { DoctorAppointmentControls } from "@/components/doctor/DoctorAppointmentControls";
import { DoctorOutcomeControls } from "@/components/doctor/DoctorOutcomeControls";
import { StatusBadge } from "@/components/StatusBadge";
import { getDoctorPortalData } from "@/lib/actions/portal.actions";
import { requireDoctor, isCrossRoleAccount } from "@/lib/auth";
import { getClinicSchedulingRules } from "@/lib/clinic-scheduling-rules";
import { formatInTimeZone } from "@/lib/timezone";

export const dynamic = "force-dynamic";

export default async function DoctorAppointmentsPage() {
  const account = await requireDoctor().catch(() => redirect("/doctor/login"));
  const data = await getDoctorPortalData();
  if (!data.ready) {
    return <DashboardShell role="doctor" crossRoleAccess={isCrossRoleAccount(account)} patientUserId={account.$id}>
      <main className="mx-auto max-w-5xl p-8"><h1 className="text-3xl font-bold">Appointments</h1><p role="status" className="mt-4 rounded-xl border border-amber-900 bg-amber-950/30 p-4 text-amber-100">{data.reason}</p></main>
    </DashboardShell>;
  }
  const rules = await getClinicSchedulingRules();
  const rows = data.appointments as unknown as Array<{
    $id: string; schedule: string | Date; status: Status; reason: string;
    patient?: { $id: string; name: string } | string | null;
    proposedSchedule?: string | Date | null; rescheduleStatus?: string | null; rescheduleReason?: string | null;
  }>;
  const pending = rows.filter(row => row.status === "pending" || row.rescheduleStatus === "patient_requested" || row.rescheduleStatus === "doctor_proposed");
  const upcoming = rows.filter(row => row.status === "scheduled");
  const history = rows.filter(row => ["completed", "cancelled", "no_show"].includes(row.status));
  const sections = [{ title: "Needs your attention", items: pending }, { title: "Confirmed appointments", items: upcoming }, { title: "Appointment history", items: history }];
  return <DashboardShell role="doctor" crossRoleAccess={isCrossRoleAccount(account)} patientUserId={account.$id}>
    <main className="mx-auto w-full max-w-7xl space-y-8 p-5 md:p-10">
      <header><p className="text-sm uppercase tracking-[0.18em] text-green-400">Clinical workspace</p><h1 className="mt-2 text-3xl font-bold">Appointments</h1><p className="mt-2 text-sm text-dark-700">Review requests, resolve proposed times and manage your confirmed schedule.</p></header>
      <AppointmentCalendar appointments={rows} heading="Doctor schedule" timezone={rules.timezone} />
      {data.appointmentsTruncated && <p role="status" className="rounded-lg border border-amber-800 bg-amber-950/20 p-3 text-sm text-amber-100">Showing the latest 500 appointments. Older history is not included in this calendar view.</p>}
      <section className="grid gap-4 sm:grid-cols-3">
        <article className="rounded-2xl border border-dark-400 bg-dark-200 p-5"><p className="text-sm text-dark-700">Awaiting action</p><p className="mt-2 text-3xl font-bold">{pending.length}</p></article>
        <article className="rounded-2xl border border-dark-400 bg-dark-200 p-5"><p className="text-sm text-dark-700">Confirmed</p><p className="mt-2 text-3xl font-bold">{upcoming.length}</p></article>
        <article className="rounded-2xl border border-dark-400 bg-dark-200 p-5"><p className="text-sm text-dark-700">History</p><p className="mt-2 text-3xl font-bold">{history.length}</p></article>
      </section>
      {sections.map(section => <section key={section.title} className="space-y-4 rounded-2xl border border-dark-400 bg-dark-200 p-5 md:p-6">
        <div className="flex items-center justify-between"><h2 className="text-xl font-semibold">{section.title}</h2><span className="text-xs text-dark-600">{section.items.length} records</span></div>
        {section.items.length === 0 ? <p className="rounded-xl border border-dashed border-dark-500 p-6 text-center text-sm text-dark-700">No appointments in this section.</p> :
          section.items.map(row => <article key={row.$id} className="space-y-3 rounded-xl border border-dark-400 bg-dark-300 p-4">
            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start"><div><p className="font-semibold">{row.patient && typeof row.patient === "object" ? row.patient.name : "Patient details unavailable"}</p><p className="mt-1 text-sm text-dark-700">{formatInTimeZone(row.schedule, rules.timezone)}</p><p className="mt-2 text-sm">{row.reason}</p>{row.rescheduleStatus === "doctor_proposed" && row.proposedSchedule && <p className="mt-2 text-sm text-amber-300">Awaiting patient response: {formatInTimeZone(row.proposedSchedule, rules.timezone)}</p>}{row.rescheduleReason && <p className="mt-1 text-xs text-dark-600">Reason: {row.rescheduleReason}</p>}</div><StatusBadge status={row.status} /></div>
            {["pending", "scheduled"].includes(row.status) && <DoctorAppointmentControls appointmentId={row.$id} status={row.status} rescheduleStatus={row.rescheduleStatus} timezone={rules.timezone} />}
            {row.status === "scheduled" && <DoctorOutcomeControls appointmentId={row.$id} schedule={row.schedule} />}
            {!["cancelled", "no_show"].includes(row.status) && <AssignedPatientClinicalContext appointmentId={row.$id} />}
          </article>)}
      </section>)}
    </main>
  </DashboardShell>;
}
