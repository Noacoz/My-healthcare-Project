import "server-only";

import { ID } from "node-appwrite";

import {
  AUDIT_LOG_COLLECTION_ID,
  DATABASE_ID,
  NOTIFICATION_COLLECTION_ID,
  tablesDB,
} from "@/lib/appwrite.config";

export type CarePulseRole = "patient" | "doctor" | "admin" | "system";
export type NotificationRole = Exclude<CarePulseRole, "system">;
export type NotificationType =
  | "appointment_created"
  | "appointment_scheduled"
  | "appointment_cancelled"
  | "appointment_completed"
  | "appointment_no_show"
  | "appointment_reminder"
  | "consultation_signed"
  | "prescription_issued"
  | "medical_record_uploaded"
  | "lab_order_created"
  | "lab_result_ready"
  | "lab_order_cancelled"
  | "lab_result_available";

export type NotificationResourceType =
  | "appointment"
  | "consultation"
  | "prescription"
  | "medical_record"
  | "lab_order";

type NotificationInput = {
  recipientUserId: string;
  recipientRole: NotificationRole;
  type: NotificationType;
  title: string;
  message: string;
  resourceType: NotificationResourceType;
  resourceId: string;
  notificationId?: string;
};

type AuditInput = {
  actorUserId: string;
  actorRole: CarePulseRole;
  action: string;
  resourceType: string;
  resourceId: string;
  patientId?: string;
  summary?: string;
  transactionId?: string;
};

export async function createCarePulseNotification(input: NotificationInput): Promise<boolean> {
  if (
    !DATABASE_ID ||
    !NOTIFICATION_COLLECTION_ID ||
    !input.recipientUserId ||
    !input.resourceId ||
    input.title.length > 150 ||
    input.message.length > 2000
  ) {
    return false;
  }

  try {
    const { notificationId, ...notificationData } = input;
    await tablesDB.createRow({
      databaseId: DATABASE_ID,
      tableId: NOTIFICATION_COLLECTION_ID,
      rowId: notificationId || ID.unique(),
      data: {
        ...notificationData,
        isRead: false,
      },
    });
    return true;
  } catch (error: unknown) {
    const appwriteError = error as { code?: number; type?: string };
    if (appwriteError?.code === 409) return true;
    console.error("CarePulse notification write failed:", {
      code: appwriteError?.code,
      type: appwriteError?.type,
      notificationType: input.type,
    });
    return false;
  }
}

export async function createCarePulseAuditEvent(input: AuditInput): Promise<boolean> {
  if (
    !DATABASE_ID ||
    !AUDIT_LOG_COLLECTION_ID ||
    !input.actorUserId ||
    !input.resourceId ||
    input.action.length > 100 ||
    input.resourceType.length > 50 ||
    (input.summary?.length || 0) > 1000
  ) {
    return false;
  }

  try {
    await tablesDB.createRow({
      databaseId: DATABASE_ID,
      tableId: AUDIT_LOG_COLLECTION_ID,
      rowId: ID.unique(),
      ...(input.transactionId ? { transactionId: input.transactionId } : {}),
      data: {
        actorUserId: input.actorUserId,
        actorRole: input.actorRole,
        action: input.action,
        resourceType: input.resourceType,
        resourceId: input.resourceId,
        ...(input.patientId ? { patientId: input.patientId } : {}),
        ...(input.summary ? { summary: input.summary } : {}),
      },
    });
    return true;
  } catch (error: unknown) {
    const appwriteError = error as { code?: number; type?: string };
    console.error("CarePulse audit event write failed:", {
      code: appwriteError?.code,
      type: appwriteError?.type,
      action: input.action,
      resourceType: input.resourceType,
    });
    return false;
  }
}
