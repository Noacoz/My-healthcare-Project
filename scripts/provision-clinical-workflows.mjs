import { Client, Storage, TablesDB } from "node-appwrite";

const required = [
  "NEXT_PUBLIC_ENDPOINT",
  "PROJECT_ID",
  "APPWRITE_MIGRATION_API_KEY",
  "DATABASE_ID",
  "PATIENT_COLLECTION_ID",
  "DOCTOR_COLLECTION_ID",
  "APPOINTMENT_COLLECTION_ID",
  "NEXT_PUBLIC_BUCKET_ID",
];

for (const key of required) {
  if (!process.env[key]) {
    throw new Error("Missing required environment variable: " + key);
  }
}

const databaseId = process.env.DATABASE_ID;
const patientsTableId = process.env.PATIENT_COLLECTION_ID;
const doctorsTableId = process.env.DOCTOR_COLLECTION_ID;
const appointmentsTableId = process.env.APPOINTMENT_COLLECTION_ID;
const bucketId = process.env.NEXT_PUBLIC_BUCKET_ID;

const tableIds = {
  consultations: "consultations",
  prescriptions: "prescriptions",
  medicalRecords: "medical_records",
  vitals: "patient_vitals",
  labOrders: "lab_orders",
  notifications: "notifications",
  auditLogs: "audit_logs",
  availability: "doctor_availability",
  departments: "departments",
  services: "services",
};

const client = new Client()
  .setEndpoint(process.env.NEXT_PUBLIC_ENDPOINT)
  .setProject(process.env.PROJECT_ID)
  .setKey(process.env.APPWRITE_MIGRATION_API_KEY);

const tablesDB = new TablesDB(client);
const storage = new Storage(client);

const isNotFound = (error) =>
  Boolean(error && typeof error === "object" && error.code === 404);

const delay = (milliseconds) =>
  new Promise((resolve) => setTimeout(resolve, milliseconds));

async function getColumn(tableId, key) {
  return tablesDB.getColumn({ databaseId, tableId, key });
}

function matchesColumnType(column, expectedType) {
  if (expectedType === "enum") return column.type === "enum" || column.format === "enum";
  return column.type === expectedType;
}

async function ensureProtectedTable(tableId, name) {
  try {
    const table = await tablesDB.getTable({ databaseId, tableId });

    if (table.rowSecurity !== true) {
      throw new Error(
        "Refusing to use " + tableId + ": row security is not enabled."
      );
    }

    const permissions = table.$permissions || table.permissions || [];
    if (Array.isArray(permissions) && permissions.length > 0) {
      throw new Error(
        "Refusing to use " + tableId + ": unexpected table-level permissions exist."
      );
    }

    console.log("Verified protected table:", tableId);
    return;
  } catch (error) {
    if (!isNotFound(error)) throw error;
  }

  await tablesDB.createTable({
    databaseId,
    tableId,
    name,
    enabled: true,
    rowSecurity: true,
    permissions: [],
    columns: [],
    indexes: [],
  });

  console.log("Created protected table:", tableId);
}

