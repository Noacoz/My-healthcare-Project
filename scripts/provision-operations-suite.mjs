import { Client, ID, Query, TablesDB } from "node-appwrite";

const fullSuiteArgs = new Set(process.argv.slice(2));
if (
  !fullSuiteArgs.has("--full-operations-suite") ||
  !fullSuiteArgs.has("--apply") ||
  !fullSuiteArgs.has("--backup-confirmed")
) {
  throw new Error(
    "The full operations-suite provisioner is disabled by default. Use npm run appwrite:provision-operations for the schedule-lock-only dry run. The full suite requires separate owner authorization, a confirmed backup, and explicit --full-operations-suite --apply --backup-confirmed flags.",
  );
}


const required = ["NEXT_PUBLIC_ENDPOINT", "PROJECT_ID", "APPWRITE_MIGRATION_API_KEY", "DATABASE_ID", "APPOINTMENT_COLLECTION_ID", "DOCTOR_COLLECTION_ID", "DEPARTMENT_COLLECTION_ID"];
for (const key of required) if (!process.env[key]) throw new Error("Missing required environment variable: " + key);

const databaseId = process.env.DATABASE_ID;
const appointmentsTable = process.env.APPOINTMENT_COLLECTION_ID;
const client = new Client().setEndpoint(process.env.NEXT_PUBLIC_ENDPOINT).setProject(process.env.PROJECT_ID).setKey(process.env.APPWRITE_MIGRATION_API_KEY);
const tablesDB = new TablesDB(client);
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const notFound = error => error && typeof error === "object" && error.code === 404;

async function ensureTable(tableId, name) {
  try {
    const table = await tablesDB.getTable({ databaseId, tableId });
    if (table.rowSecurity !== true) throw new Error("Refusing to use " + tableId + ": rowSecurity must be enabled.");
    const permissions = table.$permissions || table.permissions || [];
    if (Array.isArray(permissions) && permissions.length) throw new Error("Refusing to use " + tableId + ": unexpected table-level permissions.");
    console.log("Verified protected table:", tableId);
    return;
  } catch (error) {
    if (!notFound(error)) throw error;
  }
  await tablesDB.createTable({ databaseId, tableId, name, enabled: true, rowSecurity: true, permissions: [], columns: [], indexes: [] });
  console.log("Created protected table:", tableId);
}

function matchesType(column, expected) {
  if (expected === "enum") return column.type === "enum" || column.format === "enum";
  return column.type === expected;
}

async function ensureColumn(tableId, key, expectedType, create) {
  try {
    const column = await tablesDB.getColumn({ databaseId, tableId, key });
    if (!matchesType(column, expectedType)) throw new Error("Schema mismatch at " + tableId + "." + key + ": expected " + expectedType + ", found " + column.type + "/" + (column.format || "") + ".");
    if (column.status !== "available") throw new Error("Column is not available: " + tableId + "." + key + " (" + column.status + ").");
    return column;
  } catch (error) {
    if (!notFound(error)) throw error;
  }
  await create();
  for (let attempt = 0; attempt < 120; attempt += 1) {
    try {
      const column = await tablesDB.getColumn({ databaseId, tableId, key });
      if (!matchesType(column, expectedType)) throw new Error("Unexpected column type at " + tableId + "." + key + ".");
      if (column.status === "available") return column;
      if (column.status === "failed") throw new Error("Column creation failed: " + tableId + "." + key);
    } catch (error) {
      if (!notFound(error)) throw error;
    }
    await wait(1000);
  }
  throw new Error("Timed out waiting for " + tableId + "." + key);
}

async function ensureEnumElements(tableId, key, additions, options = {}) {
  const column = await tablesDB.getColumn({ databaseId, tableId, key });
  if (!matchesType(column, "enum") || column.status !== "available") throw new Error("Expected an available enum at " + tableId + "." + key);
  const existing = Array.isArray(column.elements) ? column.elements : [];
  const elements = [...new Set([...existing, ...additions])];
  const required = options.required ?? column.required;
  const defaultValue = options.default ?? column.default ?? null;
  const schemaChanged = elements.length !== existing.length || required !== column.required || (!required && defaultValue !== column.default);
  if (!schemaChanged) return;
  await tablesDB.updateEnumColumn({
    databaseId, tableId, key, elements, required,
    xdefault: required ? null : defaultValue,
  });
  for (let attempt = 0; attempt < 90; attempt += 1) {
    const updated = await tablesDB.getColumn({ databaseId, tableId, key });
    if (updated.status === "available" && additions.every(value => updated.elements?.includes(value)) && updated.required === required && (required || updated.default === defaultValue)) return;
    if (updated.status === "failed") throw new Error("Enum update failed at " + tableId + "." + key);
    await wait(1000);
  }
  throw new Error("Timed out waiting for enum update at " + tableId + "." + key);
}

