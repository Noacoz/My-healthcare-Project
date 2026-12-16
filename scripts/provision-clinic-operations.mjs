import { Client, TablesDB } from "node-appwrite";

const required = ["NEXT_PUBLIC_ENDPOINT", "PROJECT_ID", "API_KEY", "DATABASE_ID"];
for (const key of required) {
  if (!process.env[key]) throw new Error("Missing required environment variable: " + key);
}

const databaseId = process.env.DATABASE_ID;
const client = new Client().setEndpoint(process.env.NEXT_PUBLIC_ENDPOINT)
  .setProject(process.env.PROJECT_ID).setKey(process.env.API_KEY);
const db = new TablesDB(client);
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const missing = error => error?.code === 404;

async function ensureTable(tableId, name) {
  try {
    const table = await db.getTable({ databaseId, tableId });
    if (table.rowSecurity !== true) throw new Error("Refusing unsafe table: " + tableId + " must have rowSecurity enabled.");
    if ((table.$permissions || table.permissions || []).length) throw new Error("Refusing table with broad table permissions: " + tableId);
    return;
  } catch (error) {
    if (!missing(error)) throw error;
  }
  await db.createTable({ databaseId, tableId, name, enabled: true, rowSecurity: true, permissions: [], columns: [], indexes: [] });
  for (let attempt = 0; attempt < 90; attempt++) {
    try {
      const table = await db.getTable({ databaseId, tableId });
      if (table.rowSecurity === true) return;
    } catch (error) { if (!missing(error)) throw error; }
    await wait(1000);
  }
  throw new Error("Timed out provisioning protected table " + tableId);
}

async function ensureColumn(tableId, key, type, create) {
  try {
    const existing = await db.getColumn({ databaseId, tableId, key });
    if (existing.type !== type) throw new Error("Schema mismatch " + tableId + "." + key + ": expected " + type + ", found " + existing.type);
    if (existing.status === "failed") throw new Error("Column failed: " + tableId + "." + key);
    if (existing.status === "available") return;
  } catch (error) {
    if (!missing(error)) throw error;
    await create();
  }
  for (let attempt = 0; attempt < 120; attempt++) {
    try {
      const column = await db.getColumn({ databaseId, tableId, key });
      if (column.type !== type) throw new Error("Unexpected column type for " + tableId + "." + key);
      if (column.status === "available") return;
      if (column.status === "failed") throw new Error("Column creation failed: " + tableId + "." + key);
    } catch (error) { if (!missing(error)) throw error; }
    await wait(1000);
  }
  throw new Error("Timed out waiting for " + tableId + "." + key);
}

async function ensureIndex(tableId, key, type, columns) {
  try {
    const index = await db.getIndex({ databaseId, tableId, key });
    const actual = Array.isArray(index.columns) ? index.columns : [];
    if (index.type !== type || actual.length !== columns.length || columns.some((v, i) => actual[i] !== v)) {
      throw new Error("Index definition mismatch: " + tableId + "." + key);
    }
    if (index.status === "failed") throw new Error("Index failed: " + tableId + "." + key);
  } catch (error) {
    if (!missing(error)) throw error;
    await db.createIndex({ databaseId, tableId, key, type, columns });
  }
  for (let attempt = 0; attempt < 180; attempt++) {
    try {
      const index = await db.getIndex({ databaseId, tableId, key });
      const actual = Array.isArray(index.columns) ? index.columns : [];
      if (index.type !== type || actual.length !== columns.length || columns.some((v, i) => actual[i] !== v)) {
        throw new Error("Index definition mismatch: " + tableId + "." + key);
      }
      if (index.status === "available") return;
      if (index.status === "failed") throw new Error("Index creation failed: " + tableId + "." + key);
    } catch (error) { if (!missing(error)) throw error; }
    await wait(1000);
  }
  throw new Error("Timed out waiting for index " + tableId + "." + key);
}

