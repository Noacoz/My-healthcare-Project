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
import { getClinicSchedulingRules } from "@/lib/clinic-scheduling-rules";
import { assertDoctorAvailability, assertPatientAvailability } from "@/lib/doctor-availability";
import { withAppointmentScheduleLocks } from "@/lib/server/appointment-schedule-locks";
import { createCarePulseAuditEvent, createCarePulseNotification } from "@/lib/server/operations";
import { offerWaitlistForCancelledAppointment } from "@/lib/server/waitlist";
import {
  updateRowIfSnapshotCurrent,
  updateRowIfSnapshotCurrentInTransaction,
} from "@/lib/transactional-row";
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

function isRequestWorkflowReady() {
  return APPOINTMENT_REQUESTS_ENABLED &&
    Boolean(DATABASE_ID && APPOINTMENT_COLLECTION_ID && APPOINTMENT_REQUESTS_TABLE);
}

export async function getAdminAppointmentChangeRequests() {
  await requireAdminPermission("appointments:manage");
  if (!isRequestWorkflowReady()) {
    return {
      ready: false as const,
      requests: [],
      total: 0,
      reason: "Administrator-approved appointment changes are not enabled or provisioned.",
    };
  }

  try {
    const result = await tablesDB.listRows({
      databaseId: DATABASE_ID!,
      tableId: APPOINTMENT_REQUESTS_TABLE,
      queries: [
        Query.equal("status", ["pending"]),
        Query.orderDesc("$createdAt"),
        Query.limit(100),
      ],
    });
    return {
      ready: true as const,
      requests: parseStringify(result.rows),
      total: result.total,
      limit: 100,
    };
  } catch (error: unknown) {
    const appwriteError = error as { code?: number; type?: string };
    if (appwriteError?.code === 400 || appwriteError?.code === 404) {
      return {
        ready: false as const,
        requests: [],
        total: 0,
        reason: "The appointment request table is not provisioned in this environment.",
      };
    }
    console.error("Admin appointment change request lookup failed:", {
      code: appwriteError?.code,
      type: appwriteError?.type,
    });
    return {
      ready: false as const,
      requests: [],
      total: 0,
      reason: "Appointment change requests could not be retrieved.",
    };
  }
}

