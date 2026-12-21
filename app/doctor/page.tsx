
import Link from "next/link";
import { redirect } from "next/navigation";

import { DashboardActionCenter } from "@/components/dashboard/DashboardActionCenter";
import { DashboardAnalytics } from "@/components/dashboard/DashboardAnalytics";
import { DashboardShell } from "@/components/dashboard/DashboardShell";
import { AssignedPatientClinicalContext } from "@/components/doctor/AssignedPatientClinicalContext";
import { DoctorAppointmentControls } from "@/components/doctor/DoctorAppointmentControls";
import { DoctorAvailabilityManager } from "@/components/doctor/DoctorAvailabilityManager";
import { DoctorEncounterForms } from "@/components/doctor/DoctorEncounterForms";
import { DoctorLabReviewPanel } from "@/components/doctor/DoctorLabReviewPanel";
import { DoctorOutcomeControls } from "@/components/doctor/DoctorOutcomeControls";
import { DoctorWaitlistActivity } from "@/components/doctor/DoctorWaitlistActivity";
import { DoctorWorkloadPanel } from "@/components/doctor/DoctorWorkloadPanel";
import { StatusBadge } from "@/components/StatusBadge";
import { getDoctorAppointmentAnalytics } from "@/lib/actions/analytics.actions";
import { getDoctorAvailability } from "@/lib/actions/availability.actions";
import { getDoctorClinicalData, getDoctorSharedMedicalRecords } from "@/lib/actions/clinical.actions";
import { getDoctorPortalData } from "@/lib/actions/portal.actions";
import { getDoctorAppointmentWaitlist } from "@/lib/actions/waitlist.actions";
import { isCrossRoleAccount, requireDoctor } from "@/lib/auth";
import { clinicDateKey, getClinicSchedulingRules } from "@/lib/clinic-scheduling-rules";
import { appointmentStatusDataByRange, monthlyRecordChartData, weekdayAppointmentDataByRange } from "@/lib/dashboard-analytics";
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

  const [clinicalData, availability, schedulingRules, sharedMedicalRecords, appointmentAnalytics, doctorWaitlist] = await Promise.all([
    getDoctorClinicalData(),
    getDoctorAvailability(),
    getClinicSchedulingRules(),
    getDoctorSharedMedicalRecords(),
    getDoctorAppointmentAnalytics(24),
    getDoctorAppointmentWaitlist(),
  ]);
  const clinicalNotes = clinicalData.notes as Array<{ $id: string }>;
  const prescriptions = clinicalData.prescriptions as Array<{ $id: string; status?: string }>;
  const labOrders = (clinicalData.labOrders || []) as Array<{ $id: string; patientId?: string; appointmentId?: string; testName?: string; priority?: string; status?: string; resultSummary?: string; resultDetails?: string; resultEnteredAt?: string }>;
  const labResultsAwaitingReview = labOrders.filter((order) => order.status === "result_ready").length;

  const appointments = data.appointments as unknown as Array<{
    $id: string;
    schedule: string | Date;
    status: Status;
    reason: string;
    durationMinutes?: number;
    patient?: { $id: string; name: string } | string | null;
    proposedSchedule?: string | Date | null;
    rescheduleStatus?: string | null;
    rescheduleReason?: string | null;
  }>;

  const analyticsRows = appointmentAnalytics.rows as Array<{ status: string; schedule: string | Date }>;
  const statusDataByRange = appointmentStatusDataByRange(analyticsRows);
  const statusChart = statusDataByRange[6];
  const appointmentTrend = monthlyRecordChartData(analyticsRows, "schedule", 24);
  const clinicToday = clinicDateKey(new Date(), schedulingRules.timezone);
  const todayAppointments = appointments.filter((appointment) => {
    const date = new Date(String(appointment.schedule));
    return Number.isFinite(date.getTime()) && clinicDateKey(date, schedulingRules.timezone) === clinicToday;
  });
  const todayPending = todayAppointments.filter((appointment) => appointment.status === "pending").length;
  const todayUpcoming = todayAppointments.filter((appointment) =>
    appointment.status === "scheduled" && new Date(String(appointment.schedule)).getTime() >= Date.now()
  ).length;
  const appointmentRequestsNeedingReview = appointments.filter((appointment) =>
    appointment.status === "pending" || appointment.rescheduleStatus === "patient_requested"
  ).length;
  const upcomingAvailabilityCount = availability.ready ? availability.windows.filter((window) =>
    window.status === "available" && new Date(String(window.startAt)).getTime() > Date.now()
  ).length : 0;
  const doctorActions = [
    { title: "Appointment requests", description: "Accept requests, respond to patient time changes or propose another suitable time.", href: "#appointments", status: appointmentRequestsNeedingReview + " to review", tone: appointmentRequestsNeedingReview > 0 ? "attention" as const : "good" as const },
    { title: "Published availability", description: "Check future booking windows and publish more time when your clinic schedule allows.", href: "#availability", status: upcomingAvailabilityCount + " upcoming windows", tone: upcomingAvailabilityCount > 0 ? "good" as const : "attention" as const },
    { title: "Cancellation waitlist", description: "Review patients waiting for a released appointment slot and manage the next matching offers.", href: "/doctor/waitlist", status: doctorWaitlist.ready ? doctorWaitlist.entries.length + " active requests" : "Not configured", tone: doctorWaitlist.ready && doctorWaitlist.entries.length > 0 ? "attention" as const : "neutral" as const },
    { title: "Laboratory review", description: "Review results entered by the laboratory before they are released to patients.", href: "#lab-review", status: clinicalData.labOrdersReady ? labResultsAwaitingReview + " awaiting review" : "Not configured", tone: clinicalData.labOrdersReady && labResultsAwaitingReview === 0 ? "good" as const : "attention" as const },
    { title: "Capacity outlook", description: "Review the next seven clinic days and identify workload pressure before accepting more visits.", href: "#workload", status: "Next 7 clinic days", tone: "neutral" as const },
    { title: "Professional profile", description: "Review your clinician profile and keep approved professional details current.", href: "/doctor/profile", status: "View my profile", tone: "neutral" as const },
  ];

  return (
    <DashboardShell role="doctor" crossRoleAccess={crossRoleAccess} patientUserId={account.$id}>
    <main className="min-h-screen bg-dark-300 text-white">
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

        <section aria-label="Today's clinical workload" className="grid gap-3 sm:grid-cols-3">
          <article className="rounded-2xl border border-dark-400 bg-dark-200 p-4">
            <p className="text-xs text-dark-600">Today&apos;s appointments</p>
            <p className="mt-2 text-2xl font-bold tabular-nums">{todayAppointments.length}</p>
            <p className="mt-1 text-xs text-dark-700">Using {schedulingRules.timezone}</p>
          </article>
          <article className="rounded-2xl border border-dark-400 bg-dark-200 p-4">
            <p className="text-xs text-dark-600">Awaiting your action</p>
            <p className="mt-2 text-2xl font-bold tabular-nums">{todayPending}</p>
            <p className="mt-1 text-xs text-dark-700">Pending appointment requests today</p>
          </article>
          <article className="rounded-2xl border border-dark-400 bg-dark-200 p-4">
            <p className="text-xs text-dark-600">Upcoming confirmed visits</p>
            <p className="mt-2 text-2xl font-bold tabular-nums">{todayUpcoming}</p>
            <p className="mt-1 text-xs text-dark-700">Remaining scheduled visits today</p>
          </article>
        </section>

        <DashboardActionCenter
          title="Your next actions"
          description="A live work queue for appointment requests, published clinic hours and clinical reviews."
          actions={doctorActions}
        />
        <DoctorWaitlistActivity
          initialEntries={doctorWaitlist.ready ? doctorWaitlist.entries as unknown as Array<{ $id: string; status: string }> : []}
        />

        <section className="rounded-2xl border border-dark-400 bg-dark-200 p-5 md:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-xl font-semibold">Documents shared with you</h2>
              <p className="mt-1 text-sm leading-6 text-dark-700">
                Patients can choose to share individual reports with their active primary physician. Private documents are not listed here.
              </p>
            </div>
            {sharedMedicalRecords.ready && (
              <span className="text-sm text-dark-600">
                {sharedMedicalRecords.total} shared
              </span>
            )}
          </div>

          {!sharedMedicalRecords.ready ? (
            <p role="status" className="mt-4 rounded-xl border border-amber-900/70 bg-amber-950/20 p-4 text-sm leading-6 text-amber-100/80">
              {sharedMedicalRecords.reason}
            </p>
          ) : sharedMedicalRecords.documents.length === 0 ? (
            <p className="mt-4 rounded-xl border border-dashed border-dark-500 p-5 text-center text-sm leading-6 text-dark-700">
              No patients have shared documents with your profile yet. A patient must explicitly grant access; appointment assignment alone does not expose private uploads.
            </p>
          ) : (
            <div className="mt-4 grid gap-3 lg:grid-cols-2">
              {sharedMedicalRecords.documents.map((document) => (
                <article key={document.$id} className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-dark-400 bg-dark-300 p-4">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold uppercase tracking-wide text-dark-600">
                      {document.patientName}
                    </p>
                    <h3 className="mt-1 font-semibold">{document.title}</h3>
                    <p className="mt-1 text-xs capitalize text-dark-600">
                      {document.category.replaceAll("_", " ")} · {new Date(document.createdAt).toLocaleDateString()}
                    </p>
                    {document.description && (
                      <p className="mt-2 text-sm leading-5 text-dark-700">{document.description}</p>
                    )}
                  </div>
                  <a
                    href={"/api/medical-records/" + encodeURIComponent(document.$id) + "/download"}
                    className="shrink-0 rounded-lg border border-dark-500 px-3 py-2 text-xs font-semibold text-green-300 hover:border-green-500"
                  >
                    Download
                  </a>
                </article>
              ))}
            </div>
          )}
        </section>

        <div id="lab-review">
        <DoctorLabReviewPanel
          orders={labOrders}
          ready={Boolean(clinicalData.labOrdersReady)}
          reason={clinicalData.labOrdersReason}
        />
        </div>

        <section className="grid gap-4 sm:grid-cols-3 xl:grid-cols-6">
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
          <article className="rounded-2xl border border-dark-400 bg-dark-200 p-5">
            <p className="text-sm text-dark-700">Lab results to review</p>
            <p className="mt-3 text-3xl font-bold tabular-nums">{clinicalData.labOrdersReady ? labResultsAwaitingReview : "—"}</p>
          </article>
        </section>

        <DashboardAnalytics
          title="Your clinical activity"
          description="Appointment outcomes and the monthly distribution of appointments assigned to your doctor profile."
          statusData={statusChart}
          statusDataByRange={statusDataByRange}
          trendTitle="Assigned appointments by month"
          trendData={appointmentTrend}
          secondaryTrendTitle="Appointments by weekday"
          secondaryTrendDataByRange={weekdayAppointmentDataByRange(analyticsRows, schedulingRules.timezone)}
          secondaryTrendNote={"Appointment distribution by " + schedulingRules.timezone + " weekday within the selected date range."}
          statusNote={!appointmentAnalytics.ready ? appointmentAnalytics.reason || "Appointment analytics could not be loaded." : appointmentAnalytics.truncated ? "Status distribution is limited to the first 5,000 matching appointments in the selected date range." : "Status distribution uses all matching appointments assigned to your doctor profile."}
          trendNote={!appointmentAnalytics.ready ? appointmentAnalytics.reason || "Appointment trend could not be loaded." : appointmentAnalytics.truncated ? "The 24-month trend is limited to the first 5,000 matching appointments." : "The 24-month trend uses all matching appointments assigned to your doctor profile."}
        />


        {(data.appointmentsTruncated || appointmentAnalytics.truncated) && <p role="status" className="rounded-lg border border-amber-800 bg-amber-950/20 p-3 text-sm text-amber-100">The appointment list is limited to 500 records and/or the 24-month analytics query reached its 5,000-record cap. Chart notes identify the affected range.</p>}
        <DoctorWorkloadPanel appointments={appointments} timezone={schedulingRules.timezone} dailyCap={schedulingRules.maxDailyAppointments} />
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
          timezone={schedulingRules.timezone}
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
                            timezone={schedulingRules.timezone}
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
