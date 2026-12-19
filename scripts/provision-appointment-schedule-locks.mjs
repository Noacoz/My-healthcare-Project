import { setTimeout as delay } from "node:timers/promises";

import { Client, TablesDB } from "node-appwrite";

import {
  APPOINTMENT_SCHEDULE_LOCK_COLUMNS,
  APPOINTMENT_SCHEDULE_LOCK_TABLE_ID,
  buildAppointmentScheduleLockProvisioningPlan,
} from "../lib/schedule-lock-provisioning-plan.mjs";

const args = new Set(process.argv.slice(2));
const knownArgs = new Set(["--dry-run", "--apply", "--backup-confirmed", "--help"]);
for (const arg of args) {
  if (!knownArgs.has(arg)) throw new Error("Unknown argument: " + arg);
}
if (args.has("--help")) {
  console.log("Usage: node scripts/provision-appointment-schedule-locks.mjs [--dry-run | --apply]");
  console.log("Default is --dry-run. --apply is required to create only appointment_schedule_locks.");
  process.exit(0);
}
if (args.has("--dry-run") && args.has("--apply")) {
  throw new Error("Choose either --dry-run or --apply, not both.");
}
if (args.has("--apply") && !args.has("--backup-confirmed")) {
  throw new Error("--apply requires --backup-confirmed after the owner has verified a production backup/export.");
}
if (args.has("--backup-confirmed") && !args.has("--apply")) {
  throw new Error("--backup-confirmed is only valid together with --apply.");
}

const apply = args.has("--apply");
const required = ["NEXT_PUBLIC_ENDPOINT", "PROJECT_ID", "APPWRITE_MIGRATION_API_KEY", "DATABASE_ID"];
for (const key of required) {
  if (!process.env[key]) throw new Error("Missing required environment variable: " + key);
}

const databaseId = process.env.DATABASE_ID;
const client = new Client()
  .setEndpoint(process.env.NEXT_PUBLIC_ENDPOINT)
  .setProject(process.env.PROJECT_ID)
  .setKey(process.env.APPWRITE_MIGRATION_API_KEY);
const tablesDB = new TablesDB(client);
const notFound = (error) => error && typeof error === "object" && error.code === 404;

async function readCurrentState() {
  let table = null;
  try {
    table = await tablesDB.getTable({ databaseId, tableId: APPOINTMENT_SCHEDULE_LOCK_TABLE_ID });
  } catch (error) {
    if (!notFound(error)) throw error;
  }

  const columns = [];
  if (table) {
    for (const spec of APPOINTMENT_SCHEDULE_LOCK_COLUMNS) {
      try {
        columns.push(await tablesDB.getColumn({
          databaseId,
          tableId: APPOINTMENT_SCHEDULE_LOCK_TABLE_ID,
          key: spec.key,
        }));
      } catch (error) {
        if (!notFound(error)) throw error;
      }
    }
  }
  return { table, columns };
}

async function waitForTable() {
  for (let attempt = 0; attempt < 90; attempt += 1) {
    try {
      const table = await tablesDB.getTable({ databaseId, tableId: APPOINTMENT_SCHEDULE_LOCK_TABLE_ID });
      if (!table.status || table.status === "available") return;
      if (table.status === "failed") throw new Error("Schedule lock table creation failed.");
    } catch (error) {
      if (!notFound(error)) throw error;
    }
    await delay(1000);
  }
  throw new Error("Timed out waiting for the schedule lock table.");
}

async function waitForColumn(key) {
  for (let attempt = 0; attempt < 120; attempt += 1) {
    try {
      const column = await tablesDB.getColumn({
        databaseId,
        tableId: APPOINTMENT_SCHEDULE_LOCK_TABLE_ID,
        key,
      });
      if (column.status === "available") return;
      if (column.status === "failed") throw new Error("Schedule lock column creation failed: " + key);
    } catch (error) {
      if (!notFound(error)) throw error;
    }
    await delay(1000);
  }
  throw new Error("Timed out waiting for schedule lock column: " + key);
}

async function createColumn(spec) {
  const common = {
    databaseId,
    tableId: APPOINTMENT_SCHEDULE_LOCK_TABLE_ID,
    key: spec.key,
    required: spec.required,
  };
  if (spec.type === "enum") {
    try {
      await tablesDB.createEnumColumn({ ...common, elements: spec.elements });
    } catch (error) {
      if (error?.code !== 409) throw error;
    }
  } else if (spec.type === "varchar") {
    try {
      await tablesDB.createVarcharColumn({ ...common, size: spec.size });
    } catch (error) {
      if (error?.code !== 409) throw error;
    }
  } else if (spec.type === "integer") {
    try {
      await tablesDB.createIntegerColumn({ ...common, min: spec.min, max: spec.max });
    } catch (error) {
      if (error?.code !== 409) throw error;
    }
  } else {
    throw new Error("Unsupported schedule lock column type: " + spec.type);
  }
  await waitForColumn(spec.key);
}

async function applyPlan(plan) {
  for (const operation of plan) {
    if (operation.action === "create-table") {
      try {
        await tablesDB.createTable({
          databaseId,
          tableId: operation.tableId,
          name: operation.name,
          enabled: operation.enabled,
          rowSecurity: operation.rowSecurity,
          permissions: operation.permissions,
          columns: operation.columns,
          indexes: operation.indexes,
        });
      } catch (error) {
        if (error?.code !== 409) throw error;
      }
      await waitForTable();
      const createdTableState = await readCurrentState();
      buildAppointmentScheduleLockProvisioningPlan(createdTableState.table, createdTableState.columns);
    } else if (operation.action === "create-column") {
      await createColumn(operation);
    } else {
      throw new Error("Unsupported schedule lock provisioning operation.");
    }
  }
}

async function main() {
  const { table, columns } = await readCurrentState();
  const plan = buildAppointmentScheduleLockProvisioningPlan(table, columns);
  console.log(JSON.stringify({
    mode: apply ? "APPLY" : "DRY_RUN",
    tableId: APPOINTMENT_SCHEDULE_LOCK_TABLE_ID,
    operations: plan,
  }, null, 2));

  if (!apply) {
    console.log("DRY RUN ONLY: no Appwrite resources were changed. Use --apply only after backup confirmation.");
    return;
  }

  if (plan.length > 0) await applyPlan(plan);

  const verified = await readCurrentState();
  const remaining = buildAppointmentScheduleLockProvisioningPlan(verified.table, verified.columns);
  if (remaining.length > 0) throw new Error("Schedule lock table verification incomplete after apply.");
  console.log("Verified appointment_schedule_locks: row security enabled, no table-level permissions, all required columns available.");
}

main().catch((error) => {
  const appwriteError = error && typeof error === "object" ? error : {};
  console.error("Schedule lock provisioning failed:", {
    code: appwriteError.code,
    type: appwriteError.type,
    message: "See the Appwrite migration console for the redacted error detail.",
  });
  process.exitCode = 1;
});
