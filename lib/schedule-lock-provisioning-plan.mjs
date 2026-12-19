export const APPOINTMENT_SCHEDULE_LOCK_TABLE_ID = "appointment_schedule_locks";
export const APPOINTMENT_SCHEDULE_LOCK_TABLE_NAME = "Appointment Schedule Locks";

export const APPOINTMENT_SCHEDULE_LOCK_COLUMNS = [
  {
    key: "resourceType",
    type: "enum",
    required: true,
    elements: ["doctor", "patient", "waitlist"],
  },
  {
    key: "resourceId",
    type: "varchar",
    required: true,
    size: 36,
  },
  {
    key: "clinicDate",
    type: "varchar",
    required: true,
    size: 10,
  },
  {
    key: "revision",
    type: "integer",
    required: true,
    min: 1,
    max: 2147483647,
  },
];

function assertColumnMatches(column, spec) {
  if (column.status !== "available") {
    throw new Error("Refusing to use a non-available schedule lock column: " + spec.key);
  }
  if (column.required !== true) {
    throw new Error("Refusing to use a non-required schedule lock column: " + spec.key);
  }

  if (spec.type === "enum") {
    if (!(column.type === "enum" || column.format === "enum")) {
      throw new Error("Schedule lock column type mismatch: " + spec.key);
    }
    const elements = Array.isArray(column.elements) ? column.elements : [];
    if (!spec.elements.every((element) => elements.includes(element))) {
      throw new Error("Schedule lock enum is missing required elements.");
    }
    return;
  }

  if (column.type !== spec.type && column.format !== spec.type) {
    throw new Error("Schedule lock column type mismatch: " + spec.key);
  }
  if (spec.size !== undefined && column.size !== spec.size) {
    throw new Error("Schedule lock column size mismatch: " + spec.key);
  }
  if (spec.min !== undefined && column.min !== spec.min) {
    throw new Error("Schedule lock column minimum mismatch: " + spec.key);
  }
  if (spec.max !== undefined && column.max !== spec.max) {
    throw new Error("Schedule lock column maximum mismatch: " + spec.key);
  }
}

export function buildAppointmentScheduleLockProvisioningPlan(table, columns = []) {
  if (table === null || table === undefined) {
    if (columns.length > 0) {
      throw new Error("Cannot have schedule lock columns without the parent table.");
    }
  } else {
    if (table.enabled !== true) {
      throw new Error("Refusing schedule lock table: the table must be enabled.");
    }
    if (table.rowSecurity !== true) {
      throw new Error("Refusing schedule lock table: row security must be enabled.");
    }
    const permissions = Array.isArray(table.$permissions)
      ? table.$permissions
      : Array.isArray(table.permissions)
        ? table.permissions
        : null;
    if (permissions === null) {
      throw new Error("Unable to verify schedule lock table permissions; refusing to continue.");
    }
    if (permissions.length > 0) {
      throw new Error("Refusing schedule lock table: table-level permissions must be empty.");
    }
  }

  const plan = [];
  if (table === null || table === undefined) {
    plan.push({
      action: "create-table",
      tableId: APPOINTMENT_SCHEDULE_LOCK_TABLE_ID,
      name: APPOINTMENT_SCHEDULE_LOCK_TABLE_NAME,
      enabled: true,
      rowSecurity: true,
      permissions: [],
      columns: [],
      indexes: [],
    });
  }

  for (const spec of APPOINTMENT_SCHEDULE_LOCK_COLUMNS) {
    const existing = columns.find((column) => column.key === spec.key);
    if (!existing) {
      plan.push({
        action: "create-column",
        tableId: APPOINTMENT_SCHEDULE_LOCK_TABLE_ID,
        ...spec,
      });
      continue;
    }
    assertColumnMatches(existing, spec);
  }

  return plan;
}
