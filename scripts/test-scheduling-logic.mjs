import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import ts from "typescript";

async function loadTypeScriptModule(relativePath) {
  const source = await readFile(new URL("../" + relativePath, import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
    },
  });
  return import("data:text/javascript;base64," + Buffer.from(compiled.outputText).toString("base64"));
}

const { generateBookableSlots } = await loadTypeScriptModule("lib/availability-slots.ts");
const { parseDateTimeLocalInTimeZone, formatInTimeZone, getSupportedTimeZones, getTimeZoneOffsetLabel } = await loadTypeScriptModule("lib/timezone.ts");
const { buildOtpRateLimitRowId, evaluateOtpRateLimit, evaluateOtpVerificationAttempt } = await loadTypeScriptModule("lib/otp-rate-limit.ts");
const { isE164PhoneNumber } = await loadTypeScriptModule("lib/e164-phone.ts");
const { isAuthorizedCronRequest } = await loadTypeScriptModule("lib/cron-auth.ts");
const { getReminderAppointmentWindow, decideReminderClaim, getReminderRunHealth } = await loadTypeScriptModule("lib/reminder-scheduler-logic.ts");
const { canDoctorAccessMedicalRecord, decideMedicalRecordSharingTransition } = await loadTypeScriptModule("lib/clinical-record-access.ts");
const { validateVitalMeasurementCombination } = await loadTypeScriptModule("lib/vital-signs.ts");
const { decidePrescriptionStatusTransition } = await loadTypeScriptModule("lib/prescription-reconciliation.ts");
const { decideLabOrderProgress, canPatientViewLabResult, canDoctorReviewLabResult } = await loadTypeScriptModule("lib/lab-workflow.ts");
const { appointmentStatusChartData, appointmentStatusFromRows, appointmentStatusDataByRange, weekdayAppointmentDataByRange, departmentServiceChartData, monthlyRecordChartData } = await loadTypeScriptModule("lib/dashboard-analytics.ts");
const { CAREPULSE_ROLES, getCarePulseRolePermissions, hasCarePulsePermission } = await loadTypeScriptModule("lib/iam.ts");
const { matchesAppwriteColumnType } = await loadTypeScriptModule("lib/appwrite-schema.ts");

assert.equal(
  matchesAppwriteColumnType({ type: "string", format: "enum" }, "enum"),
  true,
  "Appwrite's live TablesDB enum metadata uses type=string and format=enum",
);
assert.equal(
  matchesAppwriteColumnType({ type: "enum" }, "enum"),
  true,
  "enum columns represented by the explicit enum type remain supported",
);
assert.equal(
  matchesAppwriteColumnType({ type: "string" }, "enum"),
  false,
  "ordinary string columns must not pass an enum schema check",
);
assert.equal(
  matchesAppwriteColumnType({ type: "varchar" }, "varchar"),
  true,
  "ordinary Appwrite column types must still match exactly",
);


for (const number of [
  "+254712345678",
  "+14155552671",
  "+442079460123",
  "+1234567",
  "+123456789012345",
]) {
  assert.equal(isE164PhoneNumber(number), true, "valid E.164 number should be accepted: " + number);
}
for (const number of [
  "",
  "letters",
  "254712345678",
  "+0123456789",
  "+254712345678901234",
  "+254 712 345 678",
]) {
  assert.equal(isE164PhoneNumber(number), false, "invalid E.164 number should be rejected: " + number);
}

const now = Date.parse("2026-12-16T08:00:00.000Z");
const rules = {
  timezone: "Africa/Nairobi",
  minNoticeMinutes: 0,
  maxAdvanceDays: 365,
  slotIntervalMinutes: 30,
  bufferMinutes: 0,
  maxDailyAppointments: 0,
};
const window = {
  $id: "window-1",
  startAt: "2026-12-16T09:00:00.000Z",
  endAt: "2026-12-16T12:00:00.000Z",
};
const base = {
  availableWindows: [window],
  unavailableWindows: [],
  doctorAppointments: [],
  patientAppointments: [],
  timezone: "Africa/Nairobi",
  durationMinutes: 30,
  rules,
  now,
};

let result = generateBookableSlots(base);
assert.equal(result.slots.length, 6);
assert.equal(result.slots[0].startAt, "2026-12-16T09:00:00.000Z");
assert.equal(result.slots[0].endAt, "2026-12-16T09:30:00.000Z");

result = generateBookableSlots({
  ...base,
  doctorAppointments: [{ schedule: "2026-12-16T09:30:00.000Z", durationMinutes: 30 }],
});
assert.equal(result.slots.length, 5, "doctor overlap removes the conflicting slot");

result = generateBookableSlots({
  ...base,
  patientAppointments: [{ schedule: "2026-12-16T10:00:00.000Z", durationMinutes: 30 }],
});
assert.equal(result.slots.length, 5, "patient overlap removes the conflicting slot");

result = generateBookableSlots({
  ...base,
  unavailableWindows: [{
    $id: "block",
    startAt: "2026-12-16T10:30:00.000Z",
    endAt: "2026-12-16T11:00:00.000Z",
  }],
});
assert.equal(result.slots.length, 5, "unavailable windows block candidate slots");

result = generateBookableSlots({
  ...base,
  rules: { ...rules, bufferMinutes: 15 },
  doctorAppointments: [{ schedule: "2026-12-16T09:30:00.000Z", durationMinutes: 30 }],
});
assert.equal(result.slots.some(slot => slot.startAt === "2026-12-16T09:00:00.000Z"), false);
assert.equal(result.slots.some(slot => slot.startAt === "2026-12-16T10:00:00.000Z"), false);

result = generateBookableSlots({
  ...base,
  rules: { ...rules, maxDailyAppointments: 1 },
  doctorAppointments: [{ schedule: "2026-12-16T08:00:00.000Z", durationMinutes: 30 }],
});
assert.equal(result.slots.length, 0, "daily cap blocks further slots");

result = generateBookableSlots({
  ...base,
  rules: { ...rules, minNoticeMinutes: 90 },
});
assert.equal(result.slots[0].startAt, "2026-12-16T09:30:00.000Z");

result = generateBookableSlots({ ...base, maxSlots: 2 });
assert.deepEqual(
  result.slots.map(slot => slot.startAt),
  ["2026-12-16T09:00:00.000Z", "2026-12-16T09:30:00.000Z"],
);
assert.equal(result.truncated, true);

