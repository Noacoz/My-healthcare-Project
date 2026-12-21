import { AdminAppointmentChangeRequests } from "@/components/admin/AdminAppointmentChangeRequests";
import { AdminAppointmentsTable } from "@/components/admin/AdminAppointmentsTable";
import { ClinicWorkloadPanel } from "@/components/admin/ClinicWorkloadPanel";
import { AppointmentCalendar } from "@/components/appointments/AppointmentCalendar";
import { PasskeyModal } from "@/components/PasskeyModal";
import { getAdminAppointmentChangeRequests } from "@/lib/actions/appointment-request.actions";
import { getAdminAppointmentCalendar, getRecentAppointmentList } from "@/lib/actions/appointment.actions";
import { getAdminServiceCatalog } from "@/lib/actions/catalog.actions";
import { requireAdminPermission } from "@/lib/auth";
import { getClinicSchedulingRules } from "@/lib/clinic-scheduling-rules";
import { getActiveDoctorDirectory } from "@/lib/doctor-directory";
import { getCarePulseRolePermissions } from "@/lib/iam";
import { formatInTimeZone } from "@/lib/timezone";
import type { Appointment } from "@/types/appwrite.types";

export const dynamic = "force-dynamic";

export default async function AdminAppointmentsPage() {
  const account = await requireAdminPermission("appointments:manage").catch(() => null);
  if (!account) return <PasskeyModal />;
  const permissions = getCarePulseRolePermissions(account.labels);
  const appointmentRequestsEnabled = process.env.APPOINTMENT_REQUESTS_ENABLED === "true";

  const [appointments, calendar, directory, catalog, rules, changeRequests] = await Promise.all([
    getRecentAppointmentList(),
    getAdminAppointmentCalendar(),
    permissions.has("doctors:read") ? getActiveDoctorDirectory() : Promise.resolve({ ready: true, registryAvailable: true, doctors: [], total: 0 }),
    permissions.has("departments:read") ? getAdminServiceCatalog().catch(() => null) : Promise.resolve(null),
    getClinicSchedulingRules(),
    appointmentRequestsEnabled
      ? getAdminAppointmentChangeRequests()
      : Promise.resolve({ ready: false as const, requests: [], total: 0 }),
  ]);

  const negotiationRows = calendar.appointments as unknown as Array<{
    $id: string;
    schedule: string | Date;
    primaryPhysician: string;
    status: string;
    proposedSchedule?: string | Date | null;
    rescheduleStatus?: string | null;
    rescheduleReason?: string | null;
  }>;
  const negotiations = negotiationRows.filter(row => Boolean(row.rescheduleStatus));

  return (
    <main className="mx-auto w-full max-w-7xl space-y-7 px-5 py-8 md:p-10">
      <header className="space-y-2">
        <p className="text-sm font-medium uppercase tracking-[0.18em] text-green-400">Administration</p>
        <h1 className="text-3xl font-bold tracking-tight">Appointment operations</h1>
        <p className="max-w-3xl text-sm leading-6 text-dark-700">
          Review new requests, confirm bookings, resolve schedule changes and monitor cancellations. Doctors handle their own appointment acceptance and proposed times; administrators retain clinic-wide oversight.
        </p>
      </header>
      <ClinicWorkloadPanel
        doctors={directory.doctors}
        appointments={calendar.appointments as unknown as Array<{ $id: string; doctorId?: string; schedule: string | Date; status: string; durationMinutes?: number }>}
        timezone={rules.timezone}
        dailyCap={rules.maxDailyAppointments}
        truncated={calendar.truncated}
      />
      <AppointmentCalendar appointments={calendar.appointments as unknown as Array<{ $id: string; schedule: string | Date; status: string; primaryPhysician: string; patient?: { name?: string } | string | null; rescheduleStatus?: string | null }>} heading="Clinic appointment calendar" timezone={rules.timezone} />
      {calendar.truncated && <p role="status" className="rounded-lg border border-amber-800 bg-amber-950/20 p-3 text-sm text-amber-100">The calendar is showing the first 500 appointments. Use date filters or archive older records to keep the operational view responsive.</p>}
      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <article className="rounded-2xl border border-dark-400 bg-dark-200 p-5"><p className="text-sm text-dark-700">Pending requests</p><p className="mt-3 text-3xl font-bold tabular-nums">{appointments.pendingCount}</p></article>
        <article className="rounded-2xl border border-dark-400 bg-dark-200 p-5"><p className="text-sm text-dark-700">Confirmed</p><p className="mt-3 text-3xl font-bold tabular-nums">{appointments.scheduledCount}</p></article>
        <article className="rounded-2xl border border-dark-400 bg-dark-200 p-5"><p className="text-sm text-dark-700">Cancelled</p><p className="mt-3 text-3xl font-bold tabular-nums">{appointments.cancelledCount}</p></article>
        <article className="rounded-2xl border border-dark-400 bg-dark-200 p-5"><p className="text-sm text-dark-700">Total appointments</p><p className="mt-3 text-3xl font-bold tabular-nums">{appointments.totalCount}</p></article>
      </section>
      {appointmentRequestsEnabled && (
        <AdminAppointmentChangeRequests
          requests={changeRequests.requests as unknown as Array<{
            $id: string;
            appointmentId: string;
            requestType: "cancel" | "reschedule";
            currentSchedule: string;
            requestedSchedule?: string | null;
            currentAppointmentStatus: string;
            reason: string;
            $createdAt: string;
          }>}
          timezone={rules.timezone}
          ready={changeRequests.ready}
        />
      )}
      <section className="rounded-2xl border border-dark-400 bg-dark-200 p-5 md:p-6">
        <div className="mb-4"><h2 className="text-xl font-semibold">Existing doctor time proposals</h2><p className="mt-1 text-sm text-dark-700">Clinic-wide visibility of patient requests and doctor proposals. Decisions remain with the assigned doctor and patient.</p></div>
        {negotiations.length === 0 ? <p className="rounded-xl border border-dashed border-dark-500 p-5 text-sm text-dark-700">No appointment time changes are awaiting a response.</p> :
          <div className="divide-y divide-dark-400">{negotiations.map(row => <article key={row.$id} className="flex flex-col justify-between gap-2 py-3 sm:flex-row sm:items-center">
            <div><p className="font-medium">Dr. {row.primaryPhysician}</p><p className="mt-1 text-xs text-dark-700">Current: {formatInTimeZone(String(row.schedule), rules.timezone)}</p>{row.proposedSchedule && <p className="mt-1 text-xs text-amber-300">Proposed: {formatInTimeZone(String(row.proposedSchedule), rules.timezone)}</p>}{row.rescheduleReason && <p className="mt-1 text-xs text-dark-600">Reason: {row.rescheduleReason}</p>}</div>
            <span className="rounded-full border border-amber-800 px-3 py-1 text-xs text-amber-200">{row.rescheduleStatus === "doctor_proposed" ? "Awaiting patient" : "Awaiting doctor"}</span>
          </article>)}</div>}
      </section>
      <section className="rounded-2xl border border-dark-400 bg-dark-200 p-5 md:p-6">
        <div className="mb-5"><h2 className="text-xl font-semibold">Recent appointments</h2><p className="mt-1 text-sm text-dark-700">Latest 25 records. Patient clinical notes are not displayed in this operational view.</p></div>
        <AdminAppointmentsTable
          appointments={appointments.documents as unknown as Appointment[]}
          doctors={directory.doctors}
          services={(catalog?.services || []) as unknown as Array<{ id: string; name: string; description?: string; durationMinutes: number; departmentName?: string }>}
          timezone={rules.timezone}
        />
      </section>
    </main>
  );
}
