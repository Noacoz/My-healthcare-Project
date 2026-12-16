import { Client, TablesDB } from "node-appwrite";

const required = [
  "NEXT_PUBLIC_ENDPOINT",
  "PROJECT_ID",
  "API_KEY",
  "DATABASE_ID",
  "PATIENT_COLLECTION_ID",
  "APPOINTMENT_COLLECTION_ID",
  "DOCTOR_COLLECTION_ID",
];

for (const key of required) {
  if (!process.env[key]) {
    throw new Error("Missing required environment variable: " + key);
  }
}

const databaseId = process.env.DATABASE_ID;
const patientsTableId = process.env.PATIENT_COLLECTION_ID;
const appointmentsTableId = process.env.APPOINTMENT_COLLECTION_ID;
const doctorsTableId = process.env.DOCTOR_COLLECTION_ID;

const client = new Client()
  .setEndpoint(process.env.NEXT_PUBLIC_ENDPOINT)
  .setProject(process.env.PROJECT_ID)
  .setKey(process.env.API_KEY);

const tablesDB = new TablesDB(client);

function isNotFound(error) {
  return error && typeof error === "object" && error.code === 404;
}

function delay(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function ensureTable() {
  try {
    const existing = await tablesDB.getTable({
      databaseId,
      tableId: doctorsTableId,
    });

    if (existing.rowSecurity !== true) {
      throw new Error(
        "The existing doctor registry must have rowSecurity enabled. Review it manually; this migration will not weaken or silently change its permissions."
      );
    }

    const permissions = existing.$permissions || existing.permissions || [];
    if (Array.isArray(permissions) && permissions.length > 0) {
      throw new Error(
        "The existing doctor registry has table permissions. Review and remove unintended client access before continuing."
      );
    }

    console.log("Verified protected doctor registry:", doctorsTableId);
    return;
  } catch (error) {
    if (!isNotFound(error)) throw error;
  }

  await tablesDB.createTable({
    databaseId,
    tableId: doctorsTableId,
    name: "Doctors",
    enabled: true,
    rowSecurity: true,
    permissions: [],
    columns: [],
    indexes: [],
  });

  console.log("Created protected doctor registry:", doctorsTableId);
}

async function ensureColumn(tableId, key, expectedType, create) {
  try {
    const existing = await tablesDB.getColumn({ databaseId, tableId, key });

    if (existing.type !== expectedType) {
      throw new Error(
        "Schema mismatch at " + tableId + "." + key +
        ": expected " + expectedType + ", found " + existing.type + "."
      );
    }

    return;
  } catch (error) {
    if (!isNotFound(error)) throw error;
  }

  await create();
  console.log("Requested column creation:", tableId + "." + key);

  for (let attempt = 0; attempt < 60; attempt += 1) {
    try {
      const created = await tablesDB.getColumn({ databaseId, tableId, key });

      if (created.type !== expectedType) {
        throw new Error(
          "Schema mismatch after creation at " + tableId + "." + key + "."
        );
      }

      return;
    } catch (error) {
      if (!isNotFound(error)) throw error;
      await delay(1000);
    }
  }

  throw new Error("Timed out waiting for column: " + tableId + "." + key);
}

async function ensureIndex(tableId, key, type, columns) {
  try {
    await tablesDB.getIndex({ databaseId, tableId, key });
  } catch (error) {
    if (!isNotFound(error)) throw error;

    await tablesDB.createIndex({
      databaseId,
      tableId,
      key,
      type,
      columns,
    });

    console.log("Requested index creation:", tableId + "." + key);
  }

  for (let attempt = 0; attempt < 120; attempt += 1) {
    try {
      const index = await tablesDB.getIndex({ databaseId, tableId, key });

      if (index.status === "available") {
        const actualColumns = Array.isArray(index.columns) ? index.columns : [];
        const columnsMatch =
          actualColumns.length === columns.length &&
          columns.every((column, position) => actualColumns[position] === column);

        if (index.type !== type || !columnsMatch) {
          throw new Error(
            "Index definition mismatch at " + tableId + "." + key +
            ": expected " + type + " on [" + columns.join(", ") +
            "], found " + String(index.type) + " on [" +
            actualColumns.join(", ") + "]."
          );
        }

        return;
      }

      if (index.status === "failed") {
        throw new Error(
          "Index creation failed: " + tableId + "." + key + " " + index.error
        );
      }
    } catch (error) {
      if (!isNotFound(error)) throw error;
    }

    await delay(1000);
  }

  throw new Error("Timed out waiting for index: " + tableId + "." + key);
}

async function main() {
  console.log("CarePulse doctor registry migration");
  console.log("Database:", databaseId);
  console.log("Appointments table:", appointmentsTableId);
  console.log("Doctor registry table:", doctorsTableId);
  console.log("No patient or appointment rows will be rewritten.");

  if (
    patientsTableId === appointmentsTableId ||
    doctorsTableId === patientsTableId ||
    doctorsTableId === appointmentsTableId
  ) {
    throw new Error("Patient, appointment and doctor table IDs must be distinct.");
  }

  // Verify all existing base tables and columns before making the first schema change.
  await Promise.all([
    tablesDB.getTable({ databaseId, tableId: patientsTableId }),
    tablesDB.getTable({ databaseId, tableId: appointmentsTableId }),
    tablesDB.getColumn({ databaseId, tableId: appointmentsTableId, key: "userId" }),
    tablesDB.getColumn({ databaseId, tableId: appointmentsTableId, key: "status" }),
    tablesDB.getColumn({ databaseId, tableId: appointmentsTableId, key: "schedule" }),
  ]);

  console.log("Verified existing patient and appointment tables before provisioning.");

  await ensureTable();

  await ensureColumn(
    doctorsTableId,
    "userId",
    "varchar",
    () => tablesDB.createVarcharColumn({
      databaseId, tableId: doctorsTableId, key: "userId", size: 36, required: true,
    })
  );
  await ensureColumn(
    doctorsTableId,
    "name",
    "varchar",
    () => tablesDB.createVarcharColumn({
      databaseId, tableId: doctorsTableId, key: "name", size: 100, required: true,
    })
  );
  await ensureColumn(
    doctorsTableId,
    "email",
    "varchar",
    () => tablesDB.createVarcharColumn({
      databaseId, tableId: doctorsTableId, key: "email", size: 255, required: true,
    })
  );
  await ensureColumn(
    doctorsTableId,
    "phone",
    "varchar",
    () => tablesDB.createVarcharColumn({
      databaseId, tableId: doctorsTableId, key: "phone", size: 20, required: false,
    })
  );
  await ensureColumn(
    doctorsTableId,
    "specialty",
    "varchar",
    () => tablesDB.createVarcharColumn({
      databaseId, tableId: doctorsTableId, key: "specialty", size: 100, required: true,
    })
  );
  await ensureColumn(
    doctorsTableId,
    "department",
    "varchar",
    () => tablesDB.createVarcharColumn({
      databaseId, tableId: doctorsTableId, key: "department", size: 100, required: false,
    })
  );
  await ensureColumn(
    doctorsTableId,
    "licenseNumber",
    "varchar",
    () => tablesDB.createVarcharColumn({
      databaseId, tableId: doctorsTableId, key: "licenseNumber", size: 100, required: false,
    })
  );
  await ensureColumn(
    doctorsTableId,
    "isActive",
    "boolean",
    () => tablesDB.createBooleanColumn({
      databaseId, tableId: doctorsTableId, key: "isActive", required: true,
    })
  );

  await ensureColumn(
    patientsTableId,
    "primaryDoctorId",
    "varchar",
    () => tablesDB.createVarcharColumn({
      databaseId,
      tableId: patientsTableId,
      key: "primaryDoctorId",
      size: 36,
      required: false,
    })
  );

  await ensureColumn(
    appointmentsTableId,
    "doctorId",
    "varchar",
    () => tablesDB.createVarcharColumn({
      databaseId, tableId: appointmentsTableId, key: "doctorId", size: 36, required: false,
    })
  );

  await ensureIndex(doctorsTableId, "userId_unique", "unique", ["userId"]);
  await ensureIndex(doctorsTableId, "name_isActive_idx", "key", ["name", "isActive"]);
  await ensureIndex(doctorsTableId, "isActive_idx", "key", ["isActive"]);
  await ensureIndex(appointmentsTableId, "userId_idx", "key", ["userId"]);
  await ensureIndex(appointmentsTableId, "status_idx", "key", ["status"]);
  await ensureIndex(
    appointmentsTableId,
    "doctorId_schedule_idx",
    "key",
    ["doctorId", "schedule"]
  );

  console.log("");
  console.log("Migration structure is ready.");
  console.log("Next: an administrator must create doctor profiles with verified Appwrite user IDs.");
  console.log("Existing appointments were deliberately not auto-assigned.");
  console.log("Review and backfill legacy appointments only after confirming each doctor identity.");
}

main().catch((error) => {
  const safeError = {
    code: error && typeof error === "object" ? error.code : undefined,
    type: error && typeof error === "object" ? error.type : undefined,
    message: error instanceof Error ? error.message : "Unknown migration error",
  };

  console.error("CarePulse migration stopped:", safeError);
  process.exitCode = 1;
});
