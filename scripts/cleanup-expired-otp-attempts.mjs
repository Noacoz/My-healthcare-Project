import { Client, Query, TablesDB } from "node-appwrite";

const DATABASE_ID = process.env.DATABASE_ID || "";
const ENDPOINT = process.env.NEXT_PUBLIC_ENDPOINT || "";
const PROJECT_ID = process.env.PROJECT_ID || "";
const API_KEY = process.env.API_KEY || "";
const RETENTION_HOURS = 24;
const PAGE_SIZE = 100;
const MAX_ROWS_PER_RUN = 500;

function requireConfiguration() {
  if (!DATABASE_ID || !ENDPOINT || !PROJECT_ID || !API_KEY) {
    throw new Error("Appwrite cleanup configuration is incomplete.");
  }
}

async function main() {
  requireConfiguration();
  const apply = process.argv.includes("--apply");
  if (apply && process.env.CAREPULSE_ALLOW_OTP_ATTEMPT_CLEANUP !== "true") {
    throw new Error("Destructive cleanup requires CAREPULSE_ALLOW_OTP_ATTEMPT_CLEANUP=true.");
  }

  const client = new Client().setEndpoint(ENDPOINT).setProject(PROJECT_ID).setKey(API_KEY);
  const tablesDB = new TablesDB(client);
  const cutoff = new Date(Date.now() - RETENTION_HOURS * 60 * 60 * 1000).toISOString();

  if (!apply) {
    const result = await tablesDB.listRows({
      databaseId: DATABASE_ID,
      tableId: "otp_attempts",
      queries: [
        Query.lessThan("$updatedAt", cutoff),
        Query.limit(1),
      ],
    });
    console.log("DRY RUN: expired OTP-attempt rows eligible:", Number(result.total) || 0);
    console.log("No rows were deleted. Re-run with --apply and the explicit cleanup guard only after approval.");
    return;
  }

  let deleted = 0;
  while (deleted < MAX_ROWS_PER_RUN) {
    const result = await tablesDB.listRows({
      databaseId: DATABASE_ID,
      tableId: "otp_attempts",
      queries: [
        Query.lessThan("$updatedAt", cutoff),
        Query.orderAsc("$updatedAt"),
        Query.limit(Math.min(PAGE_SIZE, MAX_ROWS_PER_RUN - deleted)),
      ],
    });
    if (result.rows.length === 0) break;

    for (const row of result.rows) {
      await tablesDB.deleteRow({
        databaseId: DATABASE_ID,
        tableId: "otp_attempts",
        rowId: String(row.$id),
      });
      deleted += 1;
    }
  }

  console.log("Expired OTP-attempt rows deleted:", deleted);
}

main().catch((error) => {
  const appwriteError = error && typeof error === "object"
    ? error as { code?: number; type?: string }
    : {};
  console.error("OTP-attempt cleanup failed:", {
    code: appwriteError.code,
    type: appwriteError.type,
  });
  process.exitCode = 1;
});