async function ensureIndex(tableId, key, type, columns) {
  let create = false;
  try {
    const existing = await tablesDB.getIndex({ databaseId, tableId, key });
    if (existing.status === "available") {
      const matches = existing.type === type && existing.columns?.join("|") === columns.join("|");
      if (matches) return;
      const legacyReminderIndex = tableId === "appointment_reminders" &&
        key === "appointment_recipient_offset_unique" &&
        existing.type === "unique" &&
        existing.columns?.join("|") === ["appointmentId", "recipientUserId", "reminderOffsetMinutes"].join("|");
      if (!legacyReminderIndex) throw new Error("Index definition mismatch at " + tableId + "." + key);
      await tablesDB.deleteIndex({ databaseId, tableId, key });
      create = true;
    }
  } catch (error) {
    if (!notFound(error)) throw error;
    create = true;
  }
  if (create) {
    await tablesDB.createIndex({ databaseId, tableId, key, type, columns });
  }
  for (let attempt = 0; attempt < 180; attempt += 1) {
    try {
      const index = await tablesDB.getIndex({ databaseId, tableId, key });
      if (index.status === "available") {
        if (index.type !== type || index.columns?.join("|") !== columns.join("|")) throw new Error("Index definition mismatch at " + tableId + "." + key);
        return;
      }
      if (index.status === "failed") throw new Error("Index creation failed at " + tableId + "." + key);
    } catch (error) {
      if (!notFound(error)) throw error;
    }
    await wait(1000);
  }
  throw new Error("Timed out waiting for index " + tableId + "." + key);
}

const columnCreators = {
  varchar: (tableId, key, size, required = false, description) => () => tablesDB.createVarcharColumn({ databaseId, tableId, key, size, required, ...(description ? { description } : {}) }),
  text: (tableId, key, required = false) => () => tablesDB.createTextColumn({ databaseId, tableId, key, required }),
  datetime: (tableId, key, required = false) => () => tablesDB.createDatetimeColumn({ databaseId, tableId, key, required }),
  integer: (tableId, key, required = false, min, max, defaultValue) => () => tablesDB.createIntegerColumn({ databaseId, tableId, key, required, ...(min !== undefined ? { min } : {}), ...(max !== undefined ? { max } : {}), ...(!required && defaultValue !== undefined ? { xdefault: defaultValue } : {}) }),
  boolean: (tableId, key, required = false, defaultValue) => () => tablesDB.createBooleanColumn({ databaseId, tableId, key, required, ...(!required && defaultValue !== undefined ? { xdefault: defaultValue } : {}) }),
  enum: (tableId, key, elements, required = false) => () => tablesDB.createEnumColumn({ databaseId, tableId, key, elements, required }),
};

async function provisionTable(tableId, name, columns, indexes = []) {
  await ensureTable(tableId, name);
  for (const column of columns) await ensureColumn(tableId, column.key, column.type, column.create);
  for (const index of indexes) await ensureIndex(tableId, index.key, index.type || "key", index.columns);
}

