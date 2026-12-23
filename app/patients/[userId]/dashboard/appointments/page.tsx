import { redirect } from "next/navigation";

import { AppointmentCalendar } from "@/components/appointments/AppointmentCalendar";
import { PatientAppointmentNegotiation } from "@/components/patient/PatientAppointmentNegotiation";
import { PatientAppointmentTimeline } from "@/components/patient/PatientAppointmentTimeline";
import { PatientWaitlistPanel } from "@/components/patient/PatientWaitlistPanel";
import { PatientAppointmentControls } from "@/components/PatientAppointmentControls";
import { StatusBadge } from "@/components/StatusBadge";
import { getPatientPortalData } from "@/lib/actions/portal.actions";
import { getMyAppointmentWaitlist } from "@/lib/actions/waitlist.actions";
import { requirePatient } from "@/lib/auth";
import { getClinicSchedulingRules } from "@/lib/clinic-scheduling-rules";
import { getTenantConfig } from "@/lib/server/tenant-settings";
import { isTenantConfigEnabled } from "@/lib/tenant-config-schema.mjs";
import { getTenantIntlLocale } from "@/lib/tenant-locale.mjs";
import { formatDateTime } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function PatientAppointmentsPage({ params }: SearchParamProps) {
  const { userId } = await params;
  const account = await requirePatient().catch(() => redirect("/"));
  if (account.$id !== userId) redirect("/");
  const [data, waitlist, rules, tenantConfig] = await Promise.all([getPatientPortalData(), getMyAppointmentWaitlist(), getClinicSchedulingRules(), getTenantConfig()]);
  const dateLocale = getTenantIntlLocale(tenantConfig.locale.language, isTenantConfigEnabled()) ?? "en-US";
  if (!data.patient) redirect("/patients/" + account.$id + "/register");
  const rows = data.appointments as Array<{
    $id: string; schedule: string | Date; status: Status; primaryPhysician: string; reason: string;
    cancellationReason?: string; proposedSchedule?: string | Date | null;
    rescheduleStatus?: string | null; rescheduleReason?: string | null;
  }>;
  return <main className="mx-auto w-full max-w-7xl space-y-7 p-5 md:p-10">
      <header><p className="text-sm uppercase tracking-[0.18em] text-green-400">Patient portal</p><h1 className="mt-2 text-3xl font-bold">Your appointments</h1><p className="mt-2 text-sm text-dark-700">Track requests, confirmations and any proposed changes to your visit times.</p></header>
      <div className="flex flex-wrap gap-3"><div className="rounded-xl border border-dark-400 bg-dark-200 px-4 py-3 text-sm">Total appointments <strong className="ml-2">{data.totalAppointments}</strong></div><a href={"/patients/" + account.$id + "/new-appointment"} className="rounded-xl bg-green-600 px-4 py-3 text-sm font-semibold text-white">Book an appointment</a></div>
      {data.appointmentsTruncated && <p role="status" className="rounded-lg border border-amber-800 bg-amber-950/20 p-3 text-sm text-amber-100">Your portal is showing the latest 500 appointments. Contact the clinic if you need an older record not shown here.</p>}
      <AppointmentCalendar appointments={rows} heading="Your appointment calendar" timezone={rules.timezone} />
      <PatientAppointmentTimeline appointments={rows} timezone={rules.timezone} />
      <PatientWaitlistPanel entries={waitlist.entries as Array<{ $id: string; status: string; primaryPhysician: string; preferredStartAt: string | Date; preferredEndAt: string | Date; offeredSchedule?: string | Date | null; offerExpiresAt?: string | Date | null }>} cancelledAppointmentIds={waitlist.cancelledAppointmentIds} ready={waitlist.ready} timezone={rules.timezone} enabled={rules.waitlistEnabled} />
      <section className="space-y-4">
        {rows.length === 0 ? <div className="rounded-2xl border border-dashed border-dark-500 p-10 text-center"><h2 className="font-semibold">No appointments yet</h2><p className="mt-2 text-sm text-dark-700">Your booking requests and confirmed visits will appear here.</p></div> :
          rows.map(row => {
            const editable = ["pending", "scheduled"].includes(row.status);
            return <article key={row.$id} className="space-y-3 rounded-2xl border border-dark-400 bg-dark-200 p-5">
              <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start"><div><h2 className="font-semibold">Dr. {row.primaryPhysician}</h2><p className="mt-1 text-sm text-dark-700">{formatDateTime(row.schedule, rules.timezone, dateLocale).dateTime}</p><p className="mt-2 text-sm">{row.reason}</p>{row.cancellationReason && <p className="mt-2 text-sm text-red-300">Cancellation reason: {row.cancellationReason}</p>}</div><StatusBadge status={row.status} /></div>
              {editable && !["doctor_proposed", "patient_requested"].includes(String(row.rescheduleStatus || "")) && <PatientAppointmentControls
                appointmentId={row.$id}
                timezone={rules.timezone}
                approvalWorkflowEnabled={process.env.APPOINTMENT_REQUESTS_ENABLED === "true"}
              />}
              <PatientAppointmentNegotiation appointmentId={row.$id} proposedSchedule={row.proposedSchedule} rescheduleStatus={row.rescheduleStatus} rescheduleReason={row.rescheduleReason} editable={editable} timezone={rules.timezone} />
            </article>;
          })}
      </section>
    </main>;
}
