import { Client, TablesDB } from "node-appwrite";

const required = ["NEXT_PUBLIC_ENDPOINT", "PROJECT_ID", "APPWRITE_MIGRATION_API_KEY", "DATABASE_ID"];
for (const key of required) {
  if (!process.env[key]) throw new Error("Missing required environment variable: " + key);
}

const databaseId = process.env.DATABASE_ID;
const tableId = "appointment_requests";
const client = new Client()
  .setEndpoint(process.env.NEXT_PUBLIC_ENDPOINT)
  .setProject(process.env.PROJECT_ID)
  .setKey(process.env.APPWRITE_MIGRATION_API_KEY);
const tablesDB = new TablesDB(client);
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const isNotFound = (error) => error && typeof error === "object" && error.code === 404;
const requiredColumns = new Set([
  "patientUserId", "patientId", "appointmentId", "requestType", "status",
  "currentSchedule", "currentAppointmentStatus", "reason", "appointmentSnapshotUpdatedAt",
]);

const columns = [
  { key: "patientUserId", type: "varchar", create: () => tablesDB.createVarcharColumn({ databaseId, tableId, key: "patientUserId", size: 36, required: true }) },
  { key: "patientId", type: "varchar", create: () => tablesDB.createVarcharColumn({ databaseId, tableId, key: "patientId", size: 36, required: true }) },
  { key: "appointmentId", type: "varchar", create: () => tablesDB.createVarcharColumn({ databaseId, tableId, key: "appointmentId", size: 36, required: true }) },
  { key: "doctorId", type: "varchar", create: () => tablesDB.createVarcharColumn({ databaseId, tableId, key: "doctorId", size: 36, required: false }) },
  { key: "requestType", type: "enum", create: () => tablesDB.createEnumColumn({ databaseId, tableId, key: "requestType", elements: ["cancel", "reschedule"], required: true }) },
  { key: "status", type: "enum", create: () => tablesDB.createEnumColumn({ databaseId, tableId, key: "status", elements: ["pending", "approved", "rejected", "withdrawn"], required: true }) },
  { key: "currentSchedule", type: "datetime", create: () => tablesDB.createDatetimeColumn({ databaseId, tableId, key: "currentSchedule", required: true }) },
  { key: "requestedSchedule", type: "datetime", create: () => tablesDB.createDatetimeColumn({ databaseId, tableId, key: "requestedSchedule", required: false }) },
  { key: "currentAppointmentStatus", type: "enum", create: () => tablesDB.createEnumColumn({ databaseId, tableId, key: "currentAppointmentStatus", elements: ["pending", "scheduled"], required: true }) },
  { key: "reason", type: "text", create: () => tablesDB.createTextColumn({ databaseId, tableId, key: "reason", required: true }) },
  { key: "pendingKey", type: "varchar", create: () => tablesDB.createVarcharColumn({ databaseId, tableId, key: "pendingKey", size: 36, required: false }) },
  { key: "appointmentSnapshotUpdatedAt", type: "datetime", create: () => tablesDB.createDatetimeColumn({ databaseId, tableId, key: "appointmentSnapshotUpdatedAt", required: true }) },
  { key: "reviewedByUserId", type: "varchar", create: () => tablesDB.createVarcharColumn({ databaseId, tableId, key: "reviewedByUserId", size: 36, required: false }) },
  { key: "reviewedAt", type: "datetime", create: () => tablesDB.createDatetimeColumn({ databaseId, tableId, key: "reviewedAt", required: false }) },
  { key: "reviewReason", type: "text", create: () => tablesDB.createTextColumn({ databaseId, tableId, key: "reviewReason", required: false }) },
];

const indexes = [
  { key: "pendingKey_unique", type: "unique", columns: ["pendingKey"] },
  { key: "appointmentId_status_idx", type: "key", columns: ["appointmentId", "status"] },
  { key: "patientUserId_status_idx", type: "key", columns: ["patientUserId", "status"] },
  { key: "status_idx", type: "key", columns: ["status"] },
];

