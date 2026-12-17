"use server";

import { Query } from "node-appwrite";

import {
  AUDIT_LOG_COLLECTION_ID,
  DATABASE_ID,
  tablesDB,
} from "@/lib/appwrite.config";
import { requireAdminPermission } from "@/lib/auth";
import { parseStringify } from "@/lib/utils";

export async function getAdminAuditTrail() {
  await requireAdminPermission("audit:read");

  if (!DATABASE_ID || !AUDIT_LOG_COLLECTION_ID) {
    return {
      ready: false as const,
      events: [],
      reason: "The audit trail is not configured.",
    };
  }

  try {
    const result = await tablesDB.listRows({
      databaseId: DATABASE_ID,
      tableId: AUDIT_LOG_COLLECTION_ID,
      queries: [
        Query.orderDesc("$createdAt"),
        Query.limit(50),
      ],
    });

    return {
      ready: true as const,
      events: parseStringify(result.rows),
      total: result.total,
    };
  } catch (error: unknown) {
    const appwriteError = error as { code?: number; type?: string };

    if (appwriteError?.code === 400 || appwriteError?.code === 404) {
      return {
        ready: false as const,
        events: [],
        reason: "The audit trail is waiting for the Appwrite operations migration.",
      };
    }

    console.error("Admin audit trail lookup failed:", {
      code: appwriteError?.code,
      type: appwriteError?.type,
    });

    return {
      ready: false as const,
      events: [],
      reason: "Audit events could not be retrieved right now.",
    };
  }
}
