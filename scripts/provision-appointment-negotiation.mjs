import { Client, TablesDB } from "node-appwrite";

const required = ["NEXT_PUBLIC_ENDPOINT", "PROJECT_ID", "API_KEY", "DATABASE_ID", "APPOINTMENT_COLLECTION_ID"];
for (const key of required) {
  if (!process.env[key]) throw new Error("Missing required environment variable: " + key);
}

const databaseId = process.env.DATABASE_ID;
const tableId = process.env.APPOINTMENT_COLLECTION_ID;
const client = new Client()
  .setEndpoint(process.env.NEXT_PUBLIC_ENDPOINT)
  .setProject(process.env.PROJECT_ID)
  .setKey(process.env.API_KEY);
const tablesDB = new TablesDB(client);
const wait = (ms) => new Promise(resolve => setTimeout(resolve, ms));

function matchesType(column, expected) {\n  return expected === "enum" ? column.type === "enum" || column.format === "enum" : column.type === expected;\n}\n\nasync function ensureColumn(key, type, create) {
  try {
    const existing = await tablesDB.getColumn({ databaseId, tableId, key });
    if (!matchesType(existing, type)) throw new Error(
      "Schema mismatch at appointments." + key + ": expected " + type + ", found " + existing.type
    );
    if (existing.status !== "available") throw new Error(
      "appointments." + key + " is not available (status: " + existing.status + ")"
    );
    console.log("Verified existing column:", key);
    return;
  } catch (error) {
    if (error?.code !== 404) throw error;
  }

  await create();
  console.log("Requested column:", key);
  for (let attempt = 0; attempt < 120; attempt += 1) {
    try {
      const column = await tablesDB.getColumn({ databaseId, tableId, key });
      if (!matchesType(column, type)) throw new Error("Unexpected type for appointments." + key);
      if (column.status === "available") {
        console.log("Column available:", key);
        return;
      }
      if (column.status === "failed") throw new Error("Column creation failed: " + key);
    } catch (error) {
      if (error?.code !== 404) throw error;
    }
    await wait(1000);
  }
  throw new Error("Timed out waiting for appointments." + key);
}

async function main() {
  const table = await tablesDB.getTable({ databaseId, tableId });
  if (table.enabled === false) throw new Error("Appointments table is disabled; refusing migration.");
  console.log("Adding only optional appointment negotiation columns. Existing rows and status values are not modified.");

  await ensureColumn("proposedSchedule", "datetime", () =>
    tablesDB.createDatetimeColumn({ databaseId, tableId, key: "proposedSchedule", required: false })
  );
  await ensureColumn("rescheduleStatus", "enum", () =>
    tablesDB.createEnumColumn({
      databaseId, tableId, key: "rescheduleStatus",
      elements: ["doctor_proposed", "patient_requested"],
      required: false,
    })
  );
  await ensureColumn("rescheduleReason", "text", () =>
    tablesDB.createTextColumn({ databaseId, tableId, key: "rescheduleReason", required: false })
  );

  const verified = await Promise.all(["proposedSchedule", "rescheduleStatus", "rescheduleReason"].map(
    key => tablesDB.getColumn({ databaseId, tableId, key })
  ));
  for (const column of verified) {
    if (column.status !== "available") throw new Error("Column is not available: " + column.key);
  }
  console.log("Appointment negotiation schema is ready.");
}

main().catch(error => {
  console.error("Appointment negotiation migration failed:", {
    code: error?.code,
    type: error?.type,
    message: error instanceof Error ? error.message : "Unknown error",
  });
  process.exitCode = 1;
});
