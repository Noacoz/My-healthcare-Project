import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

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
} from "../lib/clinical-intelligence.mjs";

const now = new Date("2026-12-25T01:00:00.000Z");
const day = buildDoctorDayAtAGlance({
  now,
  timezone: "Africa/Nairobi",
  bufferMinutes: 15,
  appointments: [
    { $id: "a1", schedule: "2026-12-25T06:00:00.000Z", durationMinutes: 30, status: "scheduled", patientName: "MUST_NOT_LEAK" },
    { $id: "a2", schedule: "2026-12-25T06:40:00.000Z", durationMinutes: 30, status: "pending" },
    { $id: "a3", schedule: "2026-12-25T07:05:00.000Z", durationMinutes: 30, status: "scheduled" },
    { $id: "a4", schedule: "2026-12-25T07:45:00.000Z", durationMinutes: 30, status: "scheduled" },
    { $id: "cancelled", schedule: "2026-12-25T08:30:00.000Z", durationMinutes: 30, status: "cancelled" },
  ],
  availabilityWindows: [
    { startAt: "2026-12-25T05:30:00.000Z", endAt: "2026-12-25T09:00:00.000Z", status: "available" },
  ],
});
assert.equal(day.length, 1);
assert.equal(day[0].date, "2026-12-25");
assert.equal(day[0].appointmentCount, 4);
assert.equal(day[0].conflictCount, 1);
assert.equal(day[0].shortBufferCount, 2);
assert.equal(day[0].gapCount, 4);
assert.deepEqual(day[0].gaps.map((gap) => gap.durationMinutes), [30, 10, 10, 45]);
assert.equal(JSON.stringify(day).includes("MUST_NOT_LEAK"), false);
assert.equal(JSON.stringify(day).includes("a1"), false);

const labQueue = buildLabReviewQueue([
  { $id: "routine-old", testName: "Routine", status: "result_ready", priority: "routine", resultEnteredAt: "2026-12-23T23:00:00.000Z" },
  { $id: "urgent-new", testName: "Urgent", status: "result_ready", priority: "urgent", resultEnteredAt: "2026-12-24T23:30:00.000Z" },
  { $id: "not-ready", testName: "Not ready", status: "processing", priority: "urgent", resultEnteredAt: "2026-12-22T00:00:00.000Z" },
], { now, overdueAfterMs: 24 * 60 * 60 * 1000 });
assert.deepEqual(labQueue.orders.map((item) => item.id), ["urgent-new", "routine-old"]);
assert.equal(labQueue.awaitingReviewCount, 2);
assert.equal(labQueue.urgentCount, 1);
assert.equal(labQueue.overdueCount, 1);

const reconciliation = buildPrescriptionReconciliationAlerts([
  { $id: "p1", doctorId: "doctor-a", appointmentId: "done", status: "active", medicationName: "Fixture medicine" },
  { $id: "p2", doctorId: "doctor-a", appointmentId: "future", status: "active" },
  { $id: "p3", doctorId: "doctor-b", appointmentId: "done", status: "active" },
  { $id: "p4", doctorId: "doctor-a", appointmentId: "done", status: "completed" },
], [
  { $id: "done", doctorId: "doctor-a", schedule: "2026-12-24T09:00:00.000Z", status: "completed" },
  { $id: "future", doctorId: "doctor-a", schedule: "2026-12-26T09:00:00.000Z", status: "scheduled" },
], { doctorId: "doctor-a", now });
assert.equal(reconciliation.length, 1);
assert.equal(reconciliation[0].prescriptionId, "p1");
assert.equal(reconciliation[0].status, "review_required");

assert.equal(countUnsignedNotes([
  { status: "signed" }, { status: "amended" }, { status: "draft" }, { status: "unsigned" },
]), 2);

