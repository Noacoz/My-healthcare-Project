"use server";

import { revalidatePath } from "next/cache";
import { Query } from "node-appwrite";

import { z } from "zod";

import { canApproveAppointmentChange } from "@/lib/appointment-change-request";
import {
  APPOINTMENT_COLLECTION_ID,
  APPOINTMENT_REQUESTS_TABLE,
  DATABASE_ID,
  tablesDB,
} from "@/lib/appwrite.config";
import { requireAdminPermission } from "@/lib/auth";
import { assertDoctorAvailability, assertPatientAvailability } from "@/lib/doctor-availability";
import { createCarePulseAuditEvent, createCarePulseNotification } from "@/lib/server/operations";
import { offerWaitlistForCancelledAppointment } from "@/lib/server/waitlist";
import { parseStringify } from "@/lib/utils";

const APPOINTMENT_REQUESTS_ENABLED = process.env.APPOINTMENT_REQUESTS_ENABLED === "true";

const reviewAppointmentChangeSchema = z.object({
  requestId: z.string().trim().min(1).max(36),
  decision: z.enum(["approve", "reject"]),
  reviewReason: z.string().trim().max(500).optional(),
}).strict().superRefine((value, context) => {
  if (value.decision === "reject" && (!value.reviewReason || value.reviewReason.length < 2)) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["reviewReason"],
      message: "A reason is required when rejecting a request.",
    });
  }
});

function requireRequestWorkflow() {
  if (!APPOINTMENT_REQUESTS_ENABLED || !DATABASE_ID || !APPOINTMENT_REQUESTS_TABLE || !APPOINTMENT_COLLECTION_ID) {
    throw new Error("APPOINTMENT_REQUESTS_NOT_AVAILABLE");
  }
}

export async function getAdminAppointmentChangeRequests() {
  await requireAdminPermission("appointments:manage");
  try {
    requireRequestWorkflow();
    const result = await tablesDB.listRows({
      databaseId: DATABASE_ID!,
      tableId: APPOINTMENT_REQUESTS_TABLE!,
      queries: [
        Query.equal("status", ["pending"]),
        Query.orderDesc("$createdAt"),
        Query.limit(100),
      ],
    });
    return { ready: true as const, requests: parseStringify(result.rows), total: result.total };
  } catch (error: unknown) {
    const appwriteError = error as { code?: number; type?: string };
    if ((error instanceof Error && error.message === "APPOINTMENT_REQUESTS_NOT_AVAILABLE") ||
        appwriteError?.code === 404 || appwriteError?.code === 400) {
      return { ready: false as const, requests: [], total: 0, reason: "Appointment change requests are not configured yet." };
    }
    console.error("Admin appointment change request lookup failed:", {
      code: appwriteError?.code,
      type: appwriteError?.type,
    });
    return { ready: false as const, requests: [], total: 0, reason: "Appointment change requests could not be retrieved." };
  }
}