async function ensureTable() {
  try {
    const table = await tablesDB.getTable({ databaseId, tableId });
    if (table.rowSecurity !== true || (table.$permissions || []).length !== 0) {
      throw new Error("Refusing existing appointment_requests table: it is not private with row security.");
    }
  } catch (error) {
    if (!isNotFound(error)) throw error;
    await tablesDB.createTable({
      databaseId,
      tableId,
      name: "Appointment Change Requests",
      enabled: true,
      rowSecurity: true,
      permissions: [],
      columns: [],
      indexes: [],
    });
  }
}

function matchesColumn(column, expected) {
  if (expected === "enum") return column.type === "enum" || column.format === "enum";
  return column.type === expected;
}

async function ensureColumn(definition) {
  try {
    const existing = await tablesDB.getColumn({ databaseId, tableId, key: definition.key });
    if (!matchesColumn(existing, definition.type) || existing.required !== requiredColumns.has(definition.key)) {
      throw new Error("Schema mismatch at appointment_requests." + definition.key);
    }
    if (existing.status !== "available") throw new Error("Column is not available: " + definition.key);
    return;
  } catch (error) {
    if (!isNotFound(error)) throw error;
  }

  await definition.create();
  for (let attempt = 0; attempt < 120; attempt += 1) {
    try {
      const column = await tablesDB.getColumn({ databaseId, tableId, key: definition.key });
      if (!matchesColumn(column, definition.type)) throw new Error("Unexpected column type at " + definition.key);
      if (column.status === "available") return;
      if (column.status === "failed") throw new Error("Column creation failed: " + definition.key);
    } catch (error) {
      if (!isNotFound(error)) throw error;
    }
    await wait(1000);
  }
  throw new Error("Timed out waiting for column " + definition.key);
}

async function ensureIndex(definition) {
  try {
    const existing = await tablesDB.getIndex({ databaseId, tableId, key: definition.key });
    if (existing.status === "available") {
      if (existing.type !== definition.type || existing.columns?.join("|") !== definition.columns.join("|")) {
        throw new Error("Index definition mismatch at " + definition.key);
      }
      return;
    }
    if (existing.status === "failed") throw new Error("Index failed: " + definition.key);
  } catch (error) {
    if (!isNotFound(error)) throw error;
    await tablesDB.createIndex({
      databaseId,
      tableId,
      key: definition.key,
      type: definition.type,
      columns: definition.columns,
    });
  }

  for (let attempt = 0; attempt < 180; attempt += 1) {
    try {
      const index = await tablesDB.getIndex({ databaseId, tableId, key: definition.key });
      if (index.status === "available") {
        if (index.type !== definition.type || index.columns?.join("|") !== definition.columns.join("|")) {
          throw new Error("Index definition mismatch at " + definition.key);
        }
        return;
      }
      if (index.status === "failed") throw new Error("Index creation failed: " + definition.key);
    } catch (error) {
      if (!isNotFound(error)) throw error;
    }
    await wait(1000);
  }
  throw new Error("Timed out waiting for index " + definition.key);
}

async function main() {
  const apply = process.argv.includes("--apply");
  if (!apply) {
    console.log("DRY RUN: planned private table, 15 columns and 4 indexes. No Appwrite mutation performed.");
    console.log("To apply after a confirmed backup, pass --apply and set CAREPULSE_ALLOW_APPOINTMENT_REQUESTS_SCHEMA_CHANGE=true.");
    return;
  }
  if (process.env.CAREPULSE_ALLOW_APPOINTMENT_REQUESTS_SCHEMA_CHANGE !== "true") {
    throw new Error("Schema change blocked. Confirm a backup, then set CAREPULSE_ALLOW_APPOINTMENT_REQUESTS_SCHEMA_CHANGE=true.");
  }

  console.log("Appointment change request migration: new table only; no existing tables, rows or columns are modified.");
  await ensureTable();
  for (const definition of columns) await ensureColumn(definition);
  for (const definition of indexes) await ensureIndex(definition);

  const table = await tablesDB.getTable({ databaseId, tableId });
  if (table.rowSecurity !== true || (table.$permissions || []).length !== 0) {
    throw new Error("Appointment change request table privacy verification failed.");
  }
  console.log("PASS: private appointment_requests table, columns and indexes are available.");
}

main().catch((error) => {
  const appwriteError = error && typeof error === "object" ? error as { code?: number; type?: string } : {};
  console.error("Appointment change request migration failed:", {
    code: appwriteError.code,
    type: appwriteError.type,
  });
  process.exitCode = 1;
});
