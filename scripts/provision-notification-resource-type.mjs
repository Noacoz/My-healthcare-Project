import { readFile } from "node:fs/promises";

import { Client, TablesDB } from "node-appwrite";

const REQUIRED_ENV = [
  "APPWRITE_TEST_ENDPOINT",
  "APPWRITE_TEST_PROJECT_ID",
  "APPWRITE_TEST_MIGRATION_API_KEY",
  "APPWRITE_TEST_DATABASE_ID",
];
for (const name of REQUIRED_ENV) {
  if (!process.env[name]?.trim()) {
    throw new Error("Missing required test-only environment variable: " + name);
  }
}

const endpoint = process.env.APPWRITE_TEST_ENDPOINT.trim();
const projectId = process.env.APPWRITE_TEST_PROJECT_ID.trim();
const databaseId = process.env.APPWRITE_TEST_DATABASE_ID.trim();
const tableId = "notifications";
const columnKey = "resourceType";
const newElement = "appointment_change_request";
const apply = process.argv.includes("--apply");
const productionProjectId = JSON.parse(
  await readFile(new URL("../appwrite.config.json", import.meta.url), "utf8"),
).projectId;

if (projectId === productionProjectId) {
  throw new Error("Refusing schema mutation: APPWRITE_TEST_PROJECT_ID points to the repository's production Appwrite project.");
}
if (new URL(endpoint).protocol !== "https:") {
  throw new Error("APPWRITE_TEST_ENDPOINT must use HTTPS.");
}

const client = new Client()
  .setEndpoint(endpoint)
  .setProject(projectId)
  .setKey(process.env.APPWRITE_TEST_MIGRATION_API_KEY);
const tablesDB = new TablesDB(client);
const wait = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

async function main() {
  const column = await tablesDB.getColumn({
    databaseId,
    tableId,
    key: columnKey,
  });

  if (
    !(column.type === "enum" || column.format === "enum") ||
    column.status !== "available" ||
    !Array.isArray(column.elements)
  ) {
    throw new Error("Refusing update: notifications.resourceType is not an available enum column.");
  }

  const existingElements = [...column.elements];
  const updatedElements = [...new Set([...existingElements, newElement])];

  if (updatedElements.length === existingElements.length) {
    console.log("PASS: notifications.resourceType already allows appointment_change_request; no schema change needed.");
    return;
  }

  console.log("Verified enum metadata. Planned change adds exactly one value; existing values and column attributes remain unchanged.");
  if (!apply) {
    console.log("DRY RUN: no Appwrite schema mutation performed. Re-run on a separate test project with --apply and the explicit guard.");
    return;
  }
  if (process.env.CAREPULSE_ALLOW_NOTIFICATION_RESOURCE_TYPE_SCHEMA_CHANGE !== "true") {
    throw new Error("Schema update blocked. Set CAREPULSE_ALLOW_NOTIFICATION_RESOURCE_TYPE_SCHEMA_CHANGE=true only for the approved test-project migration.");
  }

  await tablesDB.updateEnumColumn({
    databaseId,
    tableId,
    key: columnKey,
    elements: updatedElements,
    required: column.required === true,
    xdefault: column.required === true ? null : (column.default ?? null),
  });

  for (let attempt = 0; attempt < 90; attempt += 1) {
    await wait(1000);
    const updated = await tablesDB.getColumn({
      databaseId,
      tableId,
      key: columnKey,
    });
    if (
      updated.status === "available" &&
      (updated.type === "enum" || updated.format === "enum") &&
      updated.required === column.required &&
      updatedElements.every((element) => updated.elements?.includes(element))
    ) {
      console.log("PASS: one enum value added; all pre-existing values and required/default metadata were preserved.");
      return;
    }
    if (updated.status === "failed") {
      throw new Error("Appwrite reported a failed enum update.");
    }
  }

  throw new Error("Timed out waiting for notifications.resourceType enum update.");
}

main().catch((error) => {
  const appwriteError = error && typeof error === "object" ? error : {};
  console.error("Notification resource-type provisioning failed:", {
    code: appwriteError.code,
    type: appwriteError.type,
  });
  process.exitCode = 1;
});