const lateWindow = { ...window, $id: "late", startAt: "2026-12-16T10:00:00.000Z", endAt: "2026-12-16T12:00:00.000Z" };
const earlyWindow = { ...window, $id: "early", startAt: "2026-12-16T09:00:00.000Z", endAt: "2026-12-16T10:00:00.000Z" };
result = generateBookableSlots({ ...base, availableWindows: [lateWindow, earlyWindow] });
assert.deepEqual(
  result.slots.map(slot => slot.startAt),
  [
    "2026-12-16T09:00:00.000Z",
    "2026-12-16T09:30:00.000Z",
    "2026-12-16T10:00:00.000Z",
    "2026-12-16T10:30:00.000Z",
    "2026-12-16T11:00:00.000Z",
    "2026-12-16T11:30:00.000Z",
  ],
  "unsorted windows still return chronological slots",
);

const overlapA = { ...window, $id: "A", startAt: "2026-12-16T09:00:00.000Z", endAt: "2026-12-16T11:00:00.000Z" };
const overlapB = { ...window, $id: "B", startAt: "2026-12-16T10:00:00.000Z", endAt: "2026-12-16T12:00:00.000Z" };
result = generateBookableSlots({ ...base, availableWindows: [overlapB, overlapA] });
assert.equal(result.slots.length, 6, "overlapping windows do not duplicate slots");
assert.equal(new Set(result.slots.map(slot => slot.startAt)).size, 6);

result = generateBookableSlots({ ...base, maxCandidateChecks: 1 });
assert.equal(result.slots.length, 1);
assert.equal(result.truncated, true, "bounded scans report incomplete coverage");

result = generateBookableSlots({ ...base, rules: { ...rules, maxAdvanceDays: 0 } });
assert.equal(result.slots.length, 0, "invalid zero-day booking horizon yields no slots");

const fiveMinuteRules = { ...rules, slotIntervalMinutes: 5 };
result = generateBookableSlots({
  ...base,
  rules: fiveMinuteRules,
  durationMinutes: 5,
  availableWindows: [{
    $id: "five-minute",
    startAt: "2026-12-16T09:02:00.000Z",
    endAt: "2026-12-16T09:22:00.000Z",
  }],
});
assert.deepEqual(
  result.slots.map(slot => slot.startAt),
  ["2026-12-16T09:05:00.000Z", "2026-12-16T09:10:00.000Z", "2026-12-16T09:15:00.000Z"],
  "five-minute interval alignment is respected",
);

const nairobi = parseDateTimeLocalInTimeZone("2026-12-16T12:00", "Africa/Nairobi");
assert.equal(nairobi?.toISOString(), "2026-12-16T09:00:00.000Z");
assert.match(formatInTimeZone(nairobi, "Africa/Nairobi", { hour: "2-digit", minute: "2-digit" }), /12:00/);
assert.equal(parseDateTimeLocalInTimeZone("not-a-date", "Africa/Nairobi"), null);
assert.equal(parseDateTimeLocalInTimeZone("2026-12-16T12:00", "Invalid/Timezone"), null);
assert.equal(parseDateTimeLocalInTimeZone("2026-03-08T02:30", "America/New_York"), null, "DST spring-forward gaps are rejected");
assert.ok(
  parseDateTimeLocalInTimeZone("2026-11-01T01:30", "America/New_York") instanceof Date,
  "DST fall-back ambiguous local times resolve to a valid instant",
);

assert.equal(isAuthorizedCronRequest(null, "a-long-secret-value"), false);
assert.equal(isAuthorizedCronRequest("Bearer ", "a-long-secret-value"), false);
assert.equal(isAuthorizedCronRequest("Bearer wrong", "a-long-secret-value"), false);
assert.equal(isAuthorizedCronRequest("Basic a-long-secret-value", "a-long-secret-value"), false);
assert.equal(isAuthorizedCronRequest("Bearer a-long-secret-value", "a-long-secret-value"), true);
assert.equal(isAuthorizedCronRequest("Bearer a-long-secret-value", undefined), false);
assert.equal(isAuthorizedCronRequest("Bearer é", "界"), false, "UTF-8 byte-length mismatch returns false instead of throwing");
assert.equal(isAuthorizedCronRequest("Bearer é", "é"), true, "non-ASCII matching secrets compare correctly");

const day24Window = getReminderAppointmentWindow(now, 1440, 60 * 60 * 1000, 15 * 60 * 1000);
assert.deepEqual(day24Window, {
  startAt: "2026-12-17T07:00:00.000Z",
  endAt: "2026-12-17T08:15:00.000Z",
});
const hour2Window = getReminderAppointmentWindow(now, 120, 60 * 60 * 1000, 15 * 60 * 1000);
assert.deepEqual(hour2Window, {
  startAt: "2026-12-16T09:00:00.000Z",
  endAt: "2026-12-16T10:15:00.000Z",
});

assert.equal(decideReminderClaim({
  status: "processing",
  lockedUntil: "2026-12-16T08:05:00.000Z",
  scheduledFor: "2026-12-16T07:00:00.000Z",
  attempts: 1,
}, now, 60 * 60 * 1000, 3), "busy");
assert.equal(decideReminderClaim({
  status: "processing",
  lockedUntil: "2026-12-16T07:59:00.000Z",
  scheduledFor: "2026-12-16T07:00:00.000Z",
  attempts: 1,
}, now, 60 * 60 * 1000, 3), "claim");
assert.equal(decideReminderClaim({
  status: "pending",
  scheduledFor: "2026-12-16T06:59:59.000Z",
  attempts: 0,
}, now, 60 * 60 * 1000, 3), "skip-late");
assert.equal(decideReminderClaim({
  status: "failed",
  scheduledFor: "2026-12-16T07:30:00.000Z",
  attempts: 3,
}, now, 60 * 60 * 1000, 3), "skip-attempts");
assert.equal(decideReminderClaim({
  status: "sent",
  scheduledFor: "2026-12-16T07:30:00.000Z",
}, now, 60 * 60 * 1000, 3), "terminal");