const departmentNames = [
  "Allied Health Services",
  "Anaesthesiology",
  "Audiology",
  "Burns and Wound Care",
  "Cardiology",
  "Cardiothoracic Surgery",
  "Clinical Chemistry",
  "Critical Care and Intensive Care",
  "Dental and Oral Health",
  "Dermatology",
  "Diabetes and Endocrinology",
  "Emergency Medicine",
  "Family Planning and Reproductive Health",
  "Gastroenterology",
  "General Practice and Family Medicine",
  "General Surgery",
  "Genetics and Genomic Medicine",
  "Geriatrics",
  "Haematology",
  "Hepatology",
  "HIV and STI Services",
  "Infectious Diseases",
  "Interventional Radiology",
  "Maternal and Child Health",
  "Medical Microbiology",
  "Medical Records and Health Information",
  "Mental Health Services",
  "Midwifery",
  "Neonatology",
  "Nephrology",
  "Neurology",
  "Neurosurgery",
  "Nuclear Medicine",
  "Nutrition and Dietetics",
  "Obstetrics and Gynaecology",
  "Occupational Health",
  "Occupational Therapy",
  "Oncology",
  "Ophthalmology",
  "Optometry",
  "Oral and Maxillofacial Surgery",
  "Orthopaedics",
  "Paediatric Surgery",
  "Paediatrics",
  "Palliative and Hospice Care",
  "Pathology",
  "Pharmacy",
  "Physiotherapy",
  "Plastic and Reconstructive Surgery",
  "Psychiatry",
  "Psychology and Counselling",
  "Public Health and Preventive Medicine",
  "Pulmonology and Respiratory Medicine",
  "Radiation Oncology",
  "Radiology and Medical Imaging",
  "Rehabilitation Medicine",
  "Reproductive Medicine and Fertility",
  "Rheumatology",
  "Sleep Medicine",
  "Social Work and Patient Support",
  "Speech and Language Therapy",
  "Sports and Exercise Medicine",
  "Transfusion Medicine",
  "Trauma and Acute Care Surgery",
  "Travel Medicine",
  "Urology",
  "Vascular Surgery",
  "Vaccination and Immunisation",
  "Acute Medicine",
  "Adolescent Medicine",
  "Bariatric Surgery",
  "Breast Surgery",
  "Cardiac Electrophysiology",
  "Child and Adolescent Psychiatry",
  "Clinical Genetics",
  "Colorectal Surgery",
  "Community Health",
  "Day Surgery",
  "Dental Public Health",
  "Endodontics",
  "Endoscopy",
  "Endocrine Surgery",
  "Family Medicine",
  "Forensic Medicine",
  "Gynaecologic Oncology",
  "Hand Surgery",
  "Headache Medicine",
  "Home Healthcare",
  "Hospice Medicine",
  "Hospital Medicine",
  "Hepatobiliary and Pancreatic Surgery",
  "Inpatient Medicine",
  "Interventional Cardiology",
  "Maternal Fetal Medicine",
  "Neurodevelopmental Medicine",
  "Neurophysiology",
  "Neuropsychology",
  "Paediatric Cardiology",
  "Paediatric Dentistry",
  "Paediatric Neurology",
  "Paediatric Respiratory Medicine",
  "Periodontology",
  "Perinatal Medicine",
  "Prosthodontics",
  "Psychosexual Medicine",
  "School Health",
  "Spinal Surgery",
  "Transplant Surgery",
  "Upper Gastrointestinal Surgery",
  "Urgent Care",
  "Wound and Ostomy Care",
  "Women's Health",
  "Community Nursing",
  "Pain Medicine"
];

