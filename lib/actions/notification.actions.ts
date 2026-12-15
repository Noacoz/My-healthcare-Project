"use server";

import { revalidatePath } from "next/cache";
import { Query } from "node-appwrite";

import {
  DATABASE_ID,
  NOTIFICATION_COLLECTION_ID,
  tablesDB,
} from "@/lib/appwrite.config";
import {
  requireAdmin,
  requireDoctor,
  requirePatient,
} from "@/lib/auth";
import { parseStringify } from "@/lib/utils";

type CurrentActor = {
  userId: string;
  role: "patient" | "doctor" | "admin";
};

async function getCurrentActor(): Promise<CurrentActor> {
  const guards = [
    {
      role: "admin" as const,
      check: requireAdmin,
    },
    {
      role: "patient" as const,
      check: requirePatient,
    },
    {
      role: "doctor" as const,
      check: requireDoctor,
    },
  ];

  for (const guard of guards) {
    try {
      const account = await guard.check();
      return {
        userId: account.$id,
        role: guard.role,
      };
    } catch (error: unknown) {
      if (
        error instanceof Error &&
        ["UNAUTHORIZED", "FORBIDDEN"].includes(error.message)
      ) {
        continue;
      }

      throw error;
    }
  }

  throw new Error("UNAUTHORIZED");
}

function requireNotificationConfig() {
  if (!DATABASE_ID || !NOTIFICATION_COLLECTION_ID) {
    throw new Error("NOTIFICATION_SCHEMA_NOT_READY");
  }
}

export async function getMyNotifications() {
  const actor = await getCurrentActor();

  try {
    requireNotificationConfig();

    const result = await tablesDB.listRows({
      databaseId: DATABASE_ID!,
      tableId: NOTIFICATION_COLLECTION_ID!,
      queries: [
        Query.equal("recipientUserId", [actor.userId]),
        Query.orderDesc("$createdAt"),
        Query.limit(30),
      ],
    });

    const items = [...result.rows].sort((left, right) => {
      return (
        new Date(String(right.$createdAt)).getTime() -
        new Date(String(left.$createdAt)).getTime()
      );
    });

    return parseStringify({
      ready: true as const,
      items,
      unreadCount: items.filter((item) => item.isRead !== true).length,
      total: result.total,
    });
  } catch (error: unknown) {
    const appwriteError = error as { code?: number; type?: string };

    if (
      error instanceof Error &&
      error.message === "NOTIFICATION_SCHEMA_NOT_READY"
    ) {
      return {
        ready: false as const,
        items: [],
        unreadCount: 0,
        total: 0,
        reason: "Notifications will be available after the operations schema is provisioned.",
      };
    }

    if (appwriteError?.code === 400 || appwriteError?.code === 404) {
      return {
        ready: false as const,
        items: [],
        unreadCount: 0,
        total: 0,
        reason: "Notifications are waiting for the Appwrite operations migration.",
      };
    }

    console.error("CarePulse notification lookup failed:", {
      code: appwriteError?.code,
      type: appwriteError?.type,
    });

    return {
      ready: false as const,
      items: [],
      unreadCount: 0,
      total: 0,
      reason: "Notifications could not be retrieved right now.",
    };
  }
}

export async function markNotificationRead(notificationId: string) {
  const actor = await getCurrentActor();

  try {
    requireNotificationConfig();

    if (
      typeof notificationId !== "string" ||
      !notificationId.trim() ||
      notificationId.length > 36
    ) {
      return {
        success: false as const,
        error: "Invalid notification.",
      };
    }

    const row = await tablesDB.getRow({
      databaseId: DATABASE_ID!,
      tableId: NOTIFICATION_COLLECTION_ID!,
      rowId: notificationId,
    });

    if (row.recipientUserId !== actor.userId || row.isRead === true) {
      return {
        success: false as const,
        error: "This notification is not available.",
      };
    }

    await tablesDB.updateRow({
      databaseId: DATABASE_ID!,
      tableId: NOTIFICATION_COLLECTION_ID!,
      rowId: notificationId,
      data: { isRead: true },
    });

    revalidatePath("/admin");
    revalidatePath("/doctor");
    revalidatePath("/patients");

    return { success: true as const };
  } catch (error: unknown) {
    const appwriteError = error as { code?: number; type?: string };

    if (
      error instanceof Error &&
      ["UNAUTHORIZED", "FORBIDDEN"].includes(error.message)
    ) {
      return {
        success: false as const,
        error: "Your session is no longer authorised.",
      };
    }

    console.error("CarePulse notification update failed:", {
      code: appwriteError?.code,
      type: appwriteError?.type,
    });

    return {
      success: false as const,
      error: "The notification could not be updated.",
    };
  }
}

export async function markAllNotificationsRead() {
  const actor = await getCurrentActor();

  try {
    requireNotificationConfig();

    const result = await tablesDB.listRows({
      databaseId: DATABASE_ID!,
      tableId: NOTIFICATION_COLLECTION_ID!,
      queries: [
        Query.equal("recipientUserId", [actor.userId]),
        Query.equal("isRead", [false]),
        Query.limit(100),
      ],
    });

    await Promise.all(
      result.rows.map((row) =>
        tablesDB.updateRow({
          databaseId: DATABASE_ID!,
          tableId: NOTIFICATION_COLLECTION_ID!,
          rowId: row.$id,
          data: { isRead: true },
        })
      )
    );

    revalidatePath("/admin");
    revalidatePath("/doctor");
    revalidatePath("/patients");

    return { success: true as const, updated: result.rows.length };
  } catch (error: unknown) {
    const appwriteError = error as { code?: number; type?: string };
    console.error("CarePulse bulk notification update failed:", {
      code: appwriteError?.code,
      type: appwriteError?.type,
    });

    return {
      success: false as const,
      error: "Notifications could not be marked as read.",
    };
  }
}