assert.deepEqual(getReminderRunHealth({
  queueScanFailed: false,
  deliveryFailed: 0,
  waitlistSweepFailed: false,
}), {
  success: true,
  statusCode: 200,
  queueScanComplete: true,
  deliveryComplete: true,
  waitlistSweepComplete: true,
});
assert.deepEqual(getReminderRunHealth({
  queueScanFailed: false,
  deliveryFailed: 1,
  waitlistSweepFailed: false,
}), {
  success: false,
  statusCode: 503,
  queueScanComplete: true,
  deliveryComplete: false,
  waitlistSweepComplete: true,
}, "partial reminder delivery failures must be visible to the scheduler");
assert.deepEqual(getReminderRunHealth({
  queueScanFailed: true,
  deliveryFailed: 0,
  waitlistSweepFailed: false,
}).statusCode, 503, "an incomplete appointment queue scan must fail the scheduled invocation");
assert.deepEqual(getReminderRunHealth({
  queueScanFailed: false,
  deliveryFailed: 0,
  waitlistSweepFailed: true,
}).statusCode, 503, "a failed waitlist expiry sweep must be visible to operations");
assert.throws(() => getReminderRunHealth({
  queueScanFailed: false,
  deliveryFailed: -1,
  waitlistSweepFailed: false,
}), RangeError);


const doctorRecordBase = {
  doctorId: "doctor-1",
  patientUserId: "patient-user-1",
  recordPatientMatches: true,
  uploadedByRole: "patient",
  recordDoctorId: null,
  sharingStatus: "private",
  sharedWithDoctorId: null,
  appointment: {
    doctorId: "doctor-1",
    patientUserId: "patient-user-1",
    status: "scheduled",
    started: true,
  },
};

assert.equal(
  canDoctorAccessMedicalRecord(doctorRecordBase),
  false,
  "a patient upload stays private even when it is linked to the assigned appointment",
);
assert.equal(
  canDoctorAccessMedicalRecord({
    ...doctorRecordBase,
    sharingStatus: "shared",
    sharedWithDoctorId: "doctor-1",
    appointment: null,
  }),
  true,
  "an explicit current share grants the named doctor access without an appointment",
);
assert.equal(
  canDoctorAccessMedicalRecord({
    ...doctorRecordBase,
    sharingStatus: "shared",
    sharedWithDoctorId: "doctor-2",
    appointment: null,
  }),
  false,
  "a share to another doctor never grants access",
);
assert.equal(
  canDoctorAccessMedicalRecord({
    ...doctorRecordBase,
    sharingStatus: "revoked",
    sharedWithDoctorId: "doctor-1",
    appointment: null,
  }),
  false,
  "revoked shares no longer grant access",
);
assert.equal(
  canDoctorAccessMedicalRecord({
    ...doctorRecordBase,
    sharingStatus: "shared",
    sharedWithDoctorId: "doctor-1",
    recordPatientMatches: false,
  }),
  false,
  "a document whose patient row does not match is denied even when share metadata matches",
);
assert.equal(
  canDoctorAccessMedicalRecord({
    ...doctorRecordBase,
    uploadedByRole: "doctor",
    recordDoctorId: "doctor-1",
  }),
  true,
  "the authoring doctor can access their own document for the started assigned encounter",
);
assert.equal(
  canDoctorAccessMedicalRecord({
    ...doctorRecordBase,
    uploadedByRole: "doctor",
    recordDoctorId: "doctor-2",
  }),
  false,
  "a different doctor cannot access a clinician-authored encounter document",
);
assert.equal(
  canDoctorAccessMedicalRecord({
    ...doctorRecordBase,
    uploadedByRole: "doctor",
    recordDoctorId: "doctor-1",
    appointment: {
      doctorId: "doctor-1",
      patientUserId: "another-patient",
      status: "scheduled",
      started: true,
    },
  }),
  false,
  "the encounter must belong to the same patient account",
);
assert.equal(
  canDoctorAccessMedicalRecord({
    ...doctorRecordBase,
    uploadedByRole: "doctor",
    recordDoctorId: "doctor-1",
    appointment: {
      doctorId: "doctor-1",
      patientUserId: "patient-user-1",
      status: "scheduled",
      started: false,
    },
  }),
  false,
  "a future appointment does not grant encounter-document access",
);
assert.equal(
  canDoctorAccessMedicalRecord({
    ...doctorRecordBase,
    uploadedByRole: "doctor",
    recordDoctorId: "doctor-1",
    appointment: {
      doctorId: "doctor-1",
      patientUserId: "patient-user-1",
      status: "pending",
      started: true,
    },
  }),
  false,
  "a pending appointment does not grant encounter-document access",
);
assert.equal(
  canDoctorAccessMedicalRecord({
    ...doctorRecordBase,
    uploadedByRole: "doctor",
    recordDoctorId: "doctor-1",
    appointment: {
      doctorId: "doctor-1",
      patientUserId: "patient-user-1",
      status: "completed",
      started: true,
    },
  }),
  true,
  "the authoring doctor retains access for a completed encounter",
);
assert.equal(
  canDoctorAccessMedicalRecord({
    ...doctorRecordBase,
    uploadedByRole: null,
    recordDoctorId: "doctor-1",
  }),
  true,
  "legacy clinician records with a matching doctorId remain accessible",
);
assert.equal(
  canDoctorAccessMedicalRecord({
    ...doctorRecordBase,
    uploadedByRole: null,
    recordDoctorId: null,
  }),
  false,
  "legacy records without a verified author remain private",
);
assert.equal(
  canDoctorAccessMedicalRecord({
    ...doctorRecordBase,
    doctorId: "",
    sharingStatus: "shared",
    sharedWithDoctorId: "doctor-1",
  }),
  false,
  "an unauthenticated doctor identity never receives access",
);

console.log("PASS: medical-record privacy, explicit sharing, revocation and encounter authorization assertions.");

