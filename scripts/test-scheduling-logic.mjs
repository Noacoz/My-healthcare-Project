import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";

import ts from "typescript";

import {
  APPOINTMENT_SCHEDULE_LOCK_TABLE_ID,
  buildAppointmentScheduleLockProvisioningPlan,
} from "../lib/schedule-lock-provisioning-plan.mjs";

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
const { isAuthorizedCronRequest } = await loadTypeScriptModule("lib/cron-auth.ts");
const { getReminderAppointmentWindow, decideReminderClaim, getReminderRunHealth } = await loadTypeScriptModule("lib/reminder-scheduler-logic.ts");
const { canDoctorAccessMedicalRecord, decideMedicalRecordSharingTransition } = await loadTypeScriptModule("lib/clinical-record-access.ts");
const { validateVitalMeasurementCombination } = await loadTypeScriptModule("lib/vital-signs.ts");
const { decidePrescriptionStatusTransition } = await loadTypeScriptModule("lib/prescription-reconciliation.ts");
const { decideLabOrderProgress, canPatientViewLabResult, canDoctorReviewLabResult } = await loadTypeScriptModule("lib/lab-workflow.ts");
const { appointmentStatusChartData, appointmentStatusFromRows, appointmentStatusDataByRange, weekdayAppointmentDataByRange, departmentServiceChartData, monthlyRecordChartData } = await loadTypeScriptModule("lib/dashboard-analytics.ts");
const { CAREPULSE_ROLES, getCarePulseRolePermissions, hasCarePulsePermission } = await loadTypeScriptModule("lib/iam.ts");
const { matchesAppwriteColumnType } = await loadTypeScriptModule("lib/appwrite-schema.ts");
const { buildOtpRateLimitRowId, evaluateOtpRateLimit, evaluateOtpVerificationAttempt, OTP_RATE_LIMIT_TRANSACTION_TTL_SECONDS } = await loadTypeScriptModule("lib/otp-rate-limit.ts");
const { isE164PhoneNumber } = await loadTypeScriptModule("lib/e164-phone.ts");
const { parseDoctorSelfServiceProfilePatch } = await loadTypeScriptModule("lib/doctor-profile-policy.ts");
const { getApplicationSessionCookieExpiryMs, APPLICATION_SESSION_COOKIE_MAX_AGE_MS } = await loadTypeScriptModule("lib/session-cookie-policy.ts");
const { getClinicDatesCovered, deriveScheduleLockRowId, buildAppointmentScheduleLocks, buildWaitlistMembershipLock, isClinicTimezoneChangeAllowed, isAppointmentScheduleLockTableReady, APPOINTMENT_SCHEDULE_TRANSACTION_TTL_SECONDS } = await loadTypeScriptModule("lib/appointment-schedule-lock-logic.ts");
const { hasActiveWaitlistOfferOverlap, resolveWaitlistAppointmentReason } = await loadTypeScriptModule("lib/waitlist-scheduling-logic.ts");
assert.deepEqual(
  parseDoctorSelfServiceProfilePatch({ phone: "  +254700000000  " }),
  { phone: "+254700000000" },
  "doctor self-service updates accept and normalize contact phone changes",
);
assert.deepEqual(
  parseDoctorSelfServiceProfilePatch({ phone: "" }),
  { phone: "" },
  "doctors may clear their own contact phone",
);
for (const rejectedUpdate of [
  { name: "Dr. Changed Name", phone: "+254700000000" },
  { specialty: "Unverified Specialty", phone: "+254700000000" },
  { department: "Unapproved Department", phone: "+254700000000" },
  { licenseNumber: "UNVERIFIED-LICENSE", phone: "+254700000000" },
  { name: "Dr. Changed Name", specialty: "Unverified Specialty", department: "New", licenseNumber: "UNVERIFIED-LICENSE", phone: "+254700000000" },
  {},
  { phone: 254700000000 },
  { phone: "x".repeat(21) },
  null,
]) {
  assert.equal(
    parseDoctorSelfServiceProfilePatch(rejectedUpdate),
    null,
    "doctor self-service must reject identity/credential changes and malformed phone updates",
  );
}

const doctorProfileActionSource = await readFile(
  new URL("../lib/actions/doctor-profile.actions.ts", import.meta.url),
  "utf8",
);
const doctorProfileUpdateStart = doctorProfileActionSource.indexOf("export async function updateMyDoctorProfile(");
const doctorProfileUpdate = doctorProfileActionSource.slice(doctorProfileUpdateStart);
assert.ok(
  doctorProfileUpdate.includes("parseDoctorSelfServiceProfilePatch(input)"),
  "the server action must validate doctor self-service updates with the strict allowlist",
);
assert.match(
  doctorProfileUpdate,
  /data:\s*\{\s*phone:\s*patch\.phone,?\s*\}/,
  "the doctor self-service action may update only the phone column",
);
assert.doesNotMatch(
  doctorProfileUpdate,
  /name:\s*values\.name|specialty:\s*values\.specialty|department:\s*values\.department|licenseNumber:\s*values\.licenseNumber/,
  "the doctor self-service action must not write administrator-reviewed identity or licence fields",
);
const doctorProfileFormSource = await readFile(
  new URL("../components/doctor/DoctorProfileForm.tsx", import.meta.url),
  "utf8",
);
assert.ok(
  doctorProfileFormSource.includes("updateMyDoctorProfile({ phone })"),
  "the existing-profile UI must submit only contact phone updates",
);
assert.equal(
  (doctorProfileFormSource.match(/readOnly=\{Boolean\(profile\)\}/g) || []).length,
  4,
  "professional name, specialty, department and licence fields must become read-only after profile submission",
);

const doctorAppointmentControlsSource = await readFile(
  new URL("../components/doctor/DoctorAppointmentControls.tsx", import.meta.url),
  "utf8",
);
assert.match(
  doctorAppointmentControlsSource,
  /APPOINTMENT_SCHEDULE_LOCKS_NOT_CONFIGURED:\s*"The clinic's scheduling protection is temporarily unavailable\. No appointment change was saved\. Contact the clinic administrator before retrying\."/,
  "doctor appointment controls must translate an unavailable schedule-lock service into a safe actionable message",
);

async function collectRuntimeSourceFiles(directoryUrl) {
  const entries = await readdir(directoryUrl, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const entryUrl = new URL(entry.name + (entry.isDirectory() ? "/" : ""), directoryUrl);
    if (entry.isDirectory()) {
      files.push(...await collectRuntimeSourceFiles(entryUrl));
    } else if (/\.(?:ts|tsx|js|mjs)$/.test(entry.name)) {
      files.push(entryUrl);
    }
  }
  return files;
}

