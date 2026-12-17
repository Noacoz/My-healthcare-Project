import { Client, TablesDB } from "node-appwrite";

const required = [
  "NEXT_PUBLIC_ENDPOINT",
  "PROJECT_ID",
  "API_KEY",
  "DATABASE_ID",
  "DOCTOR_COLLECTION_ID",
];

for (const key of required) {
  if (!process.env[key]) {
    throw new Error("Missing required environment variable: " + key);
  }
}

const databaseId = process.env.DATABASE_ID;
const doctorsTableId = process.env.DOCTOR_COLLECTION_ID;

const client = new Client()
  .setEndpoint(process.env.NEXT_PUBLIC_ENDPOINT)
  .setProject(process.env.PROJECT_ID)
  .setKey(process.env.API_KEY);

const tablesDB = new TablesDB(client);

const isNotFound = (error) =>
  Boolean(error && typeof error === "object" && error.code === 404);

const delay = (milliseconds) =>
  new Promise((resolve) => setTimeout(resolve, milliseconds));

async function ensureTable() {
  try {
    const table = await tablesDB.getTable({
      databaseId,
      tableId: doctorsTableId,
    });

    if (table.rowSecurity !== true) {
      throw new Error(
        "Doctor registry exists without row security. Refusing to weaken or silently change its permissions."
      );
    }

    const permissions = table.$permissions || table.permissions || [];
    if (!Array.isArray(permissions) || permissions.length !== 0) {
      throw new Error(
        "Doctor registry has unexpected table permissions. Review them manually before continuing."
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
    description: "Verified doctor accounts and professional profile registry",
    enabled: true,
    rowSecurity: true,
    permissions: [],
    columns: [],
    indexes: [],
  });

  console.log("Created protected doctor registry:", doctorsTableId);
}

async function ensureColumn(key, type, create) {
  try {
    const existing = await tablesDB.getColumn({
      databaseId,
      tableId: doctorsTableId,
      key,
    });

    if (existing.type !== type) {
      throw new Error(
        "Schema mismatch at doctors." + key +
          ": expected " + type + ", found " + existing.type + "."
      );
    }
    if (existing.status !== "available") {
      throw new Error(
        "Doctor registry column is not available: " + key +
          " (" + existing.status + ")."
      );
    }
    return;
  } catch (error) {
    if (!isNotFound(error)) throw error;
  }

  await create();
  console.log("Requested doctor column creation:", key);

  for (let attempt = 0; attempt < 90; attempt += 1) {
    try {
      const created = await tablesDB.getColumn({
        databaseId,
        tableId: doctorsTableId,
        key,
      });

      if (created.type !== type) {
        throw new Error("Schema mismatch after creating doctors." + key + ".");
      }
      if (created.status === "available") return;
      if (created.status === "failed") {
        throw new Error(
          "Column creation failed for doctors." + key + ": " + created.error
        );
      }
    } catch (error) {
      if (!isNotFound(error)) throw error;
    }

    await delay(1000);
  }

  throw new Error("Timed out waiting for doctors." + key);
}

async function ensureIndex(key, type, columns) {
  try {
    const existing = await tablesDB.getIndex({
      databaseId,
      tableId: doctorsTableId,
      key,
    });

    if (
      existing.type !== type ||
      !Array.isArray(existing.columns) ||
      existing.columns.length !== columns.length ||
      !columns.every((column, index) => existing.columns[index] === column)
    ) {
      throw new Error("Index definition mismatch at doctors." + key + ".");
    }
  } catch (error) {
    if (!isNotFound(error)) throw error;

    await tablesDB.createIndex({
      databaseId,
      tableId: doctorsTableId,
      key,
      type,
      columns,
    });
    console.log("Requested doctor index creation:", key);
  }

  for (let attempt = 0; attempt < 180; attempt += 1) {
    try {
      const index = await tablesDB.getIndex({
        databaseId,
        tableId: doctorsTableId,
        key,
      });

      if (index.status === "available") {
        if (index.type !== type ||
            !Array.isArray(index.columns) ||
            index.columns.length !== columns.length ||
            !columns.every((column, position) => index.columns[position] === column)) {
          throw new Error("Index definition mismatch at doctors." + key + ".");
        }
        return;
      }

      if (index.status === "failed") {
        throw new Error(
          "Index creation failed at doctors." + key + ": " + index.error
        );
      }
    } catch (error) {
      if (!isNotFound(error)) throw error;
    }

    await delay(1000);
  }

  throw new Error("Timed out waiting for doctors." + key);
}

async function main() {
  console.log("CarePulse doctor registry migration");
  console.log("Database:", databaseId);
  console.log("Doctor table:", doctorsTableId);
  console.log("Scope: doctor registry only; no patient or appointment schema/data changes.");

  await ensureTable();

  await ensureColumn("userId", "varchar", () =>
    tablesDB.createVarcharColumn({
      databaseId, tableId: doctorsTableId, key: "userId",
      size: 36, required: true,
      description: "Appwrite Auth user ID; uniquely links one doctor profile to one account.",
    })
  );
  await ensureColumn("name", "varchar", () =>
    tablesDB.createVarcharColumn({
      databaseId, tableId: doctorsTableId, key: "name",
      size: 100, required: true,
      description: "Doctor's professional display name.",
    })
  );
  await ensureColumn("email", "varchar", () =>
    tablesDB.createVarcharColumn({
      databaseId, tableId: doctorsTableId, key: "email",
      size: 255, required: true,
      description: "Email address copied from the verified Appwrite account.",
    })
  );
  await ensureColumn("phone", "varchar", () =>
    tablesDB.createVarcharColumn({
      databaseId, tableId: doctorsTableId, key: "phone",
      size: 20, required: false,
      description: "Professional contact phone number.",
    })
  );
  await ensureColumn("specialty", "varchar", () =>
    tablesDB.createVarcharColumn({
      databaseId, tableId: doctorsTableId, key: "specialty",
      size: 100, required: true,
      description: "Doctor's clinical specialty.",
    })
  );
  await ensureColumn("department", "varchar", () =>
    tablesDB.createVarcharColumn({
      databaseId, tableId: doctorsTableId, key: "department",
      size: 100, required: false,
      description: "Clinic department.",
    })
  );
  await ensureColumn("licenseNumber", "varchar", () =>
    tablesDB.createVarcharColumn({
      databaseId, tableId: doctorsTableId, key: "licenseNumber",
      size: 100, required: false,
      description: "Professional licence identifier; must be verified by an administrator.",
    })
  );
  await ensureColumn("isActive", "boolean", () =>
    tablesDB.createBooleanColumn({
      databaseId, tableId: doctorsTableId, key: "isActive",
      required: false, xdefault: false,
      description: "Administrator-controlled activation state; new profiles default to inactive.",
    })
  );

  await ensureIndex("userId_unique", "unique", ["userId"]);
  await ensureIndex("name_isActive_idx", "key", ["name", "isActive"]);
  await ensureIndex("isActive_idx", "key", ["isActive"]);

  console.log("Doctor registry schema and indexes are available.");
  console.log("New doctor profiles remain inactive until administrator approval.");
}

main().catch((error) => {
  console.error("CarePulse doctor migration stopped:", {
    code: error && typeof error === "object" ? error.code : undefined,
    type: error && typeof error === "object" ? error.type : undefined,
    message: error instanceof Error ? error.message : "Unknown migration error",
  });
  process.exitCode = 1;
});