const privateToShare = decideMedicalRecordSharingTransition({
  currentStatus: "private",
  targetDoctorId: "doctor-1",
  share: true,
});
assert.deepEqual(
  privateToShare,
  { allowed: true, noOp: false, status: "shared" },
  "a private document can be explicitly shared with the active primary doctor",
);
assert.deepEqual(
  decideMedicalRecordSharingTransition({
    currentStatus: "shared",
    currentSharedDoctorId: "doctor-1",
    targetDoctorId: "doctor-1",
    share: true,
  }),
  { allowed: true, noOp: true, status: "shared" },
  "repeating the same share is idempotent and must not send duplicate notifications",
);
assert.equal(
  decideMedicalRecordSharingTransition({
    currentStatus: "shared",
    currentSharedDoctorId: "doctor-1",
    targetDoctorId: "doctor-2",
    share: true,
  }).allowed,
  false,
  "a patient must revoke the previous physician before sharing with a new physician",
);
assert.equal(
  decideMedicalRecordSharingTransition({
    currentStatus: "shared",
    currentSharedDoctorId: null,
    targetDoctorId: "doctor-2",
    share: true,
  }).allowed,
  false,
  "an incomplete existing share must fail closed",
);
assert.deepEqual(
  decideMedicalRecordSharingTransition({
    currentStatus: "shared",
    currentSharedDoctorId: "doctor-1",
    targetDoctorId: "doctor-1",
    share: false,
  }),
  { allowed: true, noOp: false, status: "revoked" },
  "an active share can be revoked",
);
assert.deepEqual(
  decideMedicalRecordSharingTransition({
    currentStatus: "revoked",
    currentSharedDoctorId: "doctor-1",
    targetDoctorId: "doctor-2",
    share: false,
  }),
  { allowed: true, noOp: true, status: "revoked" },
  "repeating a revocation is idempotent",
);
assert.deepEqual(
  decideMedicalRecordSharingTransition({
    currentStatus: "private",
    targetDoctorId: "doctor-1",
    share: false,
  }),
  { allowed: true, noOp: true, status: "private" },
  "revoking an already private document is a harmless no-op",
);
assert.equal(
  decideMedicalRecordSharingTransition({
    currentStatus: "shared",
    currentSharedDoctorId: "doctor-1",
    share: true,
  }).allowed,
  false,
  "sharing without a selected primary physician is denied",
);
assert.equal(
  decideMedicalRecordSharingTransition({
    currentStatus: "unknown",
    targetDoctorId: "doctor-1",
    share: true,
  }).allowed,
  false,
  "unknown persisted sharing states fail closed",
);

console.log("PASS: medical-record sharing transition, idempotency and physician-change assertions.");





assert.equal(
  validateVitalMeasurementCombination({}).valid,
  false,
  "a vital entry must include at least one measurement",
);
assert.equal(
  validateVitalMeasurementCombination({ systolicMmHg: 120 }).valid,
  false,
  "blood pressure must include both systolic and diastolic values",
);
assert.equal(
  validateVitalMeasurementCombination({ diastolicMmHg: 80 }).valid,
  false,
  "diastolic-only blood pressure is rejected",
);
assert.equal(
  validateVitalMeasurementCombination({
    systolicMmHg: 120,
    diastolicMmHg: 120,
  }).valid,
  false,
  "diastolic must be lower than systolic",
);
assert.equal(
  validateVitalMeasurementCombination({
    systolicMmHg: 120,
    diastolicMmHg: 80,
  }).valid,
  true,
  "a complete, ordered blood-pressure pair is accepted",
);
assert.equal(
  validateVitalMeasurementCombination({ heartRateBpm: 72 }).valid,
  true,
  "an individual non-pressure observation can be recorded",
);
assert.equal(
  validateVitalMeasurementCombination({
    systolicMmHg: 120,
    diastolicMmHg: 80,
    oxygenSaturationPercent: 0,
  }).valid,
  true,
  "zero oxygen saturation is a recorded numeric value, not a missing field",
);

console.log("PASS: vital measurement completeness and consistency assertions.");



assert.deepEqual(
  decidePrescriptionStatusTransition({
    currentStatus: "active",
    nextStatus: "completed",
    reason: "Course completed as prescribed.",
  }),
  {
    allowed: true,
    status: "completed",
    reason: "Course completed as prescribed.",
  },
  "an active prescription can be completed with a documented reason",
);
assert.deepEqual(
  decidePrescriptionStatusTransition({
    currentStatus: "active",
    nextStatus: "discontinued",
    reason: "Patient experienced an adverse effect.",
  }),
  {
    allowed: true,
    status: "discontinued",
    reason: "Patient experienced an adverse effect.",
  },
  "an active prescription can be discontinued with a documented reason",
);
assert.equal(
  decidePrescriptionStatusTransition({
    currentStatus: "completed",
    nextStatus: "discontinued",
    reason: "Changed mind.",
  }).allowed,
  false,
  "a completed prescription cannot be changed to discontinued",
);
assert.equal(
  decidePrescriptionStatusTransition({
    currentStatus: "discontinued",
    nextStatus: "completed",
    reason: "Changed mind.",
  }).allowed,
  false,
  "a discontinued prescription cannot be reactivated as completed",
);
assert.equal(
  decidePrescriptionStatusTransition({
    currentStatus: "active",
    nextStatus: "active",
    reason: "Keep it active.",
  }).allowed,
  false,
  "the reconciliation action cannot be used to reactivate or preserve a prescription",
);
assert.equal(
  decidePrescriptionStatusTransition({
    currentStatus: "active",
    nextStatus: "completed",
    reason: "  ",
  }).allowed,
  false,
  "a blank reason is rejected",
);
assert.equal(
  decidePrescriptionStatusTransition({
    currentStatus: "active",
    nextStatus: "completed",
    reason: "OK",
  }).allowed,
  false,
  "a reason shorter than three characters is rejected",
);
assert.equal(
  decidePrescriptionStatusTransition({
    currentStatus: "active",
    nextStatus: "discontinued",
    reason: "x".repeat(501),
  }).allowed,
  false,
  "a reason longer than 500 characters is rejected",
);
assert.equal(
  decidePrescriptionStatusTransition({
    currentStatus: "active",
    nextStatus: "cancelled",
    reason: "Clinician cancelled.",
  }).allowed,
  false,
  "an unsupported final status is rejected",
);

console.log("PASS: prescription status transition and reconciliation reason assertions.");