function departmentSlug(name) {
  return name.toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

async function seedHealthDepartments() {
  const tableId = process.env.DEPARTMENT_COLLECTION_ID;
  const table = await tablesDB.getTable({ databaseId, tableId });
  if (table.rowSecurity !== true) {
    throw new Error("Refusing to seed departments: row-level security must be enabled.");
  }
  const permissions = table.$permissions || [];
  if (Array.isArray(permissions) && permissions.length > 0) {
    throw new Error("Refusing to seed departments: unexpected table-level permissions.");
  }

  const [nameColumn, slugColumn, descriptionColumn, activeColumn] = await Promise.all([
    tablesDB.getColumn({ databaseId, tableId, key: "name" }),
    tablesDB.getColumn({ databaseId, tableId, key: "slug" }),
    tablesDB.getColumn({ databaseId, tableId, key: "description" }),
    tablesDB.getColumn({ databaseId, tableId, key: "isActive" }),
  ]);
  if (nameColumn.type !== "varchar" || slugColumn.type !== "varchar" ||
      descriptionColumn.type !== "varchar" && descriptionColumn.type !== "text" ||
      activeColumn.type !== "boolean") {
    throw new Error("Department table schema does not match the expected name/slug/description/isActive contract.");
  }
  for (const column of [nameColumn, slugColumn, descriptionColumn, activeColumn]) {
    if (column.status !== "available") {
      throw new Error("Department column is not available: " + column.key);
    }
  }

  await ensureIndex(tableId, "slug_unique", "unique", ["slug"]);
  const existing = await tablesDB.listRows({
    databaseId,
    tableId,
    queries: [Query.limit(1000), Query.select(["$id", "slug", "name", "isActive"])],
  });
  const existingSlugs = new Set(existing.rows.map((row) => String(row.slug)));
  let created = 0;
  let skipped = 0;

  for (const name of departmentNames) {
    const slug = departmentSlug(name);
    if (existingSlugs.has(slug)) {
      skipped += 1;
      continue;
    }
    await tablesDB.createRow({
      databaseId,
      tableId,
      rowId: ID.unique(),
      data: {
        name,
        slug,
        description: name + " services and specialist consultations.",
        isActive: true,
      },
    });
    existingSlugs.add(slug);
    created += 1;
  }

  console.log("Health department catalogue verified:", {
    defined: departmentNames.length,
    created,
    alreadyPresent: skipped,
    totalAfterSeed: existingSlugs.size,
  });
}

async function main() {
  console.log("CarePulse operations suite migration: schema-only changes; no existing patient or appointment rows are modified.");

  const notifications = "notifications";
  await provisionTable(notifications, "Notifications", [
    { key: "recipientUserId", type: "varchar", create: columnCreators.varchar(notifications, "recipientUserId", 36, true) },
    { key: "recipientRole", type: "enum", create: columnCreators.enum(notifications, "recipientRole", ["patient", "doctor", "admin"], true) },
    { key: "type", type: "enum", create: columnCreators.enum(notifications, "type", ["appointment_created", "appointment_scheduled", "appointment_cancelled", "appointment_completed", "appointment_no_show", "appointment_reminder", "consultation_signed", "prescription_issued", "medical_record_uploaded", "lab_order_created", "lab_result_ready", "lab_order_cancelled", "lab_result_available"], true) },
    { key: "title", type: "varchar", create: columnCreators.varchar(notifications, "title", 150, true) },
    { key: "message", type: "text", create: columnCreators.text(notifications, "message", true) },
    { key: "resourceType", type: "enum", create: columnCreators.enum(notifications, "resourceType", ["appointment", "consultation", "prescription", "medical_record", "lab_order"], true) },
    { key: "resourceId", type: "varchar", create: columnCreators.varchar(notifications, "resourceId", 36, true) },
    { key: "isRead", type: "boolean", create: columnCreators.boolean(notifications, "isRead", true) },
  ], [
    { key: "recipientUserId_idx", columns: ["recipientUserId"] },
    { key: "recipientUserId_isRead_idx", columns: ["recipientUserId", "isRead"] },
  ]);
  await ensureEnumElements(notifications, "type", ["appointment_reminder", "lab_order_created", "lab_result_ready", "lab_order_cancelled", "lab_result_available"]);
  await ensureEnumElements(notifications, "resourceType", ["lab_order"]);

  const availability = "doctor_availability";
  await provisionTable(availability, "Doctor Availability", [
    { key: "doctorId", type: "varchar", create: columnCreators.varchar(availability, "doctorId", 36, true) },
    { key: "createdByUserId", type: "varchar", create: columnCreators.varchar(availability, "createdByUserId", 36, true) },
    { key: "startAt", type: "datetime", create: columnCreators.datetime(availability, "startAt", true) },
    { key: "endAt", type: "datetime", create: columnCreators.datetime(availability, "endAt", true) },
    { key: "status", type: "enum", create: columnCreators.enum(availability, "status", ["available", "unavailable", "cancelled"], true) },
    { key: "note", type: "varchar", create: columnCreators.varchar(availability, "note", 250, false) },
  ], [
    { key: "doctorId_status_idx", columns: ["doctorId", "status"] },
    { key: "doctorId_startAt_idx", columns: ["doctorId", "startAt"] },
  ]);

  const waitlist = "appointment_waitlist";
  await provisionTable(waitlist, "Appointment Waitlist", [
    { key: "userId", type: "varchar", create: columnCreators.varchar(waitlist, "userId", 36, true) },
    { key: "patientId", type: "varchar", create: columnCreators.varchar(waitlist, "patientId", 36, true) },
    { key: "doctorId", type: "varchar", create: columnCreators.varchar(waitlist, "doctorId", 36, true) },
    { key: "primaryPhysician", type: "varchar", create: columnCreators.varchar(waitlist, "primaryPhysician", 255, true) },
    { key: "serviceId", type: "varchar", create: columnCreators.varchar(waitlist, "serviceId", 36, false) },
    { key: "durationMinutes", type: "integer", create: columnCreators.integer(waitlist, "durationMinutes", true, 5, 480) },
    { key: "preferredStartAt", type: "datetime", create: columnCreators.datetime(waitlist, "preferredStartAt", true) },
    { key: "preferredEndAt", type: "datetime", create: columnCreators.datetime(waitlist, "preferredEndAt", true) },
    { key: "reason", type: "text", create: columnCreators.text(waitlist, "reason", false) },
    { key: "status", type: "enum", create: columnCreators.enum(waitlist, "status", ["waiting", "offered", "accepted", "declined", "expired", "cancelled"], true) },
    { key: "offeredAppointmentId", type: "varchar", create: columnCreators.varchar(waitlist, "offeredAppointmentId", 36, false) },
    { key: "offeredSchedule", type: "datetime", create: columnCreators.datetime(waitlist, "offeredSchedule", false) },
    { key: "offerExpiresAt", type: "datetime", create: columnCreators.datetime(waitlist, "offerExpiresAt", false) },
    { key: "acceptedAppointmentId", type: "varchar", create: columnCreators.varchar(waitlist, "acceptedAppointmentId", 36, false) },
  ], [
    { key: "doctorId_status_idx", columns: ["doctorId", "status"] },
    { key: "userId_status_idx", columns: ["userId", "status"] },
    { key: "userId_doctorId_status_idx", columns: ["userId", "doctorId", "status"] },
    { key: "status_offerExpiresAt_idx", columns: ["status", "offerExpiresAt"] },
    { key: "offeredAppointmentId_idx", columns: ["offeredAppointmentId"] },
    { key: "offeredAppointmentId_status_idx", columns: ["offeredAppointmentId", "status"] },
  ]);

  const scheduleLocks = "appointment_schedule_locks";
  await provisionTable(scheduleLocks, "Appointment Schedule Locks", [
    { key: "resourceType", type: "enum", create: columnCreators.enum(scheduleLocks, "resourceType", ["doctor", "patient", "waitlist"], true) },
    { key: "resourceId", type: "varchar", create: columnCreators.varchar(scheduleLocks, "resourceId", 36, true) },
    { key: "clinicDate", type: "varchar", create: columnCreators.varchar(scheduleLocks, "clinicDate", 10, true) },
    { key: "revision", type: "integer", create: columnCreators.integer(scheduleLocks, "revision", true, 1, 2147483647) },
  ]);
  await ensureEnumElements(scheduleLocks, "resourceType", ["waitlist"]);


  const reminders = "appointment_reminders";
  await provisionTable(reminders, "Appointment Reminders", [
    { key: "appointmentId", type: "varchar", create: columnCreators.varchar(reminders, "appointmentId", 36, true) },
    { key: "appointmentSchedule", type: "datetime", create: columnCreators.datetime(reminders, "appointmentSchedule", true) },
    { key: "recipientUserId", type: "varchar", create: columnCreators.varchar(reminders, "recipientUserId", 36, true) },
    { key: "recipientRole", type: "enum", create: columnCreators.enum(reminders, "recipientRole", ["patient", "doctor"], true) },
    { key: "reminderOffsetMinutes", type: "integer", create: columnCreators.integer(reminders, "reminderOffsetMinutes", true, 5, 10080) },
    { key: "scheduledFor", type: "datetime", create: columnCreators.datetime(reminders, "scheduledFor", true) },
    { key: "status", type: "enum", create: columnCreators.enum(reminders, "status", ["pending", "processing", "sent", "failed", "skipped"], true) },
    { key: "attempts", type: "integer", create: columnCreators.integer(reminders, "attempts", false, 0, 20, 0) },
    { key: "lockedUntil", type: "datetime", create: columnCreators.datetime(reminders, "lockedUntil", false) },
    { key: "sentAt", type: "datetime", create: columnCreators.datetime(reminders, "sentAt", false) },
    { key: "lastError", type: "text", create: columnCreators.text(reminders, "lastError", false) },
    { key: "smsStatus", type: "enum", create: columnCreators.enum(reminders, "smsStatus", ["not_requested", "sent", "failed"], false) },
  ], [
    { key: "appointment_recipient_offset_unique", type: "unique", columns: ["appointmentId", "recipientUserId", "reminderOffsetMinutes", "appointmentSchedule"] },
    { key: "status_scheduledFor_idx", columns: ["status", "scheduledFor"] },
  ]);

  const rules = "clinic_scheduling_rules";
  await provisionTable(rules, "Clinic Scheduling Rules", [
    { key: "timezone", type: "varchar", create: columnCreators.varchar(rules, "timezone", 80, true) },
    { key: "minNoticeMinutes", type: "integer", create: columnCreators.integer(rules, "minNoticeMinutes", true, 0, 10080) },
    { key: "maxAdvanceDays", type: "integer", create: columnCreators.integer(rules, "maxAdvanceDays", true, 1, 730) },
    { key: "slotIntervalMinutes", type: "integer", create: columnCreators.integer(rules, "slotIntervalMinutes", true, 5, 120) },
    { key: "bufferMinutes", type: "integer", create: columnCreators.integer(rules, "bufferMinutes", true, 0, 120) },
    { key: "maxDailyAppointments", type: "integer", create: columnCreators.integer(rules, "maxDailyAppointments", true, 0, 100) },
    { key: "cancellationNoticeHours", type: "integer", create: columnCreators.integer(rules, "cancellationNoticeHours", true, 0, 720) },
    { key: "remindersEnabled", type: "boolean", create: columnCreators.boolean(rules, "remindersEnabled", true) },
    { key: "reminder24hEnabled", type: "boolean", create: columnCreators.boolean(rules, "reminder24hEnabled", true) },
    { key: "reminder2hEnabled", type: "boolean", create: columnCreators.boolean(rules, "reminder2hEnabled", true) },
    { key: "waitlistEnabled", type: "boolean", create: columnCreators.boolean(rules, "waitlistEnabled", true) },
    { key: "waitlistOfferMinutes", type: "integer", create: columnCreators.integer(rules, "waitlistOfferMinutes", true, 15, 1440) },
  ]);

  await ensureIndex(appointmentsTable, "doctorId_schedule_idx", "key", ["doctorId", "schedule"]);
  await ensureIndex(appointmentsTable, "schedule_idx", "key", ["schedule"]);
  await ensureIndex(appointmentsTable, "status_schedule_idx", "key", ["status", "schedule"]);
  await ensureIndex(appointmentsTable, "userId_status_idx", "key", ["userId", "status"]);
  await ensureIndex(appointmentsTable, "userId_schedule_idx", "key", ["userId", "schedule"]);
  await ensureEnumElements(appointmentsTable, "status", ["completed", "no_show"], { required: false, default: "pending" });

  try {
    await tablesDB.getRow({ databaseId, tableId: rules, rowId: "default" });
  } catch (error) {
    if (!notFound(error)) throw error;
    await tablesDB.createRow({
      databaseId, tableId: rules, rowId: "default",
      data: {
        timezone: "Africa/Nairobi", minNoticeMinutes: 0, maxAdvanceDays: 365,
        slotIntervalMinutes: 5, bufferMinutes: 0, maxDailyAppointments: 0,
        cancellationNoticeHours: 0, remindersEnabled: true, reminder24hEnabled: true,
        reminder2hEnabled: true, waitlistEnabled: true, waitlistOfferMinutes: 120,
      },
    });
    console.log("Created default clinic scheduling rules. Existing appointments were not changed.");
  }

  await seedHealthDepartments();

  console.log("Operations suite schema verified. No existing patient or appointment rows were modified.");
}

main().catch(error => {
  console.error("Operations suite migration failed:", {
    code: error?.code, type: error?.type,
    message: error instanceof Error ? error.message : "Unknown error",
  });
  process.exitCode = 1;
});