export async function reviewAppointmentChangeRequest(input: unknown) {
  const admin = await requireAdminPermission("appointments:manage");
  const parsed = reviewAppointmentChangeSchema.safeParse(input);
  if (!parsed.success) return { success: false as const, error: "Enter a valid decision and reason." };

  try {
    requireRequestWorkflow();
    const values = parsed.data;
    const request = await tablesDB.getRow({
      databaseId: DATABASE_ID!,
      tableId: APPOINTMENT_REQUESTS_TABLE!,
      rowId: values.requestId,
    });

    if (request.status !== "pending" || request.pendingKey !== request.appointmentId) {
      return { success: false as const, error: "This request has already been reviewed or is no longer active." };
    }

    const appointment = values.decision === "approve"
      ? await tablesDB.getRow({
          databaseId: DATABASE_ID!,
          tableId: APPOINTMENT_COLLECTION_ID!,
          rowId: String(request.appointmentId),
        })
      : null;
    if (appointment && appointment.userId !== request.patientUserId) {
      return { success: false as const, error: "The source appointment could not be verified." };
    }

    let appointmentData: Record<string, unknown> | null = null;
    if (values.decision === "approve" && request.requestType === "cancel") {
      appointmentData = {
        status: "cancelled",
        cancellationReason: String(request.reason || "Patient requested cancellation."),
        proposedSchedule: null,
        rescheduleStatus: null,
        rescheduleReason: "",
      };
    } else if (values.decision === "approve" && request.requestType === "reschedule") {
      const proposed = new Date(String(request.requestedSchedule || ""));
      if (!Number.isFinite(proposed.getTime()) || proposed.getTime() <= Date.now()) {
        return { success: false as const, error: "The requested date is no longer in the future. Ask the patient to submit a new request." };
      }
      const doctorId = String(appointment?.doctorId || "");
      if (!doctorId || doctorId !== String(request.doctorId || "")) {
        return { success: false as const, error: "The appointment's doctor assignment changed. Contact the clinic before approving this request." };
      }
      await assertDoctorAvailability(doctorId, proposed, Number(appointment?.durationMinutes) || 30, String(appointment?.$id));
      await assertPatientAvailability(String(appointment?.userId), proposed, Number(appointment?.durationMinutes) || 30, String(appointment?.$id));
      appointmentData = {
        schedule: proposed.toISOString(),
        status: "scheduled",
        proposedSchedule: null,
        rescheduleStatus: null,
        rescheduleReason: "",
      };
    } else if (values.decision === "approve") {
      return { success: false as const, error: "Unsupported appointment change request." };
    }

    const transaction = await tablesDB.createTransaction({ ttl: 30 });
    let transactionOpen = true;
    try {
      const currentRequest = await tablesDB.getRow({
        databaseId: DATABASE_ID!,
        tableId: APPOINTMENT_REQUESTS_TABLE!,
        rowId: values.requestId,
        transactionId: transaction.$id,
      });
      if (currentRequest.status !== "pending" ||
          currentRequest.pendingKey !== currentRequest.appointmentId) {
        throw new Error("APPOINTMENT_CHANGE_REQUEST_CONFLICT");
      }

      if (appointmentData) {
        const currentAppointment = await tablesDB.getRow({
          databaseId: DATABASE_ID!,
          tableId: APPOINTMENT_COLLECTION_ID!,
          rowId: String(request.appointmentId),
          transactionId: transaction.$id,
        });
        if (!canApproveAppointmentChange({
          appointmentUpdatedAt: currentAppointment.$updatedAt,
          requestSnapshot: currentRequest.appointmentSnapshotUpdatedAt,
          appointmentUserId: currentAppointment.userId,
          requestPatientUserId: currentRequest.patientUserId,
          appointmentStatus: currentAppointment.status,
          requestOriginalStatus: currentRequest.currentAppointmentStatus,
          appointmentSchedule: currentAppointment.schedule,
          requestOriginalSchedule: currentRequest.currentSchedule,
        })) {
          throw new Error("APPOINTMENT_CHANGE_REQUEST_CONFLICT");
        }
        await tablesDB.updateRow({
          databaseId: DATABASE_ID!,
          tableId: APPOINTMENT_COLLECTION_ID!,
          rowId: String(request.appointmentId),
          transactionId: transaction.$id,
          data: appointmentData,
        });
      }

      await tablesDB.updateRow({
        databaseId: DATABASE_ID!,
        tableId: APPOINTMENT_REQUESTS_TABLE!,
        rowId: values.requestId,
        transactionId: transaction.$id,
        data: {
          status: values.decision === "approve" ? "approved" : "rejected",
          pendingKey: null,
          reviewedByUserId: admin.$id,
          reviewedAt: new Date().toISOString(),
          reviewReason: values.reviewReason || "",
        },
      });

      await tablesDB.updateTransaction({ transactionId: transaction.$id, commit: true });
      transactionOpen = false;
    } catch (error: unknown) {
      if (transactionOpen) {
        await tablesDB.updateTransaction({ transactionId: transaction.$id, rollback: true }).catch(() => undefined);
      }
      if ((error as { code?: number })?.code === 409 ||
          (error instanceof Error && error.message === "APPOINTMENT_CHANGE_REQUEST_CONFLICT")) {
        return { success: false as const, error: "This request or appointment was changed by another action. Refresh and review it again." };
      }
      throw error;
    }

    const approved = values.decision === "approve";
    const action = approved
      ? request.requestType === "cancel" ? "appointment.cancellation_approved" : "appointment.reschedule_approved"
      : "appointment.change_request_rejected";
    const auditRecorded = await createCarePulseAuditEvent({
      actorUserId: admin.$id,
      actorRole: "admin",
      action,
      resourceType: "appointment",
      resourceId: String(request.appointmentId),
      patientId: String(request.patientId),
      summary: approved
        ? "Administrator approved a patient appointment change request."
        : "Administrator rejected a patient appointment change request.",
    });

    await createCarePulseNotification({
      recipientUserId: String(request.patientUserId),
      recipientRole: "patient",
      type: approved && request.requestType === "cancel" ? "appointment_cancelled" : "appointment_scheduled",
      title: approved
        ? request.requestType === "cancel" ? "Cancellation approved" : "Time-change request approved"
        : "Appointment change request declined",
      message: approved
        ? request.requestType === "cancel"
          ? "The clinic approved your cancellation request."
          : "The clinic approved your new appointment time. Check your appointments for the updated booking."
        : "The clinic did not approve your requested appointment change. Contact the clinic if you need help.",
      resourceType: "appointment",
      resourceId: String(request.appointmentId),
    });

    if (approved && request.requestType === "cancel") {
      await offerWaitlistForCancelledAppointment(String(request.appointmentId)).catch((error: unknown) => {
        const appwriteError = error as { code?: number; type?: string };
        console.error("Waitlist matching after approved cancellation failed:", {
          code: appwriteError?.code,
          type: appwriteError?.type,
        });
      });
    }

    revalidatePath("/admin/appointments");
    revalidatePath("/admin");
    revalidatePath("/doctor");
    revalidatePath("/patients/" + String(request.patientUserId) + "/dashboard/appointments");
    return {
      success: true as const,
      message: approved ? "Appointment change request approved." : "Appointment change request rejected.",
      warning: auditRecorded ? undefined : "The decision was saved, but its audit event needs administrator review.",
    };
  } catch (error: unknown) {
    const appwriteError = error as { code?: number; type?: string };
    if (error instanceof Error && error.message === "APPOINTMENT_REQUESTS_NOT_AVAILABLE") {
      return { success: false as const, error: "Appointment change requests are not configured yet." };
    }
    console.error("Appointment change request review failed:", {
      code: appwriteError?.code,
      type: appwriteError?.type,
    });
    return { success: false as const, error: "The appointment change request could not be reviewed." };
  }
}