assert.deepEqual(
  decideLabOrderProgress({
    currentStatus: "requested",
    nextStatus: "collected",
  }),
  { allowed: true, status: "collected" },
  "requested laboratory order can be marked collected",
);
assert.deepEqual(
  decideLabOrderProgress({
    currentStatus: "collected",
    nextStatus: "processing",
  }),
  { allowed: true, status: "processing" },
  "collected laboratory order can move to processing",
);
assert.deepEqual(
  decideLabOrderProgress({
    currentStatus: "processing",
    nextStatus: "result_ready",
    resultSummary: "Within the laboratory reference interval.",
    resultDetails: "The reported value and units were verified by the laboratory.",
    resultUrgency: "routine",
  }),
  {
    allowed: true,
    status: "result_ready",
    resultSummary: "Within the laboratory reference interval.",
    resultDetails: "The reported value and units were verified by the laboratory.",
    resultUrgency: "routine",
  },
  "complete laboratory result can be submitted for clinician review",
);
assert.deepEqual(
  decideLabOrderProgress({
    currentStatus: "requested",
    nextStatus: "cancelled",
    cancellationReason: "Sample not available.",
  }),
  {
    allowed: true,
    status: "cancelled",
    cancellationReason: "Sample not available.",
  },
  "a not-yet-collected order can be cancelled with a reason",
);
assert.equal(
  decideLabOrderProgress({
    currentStatus: "processing",
    nextStatus: "cancelled",
    cancellationReason: "Cancelled.",
  }).allowed,
  false,
  "an order cannot be cancelled after processing has begun",
);
assert.equal(
  decideLabOrderProgress({
    currentStatus: "requested",
    nextStatus: "result_ready",
    resultSummary: "Ready.",
    resultDetails: "Result details.",
  }).allowed,
  false,
  "a requested test cannot skip collection and processing",
);
assert.equal(
  decideLabOrderProgress({
    currentStatus: "processing",
    nextStatus: "result_ready",
    resultSummary: "",
    resultDetails: "Result details.",
  }).allowed,
  false,
  "laboratory result requires a non-empty summary",
);
assert.equal(
  decideLabOrderProgress({
    currentStatus: "processing",
    nextStatus: "result_ready",
    resultSummary: "Result summary.",
    resultDetails: "",
  }).allowed,
  false,
  "laboratory result requires details",
);
assert.equal(
  decideLabOrderProgress({
    currentStatus: "result_ready",
    nextStatus: "processing",
  }).allowed,
  false,
  "result-ready orders cannot be rolled back to processing",
);
assert.equal(
  canDoctorReviewLabResult({
    status: "result_ready",
    orderDoctorId: "doctor-1",
    authenticatedDoctorId: "doctor-1",
  }),
  true,
  "the original ordering doctor can review a ready result",
);
assert.equal(
  canDoctorReviewLabResult({
    status: "result_ready",
    orderDoctorId: "doctor-1",
    authenticatedDoctorId: "doctor-2",
  }),
  false,
  "a different doctor cannot review another doctor's laboratory result",
);
assert.equal(
  canPatientViewLabResult({
    status: "reviewed",
    reviewedAt: "2026-12-17T07:00:00.000Z",
    reviewedByUserId: "doctor-user-1",
  }),
  true,
  "patient can see result only after a recorded doctor review",
);
assert.equal(
  canPatientViewLabResult({
    status: "result_ready",
    reviewedAt: null,
    reviewedByUserId: null,
  }),
  false,
  "patient cannot see an unreleased laboratory result",
);

console.log("PASS: laboratory workflow transitions, review authorization and patient release assertions.");


assert.equal(
  decideLabOrderProgress({
    currentStatus: "requested",
    nextStatus: "cancelled",
    cancellationReason: "  ",
  }).allowed,
  false,
  "cancellation requires a meaningful reason",
);
assert.equal(
  decideLabOrderProgress({
    currentStatus: "requested",
    nextStatus: "cancelled",
    cancellationReason: "x".repeat(501),
  }).allowed,
  false,
  "cancellation reason cannot exceed 500 characters",
);
assert.equal(
  decideLabOrderProgress({
    currentStatus: "collected",
    nextStatus: "result_ready",
    resultSummary: "Result",
    resultDetails: "Report details",
  }).allowed,
  false,
  "a collected sample cannot skip the processing state",
);
assert.equal(
  decideLabOrderProgress({
    currentStatus: "processing",
    nextStatus: "result_ready",
    resultSummary: "Result summary",
    resultDetails: "Report details",
    resultUrgency: "critical",
  }).allowed,
  false,
  "only the defined laboratory urgency values are accepted",
);
assert.equal(
  decideLabOrderProgress({
    currentStatus: "reviewed",
    nextStatus: "result_ready",
    resultSummary: "Updated result",
    resultDetails: "Replaced report",
  }).allowed,
  false,
  "a reviewed final result cannot be overwritten through the progress action",
);
assert.equal(
  decideLabOrderProgress({
    currentStatus: "cancelled",
    nextStatus: "collected",
  }).allowed,
  false,
  "a cancelled order cannot be reopened through the progress action",
);
assert.equal(
  canPatientViewLabResult({
    status: "reviewed",
    reviewedAt: null,
    reviewedByUserId: "doctor-user-1",
  }),
  false,
  "reviewed status without a review timestamp does not release a result",
);
assert.equal(
  canPatientViewLabResult({
    status: "reviewed",
    reviewedAt: "2026-12-17T07:00:00.000Z",
    reviewedByUserId: null,
  }),
  false,
  "reviewed status without an identified reviewer does not release a result",
);
assert.equal(
  canDoctorReviewLabResult({
    status: "result_ready",
    orderDoctorId: "doctor-1",
    authenticatedDoctorId: "",
  }),
  false,
  "missing doctor identity never grants result review access",
);

console.log("PASS: laboratory cancellation, terminal-state and review-metadata edge cases.");


const operationsMigration = await readFile(
  new URL("../scripts/provision-operations-suite.mjs", import.meta.url),
  "utf8",
);
const clinicalMigration = await readFile(
  new URL("../scripts/provision-clinical-workflows.mjs", import.meta.url),
  "utf8",
);
const notificationContracts = await readFile(
  new URL("../lib/server/operations.ts", import.meta.url),
  "utf8",
);
for (const notificationType of [
  "lab_order_created",
  "lab_result_ready",
  "lab_order_cancelled",
  "lab_result_available",
]) {
  assert.ok(
    operationsMigration.includes('"' + notificationType + '"'),
    "Appwrite migration must provision notification type " + notificationType,
  );
  assert.ok(
    notificationContracts.includes('| "' + notificationType + '"'),
    "TypeScript notification contract must include " + notificationType,
  );
  assert.ok(
    clinicalMigration.includes('"' + notificationType + '"'),
    "Clinical workflow migration must provision notification type " + notificationType,
  );
}
assert.ok(
  operationsMigration.includes('ensureEnumElements(notifications, "resourceType", ["lab_order"])'),
  "Operations migration must add the lab_order notification resource type to existing installations",
);
assert.ok(
  clinicalMigration.includes('ensureEnumElements(tableIds.notifications, "resourceType", ["lab_order"])'),
  "Clinical workflow migration must add the lab_order notification resource type to existing installations",
);
assert.ok(
  notificationContracts.includes('| "lab_order";'),
  "TypeScript notification resource contract must include lab_order",
);

