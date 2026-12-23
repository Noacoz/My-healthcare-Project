import { env as runtimeEnv } from "node:process";

import { notFound } from "next/navigation";

import { DoctorIntelligenceWidgets } from "@/components/clinical-intelligence/DoctorIntelligenceWidgets";
import { PatientIntelligenceWidgets } from "@/components/clinical-intelligence/PatientIntelligenceWidgets";
import {
  buildDoctorDayAtAGlance,
  buildLabReviewQueue,
  buildMinimalCalendarEvent,
  buildPatientNextStep,
  buildPrescriptionReconciliationAlerts,
  buildRefillDueAlerts,
  countUnsignedNotes,
  normalizeServicePreparationChecklist,
  projectReleasedLabResults,
  rankSmartSlotSuggestions,
} from "@/lib/clinical-intelligence.mjs";

export const dynamic = "force-dynamic";

export default async function ClinicalIntelligenceFixturePage({
  searchParams,
}: {
  searchParams: Promise<{ theme?: string }>;
}) {
  const fixtureFlagName = ["CAREPULSE", "FIXTURE", "PREVIEW", "ENABLED"].join("_");
  if (runtimeEnv[fixtureFlagName] !== "true") notFound();

  const params = await searchParams;
  const theme = params.theme === "dark" ? "dark" : "light";
  const now = new Date("2026-12-25T01:00:00.000Z");

  const doctorAppointments = [
    { $id: "fixture-appointment-1", doctorId: "doctor-fixture", schedule: "2026-12-25T06:00:00.000Z", durationMinutes: 30, status: "scheduled" },
    { $id: "fixture-appointment-2", doctorId: "doctor-fixture", schedule: "2026-12-25T06:40:00.000Z", durationMinutes: 30, status: "pending" },
    { $id: "fixture-appointment-3", doctorId: "doctor-fixture", schedule: "2026-12-25T07:05:00.000Z", durationMinutes: 30, status: "scheduled" },
  ];
  const days = buildDoctorDayAtAGlance({
    now,
    timezone: "Africa/Nairobi",
    bufferMinutes: 15,
    appointments: doctorAppointments,
    availabilityWindows: [
      { startAt: "2026-12-25T05:30:00.000Z", endAt: "2026-12-25T09:00:00.000Z", status: "available" },
    ],
  });
  const labQueue = buildLabReviewQueue([
    { $id: "fixture-lab-1", testName: "Fixture urgent test", status: "result_ready", priority: "urgent", resultEnteredAt: "2026-12-24T23:30:00.000Z" },
    { $id: "fixture-lab-2", testName: "Fixture routine test", status: "result_ready", priority: "routine", resultEnteredAt: "2026-12-23T23:00:00.000Z" },
  ], { now });
  const reconciliationAlerts = buildPrescriptionReconciliationAlerts([
    { $id: "fixture-prescription-1", doctorId: "doctor-fixture", appointmentId: "fixture-completed", status: "active", medicationName: "Fixture medication" },
  ], [
    { $id: "fixture-completed", doctorId: "doctor-fixture", schedule: "2026-12-24T08:00:00.000Z", status: "completed" },
  ], { doctorId: "doctor-fixture", now });
  const unsignedNotesCount = countUnsignedNotes([{ status: "signed" }, { status: "draft" }]);

  const nextStep = buildPatientNextStep({
    appointments: [{ status: "scheduled", schedule: "2026-12-26T08:00:00.000Z" }],
    labOrders: [],
    waitlistEntries: [],
    now,
  });
  const slots = rankSmartSlotSuggestions([
    { id: "fixture-slot-1", doctorId: "doctor-a", doctorName: "Dr Fixture A", startAt: "2026-12-25T08:00:00.000Z", durationMinutes: 30, patientId: "NEVER_RETURN_THIS" },
    { id: "fixture-slot-2", doctorId: "doctor-b", doctorName: "Dr Fixture B", startAt: "2026-12-25T06:30:00.000Z", durationMinutes: 30 },
  ], { previousDoctorId: "doctor-a", preferredTimeOfDay: "morning", timezone: "Africa/Nairobi", now });
  const checklist = normalizeServicePreparationChecklist([
    { title: "Bring your referral", instructions: "Bring the referral letter supplied by your clinic." },
    { title: "Arrive early", instructions: "Allow time for registration before your appointment." },
  ]);
  const releasedResults = projectReleasedLabResults([
    { $id: "fixture-result-1", testCode: "FIXTURE-01", testName: "Fixture laboratory result", status: "reviewed", resultReleased: true, reviewedByUserId: "fixture-clinician", reviewedAt: "2026-12-24T10:00:00.000Z", resultSummary: "Synthetic result for layout testing." },
  ], {
    referenceRanges: { "FIXTURE-01": "Synthetic reference interval" },
    approvedExplanations: { "FIXTURE-01": "Static example copy supplied for the fixture preview only." },
  });
  const refillAlerts = buildRefillDueAlerts([
    { $id: "fixture-refill-1", medicationName: "Fixture medication", status: "active", refillDueAt: "2026-12-26T00:00:00.000Z" },
  ], { now });
  const calendarIcs = buildMinimalCalendarEvent({
    id: "fixture-appointment",
    startAt: "2026-12-26T08:00:00.000Z",
    durationMinutes: 30,
    location: "Fixture Clinic, Room 2",
  }) || "";

  const shell = theme === "dark"
    ? "min-h-screen bg-slate-950 text-slate-100"
    : "min-h-screen bg-slate-100 text-slate-900";

  return (
    <div data-theme={theme} className={shell}>
      <main className="mx-auto max-w-7xl space-y-8 px-4 py-8 sm:px-6 lg:px-8">
        <header className="space-y-2">
          <p className={"text-sm font-semibold uppercase tracking-wider " + (theme === "dark" ? "text-emerald-300" : "text-emerald-700")}>CarePulse · fixture preview</p>
          <h1 className="text-3xl font-bold tracking-tight">Clinical intelligence widgets</h1>
          <p className={"max-w-3xl text-sm leading-6 " + (theme === "dark" ? "text-slate-300" : "text-slate-600")}>
            Synthetic data only. This preview is disabled unless the CI-only fixture flag is explicitly enabled.
            It does not connect to Appwrite, patient records, or external AI.
          </p>
        </header>

        <section aria-labelledby="doctor-fixtures" className="space-y-4">
          <div>
            <h2 id="doctor-fixtures" className="text-xl font-semibold">Doctor workspace</h2>
            <p className={"mt-1 text-sm " + (theme === "dark" ? "text-slate-300" : "text-slate-600")}>Operational schedule, results queue, and reconciliation fixtures.</p>
          </div>
          <DoctorIntelligenceWidgets
            days={days}
            labQueue={labQueue}
            reconciliationAlerts={reconciliationAlerts}
            unsignedNotesCount={unsignedNotesCount}
            timezone="Africa/Nairobi"
            theme={theme}
          />
        </section>

        <section aria-labelledby="patient-fixtures" className="space-y-4">
          <div>
            <h2 id="patient-fixtures" className="text-xl font-semibold">Patient workspace</h2>
            <p className={"mt-1 text-sm " + (theme === "dark" ? "text-slate-300" : "text-slate-600")}>Next step, booking suggestions, preparation, released results, and calendar fixtures.</p>
          </div>
          <PatientIntelligenceWidgets
            nextStep={nextStep}
            slots={slots}
            checklist={checklist}
            releasedResults={releasedResults}
            refillAlerts={refillAlerts}
            calendarIcs={calendarIcs}
            theme={theme}
          />
        </section>

        <footer className={"border-t pt-4 text-xs " + (theme === "dark" ? "border-slate-700 text-slate-300" : "border-slate-300 text-slate-600")}>
          Not a clinical record or medical advice. All names, results, appointments and medication references are synthetic fixtures.
        </footer>
      </main>
    </div>
  );
}