async function main() {
  const appointments = process.env.APPOINTMENT_COLLECTION_ID;
  if (!appointments) throw new Error("Missing required environment variable: APPOINTMENT_COLLECTION_ID");
  await ensureColumn(appointments, "cancelledFromStatus", "enum", () => db.createEnumColumn({ databaseId, tableId: appointments, key: "cancelledFromStatus", elements: ["pending", "scheduled"], required: false }));
  await ensureIndex(appointments, "doctorId_status_idx", "key", ["doctorId", "status"]);
  await ensureIndex(appointments, "doctorId_schedule_idx", "key", ["doctorId", "schedule"]);
  await ensureIndex(appointments, "schedule_idx", "key", ["schedule"]);

  const notifications = "notifications";
  await ensureTable(notifications, "Notifications");
  await ensureColumn(notifications, "recipientUserId", "varchar", () => db.createVarcharColumn({ databaseId, tableId: notifications, key: "recipientUserId", size: 36, required: true }));
  await ensureColumn(notifications, "recipientRole", "enum", () => db.createEnumColumn({ databaseId, tableId: notifications, key: "recipientRole", elements: ["patient", "doctor", "admin"], required: true }));
  await ensureColumn(notifications, "type", "enum", () => db.createEnumColumn({ databaseId, tableId: notifications, key: "type", elements: ["appointment_created", "appointment_scheduled", "appointment_cancelled", "appointment_completed", "appointment_no_show", "consultation_signed", "prescription_issued", "medical_record_uploaded"], required: true }));
  await ensureColumn(notifications, "title", "varchar", () => db.createVarcharColumn({ databaseId, tableId: notifications, key: "title", size: 150, required: true }));
  await ensureColumn(notifications, "message", "text", () => db.createTextColumn({ databaseId, tableId: notifications, key: "message", required: true }));
  await ensureColumn(notifications, "resourceType", "enum", () => db.createEnumColumn({ databaseId, tableId: notifications, key: "resourceType", elements: ["appointment", "consultation", "prescription", "medical_record"], required: true }));
  await ensureColumn(notifications, "resourceId", "varchar", () => db.createVarcharColumn({ databaseId, tableId: notifications, key: "resourceId", size: 36, required: true }));
  await ensureColumn(notifications, "isRead", "boolean", () => db.createBooleanColumn({ databaseId, tableId: notifications, key: "isRead", required: true }));
  await ensureIndex(notifications, "recipientUserId_idx", "key", ["recipientUserId"]);
  await ensureIndex(notifications, "recipientUserId_isRead_idx", "key", ["recipientUserId", "isRead"]);

  const availability = "doctor_availability";
  await ensureTable(availability, "Doctor Availability");
  await ensureColumn(availability, "doctorId", "varchar", () => db.createVarcharColumn({ databaseId, tableId: availability, key: "doctorId", size: 36, required: true }));
  await ensureColumn(availability, "createdByUserId", "varchar", () => db.createVarcharColumn({ databaseId, tableId: availability, key: "createdByUserId", size: 36, required: true }));
  await ensureColumn(availability, "startAt", "datetime", () => db.createDatetimeColumn({ databaseId, tableId: availability, key: "startAt", required: true }));
  await ensureColumn(availability, "endAt", "datetime", () => db.createDatetimeColumn({ databaseId, tableId: availability, key: "endAt", required: true }));
  await ensureColumn(availability, "status", "enum", () => db.createEnumColumn({ databaseId, tableId: availability, key: "status", elements: ["available", "unavailable", "cancelled"], required: true }));
  await ensureColumn(availability, "note", "varchar", () => db.createVarcharColumn({ databaseId, tableId: availability, key: "note", size: 250, required: false }));
  await ensureIndex(availability, "doctorId_startAt_idx", "key", ["doctorId", "startAt"]);
  await ensureIndex(availability, "startAt_idx", "key", ["startAt"]);
  await ensureIndex(availability, "doctorId_status_startAt_idx", "key", ["doctorId", "status", "startAt"]);

  const reminders = "appointment_reminders";
  await ensureTable(reminders, "Appointment reminders");
  await ensureColumn(reminders, "appointmentId", "varchar", () => db.createVarcharColumn({ databaseId, tableId: reminders, key: "appointmentId", size: 36, required: true }));
  await ensureColumn(reminders, "recipientUserId", "varchar", () => db.createVarcharColumn({ databaseId, tableId: reminders, key: "recipientUserId", size: 36, required: true }));
  await ensureColumn(reminders, "recipientRole", "enum", () => db.createEnumColumn({ databaseId, tableId: reminders, key: "recipientRole", elements: ["patient", "doctor"], required: true }));
  await ensureColumn(reminders, "reminderOffsetMinutes", "integer", () => db.createIntegerColumn({ databaseId, tableId: reminders, key: "reminderOffsetMinutes", min: 1, max: 10080, required: true }));
  await ensureColumn(reminders, "scheduledFor", "datetime", () => db.createDatetimeColumn({ databaseId, tableId: reminders, key: "scheduledFor", required: true }));
  await ensureColumn(reminders, "status", "enum", () => db.createEnumColumn({ databaseId, tableId: reminders, key: "status", elements: ["pending", "sent", "failed", "skipped"], required: true }));
  await ensureColumn(reminders, "dedupeKey", "varchar", () => db.createVarcharColumn({ databaseId, tableId: reminders, key: "dedupeKey", size: 150, required: true }));
  await ensureColumn(reminders, "sentAt", "datetime", () => db.createDatetimeColumn({ databaseId, tableId: reminders, key: "sentAt", required: false }));
  await ensureColumn(reminders, "attemptCount", "integer", () => db.createIntegerColumn({ databaseId, tableId: reminders, key: "attemptCount", min: 0, max: 100, required: true }));
  await ensureColumn(reminders, "lastError", "text", () => db.createTextColumn({ databaseId, tableId: reminders, key: "lastError", required: false }));
  await ensureIndex(reminders, "dedupe_key_unique", "unique", ["dedupeKey"]);
  await ensureIndex(reminders, "reminder_due_status_idx", "key", ["status", "scheduledFor"]);

  const waitlist = "appointment_waitlist";
  await ensureTable(waitlist, "Appointment waitlist");
  await ensureColumn(waitlist, "patientUserId", "varchar", () => db.createVarcharColumn({ databaseId, tableId: waitlist, key: "patientUserId", size: 36, required: true }));
  await ensureColumn(waitlist, "patientId", "varchar", () => db.createVarcharColumn({ databaseId, tableId: waitlist, key: "patientId", size: 36, required: false }));
  await ensureColumn(waitlist, "doctorId", "varchar", () => db.createVarcharColumn({ databaseId, tableId: waitlist, key: "doctorId", size: 36, required: false }));
  await ensureColumn(waitlist, "doctorName", "varchar", () => db.createVarcharColumn({ databaseId, tableId: waitlist, key: "doctorName", size: 255, required: false }));
  await ensureColumn(waitlist, "preferredStart", "datetime", () => db.createDatetimeColumn({ databaseId, tableId: waitlist, key: "preferredStart", required: true }));
  await ensureColumn(waitlist, "preferredEnd", "datetime", () => db.createDatetimeColumn({ databaseId, tableId: waitlist, key: "preferredEnd", required: true }));
  await ensureColumn(waitlist, "flexibility", "enum", () => db.createEnumColumn({ databaseId, tableId: waitlist, key: "flexibility", elements: ["exact", "same_day", "same_week"], required: true }));
  await ensureColumn(waitlist, "status", "enum", () => db.createEnumColumn({ databaseId, tableId: waitlist, key: "status", elements: ["active", "offered", "accepted", "declined", "expired", "cancelled"], required: true }));
  await ensureColumn(waitlist, "offeredAppointmentId", "varchar", () => db.createVarcharColumn({ databaseId, tableId: waitlist, key: "offeredAppointmentId", size: 36, required: false }));
  await ensureColumn(waitlist, "offerExpiresAt", "datetime", () => db.createDatetimeColumn({ databaseId, tableId: waitlist, key: "offerExpiresAt", required: false }));
  await ensureColumn(waitlist, "notes", "text", () => db.createTextColumn({ databaseId, tableId: waitlist, key: "notes", required: false }));
  await ensureColumn(waitlist, "reason", "varchar", () => db.createVarcharColumn({ databaseId, tableId: waitlist, key: "reason", size: 500, required: true }));
  await ensureColumn(waitlist, "durationMinutes", "integer", () => db.createIntegerColumn({ databaseId, tableId: waitlist, key: "durationMinutes", min: 5, max: 480, required: true }));
  await ensureColumn(waitlist, "serviceId", "varchar", () => db.createVarcharColumn({ databaseId, tableId: waitlist, key: "serviceId", size: 36, required: false }));
  await ensureColumn(waitlist, "offeredStart", "datetime", () => db.createDatetimeColumn({ databaseId, tableId: waitlist, key: "offeredStart", required: false }));
  await ensureColumn(waitlist, "offeredEnd", "datetime", () => db.createDatetimeColumn({ databaseId, tableId: waitlist, key: "offeredEnd", required: false }));
  await ensureColumn(waitlist, "createdAt", "datetime", () => db.createDatetimeColumn({ databaseId, tableId: waitlist, key: "createdAt", required: true }));
  await ensureColumn(waitlist, "updatedAt", "datetime", () => db.createDatetimeColumn({ databaseId, tableId: waitlist, key: "updatedAt", required: true }));
  await ensureIndex(waitlist, "waitlist_status_idx", "key", ["status"]);
  await ensureIndex(waitlist, "waitlist_status_created_idx", "key", ["status", "createdAt"]);
  await ensureIndex(waitlist, "waitlist_created_idx", "key", ["createdAt"]);
  await ensureIndex(waitlist, "waitlist_patient_status_idx", "key", ["patientUserId", "status"]);
  await ensureIndex(waitlist, "waitlist_doctor_status_idx", "key", ["doctorId", "status"]);

  const rules = "clinic_scheduling_rules";
  await ensureTable(rules, "Clinic scheduling rules");
  await ensureColumn(rules, "ruleKey", "varchar", () => db.createVarcharColumn({ databaseId, tableId: rules, key: "ruleKey", size: 80, required: true }));
  await ensureColumn(rules, "timezone", "varchar", () => db.createVarcharColumn({ databaseId, tableId: rules, key: "timezone", size: 80, required: true }));
  await ensureColumn(rules, "minLeadMinutes", "integer", () => db.createIntegerColumn({ databaseId, tableId: rules, key: "minLeadMinutes", min: 0, max: 10080, required: true }));
  await ensureColumn(rules, "maxAdvanceDays", "integer", () => db.createIntegerColumn({ databaseId, tableId: rules, key: "maxAdvanceDays", min: 1, max: 730, required: true }));
  await ensureColumn(rules, "cancellationCutoffHours", "integer", () => db.createIntegerColumn({ databaseId, tableId: rules, key: "cancellationCutoffHours", min: 0, max: 720, required: true }));
  await ensureColumn(rules, "slotIntervalMinutes", "integer", () => db.createIntegerColumn({ databaseId, tableId: rules, key: "slotIntervalMinutes", min: 5, max: 120, required: true }));
  await ensureColumn(rules, "defaultDurationMinutes", "integer", () => db.createIntegerColumn({ databaseId, tableId: rules, key: "defaultDurationMinutes", min: 5, max: 480, required: true }));
  await ensureColumn(rules, "bufferMinutes", "integer", () => db.createIntegerColumn({ databaseId, tableId: rules, key: "bufferMinutes", min: 0, max: 120, required: true }));
  await ensureColumn(rules, "maxDailyAppointments", "integer", () => db.createIntegerColumn({ databaseId, tableId: rules, key: "maxDailyAppointments", min: 1, max: 200, required: true }));
  await ensureColumn(rules, "allowPatientCancellation", "boolean", () => db.createBooleanColumn({ databaseId, tableId: rules, key: "allowPatientCancellation", required: true }));
  await ensureColumn(rules, "allowPatientReschedule", "boolean", () => db.createBooleanColumn({ databaseId, tableId: rules, key: "allowPatientReschedule", required: true }));
  await ensureColumn(rules, "waitlistEnabled", "boolean", () => db.createBooleanColumn({ databaseId, tableId: rules, key: "waitlistEnabled", required: true }));
  await ensureColumn(rules, "remindersEnabled", "boolean", () => db.createBooleanColumn({ databaseId, tableId: rules, key: "remindersEnabled", required: true }));
  await ensureIndex(rules, "rule_key_unique", "unique", ["ruleKey"]);

  const audit = "audit_logs";
  await ensureTable(audit, "Audit logs");
  await ensureIndex(audit, "resource_id_idx", "key", ["resourceId"]);
  console.log("Clinic operations schema verified. No existing patient or appointment rows were changed.");
}

main().catch(error => {
  console.error("Clinic operations migration failed:", { code: error?.code, type: error?.type, message: error instanceof Error ? error.message : "Unknown error" });
  process.exitCode = 1;
});
