import { readFile } from "node:fs/promises";

import { Client, TablesDB } from "node-appwrite";

const apply = process.argv.includes("--apply");
const guard = "CAREPULSE_ALLOW_APPOINTMENT_REQUESTS_SCHEMA_CHANGE";

const databaseId = process.env.APPWRITE_TEST_DATABASE_ID?.trim();
const projectId = process.env.APPWRITE_TEST_PROJECT_ID?.trim();
const endpoint = process.env.APPWRITE_TEST_ENDPOINT?.trim();
const apiKey = process.env.APPWRITE_TEST_MIGRATION_API_KEY?.trim();
const tableId = "appointment_requests";
const wait = (milliseconds) => new Promise(resolve => setTimeout(resolve, milliseconds));
const isNotFound = error => error && typeof error === "object" && error.code === 404;

const definitions = [
  { key: "patientUserId", type: "varchar", required: true, create: db => db.createVarcharColumn({ databaseId, tableId, key: "patientUserId", size: 36, required: true }) },
  { key: "patientId", type: "varchar", required: true, create: db => db.createVarcharColumn({ databaseId, tableId, key: "patientId", size: 36, required: true }) },
  { key: "appointmentId", type: "varchar", required: true, create: db => db.createVarcharColumn({ databaseId, tableId, key: "appointmentId", size: 36, required: true }) },
  { key: "doctorId", type: "varchar", required: false, create: db => db.createVarcharColumn({ databaseId, tableId, key: "doctorId", size: 36, required: false }) },
  { key: "requestType", type: "enum", required: true, elements: ["cancel", "reschedule"], create: db => db.createEnumColumn({ databaseId, tableId, key: "requestType", elements: ["cancel", "reschedule"], required: true }) },
  { key: "status", type: "enum", required: true, elements: ["pending", "approved", "rejected", "withdrawn"], create: db => db.createEnumColumn({ databaseId, tableId, key: "status", elements: ["pending", "approved", "rejected", "withdrawn"], required: true }) },
  { key: "currentSchedule", type: "datetime", required: true, create: db => db.createDatetimeColumn({ databaseId, tableId, key: "currentSchedule", required: true }) },
  { key: "requestedSchedule", type: "datetime", required: false, create: db => db.createDatetimeColumn({ databaseId, tableId, key: "requestedSchedule", required: false }) },
  { key: "currentAppointmentStatus", type: "enum", required: true, elements: ["pending", "scheduled"], create: db => db.createEnumColumn({ databaseId, tableId, key: "currentAppointmentStatus", elements: ["pending", "scheduled"], required: true }) },
  { key: "reason", type: "text", required: true, create: db => db.createTextColumn({ databaseId, tableId, key: "reason", required: true }) },
  { key: "pendingKey", type: "varchar", required: false, create: db => db.createVarcharColumn({ databaseId, tableId, key: "pendingKey", size: 36, required: false }) },
  { key: "appointmentSnapshotUpdatedAt", type: "datetime", required: true, create: db => db.createDatetimeColumn({ databaseId, tableId, key: "appointmentSnapshotUpdatedAt", required: true }) },
  { key: "reviewedByUserId", type: "varchar", required: false, create: db => db.createVarcharColumn({ databaseId, tableId, key: "reviewedByUserId", size: 36, required: false }) },
  { key: "reviewedAt", type: "datetime", required: false, create: db => db.createDatetimeColumn({ databaseId, tableId, key: "reviewedAt", required: false }) },
  { key: "reviewReason", type: "text", required: false, create: db => db.createTextColumn({ databaseId, tableId, key: "reviewReason", required: false }) },
];

const indexes = [
  { key: "pendingKey_unique", type: "unique", columns: ["pendingKey"] },
  { key: "appointmentId_status_idx", type: "key", columns: ["appointmentId", "status"] },
  { key: "patientUserId_status_idx", type: "key", columns: ["patientUserId", "status"] },
  { key: "status_idx", type: "key", columns: ["status"] },
];

const productionConfig = JSON.parse(
  await readFile(new URL("../appwrite.config.json", import.meta.url), "utf8"),
);
const productionProjectId = String(productionConfig.projectId || "");

function matchesType(column, expected) {
  if (expected === "enum") return column.type === "enum" || column.format === "enum";
  return column.type === expected;
}

function matchesElements(actual, expected) {
  return Array.isArray(actual) &&
    actual.length === expected.length &&
    expected.every(element => actual.includes(element));
}