async function ensureColumn(tableId, key, expectedType, create) {
  try {
    const existing = await getColumn(tableId, key);

    if (!matchesColumnType(existing, expectedType)) {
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

  for (let attempt = 0; attempt < 90; attempt += 1) {
    try {
      const column = await getColumn(tableId, key);

      if (!matchesColumnType(column, expectedType)) {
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

async function ensureEnumElements(tableId, key, additions) {
  const column = await getColumn(tableId, key);

  if (!matchesColumnType(column, "enum") || column.status !== "available") {
    throw new Error("Expected an available enum at " + tableId + "." + key);
  }

  const current = Array.isArray(column.elements) ? column.elements : [];
  const missing = additions.filter((element) => !current.includes(element));

  if (missing.length === 0) return;

  const updatedElements = [...current, ...missing];
  await tablesDB.updateEnumColumn({
    databaseId,
    tableId,
    key,
    elements: updatedElements,
    required: column.required,
    xdefault: column.required ? null : (column.default ?? null),
  });

  for (let attempt = 0; attempt < 90; attempt += 1) {
    await delay(1000);
    const updated = await getColumn(tableId, key);

    if (
      updated.status === "available" &&
      updatedElements.every((element) => updated.elements?.includes(element))
    ) {
      return;
    }
  }

  throw new Error("Timed out waiting for enum update at " + tableId + "." + key);
}

async function ensureIndex(tableId, key, type, columns) {
  try {
    await tablesDB.getIndex({
      databaseId,
      tableId,
      key,
    });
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

  for (let attempt = 0; attempt < 180; attempt += 1) {
    try {
      const index = await tablesDB.getIndex({
        databaseId,
        tableId,
        key,
      });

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

async function ensureAppointmentOutcomes() {
  const column = await getColumn(appointmentsTableId, "status");

  if (!matchesColumnType(column, "enum")) {
    throw new Error(
      "appointments.status is not an enum; refusing to alter its definition."
    );
  }

  const existingElements = Array.isArray(column.elements)
    ? column.elements
    : [];

  const requiredElements = [
    ...existingElements,
    "completed",
    "no_show",
  ].filter((value, index, list) => list.indexOf(value) === index);

  if (
    requiredElements.length === existingElements.length &&
    requiredElements.every((value) => existingElements.includes(value))
  ) {
    console.log("Appointment outcome values already available.");
    return;
  }

  await tablesDB.updateEnumColumn({
    databaseId,
    tableId: appointmentsTableId,
    key: "status",
    elements: requiredElements,
    required: column.required,
    xdefault: column.required ? null : (column.default ?? null),
  });

  console.log(
    "Extended appointments.status with completed/no_show. Existing values were preserved."
  );

  for (let attempt = 0; attempt < 90; attempt += 1) {
    const updated = await getColumn(appointmentsTableId, "status");

    if (
      updated.type === "enum" &&
      requiredElements.every((value) => updated.elements?.includes(value))
    ) {
      return;
    }

    await delay(1000);
  }

  throw new Error("Timed out waiting for appointment status enum update.");
}

async function ensureClinicalColumns() {
  const c = tableIds.consultations;
  await ensureColumn(c, "patientId", "varchar", () =>
    tablesDB.createVarcharColumn({
      databaseId, tableId: c, key: "patientId", size: 36, required: true,
    })
  );
  await ensureColumn(c, "doctorId", "varchar", () =>
    tablesDB.createVarcharColumn({
      databaseId, tableId: c, key: "doctorId", size: 36, required: true,
    })
  );
  await ensureColumn(c, "appointmentId", "varchar", () =>
    tablesDB.createVarcharColumn({
      databaseId, tableId: c, key: "appointmentId", size: 36, required: true,
    })
  );
  await ensureColumn(c, "diagnosis", "text", () =>
    tablesDB.createTextColumn({
      databaseId, tableId: c, key: "diagnosis", required: false,
    })
  );
  await ensureColumn(c, "clinicalNotes", "longtext", () =>
    tablesDB.createLongtextColumn({
      databaseId, tableId: c, key: "clinicalNotes", required: true,
    })
  );
  await ensureColumn(c, "assessment", "longtext", () =>
    tablesDB.createLongtextColumn({
      databaseId, tableId: c, key: "assessment", required: false,
    })
  );
  await ensureColumn(c, "treatmentPlan", "longtext", () =>
    tablesDB.createLongtextColumn({
      databaseId, tableId: c, key: "treatmentPlan", required: false,
    })
  );
  await ensureColumn(c, "followUpInstructions", "text", () =>
    tablesDB.createTextColumn({
      databaseId, tableId: c, key: "followUpInstructions", required: false,
    })
  );
  await ensureColumn(c, "status", "enum", () =>
    tablesDB.createEnumColumn({
      databaseId, tableId: c, key: "status",
      elements: ["signed", "amended"], required: true,
    })
  );
  await ensureColumn(c, "signedAt", "datetime", () =>
    tablesDB.createDatetimeColumn({
      databaseId, tableId: c, key: "signedAt", required: true,
    })
  );
  await ensureColumn(c, "amendsConsultationId", "varchar", () =>
    tablesDB.createVarcharColumn({
      databaseId, tableId: c, key: "amendsConsultationId", size: 36, required: false,
    })
  );

  const p = tableIds.prescriptions;
  await ensureColumn(p, "patientId", "varchar", () =>
    tablesDB.createVarcharColumn({
      databaseId, tableId: p, key: "patientId", size: 36, required: true,
    })
  );
  await ensureColumn(p, "doctorId", "varchar", () =>
    tablesDB.createVarcharColumn({
      databaseId, tableId: p, key: "doctorId", size: 36, required: true,
    })
  );
  await ensureColumn(p, "appointmentId", "varchar", () =>
    tablesDB.createVarcharColumn({
      databaseId, tableId: p, key: "appointmentId", size: 36, required: true,
    })
  );
  await ensureColumn(p, "medicationName", "varchar", () =>
    tablesDB.createVarcharColumn({
      databaseId, tableId: p, key: "medicationName", size: 150, required: true,
    })
  );
  await ensureColumn(p, "strength", "varchar", () =>
    tablesDB.createVarcharColumn({
      databaseId, tableId: p, key: "strength", size: 80, required: false,
    })
  );
  await ensureColumn(p, "dosage", "varchar", () =>
    tablesDB.createVarcharColumn({
      databaseId, tableId: p, key: "dosage", size: 100, required: true,
    })
  );
  await ensureColumn(p, "route", "varchar", () =>
    tablesDB.createVarcharColumn({
      databaseId, tableId: p, key: "route", size: 60, required: true,
    })
  );
  await ensureColumn(p, "frequency", "varchar", () =>
    tablesDB.createVarcharColumn({
      databaseId, tableId: p, key: "frequency", size: 100, required: true,
    })
  );
  await ensureColumn(p, "duration", "varchar", () =>
    tablesDB.createVarcharColumn({
      databaseId, tableId: p, key: "duration", size: 100, required: true,
    })
  );
  await ensureColumn(p, "quantity", "varchar", () =>
    tablesDB.createVarcharColumn({
      databaseId, tableId: p, key: "quantity", size: 40, required: true,
    })
  );
  await ensureColumn(p, "refills", "integer", () =>
    tablesDB.createIntegerColumn({
      databaseId, tableId: p, key: "refills", required: true, min: 0, max: 10,
    })
  );
  await ensureColumn(p, "instructions", "longtext", () =>
    tablesDB.createLongtextColumn({
      databaseId, tableId: p, key: "instructions", required: false,
    })
  );
  await ensureColumn(p, "status", "enum", () =>
    tablesDB.createEnumColumn({
      databaseId, tableId: p, key: "status",
      elements: ["active", "discontinued", "completed"], required: true,
    })
  );
  await ensureColumn(p, "prescribedAt", "datetime", () =>
    tablesDB.createDatetimeColumn({
      databaseId, tableId: p, key: "prescribedAt", required: true,
    })
  );
  await ensureColumn(p, "statusChangedAt", "datetime", () =>
    tablesDB.createDatetimeColumn({
      databaseId, tableId: p, key: "statusChangedAt", required: false,
    })
  );
  await ensureColumn(p, "statusChangedByUserId", "varchar", () =>
    tablesDB.createVarcharColumn({
      databaseId, tableId: p, key: "statusChangedByUserId", size: 36, required: false,
    })
  );
  await ensureColumn(p, "statusChangeReason", "text", () =>
    tablesDB.createTextColumn({
      databaseId, tableId: p, key: "statusChangeReason", required: false,
    })
  );

  const m = tableIds.medicalRecords;
  await ensureColumn(m, "patientId", "varchar", () =>
    tablesDB.createVarcharColumn({
      databaseId, tableId: m, key: "patientId", size: 36, required: true,
    })
  );
  await ensureColumn(m, "uploadedByUserId", "varchar", () =>
    tablesDB.createVarcharColumn({
      databaseId, tableId: m, key: "uploadedByUserId", size: 36, required: true,
    })
  );
  await ensureColumn(m, "uploadedByRole", "enum", () =>
    tablesDB.createEnumColumn({
      databaseId, tableId: m, key: "uploadedByRole",
      elements: ["patient", "doctor"], required: true,
    })
  );
  await ensureColumn(m, "doctorId", "varchar", () =>
    tablesDB.createVarcharColumn({
      databaseId, tableId: m, key: "doctorId", size: 36, required: false,
    })
  );
  await ensureColumn(m, "appointmentId", "varchar", () =>
    tablesDB.createVarcharColumn({
      databaseId, tableId: m, key: "appointmentId", size: 36, required: false,
    })
  );
  await ensureColumn(m, "title", "varchar", () =>
    tablesDB.createVarcharColumn({
      databaseId, tableId: m, key: "title", size: 150, required: true,
    })
  );
  await ensureColumn(m, "description", "text", () =>
    tablesDB.createTextColumn({
      databaseId, tableId: m, key: "description", required: false,
    })
  );
  await ensureColumn(m, "category", "enum", () =>
    tablesDB.createEnumColumn({
      databaseId, tableId: m, key: "category",
      elements: ["lab_result", "imaging", "discharge_summary", "referral", "other"],
      required: true,
    })
  );
  await ensureColumn(m, "fileId", "varchar", () =>
    tablesDB.createVarcharColumn({
      databaseId, tableId: m, key: "fileId", size: 36, required: true,
    })
  );
  await ensureColumn(m, "originalFileName", "varchar", () =>
    tablesDB.createVarcharColumn({
      databaseId, tableId: m, key: "originalFileName", size: 150, required: true,
    })
  );
  await ensureColumn(m, "mimeType", "varchar", () =>
    tablesDB.createVarcharColumn({
      databaseId, tableId: m, key: "mimeType", size: 100, required: true,
    })
  );
  await ensureColumn(m, "fileSize", "integer", () =>
    tablesDB.createIntegerColumn({
      databaseId, tableId: m, key: "fileSize", required: true, min: 1, max: 10485760,
    })
  );
  // Optional sharing metadata preserves privacy for existing and newly uploaded files.
  // Missing sharingStatus on legacy rows is treated as private by application code.
  await ensureColumn(m, "sharedWithDoctorId", "varchar", () =>
    tablesDB.createVarcharColumn({
      databaseId, tableId: m, key: "sharedWithDoctorId", size: 36, required: false,
    })
  );
  await ensureColumn(m, "sharingStatus", "enum", () =>
    tablesDB.createEnumColumn({
      databaseId, tableId: m, key: "sharingStatus",
      elements: ["private", "shared", "revoked"], required: false,
    })
  );
  await ensureColumn(m, "sharedAt", "datetime", () =>
    tablesDB.createDatetimeColumn({
      databaseId, tableId: m, key: "sharedAt", required: false,
    })
  );
  await ensureColumn(m, "revokedAt", "datetime", () =>
    tablesDB.createDatetimeColumn({
      databaseId, tableId: m, key: "revokedAt", required: false,
    })
  );
}

async function ensureVitalSignsColumns() {
  const v = tableIds.vitals;

  await ensureColumn(v, "patientId", "varchar", () =>
    tablesDB.createVarcharColumn({
      databaseId, tableId: v, key: "patientId", size: 36, required: true,
    })
  );
  await ensureColumn(v, "doctorId", "varchar", () =>
    tablesDB.createVarcharColumn({
      databaseId, tableId: v, key: "doctorId", size: 36, required: true,
    })
  );
  await ensureColumn(v, "recordedByUserId", "varchar", () =>
    tablesDB.createVarcharColumn({
      databaseId, tableId: v, key: "recordedByUserId", size: 36, required: true,
    })
  );
  await ensureColumn(v, "appointmentId", "varchar", () =>
    tablesDB.createVarcharColumn({
      databaseId, tableId: v, key: "appointmentId", size: 36, required: true,
    })
  );
  await ensureColumn(v, "recordedAt", "datetime", () =>
    tablesDB.createDatetimeColumn({
      databaseId, tableId: v, key: "recordedAt", required: true,
    })
  );
  await ensureColumn(v, "systolicMmHg", "integer", () =>
    tablesDB.createIntegerColumn({
      databaseId, tableId: v, key: "systolicMmHg", required: false, min: 40, max: 300,
    })
  );
  await ensureColumn(v, "diastolicMmHg", "integer", () =>
    tablesDB.createIntegerColumn({
      databaseId, tableId: v, key: "diastolicMmHg", required: false, min: 20, max: 200,
    })
  );
  await ensureColumn(v, "heartRateBpm", "integer", () =>
    tablesDB.createIntegerColumn({
      databaseId, tableId: v, key: "heartRateBpm", required: false, min: 20, max: 250,
    })
  );
  await ensureColumn(v, "respiratoryRatePerMinute", "integer", () =>
    tablesDB.createIntegerColumn({
      databaseId, tableId: v, key: "respiratoryRatePerMinute", required: false, min: 4, max: 80,
    })
  );
  await ensureColumn(v, "oxygenSaturationPercent", "integer", () =>
    tablesDB.createIntegerColumn({
      databaseId, tableId: v, key: "oxygenSaturationPercent", required: false, min: 0, max: 100,
    })
  );
  await ensureColumn(v, "temperatureTenthsC", "integer", () =>
    tablesDB.createIntegerColumn({
      databaseId, tableId: v, key: "temperatureTenthsC", required: false, min: 200, max: 500,
    })
  );
  await ensureColumn(v, "weightGrams", "integer", () =>
    tablesDB.createIntegerColumn({
      databaseId, tableId: v, key: "weightGrams", required: false, min: 100, max: 500000,
    })
  );
  await ensureColumn(v, "heightMillimetres", "integer", () =>
    tablesDB.createIntegerColumn({
      databaseId, tableId: v, key: "heightMillimetres", required: false, min: 100, max: 2500,
    })
  );
  await ensureColumn(v, "notes", "text", () =>
    tablesDB.createTextColumn({
      databaseId, tableId: v, key: "notes", required: false,
    })
  );
}

async function ensureLabOrderColumns() {
  const t = tableIds.labOrders;

  await ensureColumn(t, "patientId", "varchar", () =>
    tablesDB.createVarcharColumn({
      databaseId, tableId: t, key: "patientId", size: 36, required: true,
    })
  );
  await ensureColumn(t, "doctorId", "varchar", () =>
    tablesDB.createVarcharColumn({
      databaseId, tableId: t, key: "doctorId", size: 36, required: true,
    })
  );
  await ensureColumn(t, "appointmentId", "varchar", () =>
    tablesDB.createVarcharColumn({
      databaseId, tableId: t, key: "appointmentId", size: 36, required: true,
    })
  );
  await ensureColumn(t, "orderedByUserId", "varchar", () =>
    tablesDB.createVarcharColumn({
      databaseId, tableId: t, key: "orderedByUserId", size: 36, required: true,
    })
  );
  await ensureColumn(t, "testName", "varchar", () =>
    tablesDB.createVarcharColumn({
      databaseId, tableId: t, key: "testName", size: 160, required: true,
    })
  );
  await ensureColumn(t, "testCode", "varchar", () =>
    tablesDB.createVarcharColumn({
      databaseId, tableId: t, key: "testCode", size: 64, required: false,
    })
  );
  await ensureColumn(t, "priority", "enum", () =>
    tablesDB.createEnumColumn({
      databaseId, tableId: t, key: "priority",
      elements: ["routine", "urgent"], required: true,
    })
  );
  await ensureColumn(t, "status", "enum", () =>
    tablesDB.createEnumColumn({
      databaseId, tableId: t, key: "status",
      elements: ["requested", "collected", "processing", "result_ready", "reviewed", "cancelled"],
      required: true,
    })
  );
  await ensureColumn(t, "clinicalQuestion", "text", () =>
    tablesDB.createTextColumn({
      databaseId, tableId: t, key: "clinicalQuestion", required: false,
    })
  );
  await ensureColumn(t, "instructions", "text", () =>
    tablesDB.createTextColumn({
      databaseId, tableId: t, key: "instructions", required: false,
    })
  );
  await ensureColumn(t, "orderedAt", "datetime", () =>
    tablesDB.createDatetimeColumn({
      databaseId, tableId: t, key: "orderedAt", required: true,
    })
  );
  await ensureColumn(t, "collectedAt", "datetime", () =>
    tablesDB.createDatetimeColumn({
      databaseId, tableId: t, key: "collectedAt", required: false,
    })
  );
  await ensureColumn(t, "processingAt", "datetime", () =>
    tablesDB.createDatetimeColumn({
      databaseId, tableId: t, key: "processingAt", required: false,
    })
  );
  await ensureColumn(t, "resultSummary", "text", () =>
    tablesDB.createTextColumn({
      databaseId, tableId: t, key: "resultSummary", required: false,
    })
  );
  await ensureColumn(t, "resultDetails", "longtext", () =>
    tablesDB.createLongtextColumn({
      databaseId, tableId: t, key: "resultDetails", required: false,
    })
  );
  await ensureColumn(t, "resultUrgency", "enum", () =>
    tablesDB.createEnumColumn({
      databaseId, tableId: t, key: "resultUrgency",
      elements: ["routine", "urgent"], required: false,
    })
  );
  await ensureColumn(t, "resultEnteredByUserId", "varchar", () =>
    tablesDB.createVarcharColumn({
      databaseId, tableId: t, key: "resultEnteredByUserId", size: 36, required: false,
    })
  );
  await ensureColumn(t, "resultEnteredAt", "datetime", () =>
    tablesDB.createDatetimeColumn({
      databaseId, tableId: t, key: "resultEnteredAt", required: false,
    })
  );
  await ensureColumn(t, "reviewedByUserId", "varchar", () =>
    tablesDB.createVarcharColumn({
      databaseId, tableId: t, key: "reviewedByUserId", size: 36, required: false,
    })
  );
  await ensureColumn(t, "reviewedAt", "datetime", () =>
    tablesDB.createDatetimeColumn({
      databaseId, tableId: t, key: "reviewedAt", required: false,
    })
  );
  await ensureColumn(t, "cancellationReason", "text", () =>
    tablesDB.createTextColumn({
      databaseId, tableId: t, key: "cancellationReason", required: false,
    })
  );
}

async function ensureAppointmentDuration() {
  await ensureColumn(
    appointmentsTableId,
    "durationMinutes",
    "integer",
    () => tablesDB.createIntegerColumn({
      databaseId,
      tableId: appointmentsTableId,
      key: "durationMinutes",
      required: false,
      min: 5,
      max: 480,
    })
  );
}

async function ensureOperationsColumns() {
  const n = tableIds.notifications;
  await ensureColumn(n, "recipientUserId", "varchar", () =>
    tablesDB.createVarcharColumn({
      databaseId, tableId: n, key: "recipientUserId", size: 36, required: true,
    })
  );
  await ensureColumn(n, "recipientRole", "enum", () =>
    tablesDB.createEnumColumn({
      databaseId, tableId: n, key: "recipientRole",
      elements: ["patient", "doctor", "admin"], required: true,
    })
  );
  await ensureColumn(n, "type", "enum", () =>
    tablesDB.createEnumColumn({
      databaseId, tableId: n, key: "type",
      elements: [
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
      required: true,
    })
  );
  await ensureColumn(n, "title", "varchar", () =>
    tablesDB.createVarcharColumn({
      databaseId, tableId: n, key: "title", size: 150, required: true,
    })
  );
  await ensureColumn(n, "message", "text", () =>
    tablesDB.createTextColumn({
      databaseId, tableId: n, key: "message", required: true,
    })
  );
  await ensureColumn(n, "resourceType", "enum", () =>
    tablesDB.createEnumColumn({
      databaseId, tableId: n, key: "resourceType",
      elements: ["appointment", "consultation", "prescription", "medical_record", "lab_order"],
      required: true,
    })
  );
  await ensureColumn(n, "resourceId", "varchar", () =>
    tablesDB.createVarcharColumn({
      databaseId, tableId: n, key: "resourceId", size: 36, required: true,
    })
  );
  await ensureColumn(n, "isRead", "boolean", () =>
    tablesDB.createBooleanColumn({
      databaseId, tableId: n, key: "isRead", required: true,
    })
  );

  const a = tableIds.auditLogs;
  await ensureColumn(a, "actorUserId", "varchar", () =>
    tablesDB.createVarcharColumn({
      databaseId, tableId: a, key: "actorUserId", size: 36, required: true,
    })
  );
  await ensureColumn(a, "actorRole", "enum", () =>
    tablesDB.createEnumColumn({
      databaseId, tableId: a, key: "actorRole",
      elements: ["patient", "doctor", "admin", "system"], required: true,
    })
  );
  await ensureColumn(a, "action", "varchar", () =>
    tablesDB.createVarcharColumn({
      databaseId, tableId: a, key: "action", size: 100, required: true,
    })
  );
  await ensureColumn(a, "resourceType", "varchar", () =>
    tablesDB.createVarcharColumn({
      databaseId, tableId: a, key: "resourceType", size: 50, required: true,
    })
  );
  await ensureColumn(a, "resourceId", "varchar", () =>
    tablesDB.createVarcharColumn({
      databaseId, tableId: a, key: "resourceId", size: 36, required: true,
    })
  );
  await ensureColumn(a, "patientId", "varchar", () =>
    tablesDB.createVarcharColumn({
      databaseId, tableId: a, key: "patientId", size: 36, required: false,
    })
  );
  await ensureColumn(a, "summary", "text", () =>
    tablesDB.createTextColumn({
      databaseId, tableId: a, key: "summary", required: false,
    })
  );

  const v = tableIds.availability;
  await ensureColumn(v, "doctorId", "varchar", () =>
    tablesDB.createVarcharColumn({
      databaseId, tableId: v, key: "doctorId", size: 36, required: true,
    })
  );
  await ensureColumn(v, "createdByUserId", "varchar", () =>
    tablesDB.createVarcharColumn({
      databaseId, tableId: v, key: "createdByUserId", size: 36, required: true,
    })
  );
  await ensureColumn(v, "startAt", "datetime", () =>
    tablesDB.createDatetimeColumn({
      databaseId, tableId: v, key: "startAt", required: true,
    })
  );
  await ensureColumn(v, "endAt", "datetime", () =>
    tablesDB.createDatetimeColumn({
      databaseId, tableId: v, key: "endAt", required: true,
    })
  );
  await ensureColumn(v, "status", "enum", () =>
    tablesDB.createEnumColumn({
      databaseId, tableId: v, key: "status",
      elements: ["available", "unavailable", "cancelled"], required: true,
    })
  );
  await ensureColumn(v, "note", "varchar", () =>
    tablesDB.createVarcharColumn({
      databaseId, tableId: v, key: "note", size: 250, required: false,
    })
  );

  const d = tableIds.departments;
  await ensureColumn(d, "name", "varchar", () =>
    tablesDB.createVarcharColumn({
      databaseId, tableId: d, key: "name", size: 100, required: true,
    })
  );
  await ensureColumn(d, "slug", "varchar", () =>
    tablesDB.createVarcharColumn({
      databaseId, tableId: d, key: "slug", size: 100, required: true,
    })
  );
  await ensureColumn(d, "description", "text", () =>
    tablesDB.createTextColumn({
      databaseId, tableId: d, key: "description", required: false,
    })
  );
  await ensureColumn(d, "isActive", "boolean", () =>
    tablesDB.createBooleanColumn({
      databaseId, tableId: d, key: "isActive", required: true,
    })
  );

  const s = tableIds.services;
  await ensureColumn(s, "departmentId", "varchar", () =>
    tablesDB.createVarcharColumn({
      databaseId, tableId: s, key: "departmentId", size: 36, required: true,
    })
  );
  await ensureColumn(s, "name", "varchar", () =>
    tablesDB.createVarcharColumn({
      databaseId, tableId: s, key: "name", size: 150, required: true,
    })
  );
  await ensureColumn(s, "description", "text", () =>
    tablesDB.createTextColumn({
      databaseId, tableId: s, key: "description", required: false,
    })
  );
  await ensureColumn(s, "durationMinutes", "integer", () =>
    tablesDB.createIntegerColumn({
      databaseId, tableId: s, key: "durationMinutes", required: true, min: 5, max: 480,
    })
  );
  await ensureColumn(s, "isActive", "boolean", () =>
    tablesDB.createBooleanColumn({
      databaseId, tableId: s, key: "isActive", required: true,
    })
  );

  await ensureColumn(
    appointmentsTableId,
    "serviceId",
    "varchar",
    () => tablesDB.createVarcharColumn({
      databaseId,
      tableId: appointmentsTableId,
      key: "serviceId",
      size: 36,
      required: false,
    })
  );
}

async function main() {
  console.log("CarePulse clinical workflow schema migration");
  console.log("Existing database:", databaseId);
  console.log("The script adds tables/columns/indexes only; it does not modify patient rows.");
  console.log("No doctor, patient, appointment, consultation, or prescription rows are created.");

  const doctors = await tablesDB.getTable({
    databaseId,
    tableId: doctorsTableId,
  });

  if (doctors.rowSecurity !== true) {
    throw new Error("The doctor registry must have row security enabled.");
  }

  await getColumn(doctorsTableId, "userId");
  await getColumn(doctorsTableId, "isActive");
  await getColumn(appointmentsTableId, "doctorId");

  const bucket = await storage.getBucket({ bucketId });
  if (bucket.fileSecurity !== true) {
    throw new Error("The patient document bucket must have file security enabled.");
  }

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

  await ensureIndex(doctorsTableId, "isActive_idx", "key", ["isActive"]);

  await ensureProtectedTable(tableIds.consultations, "Consultations");
  await ensureProtectedTable(tableIds.prescriptions, "Prescriptions");
  await ensureProtectedTable(tableIds.medicalRecords, "Medical Records");
  await ensureProtectedTable(tableIds.vitals, "Patient Vital Signs");
  await ensureProtectedTable(tableIds.labOrders, "Laboratory Orders");
  await ensureProtectedTable(tableIds.notifications, "Notifications");
  await ensureProtectedTable(tableIds.auditLogs, "Audit Logs");
  await ensureProtectedTable(tableIds.availability, "Doctor Availability");
  await ensureProtectedTable(tableIds.departments, "Departments");
  await ensureProtectedTable(tableIds.services, "Services");

  await ensureClinicalColumns();
  await ensureVitalSignsColumns();
  await ensureLabOrderColumns();
  await ensureOperationsColumns();
  await ensureEnumElements(tableIds.notifications, "type", [
    "appointment_reminder",
    "lab_order_created",
    "lab_result_ready",
    "lab_order_cancelled",
    "lab_result_available",
  ]);
  await ensureEnumElements(tableIds.notifications, "resourceType", ["lab_order", "appointment_change_request"]);
  await ensureAppointmentDuration();

  await ensureIndex(tableIds.consultations, "doctorId_patientId_idx", "key", [
    "doctorId", "patientId",
  ]);
  await ensureIndex(tableIds.consultations, "patientId_idx", "key", [
    "patientId",
  ]);
  await ensureIndex(tableIds.consultations, "patientId_status_idx", "key", [
    "patientId", "status",
  ]);
  await ensureIndex(tableIds.consultations, "appointmentId_idx", "key", [
    "appointmentId",
  ]);
  await ensureIndex(tableIds.prescriptions, "doctorId_patientId_idx", "key", [
    "doctorId", "patientId",
  ]);
  await ensureIndex(tableIds.prescriptions, "patientId_idx", "key", [
    "patientId",
  ]);
  await ensureIndex(tableIds.prescriptions, "appointmentId_idx", "key", [
    "appointmentId",
  ]);
  await ensureIndex(tableIds.medicalRecords, "patientId_idx", "key", [
    "patientId",
  ]);
  await ensureIndex(tableIds.medicalRecords, "sharedWithDoctorId_status_idx", "key", [
    "sharedWithDoctorId",
    "sharingStatus",
  ]);
  await ensureIndex(tableIds.medicalRecords, "fileId_unique", "unique", [
    "fileId",
  ]);
  await ensureIndex(tableIds.vitals, "patientId_recordedAt_idx", "key", [
    "patientId", "recordedAt",
  ]);
  await ensureIndex(tableIds.vitals, "patient_appt_recorded_idx", "key", [
    "patientId", "appointmentId", "recordedAt",
  ]);
  await ensureIndex(tableIds.vitals, "appointmentId_idx", "key", [
    "appointmentId",
  ]);
  await ensureIndex(tableIds.vitals, "doctorId_recordedAt_idx", "key", [
    "doctorId", "recordedAt",
  ]);
  await ensureIndex(tableIds.labOrders, "patientId_orderedAt_idx", "key", [
    "patientId", "orderedAt",
  ]);
  await ensureIndex(tableIds.labOrders, "doctorId_appointmentId_idx", "key", [
    "doctorId", "appointmentId",
  ]);
  await ensureIndex(tableIds.labOrders, "status_orderedAt_idx", "key", [
    "status", "orderedAt",
  ]);
  await ensureIndex(tableIds.labOrders, "appointmentId_idx", "key", [
    "appointmentId",
  ]);
  await ensureIndex(appointmentsTableId, "doctorId_userId_idx", "key", [
    "doctorId", "userId",
  ]);
  await ensureIndex(appointmentsTableId, "doctorId_schedule_idx", "key", [
    "doctorId", "schedule",
  ]);
  await ensureIndex(appointmentsTableId, "doctorId_status_idx", "key", [
    "doctorId", "status",
  ]);
  await ensureIndex(tableIds.notifications, "recipientUserId_idx", "key", [
    "recipientUserId",
  ]);
  await ensureIndex(tableIds.notifications, "recipientUserId_isRead_idx", "key", [
    "recipientUserId", "isRead",
  ]);
  await ensureIndex(tableIds.auditLogs, "actorUserId_idx", "key", [
    "actorUserId",
  ]);
  await ensureIndex(tableIds.auditLogs, "patientId_idx", "key", [
    "patientId",
  ]);
  await ensureIndex(tableIds.availability, "doctorId_startAt_idx", "key", [
    "doctorId", "startAt",
  ]);
  await ensureIndex(tableIds.availability, "startAt_idx", "key", [
    "startAt",
  ]);
  await ensureIndex(tableIds.availability, "doctorId_status_startAt_idx", "key", [
    "doctorId", "status", "startAt",
  ]);
  await ensureIndex(tableIds.departments, "slug_unique", "unique", ["slug"]);
  await ensureIndex(tableIds.departments, "isActive_idx", "key", [
    "isActive",
  ]);
  await ensureIndex(tableIds.services, "departmentId_isActive_idx", "key", [
    "departmentId", "isActive",
  ]);
  await ensureIndex(tableIds.services, "isActive_idx", "key", [
    "isActive",
  ]);
  await ensureIndex(appointmentsTableId, "serviceId_idx", "key", [
    "serviceId",
  ]);

  await ensureAppointmentOutcomes();

  console.log("");
  console.log("Clinical workflow schema is ready.");
  console.log("Tables are protected by row security and have no client table-level permissions.");
  console.log("Documents remain in the existing encrypted, antivirus-enabled bucket.");
  console.log("Before enabling production clinical workflows, review access paths and test with dedicated synthetic accounts.");
}

main().catch((error) => {
  console.error("CarePulse clinical migration stopped:", {
    code: error && typeof error === "object" ? error.code : undefined,
    type: error && typeof error === "object" ? error.type : undefined,
    message: error instanceof Error ? error.message : "Unknown migration error",
  });
  process.exitCode = 1;
});