console.log("PASS: laboratory notification TypeScript and Appwrite enum contracts.");

for (const [name, migration] of [
  ["operations", operationsMigration],
  ["clinical", clinicalMigration],
]) {
  assert.ok(
    migration.includes('"APPWRITE_MIGRATION_API_KEY"') &&
      migration.includes(".setKey(process.env.APPWRITE_MIGRATION_API_KEY)"),
    name + " migration must require a dedicated Appwrite migration key",
  );
  assert.ok(
    !migration.includes(".setKey(process.env.API_KEY)"),
    name + " migration must not use the normal runtime API key",
  );
  const enumUpdate = /updateEnumColumn\(\{([\s\S]*?)\}\)/.exec(migration);
  assert.ok(enumUpdate, name + " migration must update enum columns through TablesDB");
  assert.match(enumUpdate[1], /\brequired\s*(?::|,)/, name + " migration must pass required to updateEnumColumn");
  assert.match(enumUpdate[1], /\bxdefault\s*:/);
  assert.doesNotMatch(enumUpdate[1], /(?:^|,)\s*default\s*:/,
    name + " migration must use the Node SDK xdefault parameter, not the HTTP default property");
}
assert.ok(
  clinicalMigration.includes('"patient_appt_recorded_idx"') &&
    !clinicalMigration.includes('"patientId_appointmentId_recordedAt_idx"'),
  "Clinical migration index names must comply with Appwrite's 36-character key limit",
);

const appwriteConfig = JSON.parse(await readFile(
  new URL("../appwrite.config.json", import.meta.url),
  "utf8",
));
assert.ok(Array.isArray(appwriteConfig.tablesDB), "Appwrite CLI config must declare TablesDB databases");
assert.ok(Array.isArray(appwriteConfig.tables), "Appwrite CLI config must declare TablesDB tables");
assert.ok(!Array.isArray(appwriteConfig.collections), "Appwrite CLI config must not provision legacy DocumentsDB collections");
for (const tableId of ["consultations", "prescriptions", "medical_records", "patient_vitals", "lab_orders"]) {
  const table = appwriteConfig.tables.find((entry) => entry.$id === tableId);
  assert.ok(table, "Appwrite CLI config must include " + tableId);
  assert.equal(table.rowSecurity, true, tableId + " must have row security enabled");
  assert.deepEqual(table.$permissions, [], tableId + " must have no table-level permissions");
}

console.log("PASS: Appwrite migration key, enum, index-name and TablesDB configuration safeguards.");

const timeZones = getSupportedTimeZones();
assert.ok(timeZones.length >= 400, "the runtime IANA database must expose a broad world timezone catalogue");
assert.ok(timeZones.includes("UTC") && timeZones.includes("Africa/Nairobi") && timeZones.includes("America/New_York"));
assert.equal(new Set(timeZones).size, timeZones.length, "timezone options must be unique");
assert.match(getTimeZoneOffsetLabel(new Date("2026-01-01T00:00:00.000Z"), "Africa/Nairobi"), /UTC|GMT/);
assert.equal(getTimeZoneOffsetLabel(new Date(), "Invalid/Timezone"), "UTC offset unavailable");

const chartStatuses = appointmentStatusChartData({
  pending: -4,
  scheduled: 3.8,
  completed: Number.NaN,
  no_show: 1,
  cancelled: 0,
});
assert.deepEqual(chartStatuses.map((item) => item.value), [0, 3, 0, 1, 0]);
assert.deepEqual(
  appointmentStatusFromRows([{ status: "pending" }, { status: "scheduled" }, { status: "scheduled" }, { status: "unknown" }]).map((item) => item.value),
  [1, 2, 0, 0, 0],
);
const monthSeries = monthlyRecordChartData([
  { schedule: "2026-01-15T10:00:00.000Z" },
  { schedule: "2026-03-15T10:00:00.000Z" },
  { schedule: "not-a-date" },
  { schedule: "2025-12-15T10:00:00.000Z" },
], "schedule", 6, new Date("2026-06-15T12:00:00.000Z"));
assert.deepEqual(monthSeries.map((item) => item.label), ["Jan", "Feb", "Mar", "Apr", "May", "Jun"]);
assert.deepEqual(monthSeries.map((item) => item.value), [1, 0, 1, 0, 0, 0]);
assert.equal(monthlyRecordChartData([], "schedule", 100, new Date("2026-06-15T12:00:00.000Z")).length, 24);

const analyticsReference = new Date("2026-06-15T12:00:00.000Z");
const analyticsRows = [
  { schedule: "2026-04-01T10:00:00.000Z", status: "scheduled" },
  { schedule: "2026-05-15T10:00:00.000Z", status: "completed" },
  { schedule: "2026-01-15T10:00:00.000Z", status: "no_show" },
  { schedule: "2025-07-15T10:00:00.000Z", status: "cancelled" },
];
const rangeStatuses = appointmentStatusDataByRange(analyticsRows, analyticsReference);
assert.equal(rangeStatuses[3].reduce((sum, item) => sum + item.value, 0), 2);
assert.equal(rangeStatuses[6].reduce((sum, item) => sum + item.value, 0), 3);
assert.equal(rangeStatuses[12].reduce((sum, item) => sum + item.value, 0), 4);
const weekdaySeries = weekdayAppointmentDataByRange(analyticsRows, "Africa/Nairobi", analyticsReference);
assert.equal(weekdaySeries[3].length, 7);
assert.equal(weekdaySeries[3].reduce((sum, item) => sum + item.value, 0), 2);
const departmentSeries = departmentServiceChartData(
  [{ $id: "d1", name: "Cardiology", isActive: true }, { $id: "d2", name: "Dental", isActive: true }, { $id: "d3", name: "Inactive", isActive: false }],
  [{ departmentId: "d1", isActive: true }, { departmentId: "d1", isActive: true }, { departmentId: "d2", isActive: false }],
);
assert.deepEqual(departmentSeries.map((item) => [item.label, item.value]), [["Cardiology", 2], ["Dental", 0]]);