assert.equal(buildPatientNextStep({
  appointments: [{ status: "scheduled", rescheduleStatus: "doctor_proposed" }],
  waitlistEntries: [{ status: "offered" }],
  now,
}).key, "review_proposed_time");
assert.equal(buildPatientNextStep({
  appointments: [],
  waitlistEntries: [{ status: "offered" }],
  now,
}).key, "respond_to_waitlist_offer");
assert.equal(buildPatientNextStep({
  appointments: [{ status: "scheduled", schedule: "2026-12-26T08:00:00.000Z" }],
  now,
}).key, "prepare_for_visit");

const slots = rankSmartSlotSuggestions([
  { id: "soonest", doctorId: "doctor-b", startAt: "2026-12-25T07:00:00.000Z", patientId: "MUST_NOT_LEAK" },
  { id: "same-doctor-later", doctorId: "doctor-a", startAt: "2026-12-25T10:00:00.000Z" },
  { id: "preferred-time", doctorId: "doctor-c", startAt: "2026-12-25T06:30:00.000Z" },
], {
  previousDoctorId: "doctor-a",
  preferredTimeOfDay: "morning",
  timezone: "Africa/Nairobi",
  now,
});
assert.equal(slots[0].id, "same-doctor-later");
assert.ok(slots[0].matchReasons.includes("same_doctor"));
assert.ok(slots.every((slot) => Date.parse(slot.startAt) > now.getTime()));
assert.ok(slots.every((slot) => !("patientId" in slot)));

const checklist = normalizeServicePreparationChecklist([
  { title: "  Arrive early  ", instructions: "  Bring your referral letter.  " },
  { title: "", instructions: "No title" },
  { title: "Invalid", instructions: "   " },
  "not an object",
]);
assert.deepEqual(checklist, [{
  title: "Arrive early",
  instructions: "Bring your referral letter.",
}]);

const released = projectReleasedLabResults([
  { $id: "released", testCode: "T1", testName: "Fixture test", status: "reviewed", resultReleased: true, reviewedByUserId: "clinician-fixture", reviewedAt: "2026-12-24T10:00:00.000Z", resultSummary: "Fixture summary" },
  { $id: "not-reviewed", testCode: "T2", status: "result_ready", resultReleased: false, reviewedAt: "" },
  { $id: "missing-reviewer", testCode: "T3", status: "reviewed", resultReleased: true, reviewedByUserId: "", reviewedAt: "2026-12-24T10:00:00.000Z" },
], {
  referenceRanges: { T1: "Fixture range only" },
  approvedExplanations: { T1: "Static clinician-approved fixture explanation." },
});
assert.equal(released.length, 1);
assert.equal(released[0].referenceRange, "Fixture range only");
assert.equal(released[0].approvedExplanation, "Static clinician-approved fixture explanation.");

const refillAlerts = buildRefillDueAlerts([
  { $id: "due", medicationName: "Fixture medicine", status: "active", refillDueAt: "2026-12-26T00:00:00.000Z" },
  { $id: "unknown", medicationName: "No date", status: "active", duration: "30 days", quantity: "30" },
  { $id: "inactive", medicationName: "Inactive", status: "completed", refillDueAt: "2026-12-25T00:00:00.000Z" },
], { now });
assert.deepEqual(refillAlerts.map((item) => item.id), ["due"]);

const calendar = buildMinimalCalendarEvent({
  startAt: "2026-12-25T06:00:00.000Z",
  durationMinutes: 30,
  location: "Clinic, Room 2",
});
assert.ok(calendar.includes("SUMMARY:CarePulse appointment"));
assert.ok(calendar.includes("LOCATION:Clinic\\, Room 2"));
assert.ok(calendar.includes("DTSTART:20261225T060000Z"));
assert.ok(!calendar.includes("diagnosis"));
assert.ok(!calendar.includes("patient"));
assert.ok(!calendar.includes("clinical"));

const moduleSource = await readFile(new URL("../lib/clinical-intelligence.mjs", import.meta.url), "utf8");
assert.doesNotMatch(moduleSource, /node-appwrite|server-only|process\.env|fetch\(|https?:\/\//);
assert.doesNotMatch(moduleSource, /patientName|patientId|clinicalNotes|diagnosis/);

console.log("Phase 3 clinical intelligence fixture logic passed; no Appwrite access or PHI is used.");