async function ensureTable(tablesDB) {
  try {
    const table = await tablesDB.getTable({ databaseId, tableId });
    if (table.rowSecurity !== true || (table.$permissions || []).length !== 0) {
      throw new Error("Refusing the existing request table: row security must be enabled and table permissions must be empty.");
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

  for (let attempt = 0; attempt < 120; attempt += 1) {
    const table = await tablesDB.getTable({ databaseId, tableId });
    if (table.status === "available") {
      if (table.rowSecurity !== true || (table.$permissions || []).length !== 0) {
        throw new Error("Request table privacy verification failed.");
      }
      return;
    }
    if (table.status === "failed") throw new Error("Appwrite failed to create the private request table.");
    await wait(1000);
  }
  throw new Error("Timed out waiting for the private request table.");
}

async function ensureColumn(tablesDB, definition) {
  try {
    const column = await tablesDB.getColumn({ databaseId, tableId, key: definition.key });
    if (!matchesType(column, definition.type) ||
        column.required !== definition.required ||
        (definition.elements && !matchesElements(column.elements, definition.elements))) {
      throw new Error("Existing request-table column does not match the expected definition: " + definition.key);
    }
    if (column.status !== "available") throw new Error("Request-table column is not available: " + definition.key);
    return;
  } catch (error) {
    if (!isNotFound(error)) throw error;
  }

  await definition.create(tablesDB);
  for (let attempt = 0; attempt < 120; attempt += 1) {
    try {
      const column = await tablesDB.getColumn({ databaseId, tableId, key: definition.key });
      if (!matchesType(column, definition.type) ||
          column.required !== definition.required ||
          (definition.elements && !matchesElements(column.elements, definition.elements))) {
        throw new Error("Created request-table column does not match the expected definition: " + definition.key);
      }
      if (column.status === "available") return;
      if (column.status === "failed") throw new Error("Appwrite failed to create request-table column: " + definition.key);
    } catch (error) {
      if (!isNotFound(error)) throw error;
    }
    await wait(1000);
  }
  throw new Error("Timed out waiting for request-table column: " + definition.key);
}

async function ensureIndex(tablesDB, definition) {
  try {
    const index = await tablesDB.getIndex({ databaseId, tableId, key: definition.key });
    if (index.type !== definition.type ||
        index.columns?.join("|") !== definition.columns.join("|")) {
      throw new Error("Existing request-table index does not match the expected definition: " + definition.key);
    }
    if (index.status === "failed") throw new Error("Existing request-table index has failed: " + definition.key);
    if (index.status === "available") return;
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
    const index = await tablesDB.getIndex({ databaseId, tableId, key: definition.key });
    if (index.type !== definition.type ||
        index.columns?.join("|") !== definition.columns.join("|")) {
      throw new Error("Created request-table index does not match the expected definition: " + definition.key);
    }
    if (index.status === "available") return;
    if (index.status === "failed") throw new Error("Appwrite failed to create request-table index: " + definition.key);
    await wait(1000);
  }
  throw new Error("Timed out waiting for request-table index: " + definition.key);
}

async function main() {
  if (!apply) {
    console.log("DRY RUN: this script plans only the new private appointment_requests table, 15 columns and 4 indexes.");
    console.log("No Appwrite credentials are read and no network or schema mutation occurs.");
    console.log("Apply requires APPWRITE_TEST_* variables, --apply and " + guard + "=true.");
    return;
  }

  if (!databaseId || !projectId || !endpoint || !apiKey) {
    throw new Error("Apply requires APPWRITE_TEST_DATABASE_ID, APPWRITE_TEST_PROJECT_ID, APPWRITE_TEST_ENDPOINT and APPWRITE_TEST_MIGRATION_API_KEY.");
  }
  if (!productionProjectId || projectId === productionProjectId) {
    throw new Error("Refusing schema mutation: APPWRITE_TEST_PROJECT_ID must be a separate test project and must not match the repository's production project.");
  }
  if (new URL(endpoint).protocol !== "https:") {
    throw new Error("APPWRITE_TEST_ENDPOINT must use HTTPS.");
  }
  if (process.env[guard] !== "true") {
    throw new Error("Schema change blocked. Set " + guard + "=true only after confirming the isolated test project.");
  }

  const client = new Client().setEndpoint(endpoint).setProject(projectId).setKey(apiKey);
  const tablesDB = new TablesDB(client);

  console.log("Applying only the new private appointment_requests table to the explicitly supplied test project.");
  await ensureTable(tablesDB);
  for (const definition of definitions) await ensureColumn(tablesDB, definition);
  for (const definition of indexes) await ensureIndex(tablesDB, definition);

  const finalTable = await tablesDB.getTable({ databaseId, tableId });
  if (finalTable.rowSecurity !== true || (finalTable.$permissions || []).length !== 0) {
    throw new Error("Final request-table privacy verification failed.");
  }
  console.log("PASS: private appointment_requests table, all 15 columns and all 4 indexes are available.");
}

main().catch(error => {
  const appwriteError = error && typeof error === "object" ? error : {};
  console.error("Appointment request test-project migration failed:", {
    code: appwriteError.code,
    type: appwriteError.type,
    message: error instanceof Error ? error.message : "Unknown migration failure.",
  });
  process.exitCode = 1;
});