assert.equal(new Set(CAREPULSE_ROLES.map((role) => role.id)).size, CAREPULSE_ROLES.length);
assert.ok(CAREPULSE_ROLES.length >= 12, "CarePulse must define operational, clinical and specialist roles");
assert.equal(hasCarePulsePermission(["receptionist"], "appointments:manage"), true);
assert.equal(hasCarePulsePermission(["receptionist"], "doctors:read"), true);
assert.equal(hasCarePulsePermission(["receptionist"], "clinical:read"), false);
assert.equal(hasCarePulsePermission(["nurse"], "clinical:manage"), false);
assert.equal(hasCarePulsePermission(["lab_technician"], "lab:manage"), true);
assert.equal(hasCarePulsePermission(["lab_technician"], "doctors:read"), true);
assert.equal(hasCarePulsePermission(["billing_officer"], "dashboard:admin:read"), false);
assert.equal(hasCarePulsePermission(["auditor"], "audit:read"), true);
assert.equal(hasCarePulsePermission(["auditor"], "appointments:manage"), false);
assert.equal(hasCarePulsePermission(["admin"], "iam:manage"), true);
assert.equal(getCarePulseRolePermissions(["doctor"]).size, 0, "doctor role must remain isolated from admin IAM permissions");

const departmentMatch = /const departmentNames = (\[[\s\S]*?\]);/.exec(operationsMigration);
assert.ok(departmentMatch, "operations migration must contain the curated healthcare department catalogue");
const departmentNames = JSON.parse(departmentMatch[1]);
const departmentSlugs = departmentNames.map((name) => name.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""));
assert.ok(departmentNames.length >= 100, "the catalogue must include comprehensive healthcare departments");
assert.equal(new Set(departmentSlugs).size, departmentSlugs.length, "department slugs must be unique");
assert.ok(operationsMigration.includes("await seedHealthDepartments();"), "operations migration must seed departments idempotently");
assert.ok(operationsMigration.includes('"DEPARTMENT_COLLECTION_ID"'), "department migration must require the configured department table");


const otpRateNow = Date.parse("2026-12-18T09:00:00.000Z");
const emailRateId = buildOtpRateLimitRowId("email", "patient@example.test", "unit-test-secret");
const sameEmailRateId = buildOtpRateLimitRowId("email", "patient@example.test", "unit-test-secret");
const ipRateId = buildOtpRateLimitRowId("ip", "192.0.2.10", "unit-test-secret");
assert.equal(emailRateId, sameEmailRateId, "email HMAC identifiers must be deterministic");
assert.equal(emailRateId.length, 36, "Appwrite rate-limit row IDs must fit the 36-character limit");
assert.ok(emailRateId.startsWith("otp-e-"));
assert.ok(ipRateId.startsWith("otp-i-"));
assert.equal(emailRateId.slice("otp-e-".length).length, 30, "email row IDs retain 120 bits of HMAC output");
assert.equal(ipRateId.slice("otp-i-".length).length, 30, "IP row IDs retain 120 bits of HMAC output");
assert.notEqual(emailRateId, ipRateId, "email and IP scopes must never collide");
assert.ok(!emailRateId.includes("patient@example.test"), "raw email must not appear in the row ID");
assert.ok(!ipRateId.includes("192.0.2.10"), "raw client IP must not appear in the row ID");

let otpDecision = evaluateOtpRateLimit(null, otpRateNow, 3, 15 * 60 * 1000);
assert.deepEqual(otpDecision, {
  allowed: true,
  failures: 1,
  lockedUntil: new Date(otpRateNow + 15 * 60 * 1000).toISOString(),
});
otpDecision = evaluateOtpRateLimit(otpDecision, otpRateNow + 1000, 3, 15 * 60 * 1000);
assert.equal(otpDecision.allowed, true);
assert.equal(otpDecision.failures, 2);
otpDecision = evaluateOtpRateLimit(otpDecision, otpRateNow + 2000, 3, 15 * 60 * 1000);
assert.equal(otpDecision.allowed, true);
assert.equal(otpDecision.failures, 3);
otpDecision = evaluateOtpRateLimit(otpDecision, otpRateNow + 3000, 3, 15 * 60 * 1000);
assert.equal(otpDecision.allowed, false, "fourth request inside the 3-request email window must be denied");
assert.equal(otpDecision.failures, 3);
otpDecision = evaluateOtpRateLimit({
  failures: 10,
  lockedUntil: new Date(otpRateNow + 15 * 60 * 1000).toISOString(),
}, otpRateNow + 15 * 60 * 1000, 10, 15 * 60 * 1000);
assert.equal(otpDecision.allowed, true, "expired rate-limit windows reset cleanly");
assert.equal(otpDecision.failures, 1);
assert.equal(evaluateOtpRateLimit({ failures: "corrupt", lockedUntil: "bad-date" }, otpRateNow, 3, 900000).allowed, false,
  "corrupt limiter state must fail closed");
assert.throws(() => evaluateOtpRateLimit(null, otpRateNow, 0, 900000), RangeError);

let verificationAttempt = evaluateOtpVerificationAttempt(null, otpRateNow);
assert.deepEqual(verificationAttempt, {
  allowed: true,
  failures: 1,
  lockedUntil: null,
}, "a new token receives its first verification attempt");
for (let attempt = 2; attempt <= 4; attempt += 1) {
  verificationAttempt = evaluateOtpVerificationAttempt(
    verificationAttempt,
    otpRateNow + attempt * 1000,
  );
  assert.equal(verificationAttempt.allowed, true);
  assert.equal(verificationAttempt.failures, attempt);
  assert.equal(verificationAttempt.lockedUntil, null);
}
verificationAttempt = evaluateOtpVerificationAttempt(
  verificationAttempt,
  otpRateNow + 5000,
);
assert.equal(verificationAttempt.allowed, true, "the fifth attempt itself may still verify a correct code");
assert.equal(verificationAttempt.failures, 5);
assert.equal(
  verificationAttempt.lockedUntil,
  new Date(otpRateNow + 5000 + 15 * 60 * 1000).toISOString(),
  "a fifth unsuccessful attempt reserves a 15-minute lockout window",
);
const lockedAttempt = evaluateOtpVerificationAttempt(
  verificationAttempt,
  otpRateNow + 6000,
);
assert.equal(lockedAttempt.allowed, false, "a sixth attempt inside the lockout window is denied");
assert.equal(lockedAttempt.lockedUntil, verificationAttempt.lockedUntil);
const resetAttempt = evaluateOtpVerificationAttempt(
  verificationAttempt,
  Date.parse(verificationAttempt.lockedUntil) + 1,
);
assert.deepEqual(resetAttempt, {
  allowed: true,
  failures: 1,
  lockedUntil: null,
}, "expired verification locks reset the token attempt counter");
assert.equal(
  evaluateOtpVerificationAttempt({ failures: "bad", lockedUntil: null }, otpRateNow).allowed,
  false,
  "corrupt verification counters fail closed",
);
assert.equal(
  evaluateOtpVerificationAttempt({ failures: 5, lockedUntil: "not-a-date" }, otpRateNow).allowed,
  false,
  "corrupt lockout timestamps fail closed",
);