const auditWriterSource = await readFile(
  new URL("../lib/server/operations.ts", import.meta.url),
  "utf8",
);
const auditWriterStart = auditWriterSource.indexOf("export async function createCarePulseAuditEvent(");
assert.ok(auditWriterStart >= 0, "the shared append-only audit writer must exist");
const auditWriter = auditWriterSource.slice(auditWriterStart);
assert.match(
  auditWriter,
  /tablesDB\.createRow\(/,
  "audit events must be inserted as new rows",
);
assert.doesNotMatch(
  auditWriter,
  /tablesDB\.(?:updateRow|deleteRow|deleteRows)\s*\(/,
  "the shared audit writer must not update or delete existing audit events",
);
assert.match(
  auditWriter,
  /tableId:\s*AUDIT_LOG_COLLECTION_ID/,
  "the shared audit writer must target the protected audit table",
);

const auditReaderSource = await readFile(
  new URL("../lib/actions/audit.actions.ts", import.meta.url),
  "utf8",
);
const auditReaderStart = auditReaderSource.indexOf("export async function getAdminAuditTrail(");
assert.ok(auditReaderStart >= 0, "the admin audit reader must exist");
const auditReader = auditReaderSource.slice(auditReaderStart);
const auditPermissionCheck = auditReader.indexOf('await requireAdminPermission("audit:read")');
const auditRowsQuery = auditReader.indexOf("tablesDB.listRows(");
assert.ok(
  auditPermissionCheck >= 0 && auditRowsQuery > auditPermissionCheck,
  "audit:read permission must be checked before audit rows are queried",
);
assert.match(
  auditReader,
  /Query\.orderDesc\("\$createdAt"\)/,
  "audit trail must return newest events first",
);
assert.match(
  auditReader,
  /Query\.limit\(50\)/,
  "audit trail reads must be bounded",
);
assert.doesNotMatch(
  auditReader,
  /tablesDB\.(?:createRow|updateRow|deleteRow|deleteRows)\s*\(/,
  "the admin audit reader must remain read-only",
);

const reportsPageAuditSource = await readFile(
  new URL("../app/admin/reports/page.tsx", import.meta.url),
  "utf8",
);
assert.match(
  reportsPageAuditSource,
  /permissions\.has\("audit:read"\)\s*\?\s*getAdminAuditTrail\(\)/,
  "reports page must not request audit events for roles without audit:read",
);

const auditTableAccessFiles = [
  ...await collectRuntimeSourceFiles(new URL("../lib/actions/", import.meta.url)),
  ...await collectRuntimeSourceFiles(new URL("../lib/server/", import.meta.url)),
  ...await collectRuntimeSourceFiles(new URL("../app/api/", import.meta.url)),
];
for (const fileUrl of auditTableAccessFiles) {
  const source = await readFile(fileUrl, "utf8");
  const referencesAuditTable =
    source.includes("AUDIT_LOG_COLLECTION_ID") || /["']audit_logs["']/.test(source);
  if (!referencesAuditTable) continue;
  const allowedCentralModule =
    fileUrl.pathname.endsWith("/lib/server/operations.ts") ||
    fileUrl.pathname.endsWith("/lib/actions/audit.actions.ts");
  assert.ok(
    allowedCentralModule,
    "audit table access must stay centralized in the create-only writer and permission-gated reader: " + fileUrl.pathname,
  );
}

const notificationActionSource = await readFile(
  new URL("../lib/actions/notification.actions.ts", import.meta.url),
  "utf8",
);
const getCurrentActorStart = notificationActionSource.indexOf("async function getCurrentActor()");
const getCurrentActorEnd = notificationActionSource.indexOf("\nfunction requireNotificationConfig(", getCurrentActorStart);
const getCurrentActorSource = notificationActionSource.slice(getCurrentActorStart, getCurrentActorEnd);
for (const guard of ["requireAdmin", "requirePatient", "requireDoctor"]) {
  assert.ok(
    getCurrentActorSource.includes("check: " + guard),
    "notification actor resolution must use the authenticated " + guard + " role guard",
  );
}

const getMyNotificationsStart = notificationActionSource.indexOf("export async function getMyNotifications(");
const getMyNotificationsEnd = notificationActionSource.indexOf("\nexport async function markNotificationRead(", getMyNotificationsStart);
const getMyNotificationsSource = notificationActionSource.slice(getMyNotificationsStart, getMyNotificationsEnd);
const ownNotificationFilter = getMyNotificationsSource.indexOf('Query.equal("recipientUserId", [actor.userId])');
const notificationListQuery = getMyNotificationsSource.indexOf("tablesDB.listRows(");
assert.ok(
  notificationListQuery >= 0 && ownNotificationFilter > notificationListQuery,
  "notification listRows query must include the authenticated recipient filter",
);
assert.match(
  getMyNotificationsSource,
  /Query\.limit\(30\)/,
  "notification list reads must remain bounded",
);

const markNotificationReadStart = notificationActionSource.indexOf("export async function markNotificationRead(");
const markNotificationReadEnd = notificationActionSource.indexOf("\nexport async function markAllNotificationsRead(", markNotificationReadStart);
const markNotificationReadSource = notificationActionSource.slice(markNotificationReadStart, markNotificationReadEnd);
const notificationOwnershipCheck = markNotificationReadSource.indexOf("if (row.recipientUserId !== actor.userId || row.isRead === true)");
const singleNotificationUpdate = markNotificationReadSource.indexOf("tablesDB.updateRow(");
assert.ok(
  notificationOwnershipCheck >= 0 && singleNotificationUpdate > notificationOwnershipCheck,
  "a notification's recipient ownership must be verified before its read state is updated",
);
assert.match(
  markNotificationReadSource,
  /data:\s*\{\s*isRead:\s*true\s*\}/,
  "a single-notification update may only mark the owned notification as read",
);

const markAllNotificationsReadStart = notificationActionSource.indexOf("export async function markAllNotificationsRead(");
const markAllNotificationsReadSource = notificationActionSource.slice(markAllNotificationsReadStart);
const bulkRecipientFilter = markAllNotificationsReadSource.indexOf('Query.equal("recipientUserId", [actor.userId])');
const unreadOnlyFilter = markAllNotificationsReadSource.indexOf('Query.equal("isRead", [false])');
const bulkListQuery = markAllNotificationsReadSource.indexOf("tablesDB.listRows(");
const bulkNotificationUpdate = markAllNotificationsReadSource.indexOf("tablesDB.updateRow(");
assert.ok(
  bulkListQuery >= 0 && bulkRecipientFilter > bulkListQuery &&
    unreadOnlyFilter > bulkRecipientFilter && bulkNotificationUpdate > bulkListQuery,
  "bulk read listRows query must filter to unread rows belonging to the authenticated recipient before updates",
);

const operationsForNotificationSource = await readFile(
  new URL("../lib/server/operations.ts", import.meta.url),
  "utf8",
);
const notificationWriterStart = operationsForNotificationSource.indexOf("export async function createCarePulseNotification(");
const notificationWriterEnd = operationsForNotificationSource.indexOf("\nexport async function createCarePulseAuditEvent(", notificationWriterStart);
const notificationWriterSource = operationsForNotificationSource.slice(notificationWriterStart, notificationWriterEnd);
assert.ok(notificationWriterStart >= 0 && notificationWriterEnd > notificationWriterStart);
assert.match(notificationWriterSource, /tablesDB\.createRow\(/, "new notifications must be inserted as rows");
assert.match(notificationWriterSource, /isRead:\s*false/, "new notifications must begin unread");
assert.doesNotMatch(
  notificationWriterSource,
  /tablesDB\.(?:updateRow|deleteRow|deleteRows)\s*\(/,
  "notification creation must not update or delete existing notification rows",
);

const notificationAppwriteConfig = JSON.parse(await readFile(
  new URL("../appwrite.config.json", import.meta.url),
  "utf8",
));
const notificationTableConfig = notificationAppwriteConfig.tables.find((table) => table.$id === "notifications");
assert.ok(notificationTableConfig, "Appwrite CLI config must declare the notifications table");
assert.equal(notificationTableConfig.enabled, true, "notifications table must be enabled");
assert.equal(notificationTableConfig.rowSecurity, true, "notifications table must enforce row-level security");
assert.deepEqual(notificationTableConfig.$permissions, [], "notifications table must not have table-wide permissions");
assert.deepEqual(
  notificationTableConfig.columns.find((column) => column.key === "recipientRole")?.elements,
  ["patient", "doctor", "admin"],
  "notification recipient roles must remain restricted to the application-supported roles",
);
assert.ok(
  notificationTableConfig.indexes.some((index) =>
    (index.attributes || index.columns || []).includes("recipientUserId")
  ),
  "notifications table must retain its recipient lookup index",
);

const sessionPolicyNow = Date.parse("2026-12-21T06:00:00.000Z");
assert.equal(
  APPLICATION_SESSION_COOKIE_MAX_AGE_MS,
  12 * 60 * 60 * 1000,
  "administrator/staff/doctor browser cookies are capped at twelve hours",
);
assert.equal(
  getApplicationSessionCookieExpiryMs("2026-12-24T06:00:00.000Z", sessionPolicyNow),
  sessionPolicyNow + APPLICATION_SESSION_COOKIE_MAX_AGE_MS,
  "longer Appwrite sessions must receive a twelve-hour application cookie expiry",
);
assert.equal(
  getApplicationSessionCookieExpiryMs("2026-12-21T10:00:00.000Z", sessionPolicyNow),
  Date.parse("2026-12-21T10:00:00.000Z"),
  "an earlier Appwrite expiry must be preserved",
);
assert.equal(
  getApplicationSessionCookieExpiryMs("2026-12-21T05:59:59.000Z", sessionPolicyNow),
  null,
  "expired Appwrite sessions must not create browser cookies",
);
assert.equal(
  getApplicationSessionCookieExpiryMs("not-a-date", sessionPolicyNow),
  null,
  "invalid Appwrite session expiry values must fail closed",
);

assert.equal(OTP_RATE_LIMIT_TRANSACTION_TTL_SECONDS, 120, "OTP rate limits must use the shared 120-second transaction policy");

assert.equal(
  isClinicTimezoneChangeAllowed("Africa/Nairobi", "Africa/Nairobi", true),
  true,
  "saving unchanged timezone while locks are active is allowed",
);
assert.equal(
  isClinicTimezoneChangeAllowed("Africa/Nairobi", "UTC", false),
  true,
  "timezone can be set before scheduling locks are activated",
);
assert.equal(
  isClinicTimezoneChangeAllowed("Africa/Nairobi", "UTC", true),
  false,
  "timezone changes must be blocked after schedule locks are active",
);
const schedulingRulesActionSource = await readFile(
  new URL("../lib/actions/scheduling-rules.actions.ts", import.meta.url),
  "utf8",
);
assert.ok(
  schedulingRulesActionSource.includes('tablesDB.getTable({ databaseId: DATABASE_ID, tableId: "appointment_schedule_locks" })') &&
    schedulingRulesActionSource.includes("Boolean(APPOINTMENT_SCHEDULE_LOCK_SECRET)"),
  "timezone changes must be blocked when the lock table or dedicated lock secret is present",
);

assert.ok(
  Number.isInteger(APPOINTMENT_SCHEDULE_TRANSACTION_TTL_SECONDS) &&
    APPOINTMENT_SCHEDULE_TRANSACTION_TTL_SECONDS >= 60 &&
    APPOINTMENT_SCHEDULE_TRANSACTION_TTL_SECONDS <= 3600,
  "schedule lock transactions must use an Appwrite-supported TTL (60–3600 seconds)",
);
const scheduleLockServerSource = await readFile(
  new URL("../lib/server/appointment-schedule-locks.ts", import.meta.url),
  "utf8",
);
assert.ok(
  scheduleLockServerSource.includes("ttl: APPOINTMENT_SCHEDULE_TRANSACTION_TTL_SECONDS"),
  "schedule lock transactions must use the validated Appwrite TTL constant",
);

const { reserveAppointmentScheduleLocks } = await loadTypeScriptModule("lib/appointment-schedule-lock-transaction.ts");
const { updateRowIfSnapshotCurrent, APPWRITE_TRANSACTION_TTL_SECONDS } = await loadTypeScriptModule("lib/transactional-row.ts");
assert.equal(APPWRITE_TRANSACTION_TTL_SECONDS, 120, "snapshot writes must use the shared 120-second transaction policy");
assert.equal(APPWRITE_TRANSACTION_TTL_SECONDS, APPOINTMENT_SCHEDULE_TRANSACTION_TTL_SECONDS, "all scheduling transactions must use the same supported TTL");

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
const scheduleLockPlan = buildAppointmentScheduleLockProvisioningPlan(null, []);
assert.equal(scheduleLockPlan.length, 5, "new schedule lock table plan contains one table and four columns");
assert.equal(scheduleLockPlan[0].action, "create-table");
assert.equal(scheduleLockPlan[0].tableId, APPOINTMENT_SCHEDULE_LOCK_TABLE_ID);
assert.equal(scheduleLockPlan[0].rowSecurity, true);
assert.deepEqual(scheduleLockPlan[0].permissions, []);
assert.ok(scheduleLockPlan.every(operation => operation.tableId === "appointment_schedule_locks"));

const existingScheduleLockTable = { enabled: true, rowSecurity: true, $permissions: [] };
const existingScheduleLockColumns = [
  { key: "resourceType", type: "string", format: "enum", status: "available", required: true, elements: ["doctor", "patient", "waitlist"] },
  { key: "resourceId", type: "string", format: "varchar", status: "available", required: true, size: 36 },
  { key: "clinicDate", type: "string", format: "varchar", status: "available", required: true, size: 10 },
  { key: "revision", type: "integer", status: "available", required: true, min: 1, max: 2147483647 },
];
const validRuntimeScheduleLockTable = {
  ...existingScheduleLockTable,
  columns: [
    { key: "resourceType", type: "string", format: "enum", status: "available", required: true, array: false, elements: ["doctor", "patient", "waitlist"] },
    { key: "resourceId", type: "varchar", status: "available", required: true, array: false, size: 36 },
    { key: "clinicDate", type: "varchar", status: "available", required: true, array: false, size: 10 },
    { key: "revision", type: "integer", status: "available", required: true, array: false, min: 1, max: 2147483647 },
  ],
};
assert.equal(isAppointmentScheduleLockTableReady(validRuntimeScheduleLockTable), true, "a fully private, enabled lock table with all available columns permits online booking");
assert.equal(isAppointmentScheduleLockTableReady({ ...validRuntimeScheduleLockTable, enabled: false }), false, "disabled schedule locks never permit public booking slots");
assert.equal(isAppointmentScheduleLockTableReady({ ...validRuntimeScheduleLockTable, rowSecurity: false }), false, "schedule locks without row security never permit public booking slots");
assert.equal(isAppointmentScheduleLockTableReady({ ...validRuntimeScheduleLockTable, $permissions: ["read:any"] }), false, "schedule locks with table-level permissions never permit public booking slots");
assert.equal(isAppointmentScheduleLockTableReady({ ...validRuntimeScheduleLockTable, columns: validRuntimeScheduleLockTable.columns.slice(0, 3) }), false, "an incomplete lock schema never permits public booking slots");
assert.equal(isAppointmentScheduleLockTableReady({ ...validRuntimeScheduleLockTable, columns: validRuntimeScheduleLockTable.columns.map(column => column.key === "revision" ? { ...column, status: "processing" } : column) }), false, "unavailable lock columns never permit public booking slots");
assert.equal(isAppointmentScheduleLockTableReady({ ...validRuntimeScheduleLockTable, columns: validRuntimeScheduleLockTable.columns.map(column => column.key === "resourceType" ? { ...column, elements: ["doctor", "patient"] } : column) }), false, "an incomplete resource enum never permits public booking slots");
assert.deepEqual(
  buildAppointmentScheduleLockProvisioningPlan(existingScheduleLockTable, existingScheduleLockColumns),
  [],
  "a correctly provisioned private lock table produces no changes",
);
assert.throws(
  () => buildAppointmentScheduleLockProvisioningPlan({ enabled: false, rowSecurity: true, $permissions: [] }, []),
  /table must be enabled/,
);
assert.throws(
  () => buildAppointmentScheduleLockProvisioningPlan({ enabled: true, rowSecurity: false, $permissions: [] }, []),
  /row security must be enabled/,
);
assert.throws(
  () => buildAppointmentScheduleLockProvisioningPlan({ enabled: true, rowSecurity: true, $permissions: ["read:any"] }, []),
  /permissions must be empty/,
);
assert.throws(
  () => buildAppointmentScheduleLockProvisioningPlan(existingScheduleLockTable, [
    { ...existingScheduleLockColumns[0], elements: ["doctor", "patient"] },
    ...existingScheduleLockColumns.slice(1),
  ]),
  /missing required elements/,
);
assert.equal(
  buildAppointmentScheduleLockProvisioningPlan(existingScheduleLockTable, existingScheduleLockColumns.slice(0, 3)).length,
  1,
  "an incomplete protected lock table can receive only its missing additive column",
);
const scheduleLockProvisionerSource = await readFile(
  new URL("../scripts/provision-appointment-schedule-locks.mjs", import.meta.url),
  "utf8",
);
assert.ok(scheduleLockProvisionerSource.includes('if (!apply)'));
assert.ok(scheduleLockProvisionerSource.includes("Use --apply only after backup confirmation"));
assert.ok(scheduleLockProvisionerSource.includes('args.has("--apply") && !args.has("--backup-confirmed")'));
assert.ok(!scheduleLockProvisionerSource.includes("seedHealthDepartments"));
const scheduleLockPlanSource = await readFile(
  new URL("../lib/schedule-lock-provisioning-plan.mjs", import.meta.url),
  "utf8",
);
assert.ok(scheduleLockPlanSource.includes("table-level permissions must be empty"));

assert.equal(
  matchesAppwriteColumnType({ type: "varchar" }, "varchar"),
  true,
  "ordinary Appwrite column types must still match exactly",
);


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
const patientNegotiationUi = await readFile(
  new URL("../components/patient/PatientAppointmentNegotiation.tsx", import.meta.url),
  "utf8",
);
assert.ok(
  patientNegotiationUi.includes("formatInTimeZone(String(proposedSchedule), timezone)"),
  "doctor-proposed appointment times must be displayed in the configured clinic timezone",
);
assert.ok(
  !patientNegotiationUi.includes("new Date(String(proposedSchedule)).toLocaleString()"),
  "patient proposal display must not silently use the browser's local timezone",
);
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


const appointmentMutationSources = await Promise.all([
  readFile(new URL("../lib/actions/patient-appointment.actions.ts", import.meta.url), "utf8"),
  readFile(new URL("../lib/actions/doctor-appointment.actions.ts", import.meta.url), "utf8"),
  readFile(new URL("../lib/actions/appointment.actions.ts", import.meta.url), "utf8"),
  readFile(new URL("../lib/actions/waitlist.actions.ts", import.meta.url), "utf8"),
  readFile(new URL("../lib/actions/clinical.actions.ts", import.meta.url), "utf8"),
]);
const scheduleLockSources = await Promise.all([
  readFile(new URL("../lib/server/appointment-schedule-locks.ts", import.meta.url), "utf8"),
  readFile(new URL("../lib/doctor-availability.ts", import.meta.url), "utf8"),
  readFile(new URL("../lib/server/waitlist.ts", import.meta.url), "utf8"),
  readFile(new URL("../lib/appwrite.config.ts", import.meta.url), "utf8"),
]);
assert.ok(
  scheduleLockSources[0].includes("APPOINTMENT_SCHEDULE_LOCK_SECRET") &&
    !scheduleLockSources[0].includes("API_KEY"),
  "schedule locks must use a dedicated stable secret, not the rotating Appwrite API key",
);
assert.ok(
  scheduleLockSources[0].includes("APPOINTMENT_SCHEDULE_LOCK_SECRET.length < 32") &&
    scheduleLockSources[0].includes("tablesDB.getTable") &&
    scheduleLockSources[0].includes("isAppointmentScheduleLockTableReady(table)"),
  "public availability lock readiness must fail closed unless a strong secret and valid live table schema are present",
);
assert.ok(
  scheduleLockSources[1].includes('Query.equal("status", ["offered"])') &&
    scheduleLockSources[1].includes("offerExpiresAt") &&
    scheduleLockSources[1].includes("activeOffersOnClinicDay"),
  "unexpired waitlist offers must be treated as availability and daily-capacity holds",
);
assert.ok(
  scheduleLockSources[2].includes("withAppointmentScheduleLocks") &&
    scheduleLockSources[2].includes("claimWaitlistCandidate"),
  "waitlist offer allocation must be serialized with appointment booking",
);
assert.ok(
  scheduleLockSources[3].includes("CAREPULSE_SCHEDULE_LOCK_SECRET: APPOINTMENT_SCHEDULE_LOCK_SECRET"),
  "the dedicated stable lock secret must be wired from server environment",
);
const waitlistAvailabilityLogicSource = await readFile(
  new URL("../lib/waitlist-scheduling-logic.ts", import.meta.url),
  "utf8",
);
assert.ok(
  waitlistAvailabilityLogicSource.includes("hasActiveWaitlistOfferOverlap"),
  "waitlist offer interval occupancy remains isolated in a pure tested helper",
);
const availabilityMutationSource = await readFile(
  new URL("../lib/actions/availability.actions.ts", import.meta.url),
  "utf8",
);
const bookableAvailabilitySource = availabilityMutationSource.slice(
  availabilityMutationSource.indexOf("export async function getDoctorBookableAvailability"),
  availabilityMutationSource.indexOf("export async function getAvailabilityDirectory"),
);
assert.ok(bookableAvailabilitySource.includes("await isAppointmentScheduleLockServiceReady()"), "public bookable availability must verify the schedule lock service before querying slots");
assert.ok(bookableAvailabilitySource.includes("windows: []") && bookableAvailabilitySource.includes("Online booking is temporarily unavailable"), "unconfigured schedule locks must fail closed with no patient-visible slots");

const availabilityMutationBlocks = [
  availabilityMutationSource.slice(
    availabilityMutationSource.indexOf("export async function createDoctorAvailability"),
    availabilityMutationSource.indexOf("export async function cancelDoctorAvailability"),
  ),
  availabilityMutationSource.slice(
    availabilityMutationSource.indexOf("export async function cancelDoctorAvailability"),
    availabilityMutationSource.indexOf("export async function blockDoctorAvailability"),
  ),
  availabilityMutationSource.slice(
    availabilityMutationSource.indexOf("export async function blockDoctorAvailability"),
    availabilityMutationSource.indexOf("export async function getDoctorBookableAvailability"),
  ),
];
for (const [index, source] of availabilityMutationBlocks.entries()) {
  assert.ok(
    source.includes("withAppointmentScheduleLocks") && source.includes("transactionId"),
    "doctor availability create, cancel and block must share the provider mutex transaction (" + index + ")",
  );
  assert.ok(
    !source.includes("patientUserId:"),
    "provider availability changes must use a doctor-only mutex, not a synthetic patient lock (" + index + ")",
  );
  if (index > 0) {
    assert.ok(
      source.includes("hasActiveWaitlistOfferOverlap") &&
        source.includes('Query.equal("status", ["offered"])'),
      "availability cancellation and block preserve active waitlist holds (" + index + ")",
    );
  }
}
const scheduleMutationSources = await Promise.all([
  readFile(new URL("../lib/actions/doctor-appointment.actions.ts", import.meta.url), "utf8"),
  readFile(new URL("../lib/actions/appointment.actions.ts", import.meta.url), "utf8"),
  readFile(new URL("../lib/actions/waitlist.actions.ts", import.meta.url), "utf8"),
]).then(sources => sources.map(source => source.replace(/\r\n/g, "\n")));
assert.ok(
  scheduleMutationSources.every(source => source.includes("withAppointmentScheduleLocks")),
  "doctor, admin/patient-booking and waitlist-accept scheduling writes must share the same mutex",
);

const doctorProposalStart = scheduleMutationSources[0].indexOf("export async function proposeDoctorAppointmentTime(");
const doctorProposalEnd = scheduleMutationSources[0].indexOf("\nexport async function respondToDoctorAppointmentProposal(", doctorProposalStart);
const doctorProposalSource = scheduleMutationSources[0].slice(doctorProposalStart, doctorProposalEnd);
assert.ok(
  doctorProposalSource.includes("withAppointmentScheduleLocks") &&
    doctorProposalSource.includes("updateRowIfSnapshotCurrentInTransaction") &&
    doctorProposalSource.includes("expectedUpdatedAt: String(existing.$updatedAt || \"\")") &&
    doctorProposalSource.includes("getDoctorProposalFailureMessage(error)"),
  "doctor time proposals must validate, update their original snapshot and reserve both clinic-day locks transactionally",
);
assert.ok(
  scheduleMutationSources[0].includes('case "DOCTOR_NOT_AVAILABLE"') &&
    scheduleMutationSources[0].includes('case "APPOINTMENT_SCHEDULE_CONFLICT"') &&
    scheduleMutationSources[0].includes('case "APPOINTMENT_STATE_CONFLICT"'),
  "expected doctor proposal validation and concurrency failures must return safe user-facing messages instead of escaping as server-action exceptions",
);
assert.ok(
  scheduleMutationSources[2].includes("currentSlotAppointment.status !== \"cancelled\"") &&
    scheduleMutationSources[2].includes("rowId: String(entry.offeredAppointmentId),\n        transactionId,"),
  "waitlist acceptance must revalidate the released appointment inside the reservation transaction",
);
assert.ok(
  scheduleMutationSources[2].includes("WAITLIST_SOURCE_APPOINTMENT_CHANGED") &&
    scheduleMutationSources[2].includes("currentAppointment.status !== \"cancelled\"") &&
    scheduleMutationSources[2].includes("doctorId: waitlistDoctorId"),
  "waitlist joining must revalidate the cancelled source appointment under doctor-day and membership locks",
);
assert.ok(
  scheduleMutationSources[2].includes("durationMinutes,\n        appointmentId,\n        entryId,"),
  "waitlist acceptance must exclude its deterministic appointment row and its own offer during final validation",
);
for (const [index, source] of appointmentMutationSources.entries()) {
  assert.ok(
    source.includes("updateRowIfSnapshotCurrent"),
    "patient, doctor, admin and waitlist state transitions use snapshot-checked transactions (" + index + ")",
  );
}
assert.ok(
  appointmentMutationSources[1].includes('expectedUpdatedAt: String(existing.$updatedAt || "")'),
  "doctor appointment transitions compare the original appointment version",
);
assert.ok(
  appointmentMutationSources[2].includes('expectedUpdatedAt: String(existing.$updatedAt || "")'),
  "administrator appointment transitions compare the original appointment version",
);
assert.ok(
  appointmentMutationSources[4].includes("updateRowIfSnapshotCurrentInTransaction") &&
    appointmentMutationSources[4].includes('expectedUpdatedAt: String(appointmentSnapshot.$updatedAt || "")'),
  "doctor appointment outcomes compare the original appointment version inside their transaction",
);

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
const notificationTable = appwriteConfig.tables.find((table) => table.$id === "notifications");
assert.ok(notificationTable, "Appwrite config must declare the notifications table");
assert.deepEqual(
  notificationTable.columns.find((column) => column.key === "type")?.elements,
  [
    "appointment_created",
    "appointment_scheduled",
    "appointment_cancelled",
    "appointment_completed",
    "appointment_no_show",
    "appointment_reminder",
    "consultation_signed",
    "prescription_issued",
    "medical_record_uploaded",
    "lab_order_created",
    "lab_result_ready",
    "lab_order_cancelled",
    "lab_result_available",
  ],
  "Appwrite CLI notification type enum must match application and live table contracts",
);
assert.deepEqual(
  notificationTable.columns.find((column) => column.key === "resourceType")?.elements,
  ["appointment", "consultation", "prescription", "medical_record", "lab_order"],
  "Appwrite CLI notification resourceType enum must include lab_order",
);
const scheduleLockTable = appwriteConfig.tables.find((table) => table.$id === "appointment_schedule_locks");
assert.ok(scheduleLockTable, "Appwrite config must declare the appointment schedule-lock table");
assert.equal(scheduleLockTable.rowSecurity, true, "schedule locks must have row security enabled");
assert.deepEqual(
  scheduleLockTable.columns.find(column => column.key === "resourceType")?.elements,
  ["doctor", "patient", "waitlist"],
  "the lock resource enum must include the global waitlist membership lock",
);
assert.deepEqual(scheduleLockTable.$permissions, [], "schedule locks must have no table-level permissions");
assert.deepEqual(
  scheduleLockTable.columns.map((column) => column.key),
  ["resourceType", "resourceId", "clinicDate", "revision"],
  "schedule locks store only resource type, opaque resource ID, clinic-local date and revision",
);
assert.deepEqual(scheduleLockTable.indexes, [], "deterministic schedule-lock row IDs do not require public lookup indexes");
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
assert.ok(
  operationsMigration.includes('const scheduleLocks = "appointment_schedule_locks";') &&
    operationsMigration.includes('await provisionTable(scheduleLocks, "Appointment Schedule Locks"'),
  "operations migration must idempotently provision the private schedule-lock table",
);
assert.ok(
  operationsMigration.includes('columnCreators.enum(scheduleLocks, "resourceType", ["doctor", "patient", "waitlist"], true)') &&
    operationsMigration.includes('ensureEnumElements(scheduleLocks, "resourceType", ["waitlist"])') &&
    operationsMigration.includes('columnCreators.integer(scheduleLocks, "revision", true, 1, 2147483647)'),
  "schedule-lock migration must enforce resource type and a positive bounded revision",
);
assert.ok(operationsMigration.includes('"DEPARTMENT_COLLECTION_ID"'), "department migration must require the configured department table");


function createTransactionalRowDouble(initialRow, options = {}) {
  let nextTransaction = 0;
  const row = { ...initialRow };
  const transactions = new Map();
  const calls = [];

  const api = {
    async createTransaction({ ttl }) {
      const $id = "tx-" + (++nextTransaction);
      transactions.set($id, { ttl, snapshot: null, staged: null, rolledBack: false, committed: false });
      calls.push(["createTransaction", $id]);
      return { $id };
    },
    async getRow({ transactionId }) {
      const transaction = transactions.get(transactionId);
      if (!transaction) return { ...row };
      if (!transaction.snapshot) transaction.snapshot = { ...row };
      return { ...transaction.snapshot, ...(transaction.staged || {}) };
    },
    async updateRow({ rowId, data, transactionId }) {
      const transaction = transactions.get(transactionId);
      if (!transaction?.snapshot) throw new Error("TRANSACTION_READ_REQUIRED");
      transaction.staged = { ...data };
      calls.push(["updateRow", rowId, transactionId]);
      if (options.mutateBeforeCommit) {
        row.status = "cancelled";
        row.$updatedAt = "external-commit";
      }
      return { ...transaction.snapshot, ...transaction.staged };
    },
    async updateTransaction({ transactionId, commit, rollback }) {
      const transaction = transactions.get(transactionId);
      if (!transaction) throw new Error("TRANSACTION_NOT_FOUND");
      if (rollback) {
        transaction.rolledBack = true;
        calls.push(["rollback", transactionId]);
        return;
      }
      if (commit) {
        if (row.$updatedAt !== transaction.snapshot?.$updatedAt) {
          const error = new Error("Concurrent update");
          error.code = 409;
          throw error;
        }
        Object.assign(row, transaction.staged || {}, { $updatedAt: "committed-" + transactionId });
        transaction.committed = true;
        calls.push(["commit", transactionId]);
      }
    },
  };

  return { api, row, transactions, calls };
}

const snapshotDouble = createTransactionalRowDouble({
  $id: "appointment-1",
  $updatedAt: "version-1",
  status: "pending",
});
const committedRow = await updateRowIfSnapshotCurrent(snapshotDouble.api, {
  databaseId: "carepulse",
  tableId: "appointments",
  rowId: "appointment-1",
  expectedUpdatedAt: "version-1",
  data: { status: "scheduled" },
});
assert.equal(committedRow.status, "scheduled");
assert.equal(snapshotDouble.row.status, "scheduled");
const invalidTtlDouble = createTransactionalRowDouble({
  $id: "appointment-invalid-ttl",
  $updatedAt: "2026-12-21T04:00:00.000Z",
  status: "pending",
});
await assert.rejects(
  () => updateRowIfSnapshotCurrent(invalidTtlDouble.api, {
    databaseId: "carepulse",
    tableId: "appointments",
    rowId: "appointment-invalid-ttl",
    expectedUpdatedAt: "2026-12-21T04:00:00.000Z",
    data: { status: "scheduled" },
    transactionTtlSeconds: 20,
  }),
  /INVALID_TRANSACTION_TTL/,
  "snapshot transactions must reject Appwrite-invalid TTL overrides",
);
assert.equal(invalidTtlDouble.calls.length, 0, "invalid TTLs must be rejected before creating a transaction");

assert.equal([...snapshotDouble.transactions.values()][0].committed, true);
assert.equal([...snapshotDouble.transactions.values()][0].ttl, APPWRITE_TRANSACTION_TTL_SECONDS);
assert.equal(snapshotDouble.calls.some(([name]) => name === "rollback"), false);

const staleSnapshotDouble = createTransactionalRowDouble({
  $id: "appointment-2",
  $updatedAt: "version-2",
  status: "cancelled",
});
await assert.rejects(
  () => updateRowIfSnapshotCurrent(staleSnapshotDouble.api, {
    databaseId: "carepulse",
    tableId: "appointments",
    rowId: "appointment-2",
    expectedUpdatedAt: "version-1",
    data: { status: "scheduled" },
  }),
  /APPOINTMENT_STATE_CONFLICT/,
);
assert.equal(staleSnapshotDouble.row.status, "cancelled");
assert.equal([...staleSnapshotDouble.transactions.values()][0].rolledBack, true);

const commitConflictDouble = createTransactionalRowDouble({
  $id: "appointment-3",
  $updatedAt: "version-3",
  status: "pending",
}, { mutateBeforeCommit: true });
await assert.rejects(
  () => updateRowIfSnapshotCurrent(commitConflictDouble.api, {
    databaseId: "carepulse",
    tableId: "appointments",
    rowId: "appointment-3",
    expectedUpdatedAt: "version-3",
    data: { status: "scheduled" },
  }),
  /APPOINTMENT_STATE_CONFLICT/,
);
assert.equal(commitConflictDouble.row.status, "cancelled");
assert.equal([...commitConflictDouble.transactions.values()][0].rolledBack, true);
const membershipTestSecret = "unit-test-lock-secret-0123456789abcdef";
const membershipLockA = buildWaitlistMembershipLock("patient-user-1", "doctor-profile-1", membershipTestSecret);
const membershipLockRepeat = buildWaitlistMembershipLock("patient-user-1", "doctor-profile-1", membershipTestSecret);
const membershipLockOtherDoctor = buildWaitlistMembershipLock("patient-user-1", "doctor-profile-2", membershipTestSecret);
const membershipLockOtherPatient = buildWaitlistMembershipLock("patient-user-2", "doctor-profile-1", membershipTestSecret);
assert.throws(
  () => buildWaitlistMembershipLock("patient-user-1", "doctor-profile-1", "short-secret"),
  /INVALID_WAITLIST_MEMBERSHIP_LOCK/,
  "waitlist membership mutexes reject weak secrets",
);
assert.deepEqual(membershipLockA, membershipLockRepeat);
assert.equal(membershipLockA.resourceType, "waitlist");
assert.equal(membershipLockA.clinicDate, "membership");
assert.equal(membershipLockA.resourceId.length, 36);
assert.equal(membershipLockA.rowId.length, 36);
assert.notEqual(membershipLockA.rowId, membershipLockOtherDoctor.rowId);
assert.notEqual(membershipLockA.rowId, membershipLockOtherPatient.rowId);
assert.ok(!membershipLockA.resourceId.includes("patient-user-1") && !membershipLockA.rowId.includes("doctor-profile-1"));

const sameDayLocks = buildAppointmentScheduleLocks({
  doctorId: "doctor-profile-1",
  patientUserId: "patient-user-1",
  schedule: "2026-12-17T10:00:00.000Z",
  durationMinutes: 30,
  timeZone: "Africa/Nairobi",
  doctorBufferMinutes: 0,
}, "unit-test-lock-secret");
assert.equal(sameDayLocks.length, 2);
assert.deepEqual(sameDayLocks.map(lock => lock.resourceType).sort(), ["doctor", "patient"]);
assert.ok(sameDayLocks.every(lock => lock.rowId.length === 36));
assert.notEqual(
  deriveScheduleLockRowId("doctor", "doctor-profile-1", "2026-12-17", "unit-test-lock-secret"),
  deriveScheduleLockRowId("patient", "doctor-profile-1", "2026-12-17", "unit-test-lock-secret"),
);
assert.notEqual(
  deriveScheduleLockRowId("doctor", "doctor-profile-1", "2026-12-17", "unit-test-lock-secret"),
  deriveScheduleLockRowId("doctor", "doctor-profile-1", "2026-12-18", "unit-test-lock-secret"),
);
assert.deepEqual(
  getClinicDatesCovered(Date.parse("2026-12-17T20:30:00.000Z"), Date.parse("2026-12-17T22:30:00.000Z"), "Africa/Nairobi"),
  ["2026-12-17", "2026-12-18"],
  "a booking crossing clinic midnight reserves both clinic dates",
);
assert.equal(
  getClinicDatesCovered(Date.parse("2026-03-08T06:30:00.000Z"), Date.parse("2026-03-08T07:30:00.000Z"), "America/New_York").length,
  1,
  "DST spring-forward does not create a phantom clinic date",
);
const bufferedLocks = buildAppointmentScheduleLocks({
  doctorId: "doctor-profile-1",
  patientUserId: "patient-user-1",
  schedule: "2026-12-17T20:30:00.000Z",
  durationMinutes: 30,
  timeZone: "Africa/Nairobi",
  doctorBufferMinutes: 60,
}, "unit-test-lock-secret");
assert.ok(bufferedLocks.some(lock => lock.resourceType === "doctor" && lock.clinicDate === "2026-12-18"));
assert.ok(!bufferedLocks.some(lock => lock.resourceType === "patient" && lock.clinicDate === "2026-12-18"),
  "doctor buffers extend only provider occupancy");
const unassignedLocks = buildAppointmentScheduleLocks({
  doctorId: null,
  patientUserId: "patient-user-2",
  schedule: "2026-12-17T10:00:00.000Z",
  durationMinutes: 30,
  timeZone: "Africa/Nairobi",
  doctorBufferMinutes: 0,
}, "unit-test-lock-secret");
assert.equal(unassignedLocks.length, 1, "a patient request without a verified doctor still reserves patient availability");
assert.equal(unassignedLocks[0].resourceType, "patient");

const waitlistReason = resolveWaitlistAppointmentReason("  My own appointment reason  ");
assert.equal(waitlistReason, "My own appointment reason", "new waitlist booking retains only the accepting patient's own reason");
assert.equal(
  resolveWaitlistAppointmentReason("   "),
  "Appointment requested from cancellation waitlist",
  "empty waitlist reasons use a static generic fallback",
);
assert.equal(
  resolveWaitlistAppointmentReason({ reason: "not a string" }),
  "Appointment requested from cancellation waitlist",
  "malformed waitlist reason values fail to a static fallback",
);
const waitlistActionSource = await readFile(
  new URL("../lib/actions/waitlist.actions.ts", import.meta.url),
  "utf8",
);
assert.ok(
  waitlistActionSource.includes("reason: resolveWaitlistAppointmentReason(entry.reason)"),
  "accepted waitlist appointments must derive reason text from the accepting patient's entry",
);
assert.ok(
  !waitlistActionSource.includes("reason: String(currentSlotAppointment.reason"),
  "cancelled source appointment reason must never be copied into a new patient's appointment",
);

const activeOfferOccupancyNow = Date.parse("2026-12-17T08:00:00.000Z");
const activeOfferOccupancy = {
  status: "offered",
  offeredSchedule: "2026-12-17T10:00:00.000Z",
  offerExpiresAt: "2026-12-17T12:00:00.000Z",
  durationMinutes: 30,
};
assert.equal(
  hasActiveWaitlistOfferOverlap(
    [activeOfferOccupancy],
    Date.parse("2026-12-17T10:15:00.000Z"),
    Date.parse("2026-12-17T11:00:00.000Z"),
    0,
    activeOfferOccupancyNow,
  ),
  true,
  "an active waitlist offer blocks an overlapping availability edit",
);
assert.equal(
  hasActiveWaitlistOfferOverlap(
    [activeOfferOccupancy],
    Date.parse("2026-12-17T10:00:00.000Z"),
    Date.parse("2026-12-17T11:00:00.000Z"),
    0,
    Date.parse("2026-12-17T12:00:00.000Z"),
  ),
  false,
  "a waitlist offer stops holding the interval at expiry",
);
assert.equal(
  hasActiveWaitlistOfferOverlap(
    [{ ...activeOfferOccupancy, status: "declined" }],
    Date.parse("2026-12-17T10:00:00.000Z"),
    Date.parse("2026-12-17T11:00:00.000Z"),
    0,
    activeOfferOccupancyNow,
  ),
  false,
  "declined waitlist offers do not hold provider time",
);
assert.equal(
  hasActiveWaitlistOfferOverlap(
    [activeOfferOccupancy],
    Date.parse("2026-12-17T10:30:00.000Z"),
    Date.parse("2026-12-17T11:00:00.000Z"),
    30,
    activeOfferOccupancyNow,
  ),
  true,
  "provider buffers extend active-offer occupancy",
);
assert.equal(
  hasActiveWaitlistOfferOverlap(
    [{ ...activeOfferOccupancy, offerExpiresAt: "not-a-date" }],
    Date.parse("2026-12-17T14:00:00.000Z"),
    Date.parse("2026-12-17T15:00:00.000Z"),
    0,
    activeOfferOccupancyNow,
  ),
  true,
  "malformed active-offer expiry data fails closed",
);
assert.throws(
  () => hasActiveWaitlistOfferOverlap(
    [activeOfferOccupancy],
    Date.parse("2026-12-17T11:00:00.000Z"),
    Date.parse("2026-12-17T10:00:00.000Z"),
    0,
    activeOfferOccupancyNow,
  ),
  /Invalid waitlist occupancy interval/,
);

const doctorAvailabilityLocks = buildAppointmentScheduleLocks({
  doctorId: "doctor-profile-1",
  patientUserId: null,
  schedule: "2026-12-17T20:30:00.000Z",
  durationMinutes: 720,
  timeZone: "Africa/Nairobi",
  doctorBufferMinutes: 60,
}, "unit-test-lock-secret");
assert.ok(doctorAvailabilityLocks.length >= 2, "a 12-hour provider availability window can reserve the dates crossed by its provider buffer");
assert.ok(
  doctorAvailabilityLocks.every(lock => lock.resourceType === "doctor"),
  "provider availability changes reserve provider-day mutexes without requiring a patient account",
);
assert.ok(
  doctorAvailabilityLocks.some(lock => lock.clinicDate === "2026-12-18"),
  "provider-only locks include the next clinic-local date when a window and provider buffer cross midnight",
);
assert.throws(
  () => buildAppointmentScheduleLocks({
    doctorId: null,
    patientUserId: null,
    schedule: "2026-12-17T10:00:00.000Z",
    durationMinutes: 30,
    timeZone: "Africa/Nairobi",
    doctorBufferMinutes: 0,
  }, "unit-test-lock-secret"),
  /Invalid appointment schedule-lock input/,
  "a lock request must identify at least one provider or patient resource",
);



let propertySeed = 0x5eed1234;
function nextPropertyInt(maxExclusive) {
  propertySeed = (Math.imul(propertySeed, 1664525) + 1013904223) >>> 0;
  return propertySeed % maxExclusive;
}

function clinicDateKeyForProperty(timestamp, timeZone) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(timestamp));
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return values.year + "-" + values.month + "-" + values.day;
}

function independentlyExpectedClinicDates(startAt, endAt, timeZone) {
  if (!Number.isFinite(startAt) || !Number.isFinite(endAt) || endAt <= startAt) {
    throw new RangeError("Invalid property-test interval.");
  }
  const dates = new Set();
  for (let cursor = startAt; cursor < endAt; cursor += 60_000) {
    dates.add(clinicDateKeyForProperty(cursor, timeZone));
  }
  dates.add(clinicDateKeyForProperty(endAt - 1, timeZone));
  return [...dates].sort();
}

// Seeded schedule-lock invariants: row identities are stable, unique per
// resource/day, sorted, and cover exactly the dates in each half-open interval.
const propertyTimeZones = ["UTC", "Africa/Nairobi", "America/New_York", "Pacific/Auckland"];
const propertyLockSecret = "property-lock-secret-0123456789abcdef";
const observedLockIdentities = new Map();
for (let propertyCase = 0; propertyCase < 100; propertyCase += 1) {
  const timeZone = propertyTimeZones[nextPropertyInt(propertyTimeZones.length)];
  const scheduleStart = Date.UTC(2027, 0, 1) + nextPropertyInt(365 * 24 * 60) * 60_000;
  const durationMinutes = 5 + nextPropertyInt(476);
  const bufferMinutes = nextPropertyInt(121);
  const doctorId = "property-doctor-" + propertyCase;
  const patientUserId = "property-patient-" + propertyCase;
  const bufferMs = bufferMinutes * 60_000;
  const durationMs = durationMinutes * 60_000;
  const hasPrevious = propertyCase % 3 === 0;
  const previousStart = scheduleStart - (1 + nextPropertyInt(72 * 60)) * 60_000;
  const previousDuration = 5 + nextPropertyInt(476);
  const previous = hasPrevious
    ? {
        doctorId,
        patientUserId,
        schedule: new Date(previousStart).toISOString(),
        durationMinutes: previousDuration,
      }
    : null;

  const generatedLocks = buildAppointmentScheduleLocks({
    doctorId,
    patientUserId,
    schedule: new Date(scheduleStart).toISOString(),
    durationMinutes,
    timeZone,
    doctorBufferMinutes: bufferMinutes,
    previous,
  }, propertyLockSecret);

  const expectedLockIdentities = new Set();
  function addExpectedLockDates(resourceType, resourceId, intervalStart, intervalEnd) {
    const dates = getClinicDatesCovered(intervalStart, intervalEnd, timeZone);
    const independentlyExpectedDates = independentlyExpectedClinicDates(intervalStart, intervalEnd, timeZone);
    assert.deepEqual(
      dates,
      independentlyExpectedDates,
      "production clinic-local date coverage must match independent minute-granularity calculation",
    );
    assert.deepEqual(
      dates,
      [...new Set(dates)].sort(),
      "clinic-local date coverage must be unique and sorted",
    );
    assert.equal(dates[0], clinicDateKeyForProperty(intervalStart, timeZone));
    assert.equal(dates.at(-1), clinicDateKeyForProperty(intervalEnd - 1, timeZone));
    for (const clinicDate of independentlyExpectedDates) {
      expectedLockIdentities.add(resourceType + "|" + resourceId + "|" + clinicDate);
    }
  }

  addExpectedLockDates("doctor", doctorId, scheduleStart - bufferMs, scheduleStart + durationMs + bufferMs);
  addExpectedLockDates("patient", patientUserId, scheduleStart, scheduleStart + durationMs);
  if (previous) {
    const previousStartMs = Date.parse(previous.schedule);
    const previousDurationMs = previous.durationMinutes * 60_000;
    addExpectedLockDates("doctor", doctorId, previousStartMs - bufferMs, previousStartMs + previousDurationMs + bufferMs);
    addExpectedLockDates("patient", patientUserId, previousStartMs, previousStartMs + previousDurationMs);
  }

  const actualLockIdentities = generatedLocks.map(lock =>
    lock.resourceType + "|" + lock.resourceId + "|" + lock.clinicDate
  );
  assert.deepEqual(
    actualLockIdentities.slice().sort(),
    [...expectedLockIdentities].sort(),
    "schedule locks must exactly cover current and previous resource/date intervals",
  );

  const rowIds = generatedLocks.map(lock => lock.rowId);
  assert.equal(new Set(rowIds).size, rowIds.length, "one schedule-lock row may exist per resource and clinic date");
  assert.deepEqual(
    rowIds,
    rowIds.slice().sort((left, right) => left.localeCompare(right)),
    "schedule-lock row IDs must be returned in stable sorted order",
  );

  for (const lock of generatedLocks) {
    assert.match(lock.rowId, /^sl-[a-f0-9]{33}$/);
    assert.equal(
      lock.rowId,
      deriveScheduleLockRowId(lock.resourceType, lock.resourceId, lock.clinicDate, propertyLockSecret),
      "schedule-lock IDs must deterministically encode their resource/date identity",
    );
    assert.notEqual(
      lock.rowId,
      deriveScheduleLockRowId(lock.resourceType, lock.resourceId, lock.clinicDate, propertyLockSecret + "-other"),
      "schedule-lock IDs must be isolated by the dedicated secret",
    );
    const identity = lock.resourceType + "|" + lock.resourceId + "|" + lock.clinicDate;
    const existingIdentity = observedLockIdentities.get(lock.rowId);
    assert.ok(
      existingIdentity === undefined || existingIdentity === identity,
      "different resource/date identities must not share a schedule-lock row ID",
    );
    observedLockIdentities.set(lock.rowId, identity);
  }
}

// Seeded waitlist occupancy invariants compare the production helper with the
// half-open interval overlap rule for active, expired and non-offered records.
for (let propertyCase = 0; propertyCase < 120; propertyCase += 1) {
  const now = Date.UTC(2027, 0, 1) + nextPropertyInt(365 * 24 * 60) * 60_000;
  const windowStart = now + (nextPropertyInt(8 * 60) - 4 * 60) * 60_000;
  const windowEnd = windowStart + (5 + nextPropertyInt(240)) * 60_000;
  const providerBufferMinutes = nextPropertyInt(121);
  const bufferMs = providerBufferMinutes * 60_000;
  const offers = Array.from({ length: 5 }, () => ({
    status: ["offered", "accepted", "declined", "cancelled"][nextPropertyInt(4)],
    offeredSchedule: new Date(windowStart + (nextPropertyInt(8 * 60) - 4 * 60) * 60_000).toISOString(),
    offerExpiresAt: new Date(now + (nextPropertyInt(60 * 60) - 12 * 60) * 60_000).toISOString(),
    durationMinutes: 5 + nextPropertyInt(476),
  }));
  const expectedOverlap = offers.some(offer => {
    if (offer.status !== "offered" || Date.parse(offer.offerExpiresAt) <= now) return false;
    const offeredStart = Date.parse(offer.offeredSchedule);
    const offeredEnd = offeredStart + offer.durationMinutes * 60_000;
    return offeredStart < windowEnd + bufferMs && windowStart - bufferMs < offeredEnd;
  });
  assert.equal(
    hasActiveWaitlistOfferOverlap(offers, windowStart, windowEnd, providerBufferMinutes, now),
    expectedOverlap,
    "waitlist occupancy must match the active, unexpired half-open overlap rule",
  );
}

// Strict interval boundaries must not be treated as overlaps.
const propertyBoundaryNow = Date.UTC(2027, 3, 1, 8, 0, 0);
const propertyBoundaryStart = propertyBoundaryNow + 2 * 60 * 60 * 1000;
const propertyBoundaryEnd = propertyBoundaryStart + 60 * 60 * 1000;
const propertyBoundaryBufferMs = 15 * 60 * 1000;
const touchingAfter = {
  status: "offered",
  offeredSchedule: new Date(propertyBoundaryEnd + propertyBoundaryBufferMs).toISOString(),
  offerExpiresAt: new Date(propertyBoundaryNow + 6 * 60 * 60 * 1000).toISOString(),
  durationMinutes: 30,
};
const touchingBefore = {
  status: "offered",
  offeredSchedule: new Date(propertyBoundaryStart - propertyBoundaryBufferMs - 30 * 60 * 1000).toISOString(),
  offerExpiresAt: new Date(propertyBoundaryNow + 6 * 60 * 60 * 1000).toISOString(),
  durationMinutes: 30,
};
assert.equal(hasActiveWaitlistOfferOverlap([touchingAfter], propertyBoundaryStart, propertyBoundaryEnd, 15, propertyBoundaryNow), false);
assert.equal(hasActiveWaitlistOfferOverlap([touchingBefore], propertyBoundaryStart, propertyBoundaryEnd, 15, propertyBoundaryNow), false);

// Seeded OTP properties exercise namespace separation, deterministic HMAC IDs,
// rate-limit thresholds, window expiry and per-token verification lockouts.
const propertyOtpScopes = ["email", "ip", "verify-ip"];
for (let propertyCase = 0; propertyCase < 100; propertyCase += 1) {
  const identifier = "property-identifier-" + propertyCase + "@example.test";
  const secret = "property-otp-secret-" + propertyCase + "-0123456789abcdef";
  const ids = propertyOtpScopes.map(scope => buildOtpRateLimitRowId(scope, identifier, secret));
  assert.equal(new Set(ids).size, propertyOtpScopes.length, "OTP rate-limit scopes must have distinct namespaces");
  for (let index = 0; index < propertyOtpScopes.length; index += 1) {
    const scope = propertyOtpScopes[index];
    assert.equal(ids[index].length, 36, "OTP row IDs must fit the Appwrite row ID limit");
    assert.equal(ids[index], buildOtpRateLimitRowId(scope, identifier, secret), "OTP HMAC IDs must be deterministic");
    assert.notEqual(ids[index], buildOtpRateLimitRowId(scope, identifier, secret + "-rotated"));
    assert.ok(!ids[index].includes(identifier), "raw identity data must not appear in OTP row IDs");
  }
}

for (const limit of [1, 2, 3, 5, 10, 20]) {
  for (let propertyCase = 0; propertyCase < 12; propertyCase += 1) {
    const windowMs = (1 + nextPropertyInt(60)) * 60_000;
    const start = Date.UTC(2027, 0, 1) + nextPropertyInt(365 * 24 * 60) * 60_000;
    let record = null;
    for (let attempt = 1; attempt <= limit; attempt += 1) {
      const decision = evaluateOtpRateLimit(record, start + attempt * 1000, limit, windowMs);
      assert.equal(decision.allowed, true, "each request below the configured OTP limit must be allowed");
      assert.equal(decision.failures, attempt, "OTP failure/request count must increase monotonically within the window");
      record = decision;
    }
    const denied = evaluateOtpRateLimit(record, start + (limit + 1) * 1000, limit, windowMs);
    assert.equal(denied.allowed, false, "the first request beyond the OTP limit must be denied");
    const reset = evaluateOtpRateLimit(record, Date.parse(record.lockedUntil) + 1, limit, windowMs);
    assert.equal(reset.allowed, true, "an expired OTP window must reset");
    assert.equal(reset.failures, 1, "an expired OTP window must start a fresh counter");
  }
}

for (let propertyCase = 0; propertyCase < 60; propertyCase += 1) {
  const maxAttempts = 2 + nextPropertyInt(9);
  const windowMs = (1 + nextPropertyInt(20)) * 60_000;
  const start = Date.UTC(2027, 0, 1) + nextPropertyInt(365 * 24 * 60) * 60_000;
  let record = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const decision = evaluateOtpVerificationAttempt(record, start + attempt * 1000, maxAttempts, windowMs);
    assert.equal(decision.allowed, true, "the configured final OTP attempt itself remains available for a correct code");
    assert.equal(decision.failures, attempt);
    record = decision;
  }
  const locked = evaluateOtpVerificationAttempt(record, start + (maxAttempts + 1) * 1000, maxAttempts, windowMs);
  assert.equal(locked.allowed, false, "attempts after the configured maximum must be denied during lockout");
  const reset = evaluateOtpVerificationAttempt(record, Date.parse(record.lockedUntil) + 1, maxAttempts, windowMs);
  assert.equal(reset.allowed, true, "expired OTP verification lockouts must reset");
  assert.equal(reset.failures, 1);
  assert.equal(reset.lockedUntil, null);
}

console.log("PASS: seeded scheduling-lock, clinic-date, waitlist-overlap and OTP rate-limit invariants.");

function createScheduleLockDbDouble() {
  const rows = new Map();
  const transactions = new Map();
  let nextId = 0;
  const api = {
    async createTransaction() {
      const $id = "lock-tx-" + (++nextId);
      transactions.set($id, { snapshots: new Map(), staged: new Map(), committed: false, rolledBack: false });
      return { $id };
    },
    async getRow({ rowId, transactionId }) {
      const tx = transactions.get(transactionId);
      if (!tx) throw new Error("TRANSACTION_NOT_FOUND");
      if (!tx.snapshots.has(rowId)) {
        const row = rows.get(rowId);
        if (!row) {
          const error = new Error("Not found");
          error.code = 404;
          throw error;
        }
        tx.snapshots.set(rowId, { ...row });
      }
      return { ...tx.snapshots.get(rowId), ...(tx.staged.get(rowId) || {}) };
    },
    async createRow({ rowId, data, transactionId }) {
      const tx = transactions.get(transactionId);
      tx.snapshots.set(rowId, null);
      tx.staged.set(rowId, { ...data, $id: rowId });
      return { ...data, $id: rowId };
    },
    async updateRow({ rowId, data, transactionId }) {
      const tx = transactions.get(transactionId);
      const current = tx.snapshots.get(rowId);
      if (!current) throw new Error("TRANSACTION_READ_REQUIRED");
      tx.staged.set(rowId, { ...current, ...(tx.staged.get(rowId) || {}), ...data, $id: rowId });
      return { ...tx.staged.get(rowId) };
    },
    async updateTransaction({ transactionId, commit, rollback }) {
      const tx = transactions.get(transactionId);
      if (rollback) {
        tx.rolledBack = true;
        return;
      }
      if (commit) {
        for (const [rowId] of tx.staged) {
          const snapshot = tx.snapshots.get(rowId);
          const current = rows.get(rowId) || null;
          if (snapshot === null ? current !== null : !current || current.$updatedAt !== snapshot.$updatedAt) {
            const error = new Error("Schedule lock transaction conflict");
            error.code = 409;
            throw error;
          }
        }
        for (const [rowId, staged] of tx.staged) {
          rows.set(rowId, { ...staged, $updatedAt: "v-" + transactionId });
        }
        tx.committed = true;
      }
    },
  };
  return { api, rows, transactions };
}

const membershipDbDouble = createScheduleLockDbDouble();
const firstMembershipTx = await membershipDbDouble.api.createTransaction();
const secondMembershipTx = await membershipDbDouble.api.createTransaction();
await reserveAppointmentScheduleLocks(
  membershipDbDouble.api,
  "carepulse",
  "appointment_schedule_locks",
  [membershipLockA],
  firstMembershipTx.$id,
);
await reserveAppointmentScheduleLocks(
  membershipDbDouble.api,
  "carepulse",
  "appointment_schedule_locks",
  [membershipLockRepeat],
  secondMembershipTx.$id,
);
await membershipDbDouble.api.updateTransaction({ transactionId: firstMembershipTx.$id, commit: true });
await assert.rejects(
  () => membershipDbDouble.api.updateTransaction({ transactionId: secondMembershipTx.$id, commit: true }),
  error => error && error.code === 409,
  "simultaneous waitlist joins for one patient/doctor must conflict even when preferred dates differ",
);
assert.equal(membershipDbDouble.rows.size, 1);
assert.equal(membershipDbDouble.transactions.get(secondMembershipTx.$id).committed, false);

const lockDbDouble = createScheduleLockDbDouble();
const testScheduleLocks = [{
  resourceType: "doctor",
  resourceId: "doctor-profile-1",
  clinicDate: "2026-12-17",
  rowId: deriveScheduleLockRowId("doctor", "doctor-profile-1", "2026-12-17", "unit-test-lock-secret"),
}];
const firstLockTx = await lockDbDouble.api.createTransaction();
const secondLockTx = await lockDbDouble.api.createTransaction();
await reserveAppointmentScheduleLocks(lockDbDouble.api, "carepulse", "appointment_schedule_locks", testScheduleLocks, firstLockTx.$id);
await reserveAppointmentScheduleLocks(lockDbDouble.api, "carepulse", "appointment_schedule_locks", testScheduleLocks, secondLockTx.$id);
await lockDbDouble.api.updateTransaction({ transactionId: firstLockTx.$id, commit: true });
await assert.rejects(
  () => lockDbDouble.api.updateTransaction({ transactionId: secondLockTx.$id, commit: true }),
  error => error && error.code === 409,
  "a concurrent booking on the same provider-day lock must fail at transaction commit",
);
assert.equal(lockDbDouble.rows.size, 1);
assert.equal(lockDbDouble.rows.get(testScheduleLocks[0].rowId).revision, 1);
assert.equal(lockDbDouble.transactions.get(secondLockTx.$id).committed, false);

const existingLockDb = createScheduleLockDbDouble();
const seedLockTx = await existingLockDb.api.createTransaction();
await reserveAppointmentScheduleLocks(existingLockDb.api, "carepulse", "appointment_schedule_locks", testScheduleLocks, seedLockTx.$id);
await existingLockDb.api.updateTransaction({ transactionId: seedLockTx.$id, commit: true });
const updateLockTxA = await existingLockDb.api.createTransaction();
const updateLockTxB = await existingLockDb.api.createTransaction();
await reserveAppointmentScheduleLocks(existingLockDb.api, "carepulse", "appointment_schedule_locks", testScheduleLocks, updateLockTxA.$id);
await reserveAppointmentScheduleLocks(existingLockDb.api, "carepulse", "appointment_schedule_locks", testScheduleLocks, updateLockTxB.$id);
await existingLockDb.api.updateTransaction({ transactionId: updateLockTxA.$id, commit: true });
await assert.rejects(
  () => existingLockDb.api.updateTransaction({ transactionId: updateLockTxB.$id, commit: true }),
  error => error && error.code === 409,
  "concurrent bookings must conflict when updating an existing doctor-day mutex row",
);
assert.equal(existingLockDb.rows.get(testScheduleLocks[0].rowId).revision, 2);

console.log("PASS: appointment snapshot updates commit once and fail closed on stale or concurrent state changes.");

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

const otpRateNow = Date.parse("2026-12-18T09:00:00.000Z");
const emailRateId = buildOtpRateLimitRowId("email", "patient@example.test", "unit-test-secret");
const sameEmailRateId = buildOtpRateLimitRowId("email", "patient@example.test", "unit-test-secret");
const ipRateId = buildOtpRateLimitRowId("ip", "192.0.2.10", "unit-test-secret");
const verificationIpRateId = buildOtpRateLimitRowId("verify-ip", "192.0.2.10", "unit-test-secret");
assert.equal(emailRateId, sameEmailRateId, "email HMAC identifiers must be deterministic");
assert.equal(emailRateId.length, 36, "Appwrite rate-limit row IDs must fit the 36-character limit");
assert.ok(emailRateId.startsWith("otp-e-"));
assert.ok(ipRateId.startsWith("otp-i-"));
assert.ok(verificationIpRateId.startsWith("otp-v-"));
assert.equal(verificationIpRateId.length, 36);
assert.notEqual(verificationIpRateId, ipRateId, "verification IP limits must use a distinct HMAC namespace");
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
assert.ok(patientAuthSource.includes('const OTP_VERIFICATION_IP_LIMIT = 20'));
assert.ok(
  patientAuthSource.indexOf('consumeOtpRequestRateLimit("verify-ip"') <
    patientAuthSource.indexOf("reservePatientOtpVerificationAttempt(tokenId)"),
  "trusted-IP verification rate limiting must happen before token reservation",
);
assert.ok(patientAuthSource.includes('typeof tokenId !== "string"'));
assert.ok(patientAuthSource.includes("{0,35}"),
  "caller-supplied Appwrite user IDs must be validated to a maximum of 36 characters");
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
  Number.isInteger(OTP_RATE_LIMIT_TRANSACTION_TTL_SECONDS) &&
    OTP_RATE_LIMIT_TRANSACTION_TTL_SECONDS >= 60 &&
    OTP_RATE_LIMIT_TRANSACTION_TTL_SECONDS <= 3600,
  "OTP rate-limit transactions must use an Appwrite-supported TTL",
);
assert.equal(
  (patientAuthSource.match(/ttl: OTP_RATE_LIMIT_TRANSACTION_TTL_SECONDS/g) || []).length,
  2,
  "OTP request and verification rate limits must both use the supported transaction TTL",
);
assert.ok(
  patientAuthSource.includes("transactionId: transaction.$id"),
  "OTP token reservations must stage writes in Appwrite transactions",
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

const idDocumentRoute = await readFile(
  new URL("../app/api/admin/patients/[patientId]/identification-document/route.ts", import.meta.url),
  "utf8",
);
const idAdminGuard = idDocumentRoute.indexOf("await requireAdmin()");
const idPatientRead = idDocumentRoute.indexOf("tablesDB.getRow(");
const idFileDownload = idDocumentRoute.indexOf("storage.getFileDownload(");
assert.ok(idAdminGuard >= 0 && idAdminGuard < idPatientRead, "identity-document route must authorize full admin before reading patient metadata");
assert.ok(idPatientRead < idFileDownload, "identity-document file must be resolved from the authenticated patient's private profile");
assert.ok(idDocumentRoute.includes('"Content-Type": mimeType'));
assert.ok(idDocumentRoute.includes('"Content-Disposition":'));
assert.ok(idDocumentRoute.includes('"Cache-Control": "private, no-store, max-age=0"'));
assert.ok(idDocumentRoute.includes("createCarePulseAuditEvent("));
assert.ok(idDocumentRoute.includes("if (!auditRecorded)"), "identity document must not be released without an audit record");
assert.ok(!idDocumentRoute.includes("identificationDocumentUrl"), "legacy public URL field must not be used");

console.log("PASS: admin-only ID-document route authorization, headers and audit-gate assertions.");

const logSensitiveActionSources = [
  "lib/actions/analytics.actions.ts",
  "lib/actions/appointment.actions.ts",
  "lib/actions/clinical.actions.ts",
  "lib/actions/doctor-appointment.actions.ts",
  "lib/actions/patient-appointment.actions.ts",
  "lib/actions/patient-auth.actions.ts",
  "lib/actions/waitlist.actions.ts",
];
for (const path of logSensitiveActionSources) {
  const source = await readFile(new URL("../" + path, import.meta.url), "utf8");
  const consoleCalls = source.match(/console\.(?:error|warn|log)\([\s\S]*?\);/g) || [];
  for (const call of consoleCalls) {
    assert.ok(!/error\.message/.test(call), path + " must not log raw exception messages");
    assert.ok(!/(?:actorUserId|patientId|appointmentId|labOrderId|prescriptionId|recordId|userId)\s*:/.test(call),
      path + " must not log identity/resource identifiers");
  }
}
console.log("PASS: server action logs exclude exception text and patient/actor/resource identifiers.");

console.log("PASS: scheduling, timezone, UTF-8 cron-auth, reminder-claim and medical-record access assertions.");

const { scrubSentryEvent, scrubSentrySpan } = await loadTypeScriptModule("lib/sentry-scrub.ts");
const { buildContentSecurityPolicy } = await loadTypeScriptModule("lib/security-headers.ts");
const sentryEvent = {
  user: { id: "patient-id", email: "patient@example.test", username: "Patient Name" },
  request: { url: "https://carepulse.test/patients/private-user/dashboard?email=patient%40example.test", data: { diagnosis: "secret" }, headers: { cookie: "session" } },
  contexts: { custom: { prescription: "private medication" } },
  extra: { labResult: "confidential" },
  tags: { patientId: "sensitive" },
  fingerprint: ["patient-id"],
  transaction: "/patients/private-user/dashboard",
  culprit: "/patients/private-user/dashboard?record=private-record-id",
  message: "Patient Name diagnosis leaked",
  breadcrumbs: [{ message: "secret body", data: { phone: "+254700000000" } }],
  exception: { values: [{ type: "Error", value: "Patient diagnosis and phone", mechanism: { type: "generic", data: { patient: "name" } }, stacktrace: { frames: [{ filename: "app/page.tsx", function: "render", lineno: 12, vars: { patient: "name" }, context_line: "sensitive source" }] } }] },
};
const scrubbedEvent = scrubSentryEvent(sentryEvent);
assert.equal(scrubbedEvent.user, undefined);
assert.equal(scrubbedEvent.request, undefined);
assert.equal(scrubbedEvent.contexts, undefined);
assert.equal(scrubbedEvent.extra, undefined);
assert.equal(scrubbedEvent.tags, undefined);
assert.equal(scrubbedEvent.fingerprint, undefined);
assert.equal(scrubbedEvent.transaction, undefined);
assert.equal(scrubbedEvent.culprit, undefined);
assert.deepEqual(scrubbedEvent.breadcrumbs, []);
assert.equal(scrubbedEvent.message, "Redacted application error");
assert.equal(scrubbedEvent.exception.values[0].value, "[redacted]");
assert.deepEqual(scrubbedEvent.exception.values[0].mechanism, { type: "generic" });
assert.deepEqual(scrubbedEvent.exception.values[0].stacktrace.frames[0], { filename: "app/page.tsx", function: "render", lineno: 12 });
const scrubbedSpan = scrubSentrySpan({ op: "http.server", name: "GET /patients/private-user?email=patient", description: "PHI URL", data: { query: "patient@example.test" }, attributes: { diagnosis: "secret" }, origin: "auto.http.node" });
assert.equal(scrubbedSpan.name, "http.server");
assert.equal(scrubbedSpan.description, undefined);
assert.equal(scrubbedSpan.data, undefined);
assert.equal(scrubbedSpan.attributes, undefined);
assert.equal(scrubbedSpan.origin, undefined);
const productionCsp = buildContentSecurityPolicy("nonce-value_123", false);
assert.ok(productionCsp.includes("'nonce-nonce-value_123'"));
assert.ok(productionCsp.includes("'strict-dynamic'"));
assert.ok(productionCsp.includes("https://fra.cloud.appwrite.io"));
assert.ok(productionCsp.includes("https://o4508324611883008.ingest.us.sentry.io"));
assert.ok(productionCsp.includes("frame-ancestors 'none'"));
assert.ok(!productionCsp.includes("'unsafe-eval'"));
assert.ok(!productionCsp.includes("script-src 'self' 'unsafe-inline'"));
assert.throws(() => buildContentSecurityPolicy("", false));
const developmentCsp = buildContentSecurityPolicy("dev-nonce", true);
assert.ok(developmentCsp.includes("'unsafe-eval'"));
const authUiWorkflowSource = await readFile(
  new URL("../.github/workflows/auth-ui-v2.yml", import.meta.url),
  "utf8",
);
assert.match(
  authUiWorkflowSource,
  /npm install --no-save --no-package-lock playwright@1\.66\.1 lighthouse@13\.9\.1/,
  "auth UI browser verification tools must be installed at pinned versions",
);
assert.match(
  authUiWorkflowSource,
  /npx playwright install --with-deps chromium/,
  "the Chromium download must use the locally installed pinned Playwright CLI",
);
const doctorLoginPageSource = await readFile(
  new URL("../app/doctor/login/page.tsx", import.meta.url),
  "utf8",
);
assert.match(
  doctorLoginPageSource,
  /export const dynamic = "force-dynamic"/,
  "doctor sign-in must render dynamically so Next.js can apply the per-request CSP nonce to its client scripts",
);
const clientSentryConfig = await readFile(new URL("../instrumentation-client.ts", import.meta.url), "utf8");
assert.ok(clientSentryConfig.includes("tracesSampleRate: 0.1"));
assert.ok(!clientSentryConfig.includes("replayIntegration"));
assert.ok(!clientSentryConfig.includes("replaysSessionSampleRate"));
const sentryConfigFiles = ["instrumentation-client.ts", "sentry.server.config.ts", "sentry.edge.config.ts"];
for (const path of sentryConfigFiles) {
  const source = await readFile(new URL("../" + path, import.meta.url), "utf8");
  assert.ok(source.includes("beforeSend: scrubSentryEvent"), path + " must scrub events before sending");
  assert.ok(source.includes("beforeSendSpan: scrubSentrySpan"), path + " must scrub streamed spans before sending");
  assert.ok(source.includes("tracesSampleRate: 0.1"), path + " tracing rate must not exceed 0.1");
  assert.ok(source.includes("beforeBreadcrumb: () => null"), path + " must drop potentially sensitive breadcrumbs");
}
const proxySource = await readFile(new URL("../proxy.ts", import.meta.url), "utf8");
assert.ok(proxySource.includes("Content-Security-Policy"));
assert.ok(proxySource.includes("NextResponse.next({"));
assert.ok(proxySource.includes("request: { headers: requestHeaders }"));
assert.ok(proxySource.includes("response.headers.set("));
const rootLayoutSource = await readFile(new URL("../app/layout.tsx", import.meta.url), "utf8");
assert.ok(rootLayoutSource.includes('import { headers } from "next/headers"'));
assert.ok(rootLayoutSource.includes('(await headers()).get("x-nonce")'));
assert.ok(rootLayoutSource.includes('<ThemeProvider attribute="class" defaultTheme="dark" nonce={nonce}>'),
  "next-themes inline initializer must receive the request nonce generated by proxy.ts");
const securityConfig = await readFile(new URL("../next.config.mjs", import.meta.url), "utf8");
for (const header of ["Strict-Transport-Security", "X-Content-Type-Options", "X-Frame-Options", "Referrer-Policy", "Permissions-Policy"]) {
  assert.ok(securityConfig.includes(header), "Missing security header " + header);
}
console.log("PASS: Sentry PII scrubbers, span filtering, Replay removal, nonce CSP and HTTP security headers.");

const { hasAdminPatientRoleConflict } = await loadTypeScriptModule("lib/auth-role-boundaries.ts");
assert.equal(hasAdminPatientRoleConflict(["admin", "patient"]), true, "accounts carrying both admin and patient labels are rejected");
assert.equal(hasAdminPatientRoleConflict(["admin"]), false, "admin-only accounts do not trigger the conflicting-label guard");
assert.equal(hasAdminPatientRoleConflict(["patient"]), false, "patient-only accounts do not trigger the conflicting-label guard");
assert.equal(hasAdminPatientRoleConflict(["admin", "doctor"]), false, "admin and doctor labels remain governed by the existing role policy");

const propertyRoleLabels = [
  ...CAREPULSE_ROLES.map((role) => role.id),
  "unrecognized-role-a",
  "unrecognized-role-b",
];
const propertyKnownPermissions = [
  ...new Set(CAREPULSE_ROLES.flatMap((role) => role.permissions)),
].sort();
for (let propertyCase = 0; propertyCase < 200; propertyCase += 1) {
  const labels = propertyRoleLabels.filter(() => nextPropertyInt(2) === 1);
  const expectedPermissions = new Set(
    CAREPULSE_ROLES
      .filter((role) => labels.includes(role.id))
      .flatMap((role) => role.permissions),
  );
  const actualPermissions = getCarePulseRolePermissions(labels);
  assert.deepEqual(
    [...actualPermissions].sort(),
    [...expectedPermissions].sort(),
    "authorization permissions must be the union of declared roles only",
  );
  for (const permission of propertyKnownPermissions) {
    assert.equal(
      hasCarePulsePermission(labels, permission),
      expectedPermissions.has(permission),
      "permission check must match the declared role union for " + permission,
    );
  }
  assert.equal(
    hasAdminPatientRoleConflict(labels),
    labels.includes("admin") && labels.includes("patient"),
    "admin/patient session conflict detection must be independent of other role labels",
  );
}
assert.equal(
  getCarePulseRolePermissions(["unrecognized-role-a", "unrecognized-role-b"]).size,
  0,
  "unrecognized role labels must not grant permissions",
);

const adminAuthGuardSource = await readFile(new URL("../lib/auth.ts", import.meta.url), "utf8");
const adminLoginSource = await readFile(new URL("../lib/actions/auth.actions.ts", import.meta.url), "utf8");
const sessionCookieWriterStart = adminLoginSource.indexOf("async function setSessionCookies(");
const sessionCookieWriterEnd = adminLoginSource.indexOf("\nasync function clearRoleSessions(", sessionCookieWriterStart + 1);
const sessionCookieWriter = adminLoginSource.slice(sessionCookieWriterStart, sessionCookieWriterEnd);
assert.ok(sessionCookieWriter.includes("getApplicationSessionCookieExpiryMs(expiresAt)"), "all staff, administrator and doctor login cookies must apply the application expiry cap");
assert.ok(sessionCookieWriter.includes("expires: new Date(cookieExpiryMs)"), "session cookies must use the capped expiry, not the full Appwrite expiry");
assert.doesNotMatch(sessionCookieWriter, /expires:\s*new Date\(expiresAt\)/, "session cookies must not inherit a longer Appwrite session lifetime");

assert.match(adminAuthGuardSource, /hasAdminPatientRoleConflict\(user\.labels\)/, "admin authorization guards must enforce the conflicting-label policy");
assert.match(adminLoginSource, /role === "admin" && hasAdminPatientRoleConflict\(account\.labels\)/, "administrator login must reject conflicting labels before setting administrator session cookies");

const patientActionsSource = await readFile(new URL("../lib/actions/patient.actions.ts", import.meta.url), "utf8");
assert.doesNotMatch(patientActionsSource, /export\s+(?:const|async function|function)\s+createUser\b/, "unused patient account-creation action must not be exported");
assert.doesNotMatch(patientActionsSource, /\busers\.create\s*\(/, "patient actions must not expose an unguarded account-creation path");

const medicalRecordDownloadSource = await readFile(new URL("../lib/actions/clinical.actions.ts", import.meta.url), "utf8");
const medicalRecordAuditGate = medicalRecordDownloadSource.indexOf("if (!auditRecorded) {", medicalRecordDownloadSource.indexOf("export async function getMedicalRecordForDownload"));
const medicalRecordAuditWrite = medicalRecordDownloadSource.indexOf('action: "medical_record.downloaded"', medicalRecordDownloadSource.indexOf("export async function getMedicalRecordForDownload"));
const medicalRecordFileRead = medicalRecordDownloadSource.indexOf("storage.getFileDownload(", medicalRecordDownloadSource.indexOf("export async function getMedicalRecordForDownload"));
assert.ok(medicalRecordAuditWrite >= 0 && medicalRecordAuditGate > medicalRecordAuditWrite, "medical-record download must check the audit write result");
assert.ok(medicalRecordAuditGate < medicalRecordFileRead, "medical-record download must fail closed before reading file bytes when the audit write fails");
assert.match(medicalRecordDownloadSource.slice(medicalRecordAuditGate, medicalRecordFileRead), /throw new Error\("MEDICAL_RECORD_AUDIT_UNAVAILABLE"\)/, "audit failure must stop the download with a safe internal error");

const waitlistServerSource = await readFile(new URL("../lib/server/waitlist.ts", import.meta.url), "utf8");
const waitlistTransactionTtlCalls = waitlistServerSource.match(/tablesDB\.createTransaction\(\{ ttl: APPWRITE_TRANSACTION_TTL_SECONDS \}\)/g) || [];
assert.equal(waitlistTransactionTtlCalls.length, 2, "waitlist transactions must use the shared supported TTL");
assert.doesNotMatch(waitlistServerSource, /ttl:\s*30\b/, "waitlist transactions must not use the invalid 30-second TTL");

const nextOfferFailureLog = waitlistServerSource.match(/console\.error\("Next waitlist offer failed:",\s*\{[\s\S]*?\}\);/);
assert.ok(nextOfferFailureLog, "waitlist follow-up failure must retain a structured operational log");
assert.doesNotMatch(nextOfferFailureLog[0], /error\.message|message:/, "waitlist follow-up logs must not include raw exception text");
assert.match(nextOfferFailureLog[0], /code: appwriteError\?\.code/);
assert.match(nextOfferFailureLog[0], /type: appwriteError\?\.type/);

const doctorOutcomeSource = await readFile(new URL("../lib/actions/clinical.actions.ts", import.meta.url), "utf8");
const reminderCronSource = await readFile(new URL("../app/api/cron/appointment-reminders/route.ts", import.meta.url), "utf8");
assert.equal((reminderCronSource.match(/ttl: APPWRITE_TRANSACTION_TTL_SECONDS/g) || []).length, 1, "reminder claims must use the shared supported TTL");
assert.doesNotMatch(reminderCronSource, /ttl:\s*30\b/, "reminder claims must not use the invalid 30-second TTL");

const doctorOutcomeStart = doctorOutcomeSource.indexOf("export async function setDoctorAppointmentOutcome(");
const doctorOutcomeEnd = doctorOutcomeSource.indexOf("\nexport async function ", doctorOutcomeStart + 1);
const doctorOutcome = doctorOutcomeSource.slice(doctorOutcomeStart, doctorOutcomeEnd);
assert.ok(doctorOutcome.includes("tablesDB.createTransaction({ ttl: APPWRITE_TRANSACTION_TTL_SECONDS })"), "doctor appointment outcomes must use the supported Appwrite transaction TTL");
const clinicalTransactionTtlCalls = doctorOutcomeSource.match(/tablesDB\.createTransaction\(\{\s*ttl: APPWRITE_TRANSACTION_TTL_SECONDS\s*\}\)/g) || [];
assert.equal(clinicalTransactionTtlCalls.length, 5, "all clinical workflow transactions must use the shared supported TTL");
assert.doesNotMatch(doctorOutcomeSource, /tablesDB\.createTransaction\(\{\s*ttl:\s*30\s*\}\)/, "clinical workflow transactions must not use the invalid 30-second TTL");
assert.ok(doctorOutcome.includes("updateRowIfSnapshotCurrentInTransaction("), "doctor outcome updates must use the shared snapshot-checked transaction helper");
assert.ok(doctorOutcome.includes('expectedUpdatedAt: String(appointmentSnapshot.$updatedAt || "")'), "doctor outcome updates must compare the original appointment version");
assert.ok(doctorOutcome.indexOf("transactionId, commit: true") < doctorOutcome.indexOf("const sideEffects"), "appointment outcome transaction must commit before notification and audit side effects");
assert.ok(doctorOutcome.includes("transactionId, rollback: true"), "failed doctor outcome requests must roll back an open transaction");


// Dashboard UX regression contracts: persistent inbox polling, action feedback and role-specific queues.
const dashboardFeedbackSource = await readFile(
  new URL("../components/feedback/DashboardFeedbackProvider.tsx", import.meta.url),
  "utf8",
);
assert.match(dashboardFeedbackSource, /role="region" aria-label="Action notifications" aria-live="polite"/, "the live action-feedback container must be a named landmark");
assert.match(dashboardFeedbackSource, /window\.setTimeout/, "action feedback must dismiss without blocking the workflow");
assert.match(dashboardFeedbackSource, /toast\.variant === "error"/, "errors must remain visible longer than routine confirmations");
const authFrameSource = await readFile(
  new URL("../components/auth/AuthFrame.tsx", import.meta.url),
  "utf8",
);
assert.match(authFrameSource, /aria-label=\{language === "en" \? "Kiswahili" : "English"\}/, "language toggle accessible name must include its visible text");

const notificationCenterSource = await readFile(
  new URL("../components/notifications/NotificationCenter.tsx", import.meta.url),
  "utf8",
);
assert.match(notificationCenterSource, /getMyNotifications\(\)/, "live updates must use the authenticated recipient-scoped notification action");
assert.match(notificationCenterSource, /setInterval\(refreshNotifications, 45_000\)/, "notifications must refresh while the dashboard is active");
assert.match(notificationCenterSource, /document\.visibilityState !== "visible"/, "notification polling must pause while the tab is hidden");
assert.match(notificationCenterSource, /seenIds\.current\.has/, "notifications must not toast repeatedly across polling cycles");
assert.match(notificationCenterSource, /<details className="relative">/, "the recipient inbox must be available through a keyboard-accessible dashboard control");
const dashboardShellSource = await readFile(
  new URL("../components/dashboard/DashboardShell.tsx", import.meta.url),
  "utf8",
);
assert.match(dashboardShellSource, /<NotificationCenter \/>/, "the notification inbox must be mounted in the shared workspace shell");

const availabilityManagerSource = await readFile(
  new URL("../components/doctor/DoctorAvailabilityManager.tsx", import.meta.url),
  "utf8",
);
assert.match(availabilityManagerSource, /title: "Availability published"/, "a doctor must receive confirmation when availability is published");
assert.match(availabilityManagerSource, /publishedOnce \? "Publish another window" : "Publish availability"/, "the publish action must change state after it succeeds");
assert.match(availabilityManagerSource, /title: "Time off saved"/, "time-off changes must be confirmed");
assert.match(availabilityManagerSource, /title: "Availability cancelled"/, "availability cancellation must be confirmed");
assert.match(availabilityManagerSource, /result\.warning \? "warning" : "success"/, "availability saves with failed audit follow-up must be reported as saved-with-warning");
assert.match(availabilityManagerSource, /title: "Time off was not saved"/, "failed time-off actions must produce an error confirmation");
assert.match(availabilityManagerSource, /title: "Availability was not cancelled"/, "failed availability cancellation must produce an error confirmation");
const availabilityActionSource = await readFile(
  new URL("../lib/actions/availability.actions.ts", import.meta.url),
  "utf8",
);
assert.match(availabilityActionSource, /const auditRecorded = await createCarePulseAuditEvent/, "availability state changes must verify whether the audit event was recorded");
assert.match(availabilityActionSource, /administrator activity log could not be updated/, "audit follow-up failure must be surfaced without claiming the saved availability action failed");

for (const [file, marker] of [
  ["app/admin/page.tsx", "Operational priorities"],
  ["app/doctor/page.tsx", "Your next actions"],
  ["app/patients/[userId]/dashboard/page.tsx", "Your care at a glance"],
]) {
  const source = await readFile(new URL("../" + file, import.meta.url), "utf8");
  assert.ok(source.includes(marker), file + " must include its role-specific action center");
}


const patientDashboardAppointmentActionsSource = await readFile(
  new URL("../app/patients/[userId]/dashboard/page.tsx", import.meta.url),
  "utf8",
);
assert.match(patientDashboardAppointmentActionsSource, /dashboard\/appointments/, "the patient dashboard appointment card must open the complete calendar and timeline route");
assert.match(patientDashboardAppointmentActionsSource, /href: "#prescriptions"/, "the patient dashboard must link directly to the prescription summary");
assert.match(patientDashboardAppointmentActionsSource, /id="prescriptions"/, "the patient prescription section must expose the dashboard card destination");
const adminDashboardForCalendar = await readFile(
  new URL("../app/admin/page.tsx", import.meta.url),
  "utf8",
);
assert.match(adminDashboardForCalendar, /Appointment calendar & queue/, "the admin action center must expose calendar and workload operations");
const adminDashboardSource = await readFile(
  new URL("../app/admin/page.tsx", import.meta.url),
  "utf8",
);
assert.match(adminDashboardSource, /permissions\.has\("audit:read"\) \? getAdminAuditTrail\(\)/, "the dashboard audit feed must be loaded only for audit-authorized administrators");
assert.match(adminDashboardSource, /AdminOperationsActivity/, "the administrator landing page must surface the live operations activity component");
for (const expected of [
  "title: \"Patient directory\"",
  "title: \"Laboratory operations\"",
  "title: \"Clinic scheduling rules\"",
  "title: \"Departments and services\"",
  "title: \"Cancellation waitlist\"",
]) {
  assert.ok(adminDashboardSource.includes(expected), "the administrator action centre must expose the " + expected + " workflow");
}
const doctorCapacitySource = await readFile(
  new URL("../components/doctor/DoctorWorkloadPanel.tsx", import.meta.url),
  "utf8",
);
assert.match(doctorCapacitySource, /id="workload"/, "doctor capacity action must link to the workload panel");
const doctorDashboardSource = await readFile(
  new URL("../app/doctor/page.tsx", import.meta.url),
  "utf8",
);
assert.match(doctorDashboardSource, /title: "Capacity outlook"/, "doctor dashboard must expose its workload outlook");
assert.match(doctorDashboardSource, /title: "Professional profile"/, "doctor dashboard must expose profile maintenance");
assert.match(patientDashboardAppointmentActionsSource, /title: "Personal profile"/, "patient dashboard must expose personal profile maintenance");

const adminActivitySource = await readFile(
  new URL("../components/admin/AdminOperationsActivity.tsx", import.meta.url),
  "utf8",
);
assert.match(adminActivitySource, /getAdminAuditTrail\(\)/, "administrator activity must refresh using the existing permission-checked audit action");
assert.match(adminActivitySource, /getAdminAuditTrail\(\)/, "the activity list must continue using the permission-checked audit action");
const adminNotifierSource = await readFile(
  new URL("../components/admin/AdminActivityNotifier.tsx", import.meta.url),
  "utf8",
);
assert.match(adminNotifierSource, /getAdminAuditTrail\(\)/, "workspace-wide admin alerts must use the permission-checked audit action");
assert.match(adminNotifierSource, /doctor_availability\.created/, "doctor availability publication must alert administrators");
assert.match(adminNotifierSource, /doctor_availability\.blocked/, "doctor time-off blocks must alert administrators");
assert.match(adminNotifierSource, /doctor_availability\.cancelled/, "doctor availability cancellation must alert administrators");
assert.match(adminNotifierSource, /waitlist\.joined/, "new waitlist requests must alert administrators");
assert.match(adminNotifierSource, /waitlist\.cancelled/, "waitlist withdrawals must alert administrators");
assert.match(adminNotifierSource, /waitlist\.offer_declined/, "declined waitlist offers must alert administrators");
assert.match(adminNotifierSource, /setInterval\(refreshActivity, 45_000\)/, "admin alerts must refresh throughout the workspace");
assert.match(dashboardShellSource, /adminPermissions\?\.includes\("audit:read"\)/, "admin audit alerts must only mount for users with audit permission");
assert.match(adminActivitySource, /setInterval\(refreshActivity, 45_000\)/, "the administrator activity panel must refresh while visible");



const doctorWaitlistActivitySource = await readFile(
  new URL("../components/doctor/DoctorWaitlistActivity.tsx", import.meta.url),
  "utf8",
);
assert.match(doctorWaitlistActivitySource, /getDoctorAppointmentWaitlist\(\)/, "doctor waitlist alerts must use the authenticated doctor-only action");
assert.match(doctorWaitlistActivitySource, /New cancellation waitlist request/, "a doctor must be alerted when a new patient joins their waitlist");
assert.match(doctorWaitlistActivitySource, /router\.refresh\(\)/, "doctor work queue counts must refresh after waitlist changes");
assert.match(doctorWaitlistActivitySource, /setInterval\(refreshWaitlist, 45_000\)/, "doctor waitlist activity must refresh while the portal is visible");
assert.match(doctorWaitlistActivitySource, /void refreshWaitlist\(\)/, "doctor waitlist activity must load immediately when the workspace opens");
assert.match(dashboardShellSource, /role === "doctor" && <DoctorWaitlistActivity \/>/, "doctor waitlist updates must be monitored on all doctor workspace routes");

const patientWaitlistActivitySource = await readFile(
  new URL("../components/patient/PatientWaitlistActivity.tsx", import.meta.url),
  "utf8",
);
assert.match(patientWaitlistActivitySource, /getMyWaitlistActivity\(\)/, "patient waitlist monitoring must use the authenticated lightweight status action");
assert.match(patientWaitlistActivitySource, /if \(changed\) router\.refresh\(\)/, "patient waitlist changes must refresh the portal on any workspace route");
assert.doesNotMatch(patientWaitlistActivitySource, /useActionFeedback|notify\(/, "the patient waitlist watcher must not duplicate the persistent inbox offer notification");
assert.match(patientWaitlistActivitySource, /setInterval\(refreshWaitlist, 45_000\)/, "patient waitlist activity must refresh while the portal is visible");
assert.match(dashboardShellSource, /role === "patient" && <PatientWaitlistActivity \/>/, "patient waitlist updates must be monitored on all patient workspace routes");
const waitlistActionsSource = await readFile(
  new URL("../lib/actions/waitlist.actions.ts", import.meta.url),
  "utf8",
);
assert.match(waitlistActionsSource, /export async function getMyWaitlistActivity\(\)/, "patient activity polling must have a dedicated lightweight server action");


for (const file of [
  "../components/doctor/LabResultReviewControl.tsx",
  "../components/doctor/PrescriptionReconciliationControl.tsx",
]) {
  const source = await readFile(new URL(file, import.meta.url), "utf8");
  assert.match(source, /useActionFeedback/, file + " must use the global action-feedback provider");
  assert.match(source, /variant: "error"/, file + " must announce failed mutations");
  assert.match(source, /variant: "success"/, file + " must announce successful mutations");
}
for (const file of [
  "../components/doctor/DoctorAppointmentControls.tsx",
  "../components/doctor/DoctorOutcomeControls.tsx",
  "../components/doctor/DoctorEncounterForms.tsx",
  "../components/doctor/ReviewLabResultButton.tsx",
  "../components/PatientAppointmentControls.tsx",
  "../components/patient/PatientAppointmentNegotiation.tsx",
  "../components/MedicalRecordUploadForm.tsx",
  "../components/patient/MedicalRecordSharingControl.tsx",
  "../components/PatientClinicalHistoryEditor.tsx",
  "../components/PatientProfileEditor.tsx",
  "../components/admin/IamRoleManager.tsx",
]) {
  const source = await readFile(new URL(file, import.meta.url), "utf8");
  assert.match(source, /useActionFeedback/, file + " must use the shared action feedback system");
}


const patientWaitlistPanelSource = await readFile(
  new URL("../components/patient/PatientWaitlistPanel.tsx", import.meta.url),
  "utf8",
);
assert.match(patientWaitlistPanelSource, /id="waitlist"/, "the patient waitlist section must expose a stable dashboard destination");
assert.match(patientWaitlistPanelSource, /title: "Waitlist request submitted"/, "joining the waitlist must confirm the action");
assert.match(patientWaitlistPanelSource, /title: response === "accept" \? "Waitlist slot accepted" : "Waitlist offer declined"/, "waitlist offer responses must confirm the resulting state");
assert.match(patientWaitlistPanelSource, /title: "Waitlist request withdrawn"/, "withdrawing a waitlist request must confirm the action");

const adminPermissionSafeLinksSource = await readFile(
  new URL("../app/admin/page.tsx", import.meta.url),
  "utf8",
);
assert.match(adminPermissionSafeLinksSource, /permissions\.has\("reports:read"\) \? "\/admin\/reports" : "#operations-activity"/, "audit-only administrators must remain on the permission-authorized dashboard activity section");
assert.match(adminPermissionSafeLinksSource, /permissions\.has\("audit:read"\) && \(auditTrail\.ready \|\| permissions\.has\("reports:read"\)\)/, "the activity action must not link to a missing dashboard section when audit data is unavailable");
assert.match(adminPermissionSafeLinksSource, /showAuditTrailLink=\{permissions\.has\("reports:read"\)\}/, "the audit report link must only appear for administrators with report permission");
const adminOperationsActivitySource = await readFile(
  new URL("../components/admin/AdminOperationsActivity.tsx", import.meta.url),
  "utf8",
);
assert.match(adminOperationsActivitySource, /showAuditTrailLink && <a href="\/admin\/reports"/, "the audit report link must be hidden when reports:read is not granted");
assert.match(adminOperationsActivitySource, /id="operations-activity"/, "the permission-safe dashboard activity destination must exist");

const adminDoctorEditorActionSource = await readFile(
  new URL("../lib/actions/admin.actions.ts", import.meta.url),
  "utf8",
);
const adminDoctorEditorStart = adminDoctorEditorActionSource.indexOf("export async function updateDoctorProfessionalProfile(");
assert.ok(adminDoctorEditorStart >= 0, "administrator doctor identity correction action must exist");
const adminDoctorEditorAction = adminDoctorEditorActionSource.slice(adminDoctorEditorStart);
assert.match(adminDoctorEditorAction, /requireAdminPermission\("doctors:manage"\)/, "doctor identity correction must require doctors:manage");
assert.match(adminDoctorEditorAction, /updateDoctorProfessionalProfileSchema\.safeParse\(input\)/, "doctor identity correction must validate a strict server-side schema");
assert.match(adminDoctorEditorAction, /updateRowIfSnapshotCurrent\(tablesDB/, "doctor identity correction must use a snapshot-checked transaction");
assert.match(adminDoctorEditorAction, /expectedUpdatedAt/, "doctor identity correction must reject stale profile edits");
assert.match(adminDoctorEditorAction, /createCarePulseAuditEvent\(/, "doctor identity correction must record an audit event");
assert.match(adminDoctorEditorAction, /warning: auditRecorded \? undefined/, "doctor identity correction must surface audit-write failure after a successful update");
const adminDoctorDirectoryPageSource = await readFile(
  new URL("../app/admin/doctors/page.tsx", import.meta.url),
  "utf8",
);
assert.match(adminDoctorDirectoryPageSource, /canManageDoctors && \(/, "only doctors:manage users may see doctor identity mutation controls");
assert.match(adminDoctorDirectoryPageSource, /<AdminDoctorProfileEditor/, "the administrator doctor directory must expose the audited identity editor");

const {
  canApproveAppointmentChange,
  isValidPatientAppointmentChange,
  isValidAppointmentChangeReview,
} = await loadTypeScriptModule("lib/appointment-change-request.ts");

assert.equal(isValidPatientAppointmentChange({
  appointmentId: "appt-1",
  type: "cancel",
  cancellationReason: "No longer available",
}), true);
assert.equal(isValidPatientAppointmentChange({
  appointmentId: "appt-1",
  type: "reschedule",
  schedule: new Date("2027-01-20T09:00:00.000Z"),
  reason: "Need a later time",
}), true);
assert.equal(isValidPatientAppointmentChange({
  appointmentId: "appt-1",
  type: "reschedule",
  schedule: "not-a-date",
  reason: "Need a later time",
}), false);
assert.equal(isValidPatientAppointmentChange({
  appointmentId: "appt-1",
  type: "reschedule",
  schedule: new Date("2027-01-20T09:00:00.000Z"),
  reason: "Need a later time",
  userId: "injected-user",
}), false);
assert.equal(isValidAppointmentChangeReview({
  requestId: "request-1",
  decision: "reject",
  reviewReason: "The requested time is unavailable.",
}), true);
assert.equal(isValidAppointmentChangeReview({
  requestId: "request-1",
  decision: "reject",
  reviewReason: " ",
}), false);
assert.equal(canApproveAppointmentChange({
  appointmentUpdatedAt: "2026-12-21T10:00:00.000Z",
  requestSnapshot: "2026-12-21T10:00:00.000Z",
  appointmentUserId: "patient-1",
  requestPatientUserId: "patient-1",
  appointmentStatus: "scheduled",
  requestOriginalStatus: "scheduled",
  appointmentSchedule: "2027-01-20T09:00:00.000Z",
  requestOriginalSchedule: "2027-01-20T09:00:00.000Z",
}), true);
assert.equal(canApproveAppointmentChange({
  appointmentUpdatedAt: "2026-12-21T11:00:00.000Z",
  requestSnapshot: "2026-12-21T10:00:00.000Z",
  appointmentUserId: "patient-1",
  requestPatientUserId: "patient-1",
  appointmentStatus: "scheduled",
  requestOriginalStatus: "scheduled",
  appointmentSchedule: "2027-01-20T09:00:00.000Z",
  requestOriginalSchedule: "2027-01-20T09:00:00.000Z",
}), false, "stale appointment snapshots must never be approved");

const appointmentRequestActionSource = await readFile(
  new URL("../lib/actions/appointment-request.actions.ts", import.meta.url),
  "utf8",
);
const approvalStart = appointmentRequestActionSource.indexOf("export async function reviewAppointmentChangeRequest(");
assert.ok(approvalStart >= 0, "administrator appointment request review action must exist");
const approvalActionSource = appointmentRequestActionSource.slice(approvalStart);
assert.match(approvalActionSource, /requireAdminPermission\("appointments:manage"\)/, "only appointment managers may review change requests");
assert.match(approvalActionSource, /withAppointmentScheduleLocks\(lockInput, async transactionId =>/, "approval must reserve the shared appointment schedule mutex");
assert.match(approvalActionSource, /currentRequest\.status !== "pending"/, "approval must revalidate the pending request state inside the mutex transaction");
assert.match(approvalActionSource, /canApproveAppointmentChange\(/, "approval must revalidate appointment ownership, state and original snapshot");
assert.match(approvalActionSource, /assertDoctorAvailability\(/, "reschedule approval must revalidate doctor availability under the mutex");
assert.match(approvalActionSource, /assertPatientAvailability\(/, "reschedule approval must revalidate patient availability under the mutex");
assert.match(approvalActionSource, /updateRowIfSnapshotCurrentInTransaction\(tablesDB,[\s\S]*?\}, transactionId\)/, "appointment and request transitions must be snapshot-checked inside the transaction");
assert.match(approvalActionSource, /APPOINTMENT_SCHEDULE_CONFLICT/, "a competing booking conflict must be returned safely");
assert.match(approvalActionSource, /APPOINTMENT_REQUESTS_ENABLED = process\.env\.APPOINTMENT_REQUESTS_ENABLED === "true"/, "the admin request workflow must remain disabled unless explicitly enabled server-side");

const patientAppointmentActionSource = await readFile(
  new URL("../lib/actions/patient-appointment.actions.ts", import.meta.url),
  "utf8",
);
const patientRequestBranchStart = patientAppointmentActionSource.indexOf("if (APPOINTMENT_REQUESTS_ENABLED) {");
const patientRequestBranchEnd = patientAppointmentActionSource.indexOf("let data: Record<string, unknown>;", patientRequestBranchStart);
assert.ok(patientRequestBranchStart >= 0 && patientRequestBranchEnd > patientRequestBranchStart, "patient admin-approval branch must be isolated behind the server-side feature flag");
const patientRequestBranch = patientAppointmentActionSource.slice(patientRequestBranchStart, patientRequestBranchEnd);
assert.match(patientRequestBranch, /tablesDB\.createRow\(/, "the patient approval flow must create a separate request row");
assert.doesNotMatch(patientRequestBranch, /tablesDB\.updateRow\(|updateRowIfSnapshotCurrent\(/, "submitting a request must never mutate the underlying appointment");
assert.match(patientRequestBranch, /resourceType: "appointment"/, "request notifications must use an already-supported Appwrite notification resource type");
assert.match(patientAppointmentActionSource, /const APPOINTMENT_REQUESTS_ENABLED = process\.env\.APPOINTMENT_REQUESTS_ENABLED === "true"/, "the patient approval workflow must default off");

const adminRequestNotifierSource = await readFile(
  new URL("../components/admin/AdminAppointmentRequestNotifier.tsx", import.meta.url),
  "utf8",
);
assert.match(adminRequestNotifierSource, /getAdminAppointmentChangeRequests\(\)/, "appointment managers must receive request notifications through their own authorized action");
assert.match(adminRequestNotifierSource, /New patient appointment request/, "a newly submitted patient request must create an operational alert");
const dashboardShellRequestNotifierSource = await readFile(
  new URL("../components/dashboard/DashboardShell.tsx", import.meta.url),
  "utf8",
);
assert.match(dashboardShellRequestNotifierSource, /appointmentRequestsEnabled && adminPermissions\?\.includes\("appointments:manage"\)/, "request alerts must mount only for enabled appointment managers");
const adminLayoutRequestFlagSource = await readFile(
  new URL("../app/admin/layout.tsx", import.meta.url),
  "utf8",
);
assert.match(adminLayoutRequestFlagSource, /appointmentRequestsEnabled=\{process\.env\.APPOINTMENT_REQUESTS_ENABLED === "true"\}/, "admin notification polling must follow the private server-side feature flag");
const patientAppointmentUiSource = await readFile(
  new URL("../components/PatientAppointmentControls.tsx", import.meta.url),
  "utf8",
);
assert.match(patientAppointmentUiSource, /approvalWorkflowEnabled/, "patient appointment controls must explain the enabled approval workflow");
assert.match(patientAppointmentUiSource, /rescheduleReason/, "the reschedule request form must collect a reason when admin approval is enabled");
const adminAppointmentPageSource = await readFile(
  new URL("../app/admin/appointments/page.tsx", import.meta.url),
  "utf8",
);
assert.match(adminAppointmentPageSource, /appointmentRequestsEnabled && \(/, "the administrator request panel must only render when the server feature flag is enabled");

const { reserveAppointmentScheduleLocks } = await loadTypeScriptModule("lib/appointment-schedule-lock-transaction.ts");
const persistedLockRows = new Map([
  ["doctor-lock-2027-01-20", {
    $id: "doctor-lock-2027-01-20",
    resourceType: "doctor",
    resourceId: "doctor-1",
    clinicDate: "2027-01-20",
    revision: 4,
  }],
]);
const stagedLockWrites = new Map();
const fakeLockDb = {
  async getRow({ rowId, transactionId }) {
    const staged = stagedLockWrites.get(transactionId)?.get(rowId);
    if (staged) return { ...staged.data };
    const persisted = persistedLockRows.get(rowId);
    if (!persisted) {
      const error = new Error("Not found");
      error.code = 404;
      throw error;
    }
    return { ...persisted };
  },
  async createRow({ rowId, transactionId, data }) {
    const writes = stagedLockWrites.get(transactionId) || new Map();
    writes.set(rowId, { data: { $id: rowId, ...data }, baseRevision: null });
    stagedLockWrites.set(transactionId, writes);
    return { $id: rowId, ...data };
  },
  async updateRow({ rowId, transactionId, data }) {
    const current = await this.getRow({ rowId, transactionId });
    const writes = stagedLockWrites.get(transactionId) || new Map();
    const prior = writes.get(rowId);
    writes.set(rowId, {
      data: { ...current, ...data },
      baseRevision: prior ? prior.baseRevision : persistedLockRows.get(rowId)?.revision ?? null,
    });
    stagedLockWrites.set(transactionId, writes);
    return { ...current, ...data };
  },
  async commit(transactionId) {
    const writes = stagedLockWrites.get(transactionId) || new Map();
    for (const [rowId, write] of writes) {
      const persisted = persistedLockRows.get(rowId);
      const currentRevision = persisted?.revision ?? null;
      if (currentRevision !== write.baseRevision) {
        const error = new Error("Concurrent transaction conflict");
        error.code = 409;
        throw error;
      }
    }
    for (const [rowId, write] of writes) persistedLockRows.set(rowId, write.data);
    stagedLockWrites.delete(transactionId);
  },
};
const lockDescriptor = [{
  rowId: "doctor-lock-2027-01-20",
  resourceType: "doctor",
  resourceId: "doctor-1",
  clinicDate: "2027-01-20",
}];
await Promise.all([
  reserveAppointmentScheduleLocks(fakeLockDb, "carepulse", "appointment_schedule_locks", lockDescriptor, "request-a"),
  reserveAppointmentScheduleLocks(fakeLockDb, "carepulse", "appointment_schedule_locks", lockDescriptor, "request-b"),
]);
await fakeLockDb.commit("request-a");
await assert.rejects(
  () => fakeLockDb.commit("request-b"),
  error => error && error.code === 409,
  "two concurrent requests for the same schedule lock must not both commit",
);
assert.equal(persistedLockRows.get("doctor-lock-2027-01-20").revision, 5);
const appointmentRequestTestMigrationSource = await readFile(
  new URL("../scripts/provision-appointment-requests-test-project.mjs", import.meta.url),
  "utf8",
);
assert.match(appointmentRequestTestMigrationSource, /APPWRITE_TEST_PROJECT_ID/, "appointment request migration must require a dedicated test project");
assert.match(appointmentRequestTestMigrationSource, /projectId === productionProjectId/, "appointment request migration must refuse the configured production project");
assert.match(appointmentRequestTestMigrationSource, /APPWRITE_TEST_ENDPOINT/, "appointment request migration must not reuse production endpoint configuration");
assert.match(appointmentRequestTestMigrationSource, /protocol !== "https:"/, "appointment request migration must require HTTPS");
assert.match(appointmentRequestTestMigrationSource, /CAREPULSE_ALLOW_APPOINTMENT_REQUESTS_SCHEMA_CHANGE/, "appointment request migration must require an explicit apply guard");
assert.match(appointmentRequestTestMigrationSource, /rowSecurity: true/, "appointment request table must enable row-level security");
assert.match(appointmentRequestTestMigrationSource, /permissions: \[\]/, "appointment request table must have no table-level permissions");
assert.doesNotMatch(appointmentRequestTestMigrationSource, /updateEnumColumn|notifications|appointment_change_request/, "appointment request migration must not change existing notification enums");
const appwriteConfigForRequests = JSON.parse(await readFile(
  new URL("../appwrite.config.json", import.meta.url),
  "utf8",
));
assert.equal(
  appwriteConfigForRequests.tables.some(table => table.$id === "appointment_requests"),
  false,
  "the unapproved appointment request table must not be added to the production Appwrite CLI schema",
);

