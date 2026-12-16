import Link from "next/link";
import { redirect } from "next/navigation";

import { DashboardAnalytics } from "@/components/dashboard/DashboardAnalytics";
import { DashboardShell } from "@/components/dashboard/DashboardShell";
import { AssignedPatientClinicalContext } from "@/components/doctor/AssignedPatientClinicalContext";
import { DoctorAvailabilityManager } from "@/components/doctor/DoctorAvailabilityManager";
import { DoctorAppointmentControls } from "@/components/doctor/DoctorAppointmentControls";
import { DoctorEncounterForms } from "@/components/doctor/DoctorEncounterForms";
import { DoctorOutcomeControls } from "@/components/doctor/DoctorOutcomeControls";
import { LogoutButton } from "@/components/LogoutButton";
import { NotificationCenter } from "@/components/notifications/NotificationCenter";
import { StatusBadge } from "@/components/StatusBadge";
import { getDoctorAvailability } from "@/lib/actions/availability.actions";
import { getDoctorClinicalData } from "@/lib/actions/clinical.actions";
import { getMyNotifications } from "@/lib/actions/notification.actions";
import { getDoctorPortalData } from "@/lib/actions/portal.actions";
import { isCrossRoleAccount, requireDoctor } from "@/lib/auth";
import { appointmentStatusFromRows, monthlyRecordChartData } from "@/lib/dashboard-analytics";
import { formatDateTime } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function DoctorDashboard() {
  const account = await requireDoctor().catch(() => redirect("/doctor/login"));
  const crossRoleAccess = isCrossRoleAccount(account);
  const data = await getDoctorPortalData();

  if (!data.ready) {
    return (
      <DashboardShell role="doctor" crossRoleAccess={crossRoleAccess} patientUserId={account.$id}>
      <main className="flex min-h-screen flex-col bg-dark-300 text-white">
        <header className="border-b border-dark-400 px-5 py-4 md:px-10">
          <div className="mx-auto flex max-w-7xl items-center justify-between gap-4">
            <Link href="/" className="text-xl font-bold tracking-tight">
              Care<span className="text-green-500">Pulse</span>
              <span className="ml-3 hidden text-sm font-normal text-dark-700 sm:inline">Clinical workspace</span>
            </Link>
            <LogoutButton />
          </div>
        </header>
        <section className="m-auto w-full max-w-xl px-5 py-12 text-center">
          <p className="text-sm font-medium uppercase tracking-[0.18em] text-green-400">
            Doctor portal
          </p>
          <h1 className="mt-3 text-3xl font-bold">Profile setup required</h1>
          <p className="mt-4 text-sm leading-6 text-dark-700">{data.reason}</p>
          <p className="mt-6 text-xs leading-5 text-dark-600">
            Your sign-in is verified, but clinical access requires a doctor profile reviewed and activated by an administrator.
          </p>
          <Link
            href="/doctor/profile"
            className="mt-6 inline-flex rounded-xl bg-green-600 px-5 py-3 text-sm font-semibold text-white transition hover:bg-green-500"
          >
            Create or view my doctor profile
          </Link>
        </section>
      </main>
      </DashboardShell>
    );
  }

  const [clinicalData, notifications, availability] = await Promise.all([
    getDoctorClinicalData(),
    getMyNotifications(),
    getDoctorAvailability(),
  ]);
  const clinicalNotes = clinicalData.notes as Array<{ $id: string }>;
  const prescriptions = clinicalData.prescriptions as Array<{ $id: string }>;

  const appointments = data.appointments as unknown as Array<{
    $id: string;
    schedule: string | Date;
    status: Status;
    reason: string;
    patient?: { $id: string; name: string } | string | null;
    proposedSchedule?: string | Date | null;
    rescheduleStatus?: string | null;
    rescheduleReason?: string | null;
  }>;

  const statusChart = appointmentStatusFromRows(appointments);
  const appointmentTrend = monthlyRecordChartData(appointments, "schedule");

  return (
    <DashboardShell role="doctor" crossRoleAccess={crossRoleAccess} patientUserId={account.$id}>
    <main className="min-h-screen bg-dark-300 text-white">
      <header className="sticky top-0 z-20 border-b border-dark-400 bg-dark-300/95 px-5 py-4 backdrop-blur md:px-10">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4">
          <Link href="/" className="text-xl font-bold tracking-tight">
            Care<span className="text-green-500">Pulse</span>
            <span className="ml-3 hidden text-sm font-normal text-dark-700 sm:inline">Clinical workspace</span>
          </Link>
          <LogoutButton />
        </div>
      </header>

      <div className="mx-auto max-w-7xl space-y-8 px-5 py-8 md:p-10">
        <section>
          <p className="mb-2 text-sm font-medium uppercase tracking-[0.18em] text-green-400">
            Doctor portal
          </p>
          <h1 className="text-3xl font-bold tracking-tight md:text-4xl">
            Good day, Dr. {data.profile.name}
          </h1>
          <p className="mt-2 text-sm leading-6 text-dark-700">
            Review the appointments assigned to your verified clinical profile.
          </p>
        </section>

        <NotificationCenter
          ready={notifications.ready}
          items={notifications.items as Array<{
            $id: string;
            title: string;
            message: string;
            type: string;
            isRead: boolean;
            $createdAt: string;
          }>}
          unreadCount={notifications.unreadCount}
          reason={notifications.ready ? undefined : notifications.reason}
        />

        <section className="grid gap-4 sm:grid-cols-3 xl:grid-cols-5">
          <article className="rounded-2xl border border-dark-400 bg-dark-200 p-5">
            <p className="text-sm text-dark-700">Assigned appointments</p>
            <p className="mt-3 text-3xl font-bold tabular-nums">{data.totalAppointments}</p>
          </article>
          <article className="rounded-2xl border border-dark-400 bg-dark-200 p-5">
            <p className="text-sm text-dark-700">Today</p>
            <p className="mt-3 text-3xl font-bold tabular-nums">{data.todaysCount}</p>
          </article>
          <article className="rounded-2xl border border-dark-400 bg-dark-200 p-5">
            <p className="text-sm text-dark-700">Upcoming</p>
            <p className="mt-3 text-3xl font-bold tabular-nums">{data.upcomingCount}</p>
          </article>
          <article className="rounded-2xl border border-dark-400 bg-dark-200 p-5">
            <p className="text-sm text-dark-700">Signed notes</p>
            <p className="mt-3 text-3xl font-bold tabular-nums">{clinicalData.ready ? clinicalNotes.length : "—"}</p>
          </article>
          <article className="rounded-2xl border border-dark-400 bg-dark-200 p-5">
            <p className="text-sm text-dark-700">Prescriptions</p>
            <p className="mt-3 text-3xl font-bold tabular-nums">{clinicalData.ready ? prescriptions.length : "—"}</p>
          </article>
        </section>

        <DashboardAnalytics
          title="Your clinical activity"
          description="Appointment outcomes and the monthly distribution of appointments assigned to your doctor profile."
          statusData={statusChart}
          trendTitle="Assigned appointments by month"
          trendData={appointmentTrend}
          statusNote="Based on the latest 100 appointments returned for your verified doctor profile."
          trendNote="This is a recent-record view, not a full historical series; the current doctor query is limited to 100 assigned appointments."
        />

        {!clinicalData.ready && (
          <section role="status" className="rounded-2xl border border-amber-900/70 bg-amber-950/30 p-5">
            <h2 className="font-semibold text-amber-200">Clinical workspace setup required</h2>
            <p className="mt-2 text-sm leading-6 text-amber-100/80">{clinicalData.reason}</p>
          </section>
        )}

        <DoctorAvailabilityManager
          ready={availability.ready}
          windows={availability.windows as Array<{
            $id: string;
            startAt: string | Date;
            endAt: string | Date;
            status: "available" | "unavailable" | "cancelled";
            note?: string;
          }>}
          reason={availability.reason}
        />

        <section id="appointments" className="rounded-2xl border border-dark-400 bg-dark-200 p-5 md:p-6">
          <div className="mb-6">
            <h2 className="text-xl font-semibold">Appointment schedule</h2>
            <p className="mt-1 text-sm text-dark-700">
              Patients and appointments are resolved through the verified doctor profile ID.
            </p>
          </div>

          {appointments.length === 0 ? (
            <div className="rounded-xl border border-dashed border-dark-500 px-5 py-10 text-center">
              <h3 className="font-semibold">No assigned appointments</h3>
              <p className="mt-2 text-sm text-dark-700">
                New bookings assigned to your profile will appear here.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {appointments.map((appointment) => {
                const patientName =
                  appointment.patient && typeof appointment.patient === "object"
                    ? appointment.patient.name
                    : "Patient details unavailable";

                return (
                  <div key={appointment.$id} className="space-y-3">
                    <article className="flex flex-col justify-between gap-4 rounded-xl border border-dark-400 bg-dark-300 p-4 md:flex-row md:items-center">
                      <div className="space-y-2">
                        <p className="font-semibold">{patientName}</p>
                        <p className="text-sm text-dark-700">
                          {formatDateTime(appointment.schedule).dateTime}
                        </p>
                        <p className="text-sm text-white">{appointment.reason}</p>
                      </div>
                      <div className="space-y-2">
                        <StatusBadge status={appointment.status} />
                        {appointment.status === "scheduled" && (
                          <DoctorOutcomeControls
                            appointmentId={appointment.$id}
                            schedule={appointment.schedule}
                          />
                        )}
                        {["pending", "scheduled"].includes(appointment.status) && (
                          <DoctorAppointmentControls
                            appointmentId={appointment.$id}
                            status={appointment.status}
                            rescheduleStatus={appointment.rescheduleStatus}
                          />
                        )}
                        {appointment.rescheduleStatus === "doctor_proposed" && appointment.proposedSchedule && (
                          <p className="text-xs text-amber-300">Proposed: {formatDateTime(appointment.proposedSchedule).dateTime}</p>
                        )}
                      </div>
                    </article>
                    {!["cancelled", "no_show"].includes(appointment.status) && (
                      <AssignedPatientClinicalContext appointmentId={appointment.$id} />
                    )}
                    {clinicalData.ready &&
                      (appointment.status === "completed" ||
                        (appointment.status === "scheduled" &&
                          new Date(String(appointment.schedule)).getTime() <= Date.now())) && (
                        <DoctorEncounterForms appointmentId={appointment.$id} />
                      )}
                  </div>
                );
              })}
            </div>
          )}

          <p className="mt-6 border-t border-dark-400 pt-4 text-xs leading-5 text-dark-600">
            Clinical actions are available for started appointments assigned to your active doctor profile. Appointment outcomes can be recorded after the scheduled time.
          </p>
        </section>
      </div>
    </main>
    </DashboardShell>
  );
}