const patientAuthSource = await readFile(
  new URL("../lib/actions/patient-auth.actions.ts", import.meta.url),
  "utf8",
);
const validationSource = await readFile(
  new URL("../lib/validation.ts", import.meta.url),
  "utf8",
);
const patientOtpFormSource = await readFile(
  new URL("../components/forms/PatientForm.tsx", import.meta.url),
  "utf8",
);
const patientRegistrationFormSource = await readFile(
  new URL("../components/forms/RegisterForm.tsx", import.meta.url),
  "utf8",
);
assert.ok(patientAuthSource.includes('import { E164_PHONE_REGEX } from "@/lib/e164-phone";'));
assert.ok(patientAuthSource.includes("phone: z.string().trim().regex(E164_PHONE_REGEX)"));
assert.ok(patientAuthSource.includes("!E164_PHONE_REGEX.test(normalizedPhone)"));
assert.ok(validationSource.includes('import { E164_PHONE_REGEX } from "@/lib/e164-phone";'));
assert.ok(!validationSource.includes("10,15"), "legacy loose phone regex must not remain in shared validation");
assert.equal(validationSource.split(".regex(E164_PHONE_REGEX").length - 1, 3,
  "sign-in, patient registration and emergency contact schemas must share the same E.164 rule");
assert.ok(patientOtpFormSource.includes("UserFormValidation") && patientOtpFormSource.includes("FormFieldType.PHONE_INPUT"),
  "OTP sign-in form must use the shared E.164 schema");
assert.ok(patientRegistrationFormSource.includes("PatientFormValidation") && patientRegistrationFormSource.includes("FormFieldType.PHONE_INPUT"),
  "registration form must use the shared E.164 schema");
assert.ok(patientAuthSource.includes('const OTP_EMAIL_REQUEST_LIMIT = 3'));
assert.ok(patientAuthSource.includes('const OTP_IP_REQUEST_LIMIT = 10'));
assert.ok(patientAuthSource.includes('requestHeaders.get("x-real-ip")'));
assert.ok(patientAuthSource.includes('requestOtpSchema.safeParse(input)'));
assert.ok(
  patientAuthSource.indexOf("consumeOtpRequestRateLimit(\"ip\"") <
    patientAuthSource.indexOf("createEmailToken("),
  "IP rate limiting must occur before an OTP email token is created",
);
assert.ok(
  patientAuthSource.indexOf("reservePatientOtpVerificationAttempt(tokenId)") <
    patientAuthSource.indexOf("createSession(tokenId"),
  "the token attempt must be reserved transactionally before Appwrite session creation",
);
assert.ok(
  patientAuthSource.includes("tablesDB.createTransaction({ ttl: 20 })") &&
    patientAuthSource.includes("transactionId: transaction.$id"),
  "OTP token reservations must use Appwrite transactions",
);
assert.ok(
  patientAuthSource.includes('if ((error as { code?: number })?.code === 409) return false;'),
  "concurrent token reservations must fail closed on transaction conflicts",
);
assert.ok(
  patientAuthSource.includes("await tablesDB.deleteRow({") &&
    !patientAuthSource.includes("OTP attempt record failed"),
  "successful sign-in must clear the reservation and failure-record writes must not fail open",
);

const otpCleanupScript = await readFile(new URL("../scripts/cleanup-expired-otp-attempts.mjs", import.meta.url), "utf8");
assert.ok(otpCleanupScript.includes('process.argv.includes("--apply")'), "OTP cleanup must be dry-run unless --apply is supplied");
assert.ok(otpCleanupScript.includes('process.env.CAREPULSE_ALLOW_OTP_ATTEMPT_CLEANUP !== "true"'), "OTP cleanup deletion must require an explicit process guard");
assert.ok(otpCleanupScript.includes("MAX_ROWS_PER_RUN = 500"), "OTP cleanup must bound each run");
console.log("PASS: OTP per-email/IP HMAC rate-limit logic and guarded expiry cleanup assertions.");

console.log("PASS: scheduling, timezone, UTF-8 cron-auth, reminder-claim and medical-record access assertions.");

const { hasAdminPatientRoleConflict } = await loadTypeScriptModule("lib/auth-role-boundaries.ts");
assert.equal(hasAdminPatientRoleConflict(["admin", "patient"]), true, "accounts carrying both admin and patient labels are rejected");
assert.equal(hasAdminPatientRoleConflict(["admin"]), false, "admin-only accounts do not trigger the conflicting-label guard");
assert.equal(hasAdminPatientRoleConflict(["patient"]), false, "patient-only accounts do not trigger the conflicting-label guard");
assert.equal(hasAdminPatientRoleConflict(["admin", "doctor"]), false, "admin and doctor labels remain governed by the existing role policy");

const adminAuthGuardSource = await readFile(new URL("../lib/auth.ts", import.meta.url), "utf8");
const adminLoginSource = await readFile(new URL("../lib/actions/auth.actions.ts", import.meta.url), "utf8");
assert.match(adminAuthGuardSource, /hasAdminPatientRoleConflict\(user\.labels\)/, "admin authorization guards must enforce the conflicting-label policy");
assert.match(adminLoginSource, /role === "admin" && hasAdminPatientRoleConflict\(account\.labels\)/, "administrator login must reject conflicting labels before setting session cookies");
