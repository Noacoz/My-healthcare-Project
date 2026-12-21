
import Link from "next/link";
import { redirect } from "next/navigation";

import { DashboardActionCenter } from "@/components/dashboard/DashboardActionCenter";
import { DashboardAnalytics } from "@/components/dashboard/DashboardAnalytics";
import { MedicalRecordUploadForm } from "@/components/MedicalRecordUploadForm";
import { MedicalRecordSharingControl } from "@/components/patient/MedicalRecordSharingControl";
import { PatientAppointmentNegotiation } from "@/components/patient/PatientAppointmentNegotiation";
import { PatientAppointmentControls } from "@/components/PatientAppointmentControls";
import { PatientClinicalHistoryEditor } from "@/components/PatientClinicalHistoryEditor";
import { PatientProfileEditor } from "@/components/PatientProfileEditor";
import { StatusBadge } from "@/components/StatusBadge";
import { getPatientAppointmentAnalytics } from "@/lib/actions/analytics.actions";
import { getPatientClinicalData } from "@/lib/actions/clinical.actions";
import { getAvailableDoctors } from "@/lib/actions/doctor-directory.actions";
import { getPatientPortalData } from "@/lib/actions/portal.actions";
import { getMyAppointmentWaitlist } from "@/lib/actions/waitlist.actions";
import { requirePatient } from "@/lib/auth";
import { getClinicSchedulingRules } from "@/lib/clinic-scheduling-rules";
import { appointmentStatusDataByRange, monthlyRecordChartData } from "@/lib/dashboard-analytics";
import { formatDateTime } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function PatientDashboard({
  params,
}: SearchParamProps) {
  const { userId } = await params;
  const account = await requirePatient().catch(() => redirect("/"));

  if (account.$id !== userId) redirect("/");

  const data = await getPatientPortalData();

  if (!data.patient) {
    redirect("/patients/" + account.$id + "/register");
  }

  const [clinicalData, doctorDirectory, schedulingRules, appointmentAnalytics, patientWaitlist] = await Promise.all([
    getPatientClinicalData(),
    getAvailableDoctors(),
    getClinicSchedulingRules(),
    getPatientAppointmentAnalytics(24),
    getMyAppointmentWaitlist(),
  ]);
  const records = clinicalData.records as Array<{
    $id: string;
    title: string;
    category: string;
    originalFileName: string;
    description?: string;
    sharingStatus?: string;
    sharedWithDoctorId?: string;
    sharedWithDoctorName?: string;
    $createdAt: string;
  }>;
  const consultations = clinicalData.consultations as Array<{
    $id: string;
    diagnosis?: string;
    clinicalNotes: string;
    assessment?: string;
    treatmentPlan?: string;
    followUpInstructions?: string;
    status: string;
    signedAt: string;
  }>;
  const vitalReadings = (clinicalData.vitals || []) as Array<{
    $id: string;
    recordedAt: string;
    systolicMmHg?: number;
    diastolicMmHg?: number;
    heartRateBpm?: number;
    respiratoryRatePerMinute?: number;
    oxygenSaturationPercent?: number;
    temperatureTenthsC?: number;
    weightGrams?: number;
    heightMillimetres?: number;
    notes?: string;
  }>;
  const labOrders = (clinicalData.labOrders || []) as Array<{
    $id: string;
    testName: string;
    testCode: string;
    priority: string;
    status: string;
    orderedAt: string;
    collectedAt: string;
    resultEnteredAt: string;
    reviewedAt: string;
    resultReleased: boolean;
    resultSummary?: string;
    resultDetails?: string;
    resultUrgency?: string;
    cancellationReason: string;
  }>;
  const prescriptions = clinicalData.prescriptions as Array<{
    $id: string;
    medicationName: string;
    strength?: string;
    dosage: string;
    route: string;
    frequency: string;
    duration: string;
    quantity: string;
    refills: number;
    instructions?: string;
    status: string;
    prescribedAt: string;
    statusChangedAt?: string;
    statusChangeReason?: string;
  }>;

  const appointments = data.appointments as unknown as Array<{
    $id: string;
    schedule: string | Date;
    status: Status;
    primaryPhysician: string;
    reason: string;
    cancellationReason?: string;
    proposedSchedule?: string | Date | null;
    rescheduleStatus?: string | null;
    rescheduleReason?: string | null;
  }>;

  const upcomingCount = appointments.filter((appointment) => {
    return (
      new Date(String(appointment.schedule)).getTime() >= Date.now() &&
      appointment.status !== "cancelled"
    );
  }).length;

  const analyticsRows = appointmentAnalytics.rows as Array<{ status: string; schedule: string | Date }>;
  const statusDataByRange = appointmentStatusDataByRange(analyticsRows);
  const statusChart = statusDataByRange[6];
  const appointmentTrend = monthlyRecordChartData(analyticsRows, "schedule", 24);

  const activeCount = appointments.filter((appointment) => {
    return appointment.status === "pending" || appointment.status === "scheduled";
  }).length;
  const proposedTimesWaiting = appointments.filter((appointment) => appointment.rescheduleStatus === "doctor_proposed").length;
  const releasedLabResults = labOrders.filter((order) => order.resultReleased).length;
  const patientActions = [
    {
      title: "Appointments & timeline",
      description: proposedTimesWaiting > 0 ? "Your doctor has suggested a new time. Review the proposal before your original booking changes." : "Review upcoming visits, requests, and your appointment timeline.",
      href: "/patients/" + account.$id + "/dashboard/appointments",
      status: proposedTimesWaiting > 0 ? proposedTimesWaiting + " proposal(s) to review" : upcomingCount + " upcoming",
      tone: proposedTimesWaiting > 0 ? "attention" as const : "good" as const,
    },
    {
      title: "Laboratory results",
      description: "Follow ordered tests and review reports after your clinician has released them.",
      href: "#lab-results",
      status: releasedLabResults > 0 ? releasedLabResults + " released result(s)" : labOrders.length + " tracked test(s)",
      tone: releasedLabResults > 0 ? "good" as const : "neutral" as const,
    },
    {
      title: "Health information",
      description: "Keep your allergies, current medicines and relevant medical history up to date for your care team.",
      href: "#health-history",
      status: "Review details",
      tone: "neutral" as const,
    },
    {
      title: "Cancellation waitlist",
      description: "Manage requests for released appointments and respond to time-limited offers without changing an existing booking.",
      href: "/patients/" + account.$id + "/dashboard/appointments#waitlist",
      status: patientWaitlist.ready ? patientWaitlist.entries.filter((entry) => ["waiting", "offered"].includes(String(entry.status))).length + " active request(s)" : "Not available",
      tone: patientWaitlist.ready && patientWaitlist.entries.some((entry) => entry.status === "offered") ? "attention" as const : "neutral" as const,
    },
    {
      title: "Prescriptions",
      description: "Review medicines prescribed by your clinicians and the current status of each medication plan.",
      href: "#prescriptions",
      status: prescriptions.filter((item) => item.status === "active").length + " active plan(s)",
      tone: prescriptions.some((item) => item.status === "active") ? "good" as const : "neutral" as const,
    },
    {
      title: "Medical records",
      description: "Manage documents in your private record and review any sharing permissions you have granted.",
      href: "#medical-records",
      status: records.length + " document(s)",
      tone: "neutral" as const,
    },
    {
      title: "Personal profile",
      description: "Review your contact details and personal information used by your care team.",
      href: "/patients/" + account.$id + "/dashboard/profile",
      status: "Review my details",
      tone: "neutral" as const,
    },
  ];

  return (
    <main className="min-h-screen bg-dark-300 text-white">
      <div className="mx-auto max-w-7xl space-y-8 px-5 py-8 md:p-10">
        <section id="overview" className="flex flex-col justify-between gap-5 md:flex-row md:items-end">
          <div>
            <p className="mb-2 text-sm font-medium uppercase tracking-[0.18em] text-green-400">
              Patient portal
            </p>
            <h1 className="text-3xl font-bold tracking-tight md:text-4xl">
              Welcome back, {data.account.name || "there"}
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-dark-700">
              Keep track of your care, appointments and personal details in one place.
            </p>
          </div>
          <Link
            href={"/patients/" + account.$id + "/new-appointment"}
            className="inline-flex items-center justify-center rounded-xl bg-green-600 px-5 py-3 text-sm font-semibold text-white transition hover:bg-green-500"
          >
            Book an appointment
          </Link>
        </section>

        {!data.ready && (
          <section
            role="status"
            className="rounded-2xl border border-amber-900/70 bg-amber-950/30 p-5"
          >
            <h2 className="font-semibold text-amber-200">
              Appointment data setup required
            </h2>
            <p className="mt-2 text-sm leading-6 text-amber-100/80">
              {data.reason}
            </p>
          </section>
        )}

        <DashboardActionCenter
          title="Your care at a glance"
          description="Your next steps and care information, in one place. Clinical details remain in their existing protected sections below."
          actions={patientActions}
        />

        <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          <article className="rounded-2xl border border-dark-400 bg-dark-200 p-5">
            <p className="text-sm text-dark-700">All appointments</p>
            <p className="mt-3 text-3xl font-bold tabular-nums">{data.totalAppointments}</p>
            <p className="mt-2 text-xs text-dark-700">Requests and confirmed visits</p>
          </article>
          <article className="rounded-2xl border border-dark-400 bg-dark-200 p-5">
            <p className="text-sm text-dark-700">Upcoming appointments</p>
            <p className="mt-3 text-3xl font-bold tabular-nums">{upcomingCount}</p>
            <p className="mt-2 text-xs text-dark-700">Future visits not cancelled</p>
          </article>
          <article className="rounded-2xl border border-dark-400 bg-dark-200 p-5">
            <p className="text-sm text-dark-700">Awaiting or confirmed</p>
            <p className="mt-3 text-3xl font-bold tabular-nums">{activeCount}</p>
            <p className="mt-2 text-xs text-dark-700">Pending and scheduled requests</p>
          </article>
        </section>

        <section aria-label="Clinical care summary" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <article className="rounded-2xl border border-dark-400 bg-dark-200 p-4">
            <p className="text-xs text-dark-600">Active prescriptions</p>
            <p className="mt-2 text-2xl font-bold tabular-nums">{prescriptions.filter((item) => item.status === "active").length}</p>
            <p className="mt-1 text-xs text-dark-700">Current medication plans</p>
          </article>
          <article className="rounded-2xl border border-dark-400 bg-dark-200 p-4">
            <p className="text-xs text-dark-600">Open laboratory orders</p>
            <p className="mt-2 text-2xl font-bold tabular-nums">{labOrders.filter((item) => !["reviewed", "cancelled"].includes(item.status)).length}</p>
            <p className="mt-1 text-xs text-dark-700">Awaiting results or clinician review</p>
          </article>
          <article className="rounded-2xl border border-dark-400 bg-dark-200 p-4">
            <p className="text-xs text-dark-600">Medical documents</p>
            <p className="mt-2 text-2xl font-bold tabular-nums">{records.length}</p>
            <p className="mt-1 text-xs text-dark-700">Private and explicitly shared files</p>
          </article>
          <article className="rounded-2xl border border-dark-400 bg-dark-200 p-4">
            <p className="text-xs text-dark-600">Signed consultations</p>
            <p className="mt-2 text-2xl font-bold tabular-nums">{consultations.filter((item) => item.status === "signed" || item.status === "amended").length}</p>
            <p className="mt-1 text-xs text-dark-700">Clinical visit history</p>
          </article>
        </section>

        {data.ready && (
          <DashboardAnalytics
            title="Your care activity"
            description="A private overview of your appointment outcomes and recent visit activity."
            statusData={statusChart}
            statusDataByRange={statusDataByRange}
            trendTitle="Your appointments by month"
            trendData={appointmentTrend}
            secondaryTrendTitle="Vital readings by month"
            secondaryTrendData={monthlyRecordChartData(vitalReadings, "recordedAt", 24)}
            secondaryTrendNote="Your recorded vital-sign activity in the selected date range."
            statusNote="Based only on appointments associated with your signed-in patient account."
            trendNote={!appointmentAnalytics.ready ? appointmentAnalytics.reason || "Your appointment trend could not be loaded." : appointmentAnalytics.truncated ? "Your 24-month trend is limited to the first 5,000 matching appointments." : "Your 24-month trend uses all matching appointments for your patient account."}
          />
        )}

        <section className="grid gap-6 xl:grid-cols-[minmax(0,1.6fr)_minmax(280px,0.8fr)]">
          <div id="appointments" className="rounded-2xl border border-dark-400 bg-dark-200 p-5 md:p-6">
            <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-xl font-semibold">Your appointments</h2>
                <p className="mt-1 text-sm text-dark-700">Your latest appointment activity.</p>
              </div>
              <Link
                href={"/patients/" + account.$id + "/new-appointment"}
                className="text-sm font-semibold text-green-400 hover:text-green-300"
              >
                Request a visit
              </Link>
            </div>

            {!data.ready ? (
              <div className="rounded-xl border border-dashed border-dark-500 px-5 py-10 text-center">
                <h3 className="font-semibold">Appointment list unavailable</h3>
                <p className="mt-2 text-sm text-dark-700">
                  Your profile is available, but appointment listing cannot be confirmed until the required index is ready.
                </p>
              </div>
            ) : appointments.length === 0 ? (
              <div className="rounded-xl border border-dashed border-dark-500 px-5 py-10 text-center">
                <h3 className="font-semibold">No appointments yet</h3>
                <p className="mt-2 text-sm text-dark-700">
                  Book your first visit and it will appear here.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {appointments.map((appointment) => {
                  const editable =
                    (appointment.status === "pending" || appointment.status === "scheduled") &&
                    new Date(String(appointment.schedule)).getTime() > Date.now();

                  return (
                    <article key={appointment.$id} className="rounded-xl border border-dark-400 bg-dark-300 p-4">
                      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
                        <div className="space-y-2">
                          <div className="flex flex-wrap items-center gap-3">
                            <h3 className="font-semibold">Dr. {appointment.primaryPhysician}</h3>
                            <StatusBadge status={appointment.status} />
                          </div>
                          <p className="text-sm text-dark-700">{formatDateTime(appointment.schedule).dateTime}</p>
                          <p className="text-sm leading-6 text-white">{appointment.reason}</p>
                          {appointment.cancellationReason && (
                            <p className="text-sm text-red-300">
                              Cancellation reason: {appointment.cancellationReason}
                            </p>
                          )}
                        </div>
                      </div>
                      {editable && !["doctor_proposed", "patient_requested"].includes(String(appointment.rescheduleStatus || "")) && <PatientAppointmentControls appointmentId={appointment.$id} timezone={schedulingRules.timezone} />}
                      <PatientAppointmentNegotiation
                        appointmentId={appointment.$id}
                        proposedSchedule={appointment.proposedSchedule}
                        rescheduleStatus={appointment.rescheduleStatus}
                        rescheduleReason={appointment.rescheduleReason}
                        editable={editable}
                        timezone={schedulingRules.timezone}
                      />
                    </article>
                  );
                })}
              </div>
            )}
          </div>

          <aside className="space-y-6">
            <PatientProfileEditor
              patient={data.patient as unknown as {
                name: string;
                email: string;
                phone: string;
                address: string;
                occupation: string;
                emergencyContactName: string;
                emergencyContactNumber: string;
                primaryPhysician: string;
              }}
              doctors={doctorDirectory.doctors}
              doctorDirectoryReady={doctorDirectory.ready}
            />

            <PatientClinicalHistoryEditor
              history={data.patient as unknown as {
                allergies: string;
                currentMedication: string;
                pastMedicalHistory: string;
                familyMedicalHistory: string;
              }}
            />

            <section className="rounded-2xl border border-dark-400 bg-dark-200 p-5 md:p-6">
              <h2 className="text-lg font-semibold">Need help?</h2>
              <p className="mt-2 text-sm leading-6 text-dark-700">
                Contact your care team for questions about your appointments or registration details.
              </p>
              <p className="mt-4 text-xs leading-5 text-dark-600">
                Contact your care team for questions about appointment changes, registration details or information in your health record.
              </p>
            </section>
          </aside>
        </section>
        <section className="rounded-2xl border border-dark-400 bg-dark-200 p-5 md:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-xl font-semibold">Vital signs and observations</h2>
              <p className="mt-1 text-sm text-dark-700">
                Measurements recorded by your care team. This is a history of observations, not an automated interpretation.
              </p>
            </div>
            <span className="text-sm text-dark-600">
              {clinicalData.vitalsReady ? vitalReadings.length + " readings" : "Not configured"}
            </span>
          </div>

          {!clinicalData.ready ? (
            <p role="status" className="mt-4 rounded-xl border border-amber-900/70 bg-amber-950/20 p-4 text-sm leading-6 text-amber-100/80">
              {clinicalData.reason}
            </p>
          ) : !clinicalData.vitalsReady ? (
            <p role="status" className="mt-4 rounded-xl border border-amber-900/70 bg-amber-950/20 p-4 text-sm leading-6 text-amber-100/80">
              Structured observations have not been enabled by this clinic yet. Your existing consultations and medical records remain available.
            </p>
          ) : vitalReadings.length === 0 ? (
            <p className="mt-4 rounded-xl border border-dashed border-dark-500 p-5 text-center text-sm text-dark-700">
              No vital signs or body measurements have been recorded yet.
            </p>
          ) : (
            <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {vitalReadings.map((reading) => (
                <article key={reading.$id} className="rounded-xl border border-dark-400 bg-dark-300 p-4">
                  <p className="text-xs text-dark-600">
                    {new Date(reading.recordedAt).toLocaleString()}
                  </p>
                  <div className="mt-3 grid grid-cols-2 gap-3 text-sm">
                    {reading.systolicMmHg !== undefined && reading.diastolicMmHg !== undefined && (
                      <div>
                        <p className="text-xs text-dark-600">Blood pressure</p>
                        <p className="font-semibold">{reading.systolicMmHg}/{reading.diastolicMmHg} mmHg</p>
                      </div>
                    )}
                    {reading.heartRateBpm !== undefined && (
                      <div>
                        <p className="text-xs text-dark-600">Heart rate</p>
                        <p className="font-semibold">{reading.heartRateBpm} bpm</p>
                      </div>
                    )}
                    {reading.respiratoryRatePerMinute !== undefined && (
                      <div>
                        <p className="text-xs text-dark-600">Respiratory rate</p>
                        <p className="font-semibold">{reading.respiratoryRatePerMinute}/min</p>
                      </div>
                    )}
                    {reading.oxygenSaturationPercent !== undefined && (
                      <div>
                        <p className="text-xs text-dark-600">Oxygen saturation</p>
                        <p className="font-semibold">{reading.oxygenSaturationPercent}%</p>
                      </div>
                    )}
                    {reading.temperatureTenthsC !== undefined && (
                      <div>
                        <p className="text-xs text-dark-600">Temperature</p>
                        <p className="font-semibold">{(reading.temperatureTenthsC / 10).toFixed(1)} °C</p>
                      </div>
                    )}
                    {reading.weightGrams !== undefined && (
                      <div>
                        <p className="text-xs text-dark-600">Weight</p>
                        <p className="font-semibold">{(reading.weightGrams / 1000).toFixed(1)} kg</p>
                      </div>
                    )}
                    {reading.heightMillimetres !== undefined && (
                      <div>
                        <p className="text-xs text-dark-600">Height</p>
                        <p className="font-semibold">{(reading.heightMillimetres / 10).toFixed(1)} cm</p>
                      </div>
                    )}
                  </div>
                  {reading.notes && (
                    <p className="mt-3 whitespace-pre-wrap text-xs leading-5 text-dark-700">{reading.notes}</p>
                  )}
                </article>
              ))}
            </div>
          )}

          <p className="mt-4 text-xs leading-5 text-dark-600">
            Measurements are recorded observations. They are not a diagnosis and should be discussed with your clinician, who can explain them in the context of your health and care plan.
          </p>
        </section>

        <section id="lab-results" className="rounded-2xl border border-dark-400 bg-dark-200 p-5 md:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-xl font-semibold">Laboratory tests and results</h2>
              <p className="mt-1 text-sm text-dark-700">
                Track tests ordered by your care team. Full report details appear only after your ordering doctor has reviewed them.
              </p>
            </div>
            <span className="text-sm text-dark-600">
              {clinicalData.labOrdersReady ? labOrders.length + " tests" : "Not configured"}
            </span>
          </div>

          {!clinicalData.ready ? (
            <p role="status" className="mt-4 rounded-xl border border-amber-900/70 bg-amber-950/20 p-4 text-sm text-amber-100/80">
              {clinicalData.reason}
            </p>
          ) : !clinicalData.labOrdersReady ? (
            <p role="status" className="mt-4 rounded-xl border border-amber-900/70 bg-amber-950/20 p-4 text-sm text-amber-100/80">
              Laboratory tracking has not been enabled by this clinic yet. Your existing clinical records remain available.
            </p>
          ) : labOrders.length === 0 ? (
            <p className="mt-4 rounded-xl border border-dashed border-dark-500 p-5 text-center text-sm text-dark-700">
              No laboratory tests have been ordered yet.
            </p>
          ) : (
            <div className="mt-4 space-y-3">
              {labOrders.map((order) => (
                <article key={order.$id} className="rounded-xl border border-dark-400 bg-dark-300 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h3 className="font-semibold">{order.testName}</h3>
                      {order.testCode && (
                        <p className="mt-1 text-xs text-dark-600">Code: {order.testCode}</p>
                      )}
                      <p className="mt-1 text-xs text-dark-600">
                        Ordered {new Date(order.orderedAt).toLocaleDateString()}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <span className="rounded-full border border-dark-500 px-3 py-1 text-xs capitalize text-dark-600">
                        {order.status.replaceAll("_", " ")}
                      </span>
                      <span className={
                        "rounded-full border px-3 py-1 text-xs capitalize " +
                        (order.priority === "urgent"
                          ? "border-amber-700 bg-amber-950/20 text-amber-200"
                          : "border-dark-500 text-dark-600")
                      }>
                        {order.priority}
                      </span>
                    </div>
                  </div>

                  {order.status === "cancelled" ? (
                    <p className="mt-3 text-sm text-dark-700">
                      This test was cancelled. {order.cancellationReason}
                    </p>
                  ) : order.resultReleased ? (
                    <div className="mt-4 space-y-3 border-t border-dark-400 pt-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h4 className="text-sm font-semibold">Reviewed laboratory report</h4>
                        {order.resultUrgency === "urgent" && (
                          <span className="rounded-full border border-amber-700 bg-amber-950/20 px-3 py-1 text-xs font-semibold text-amber-200">
                            Laboratory marked urgent
                          </span>
                        )}
                      </div>
                      <p className="text-sm font-semibold">{order.resultSummary}</p>
                      <p className="whitespace-pre-wrap text-sm leading-6 text-white">{order.resultDetails}</p>
                      <p className="text-xs text-dark-600">
                        Reviewed {order.reviewedAt ? new Date(order.reviewedAt).toLocaleString() : "by your ordering doctor"}
                      </p>
                    </div>
                  ) : (
                    <p className="mt-3 rounded-lg border border-dark-400 bg-dark-200 p-3 text-sm leading-5 text-dark-700">
                      {order.status === "requested"
                        ? "Your test has been ordered and is awaiting sample collection."
                        : order.status === "collected"
                          ? "Your sample has been collected and is awaiting processing."
                          : order.status === "processing"
                            ? "Your sample is being processed by the laboratory."
                            : "The report has been entered and is awaiting review by your ordering doctor. It is not available to view yet."}
                    </p>
                  )}
                </article>
              ))}
            </div>
          )}

          <p className="mt-4 text-xs leading-5 text-dark-600">
            An “urgent” label reflects the laboratory workflow flag and is not a diagnosis or an interpretation. Contact your care team to understand a report or any next steps.
          </p>
        </section>

        <section className="rounded-2xl border border-dark-400 bg-dark-200 p-5 md:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-xl font-semibold">Consultation history</h2>
              <p className="mt-1 text-sm text-dark-700">
                Signed consultation notes from your care team.
              </p>
            </div>
            <span className="text-sm text-dark-600">{consultations.length} notes</span>
          </div>
          {!clinicalData.ready ? (
            <p className="mt-4 rounded-xl border border-amber-900/70 bg-amber-950/30 p-4 text-sm leading-6 text-amber-100/80">
              {clinicalData.reason}
            </p>
          ) : consultations.length === 0 ? (
            <p className="mt-4 rounded-xl border border-dashed border-dark-500 p-5 text-center text-sm text-dark-700">
              Signed consultation notes will appear here after your visit.
            </p>
          ) : (
            <div className="mt-4 space-y-3">
              {consultations.map((consultation) => (
                <article key={consultation.$id} className="rounded-xl border border-dark-400 bg-dark-300 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-semibold">
                      {consultation.diagnosis || "Consultation note"}
                    </h3>
                    <span className="rounded-full bg-green-950 px-3 py-1 text-xs capitalize text-green-300">
                      {consultation.status}
                    </span>
                  </div>
                  <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-white">
                    {consultation.clinicalNotes}
                  </p>
                  {consultation.assessment && (
                    <div className="mt-3">
                      <p className="text-xs font-semibold uppercase tracking-wide text-dark-600">Assessment</p>
                      <p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-dark-700">{consultation.assessment}</p>
                    </div>
                  )}
                  {consultation.treatmentPlan && (
                    <div className="mt-3">
                      <p className="text-xs font-semibold uppercase tracking-wide text-dark-600">Treatment plan</p>
                      <p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-dark-700">{consultation.treatmentPlan}</p>
                    </div>
                  )}
                  {consultation.followUpInstructions && (
                    <div className="mt-3">
                      <p className="text-xs font-semibold uppercase tracking-wide text-dark-600">Follow-up</p>
                      <p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-dark-700">{consultation.followUpInstructions}</p>
                    </div>
                  )}
                  <p className="mt-3 text-xs text-dark-600">
                    Signed {new Date(consultation.signedAt).toLocaleDateString()}
                  </p>
                </article>
              ))}
            </div>
          )}
        </section>

        <section className="grid gap-6 xl:grid-cols-2">
          <div id="medical-records" className="space-y-4 rounded-2xl border border-dark-400 bg-dark-200 p-5 md:p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-xl font-semibold">Medical records</h2>
                <p className="mt-1 text-sm text-dark-700">
                  Documents securely linked to your patient profile.
                </p>
              </div>
              <span className="text-sm text-dark-600">{records.length} records</span>
            </div>

            {!clinicalData.ready ? (
              <p className="rounded-xl border border-amber-900/70 bg-amber-950/30 p-4 text-sm leading-6 text-amber-100/80">
                {clinicalData.reason}
              </p>
            ) : (
              <>
                {records.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-dark-500 p-5 text-center text-sm text-dark-700">
                    No medical documents have been uploaded yet.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {records.map((record) => (
                      <article key={record.$id} className="rounded-xl border border-dark-400 bg-dark-300 p-4">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="min-w-0">
                            <h3 className="font-semibold">{record.title}</h3>
                            <p className="mt-1 text-xs capitalize text-dark-600">
                              {record.category.replaceAll("_", " ")} · {new Date(record.$createdAt).toLocaleDateString()}
                            </p>
                            {record.description && (
                              <p className="mt-2 text-sm leading-5 text-dark-700">{record.description}</p>
                            )}
                          </div>
                          <a
                            href={"/api/medical-records/" + encodeURIComponent(record.$id) + "/download"}
                            className="shrink-0 rounded-lg border border-dark-500 px-3 py-2 text-xs font-semibold text-green-300 hover:border-green-500"
                          >
                            Download
                          </a>
                        </div>
                        <MedicalRecordSharingControl
                          recordId={record.$id}
                          sharingStatus={record.sharingStatus}
                          sharedWithDoctorId={record.sharedWithDoctorId}
                          sharedWithDoctorName={record.sharedWithDoctorName}
                          primaryDoctorId={String((data.patient as unknown as { primaryDoctorId?: string }).primaryDoctorId || "")}
                          primaryDoctorName={String((data.patient as unknown as { primaryPhysician?: string }).primaryPhysician || "")}
                          sharingReady={clinicalData.sharingReady}
                        />
                      </article>
                    ))}
                  </div>
                )}
                {!clinicalData.sharingReady && (
                  <p role="status" className="rounded-lg border border-amber-900/70 bg-amber-950/20 p-3 text-sm leading-5 text-amber-100/80">
                    Document sharing is not configured yet. You can still upload private medical documents; the clinic must complete the reviewed sharing migration before you can share them with a physician.
                  </p>
                )}
                <MedicalRecordUploadForm allowPatientSharing={clinicalData.sharingReady} />
              </>
            )}
          </div>

          <div id="prescriptions" className="space-y-4 rounded-2xl border border-dark-400 bg-dark-200 p-5 md:p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-xl font-semibold">Prescriptions</h2>
                <p className="mt-1 text-sm text-dark-700">
                  Medicines prescribed by your CarePulse clinicians.
                </p>
              </div>
              <span className="text-sm text-dark-600">{prescriptions.length} prescriptions</span>
            </div>

            {!clinicalData.ready ? (
              <p className="rounded-xl border border-amber-900/70 bg-amber-950/30 p-4 text-sm leading-6 text-amber-100/80">
                {clinicalData.reason}
              </p>
            ) : prescriptions.length === 0 ? (
              <p className="rounded-xl border border-dashed border-dark-500 p-5 text-center text-sm text-dark-700">
                No prescriptions have been issued yet.
              </p>
            ) : (
              <div className="space-y-3">
                {prescriptions.map((prescription) => (
                  <article key={prescription.$id} className="rounded-xl border border-dark-400 bg-dark-300 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="font-semibold">{prescription.medicationName}</h3>
                      <span
                        className={
                          "rounded-full border px-3 py-1 text-xs capitalize " +
                          (prescription.status === "active"
                            ? "border-green-800 bg-green-950 text-green-300"
                            : prescription.status === "completed"
                              ? "border-dark-500 bg-dark-400 text-dark-600"
                              : prescription.status === "discontinued"
                                ? "border-red-800 bg-red-950 text-red-200"
                                : "border-dark-500 bg-dark-400 text-dark-700")
                        }
                      >
                        {prescription.status}
                      </span>
                    </div>
                    <p className="mt-2 text-sm text-dark-700">
                      {[prescription.strength, prescription.dosage, prescription.route].filter(Boolean).join(" · ")}
                    </p>
                    <dl className="mt-3 grid grid-cols-2 gap-3 text-xs">
                      <div><dt className="text-dark-600">Frequency</dt><dd className="mt-1 text-white">{prescription.frequency}</dd></div>
                      <div><dt className="text-dark-600">Duration</dt><dd className="mt-1 text-white">{prescription.duration}</dd></div>
                      <div><dt className="text-dark-600">Quantity</dt><dd className="mt-1 text-white">{prescription.quantity}</dd></div>
                      <div><dt className="text-dark-600">Refills</dt><dd className="mt-1 text-white">{prescription.refills}</dd></div>
                    </dl>
                    {prescription.instructions && (
                      <p className="mt-3 text-sm leading-5 text-dark-700">{prescription.instructions}</p>
                    )}
                    <p className="mt-3 text-xs text-dark-600">
                      Issued {new Date(prescription.prescribedAt).toLocaleDateString()}
                    </p>
                    {prescription.statusChangeReason && (
                      <p className="mt-2 rounded-lg border border-dark-500 bg-dark-400 p-3 text-xs leading-5 text-dark-700">
                        Status updated
                        {prescription.statusChangedAt
                          ? " " + new Date(prescription.statusChangedAt).toLocaleDateString()
                          : ""}
                        : {prescription.statusChangeReason}
                      </p>
                    )}
                  </article>
                ))}
              </div>
            )}
          </div>
        </section>

      </div>
    </main>
  );
}