export async function reviewAppointmentChangeRequest(input: unknown) {
  const admin = await requireAdminPermission("appointments:manage");
  const parsed = reviewAppointmentChangeSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false as const, error: "Enter a valid decision and reason." };
  }
  if (!isRequestWorkflowReady()) {
    return {
      success: false as const,
      error: "Administrator-approved appointment changes are not enabled or provisioned. No appointment was changed.",
    };
  }

  const values = parsed.data;
  try {
    const request = await tablesDB.getRow({
      databaseId: DATABASE_ID!,
      tableId: APPOINTMENT_REQUESTS_TABLE,
      rowId: values.requestId,
    });
    if (request.status !== "pending" || request.pendingKey !== request.appointmentId ||
        !["cancel", "reschedule"].includes(String(request.requestType))) {
      return { success: false as const, error: "This request has already been reviewed or is no longer active." };
    }

    let updatedAppointment: Record<string, unknown> | null = null;
    if (values.decision === "reject") {
      await updateRowIfSnapshotCurrent(tablesDB, {
        databaseId: DATABASE_ID!,
        tableId: APPOINTMENT_REQUESTS_TABLE,
        rowId: values.requestId,
        expectedUpdatedAt: String(request.$updatedAt || ""),
        data: {
          status: "rejected",
          pendingKey: null,
          reviewedByUserId: admin.$id,
          reviewedAt: new Date().toISOString(),
          reviewReason: values.reviewReason || "",
        },
      });
    } else {
      const appointment = await tablesDB.getRow({
        databaseId: DATABASE_ID!,
        tableId: APPOINTMENT_COLLECTION_ID!,
        rowId: String(request.appointmentId),
      });
      if (appointment.userId !== request.patientUserId) {
        return { success: false as const, error: "The source appointment could not be verified." };
      }

      const currentSchedule = new Date(String(request.currentSchedule || ""));
      if (!Number.isFinite(currentSchedule.getTime())) {
        return { success: false as const, error: "The original appointment time could not be verified." };
      }

      const durationValue = Number(appointment.durationMinutes);
      const durationMinutes = Number.isInteger(durationValue) && durationValue >= 5 && durationValue <= 480
        ? durationValue
        : 30;
      const patientUserId = String(request.patientUserId || "");
      if (!patientUserId) {
        return { success: false as const, error: "The patient account could not be verified." };
      }

      const doctorId = typeof appointment.doctorId === "string" ? appointment.doctorId : "";
      const schedulingRules = await getClinicSchedulingRules();
      const appointmentIsReschedule = request.requestType === "reschedule";
      const proposedSchedule = appointmentIsReschedule
        ? new Date(String(request.requestedSchedule || ""))
        : currentSchedule;

      if (!Number.isFinite(proposedSchedule.getTime()) || proposedSchedule.getTime() <= Date.now()) {
        return { success: false as const, error: "The requested appointment time is no longer in the future." };
      }
      if (appointmentIsReschedule && (!doctorId || doctorId !== String(request.doctorId || ""))) {
        return { success: false as const, error: "The assigned doctor changed. Contact the clinic before approving this request." };
      }
      if (!doctorId && appointmentIsReschedule) {
        return { success: false as const, error: "The appointment has no verified doctor assignment." };
      }

      const lockInput = {
        ...(doctorId ? { doctorId } : {}),
        patientUserId,
        schedule: proposedSchedule,
        durationMinutes,
        timeZone: schedulingRules.timezone,
        doctorBufferMinutes: schedulingRules.bufferMinutes,
        ...(appointmentIsReschedule ? {
          previous: {
            ...(doctorId ? { doctorId } : {}),
            patientUserId,
            schedule: currentSchedule,
            durationMinutes,
          },
        } : {}),
      };

      updatedAppointment = await withAppointmentScheduleLocks(lockInput, async transactionId => {
        const currentRequest = await tablesDB.getRow({
          databaseId: DATABASE_ID!,
          tableId: APPOINTMENT_REQUESTS_TABLE,
          rowId: values.requestId,
          transactionId,
        });
        const currentAppointment = await tablesDB.getRow({
          databaseId: DATABASE_ID!,
          tableId: APPOINTMENT_COLLECTION_ID!,
          rowId: String(request.appointmentId),
          transactionId,
        });

        if (currentRequest.$updatedAt !== request.$updatedAt ||
            currentRequest.status !== "pending" ||
            currentRequest.pendingKey !== currentRequest.appointmentId ||
            !canApproveAppointmentChange({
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

        if (appointmentIsReschedule) {
          if (currentAppointment.doctorId !== doctorId ||
              currentAppointment.doctorId !== currentRequest.doctorId) {
            throw new Error("APPOINTMENT_CHANGE_REQUEST_CONFLICT");
          }
          await assertDoctorAvailability(
            doctorId,
            proposedSchedule,
            durationMinutes,
            String(currentAppointment.$id),
          );
          await assertPatientAvailability(
            patientUserId,
            proposedSchedule,
            durationMinutes,
            String(currentAppointment.$id),
          );
        }

        const appointmentData = appointmentIsReschedule
          ? {
              schedule: proposedSchedule.toISOString(),
              status: String(currentAppointment.status),
              proposedSchedule: null,
              rescheduleStatus: null,
              rescheduleReason: "",
            }
          : {
              status: "cancelled",
              cancellationReason: String(currentRequest.reason || "Patient requested cancellation."),
              proposedSchedule: null,
              rescheduleStatus: null,
              rescheduleReason: "",
            };

        const savedAppointment = await updateRowIfSnapshotCurrentInTransaction(tablesDB, {
          databaseId: DATABASE_ID!,
          tableId: APPOINTMENT_COLLECTION_ID!,
          rowId: String(currentAppointment.$id),
          expectedUpdatedAt: String(currentAppointment.$updatedAt || ""),
          data: appointmentData,
        }, transactionId);

        await updateRowIfSnapshotCurrentInTransaction(tablesDB, {
          databaseId: DATABASE_ID!,
          tableId: APPOINTMENT_REQUESTS_TABLE,
          rowId: values.requestId,
          expectedUpdatedAt: String(currentRequest.$updatedAt || ""),
          data: {
            status: "approved",
            pendingKey: null,
            reviewedByUserId: admin.$id,
            reviewedAt: new Date().toISOString(),
            reviewReason: "",
          },
        }, transactionId);

        return savedAppointment;
      });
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

    const notificationRecorded = await createCarePulseNotification({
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
      message: approved
        ? "Appointment change request approved."
        : "Appointment change request rejected.",
      warning: !auditRecorded
        ? "The decision was saved, but the audit event could not be recorded. Notify the security administrator."
        : !notificationRecorded
          ? "The decision was saved, but the patient notification could not be delivered."
          : undefined,
      appointment: updatedAppointment ? parseStringify(updatedAppointment) : undefined,
    };
  } catch (error: unknown) {
    const appwriteError = error as { code?: number; type?: string };
    const message = error instanceof Error ? error.message : "";

    if (message === "APPOINTMENT_CHANGE_REQUEST_CONFLICT" ||
        message === "APPOINTMENT_STATE_CONFLICT") {
      return {
        success: false as const,
        error: "This request or appointment changed while the decision was being processed. Refresh and review it again.",
      };
    }
    if (message === "APPOINTMENT_SCHEDULE_CONFLICT") {
      return {
        success: false as const,
        error: "That time was reserved by another booking. Refresh and review another available time.",
      };
    }
    if (message === "DOCTOR_NOT_AVAILABLE" || message === "DOCTOR_TIME_CONFLICT" ||
        message === "PATIENT_TIME_CONFLICT" || message.startsWith("CLINIC_")) {
      return {
        success: false as const,
        error: "The requested time no longer satisfies the clinic scheduling rules. The appointment was not changed.",
      };
    }

    console.error("Appointment change request review failed:", {
      code: appwriteError?.code,
      type: appwriteError?.type,
    });
    return {
      success: false as const,
      error: "The appointment change request could not be reviewed.",
    };
  }
}
