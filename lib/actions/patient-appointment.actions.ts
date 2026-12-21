"use server";

import { revalidatePath } from "next/cache";
import { ID, Query } from "node-appwrite";
import { z } from "zod";

import {
  APPOINTMENT_COLLECTION_ID,
  APPOINTMENT_REQUESTS_TABLE,
  DATABASE_ID,
  DOCTOR_COLLECTION_ID,
  PATIENT_COLLECTION_ID,
  tablesDB,
} from "@/lib/appwrite.config";
import { requirePatient } from "@/lib/auth";
import { getClinicSchedulingRules } from "@/lib/clinic-scheduling-rules";
import { findActiveDoctor } from "@/lib/doctor-directory";
import {
  createCarePulseAuditEvent,
  createCarePulseNotification,
} from "@/lib/server/operations";
import { offerWaitlistForCancelledAppointment } from "@/lib/server/waitlist";
import { updateRowIfSnapshotCurrent } from "@/lib/transactional-row";
import { parseStringify } from "@/lib/utils";

const APPOINTMENT_REQUESTS_ENABLED = process.env.APPOINTMENT_REQUESTS_ENABLED === "true";

const updateSchema = z.discriminatedUnion("type", [
  z.object({
    appointmentId: z.string().trim().min(1).max(36),
    type: z.literal("reschedule"),
    schedule: z.coerce.date(),
    reason: z.string().trim().min(2).max(500).optional(),
  }).strict(),
  z.object({
    appointmentId: z.string().trim().min(1).max(36),
    type: z.literal("cancel"),
    cancellationReason: z.string().trim().min(2).max(500),
  }).strict(),
]);

export type PatientAppointmentUpdate =
  | {
      appointmentId: string;
      type: "reschedule";
      schedule: Date;
      reason?: string;
    }
  | {
      appointmentId: string;
      type: "cancel";
      cancellationReason: string;
    };

function getPatientRowId(appointment: unknown): string | undefined {
  if (!appointment || typeof appointment !== "object") return undefined;

  const relation = (appointment as { patient?: unknown }).patient;

  if (typeof relation === "string") return relation;

  if (
    relation &&
    typeof relation === "object" &&
    "$id" in relation &&
    typeof (relation as { $id?: unknown }).$id === "string"
  ) {
    return (relation as { $id: string }).$id;
  }

  return undefined;
}

async function getAssignedDoctorUserId(doctorId: unknown) {
  if (
    typeof doctorId !== "string" ||
    !doctorId ||
    !DATABASE_ID ||
    !DOCTOR_COLLECTION_ID
  ) {
    return undefined;
  }

  try {
    const doctor = await tablesDB.getRow({
      databaseId: DATABASE_ID,
      tableId: DOCTOR_COLLECTION_ID,
      rowId: doctorId,
    });

    return doctor.isActive === true && typeof doctor.userId === "string"
      ? doctor.userId
      : undefined;
  } catch {
    return undefined;
  }
}

export async function updatePatientAppointment(
  input: PatientAppointmentUpdate
) {
  try {
    const account = await requirePatient();

    if (!DATABASE_ID || !APPOINTMENT_COLLECTION_ID || !PATIENT_COLLECTION_ID) {
      throw new Error("STORAGE_NOT_CONFIGURED");
    }

    const values = updateSchema.parse(input);
    const config = {
      databaseId: DATABASE_ID,
      tableId: APPOINTMENT_COLLECTION_ID,
    };

    const existing = await tablesDB.getRow({
      ...config,
      rowId: values.appointmentId,
    });

    if (existing.userId !== account.$id) {
      throw new Error("NOT_FOUND");
    }

    if (!["pending", "scheduled"].includes(String(existing.status))) {
      throw new Error("APPOINTMENT_NOT_EDITABLE");
    }
    if (values.type === "reschedule" && existing.rescheduleStatus) {
      throw new Error("RESCHEDULE_DECISION_PENDING");
    }

    const existingScheduleDate = new Date(String(existing.schedule));
    const existingSchedule = existingScheduleDate.getTime();
    const schedulingRules = await getClinicSchedulingRules();

    if (!Number.isFinite(existingSchedule) || existingSchedule <= Date.now()) {
      throw new Error("APPOINTMENT_ALREADY_STARTED");
    }

    // This branch is opt-in and remains fail-closed. Until the private request
    // table is explicitly provisioned in a non-production environment and
    // APPOINTMENT_REQUESTS_ENABLED is enabled, the existing patient workflow
    // below remains unchanged.
    if (APPOINTMENT_REQUESTS_ENABLED) {
      if (!APPOINTMENT_REQUESTS_TABLE) throw new Error("APPOINTMENT_REQUESTS_NOT_CONFIGURED");
      let patientId = getPatientRowId(existing);
      if (!patientId) {
        const patientRows = await tablesDB.listRows({
          databaseId: DATABASE_ID!,
          tableId: PATIENT_COLLECTION_ID!,
          queries: [Query.equal("userId", [account.$id]), Query.limit(1)],
        });
        patientId = typeof patientRows.rows[0]?.$id === "string"
          ? String(patientRows.rows[0].$id)
          : undefined;
      }
      if (!patientId) throw new Error("PATIENT_PROFILE_NOT_FOUND");

      let requestedSchedule: string | null = null;
      let requestReason: string;
      if (values.type === "reschedule") {
        if (!Number.isFinite(values.schedule.getTime()) || values.schedule.getTime() <= Date.now()) {
          throw new Error("INVALID_NEW_SCHEDULE");
        }
        if (!values.reason || values.reason.trim().length < 2) {
          throw new Error("CHANGE_REQUEST_REASON_REQUIRED");
        }
        if (typeof existing.doctorId !== "string" || !existing.doctorId) {
          throw new Error("APPOINTMENT_DOCTOR_NOT_ASSIGNED");
        }
        const doctorAssignment = await findActiveDoctor(String(existing.primaryPhysician || ""));
        if (!doctorAssignment.isValid || doctorAssignment.doctorId !== existing.doctorId || !doctorAssignment.doctorUserId) {
          throw new Error("DOCTOR_PROFILE_NOT_ACTIVE");
        }
        requestedSchedule = values.schedule.toISOString();
        requestReason = values.reason.trim();
      } else {
        requestReason = values.cancellationReason.trim();
      }

      await tablesDB.createRow({
        databaseId: DATABASE_ID!,
        tableId: APPOINTMENT_REQUESTS_TABLE,
        rowId: ID.unique(),
        data: {
          patientUserId: account.$id,
          patientId,
          appointmentId: String(existing.$id),
          doctorId: typeof existing.doctorId === "string" ? existing.doctorId : "",
          requestType: values.type,
          status: "pending",
          currentSchedule: existingScheduleDate.toISOString(),
          requestedSchedule,
          currentAppointmentStatus: String(existing.status),
          reason: requestReason,
          pendingKey: String(existing.$id),
          appointmentSnapshotUpdatedAt: String(existing.$updatedAt || ""),
          reviewedByUserId: "",
          reviewedAt: null,
          reviewReason: "",
        },
      });

      const auditRecorded = await createCarePulseAuditEvent({
        actorUserId: account.$id,
        actorRole: "patient",
        action: "appointment.change_request_submitted",
        resourceType: "appointment",
        resourceId: String(existing.$id),
        patientId,
        summary: values.type === "cancel"
          ? "Patient submitted an appointment cancellation request for administrator review."
          : "Patient submitted an appointment reschedule request for administrator review.",
      });
      const notificationRecorded = await createCarePulseNotification({
        recipientUserId: account.$id,
        recipientRole: "patient",
        type: "appointment_scheduled",
        title: values.type === "cancel" ? "Cancellation request submitted" : "Time-change request submitted",
        message: "Your request has been sent to the clinic for review. Your existing appointment remains unchanged until an administrator approves it.",
        resourceType: "appointment",
        resourceId: String(existing.$id),
      });

      revalidatePath("/admin/appointments");
      revalidatePath("/admin");
      revalidatePath("/patients/" + account.$id + "/dashboard/appointments");
      return {
        success: true as const,
        appointment: parseStringify(existing),
        message: "Your request was submitted. Your current appointment remains unchanged while the clinic reviews it.",
        warning: !auditRecorded
          ? "Your request was saved, but the clinic activity alert could not be recorded."
          : !notificationRecorded
            ? "Your request was saved, but the confirmation notification could not be delivered."
            : undefined,
      };
    }

    let data: Record<string, unknown>;
    let notificationType: "appointment_scheduled" | "appointment_cancelled";
    let notificationTitle: string;
    let notificationMessage: string;
    let auditAction: string;
    let auditSummary: string;

    if (values.type === "reschedule") {
      if (!Number.isFinite(values.schedule.getTime()) || values.schedule.getTime() <= Date.now()) {
        throw new Error("INVALID_NEW_SCHEDULE");
      }
      if (typeof existing.doctorId !== "string" || !existing.doctorId) {
        throw new Error("APPOINTMENT_DOCTOR_NOT_ASSIGNED");
      }
      const doctorAssignment = await findActiveDoctor(String(existing.primaryPhysician || ""));
      if (!doctorAssignment.isValid || doctorAssignment.doctorId !== existing.doctorId || !doctorAssignment.doctorUserId) {
        throw new Error("DOCTOR_PROFILE_NOT_ACTIVE");
      }

      // A patient change is a request. The existing booking remains untouched until the doctor confirms.
      data = {
        proposedSchedule: values.schedule.toISOString(),
        rescheduleStatus: "patient_requested",
        rescheduleReason: "Patient requested a different appointment time.",
      };
      notificationType = "appointment_scheduled";
      notificationTitle = "Appointment time change requested";
      notificationMessage = "Your requested date and time has been sent to your doctor. Your current booking remains unchanged until the doctor confirms a new time.";
      auditAction = "appointment.alternative_requested";
      auditSummary = "Patient requested an alternative appointment time.";
    } else {
      data = {
        status: "cancelled",
        cancellationReason: values.cancellationReason,
        proposedSchedule: null,
        rescheduleStatus: null,
        rescheduleReason: "",
      };
      notificationType = "appointment_cancelled";
      notificationTitle = "Appointment cancelled";
      notificationMessage =
        "Your appointment has been cancelled. Contact the clinic if you need help arranging another visit.";
      const insideNoticeWindow = schedulingRules.cancellationNoticeHours > 0 && existingSchedule - Date.now() < schedulingRules.cancellationNoticeHours * 60 * 60 * 1000;
      auditAction = insideNoticeWindow ? "appointment.late_cancelled" : "appointment.cancelled";
      auditSummary = insideNoticeWindow
        ? "Patient cancelled inside the clinic's preferred cancellation notice window."
        : "Patient cancelled their appointment.";
    }

    const updated = await updateRowIfSnapshotCurrent(tablesDB, {
      ...config,
      rowId: values.appointmentId,
      expectedUpdatedAt: String(existing.$updatedAt || ""),
      data,
    });

    if (values.type === "cancel") {
      await offerWaitlistForCancelledAppointment(values.appointmentId).catch((error: unknown) => {
        const waitlistError = error as { code?: number; type?: string };
        console.error("Waitlist matching after cancellation failed:", {
          code: waitlistError?.code,
          type: waitlistError?.type,
        });
      });
    }

    const doctorUserId = await getAssignedDoctorUserId(existing.doctorId);
    const patientRowId = getPatientRowId(existing);

    await Promise.all([
      createCarePulseNotification({
        recipientUserId: account.$id,
        recipientRole: "patient",
        type: notificationType,
        title: notificationTitle,
        message: notificationMessage,
        resourceType: "appointment",
        resourceId: String(updated.$id),
      }),
      ...(doctorUserId
        ? [createCarePulseNotification({
            recipientUserId: doctorUserId,
            recipientRole: "doctor",
            type: notificationType,
            title: values.type === "reschedule"
              ? "Patient requested a different appointment time"
              : "Patient cancelled an appointment",
            message: values.type === "reschedule"
              ? "A patient has requested an alternative date and time. Review it and accept or propose another time."
              : "A patient has cancelled an appointment on your schedule.",
            resourceType: "appointment",
            resourceId: String(updated.$id),
          })]
        : []),
      createCarePulseAuditEvent({
        actorUserId: account.$id,
        actorRole: "patient",
        action: auditAction,
        resourceType: "appointment",
        resourceId: String(updated.$id),
        patientId: patientRowId,
        summary: auditSummary,
      }),
    ]);

    revalidatePath("/admin");
    revalidatePath("/doctor");
    revalidatePath("/patients/" + account.$id + "/dashboard");
    revalidatePath("/patients/" + account.$id + "/dashboard/appointments");
    revalidatePath("/patients/" + account.$id + "/new-appointment");

    return {
      success: true as const,
      appointment: parseStringify(updated),
    };
  } catch (error: unknown) {
    const appwriteError = error as { code?: number; type?: string };

    if (
      error instanceof Error &&
      ["UNAUTHORIZED", "FORBIDDEN"].includes(error.message)
    ) {
      throw new Error("Your patient session has expired. Please sign in again.");
    }

    if (error instanceof Error && error.message === "NOT_FOUND") {
      throw new Error("That appointment could not be found.");
    }

    if (error instanceof Error && error.message === "APPOINTMENT_STATE_CONFLICT") {
      throw new Error("This appointment was changed by someone else. Refresh your appointments and review the latest status.");
    }

    if (
      error instanceof Error &&
      [
        "APPOINTMENT_NOT_EDITABLE",
        "APPOINTMENT_ALREADY_STARTED",
        "INVALID_NEW_SCHEDULE",
        "APPOINTMENT_DOCTOR_NOT_ASSIGNED",
        "RESCHEDULE_DECISION_PENDING",
      ].includes(error.message)
    ) {
      throw new Error(error instanceof Error && error.message === "RESCHEDULE_DECISION_PENDING" ? "A time-change request is already awaiting a response." : "This appointment can no longer be changed.");
    }

    if (error instanceof Error && error.message === "DOCTOR_AVAILABILITY_NOT_CONFIGURED") {
      throw new Error("The clinic has not finished setting up doctor availability. Contact the clinic to change this appointment.");
    }

    if (error instanceof Error && error.message === "DOCTOR_PROFILE_NOT_ACTIVE") {
      throw new Error("Your assigned doctor is no longer active. Contact the clinic before changing this appointment.");
    }

    if (error instanceof Error && error.message === "CHANGE_REQUEST_REASON_REQUIRED") {
      throw new Error("Enter a reason for requesting a new appointment time.");
    }

    if (error instanceof Error && error.message === "APPOINTMENT_REQUESTS_NOT_CONFIGURED") {
      throw new Error("Administrator-approved appointment changes are not configured. Your existing appointment has not been changed.");
    }

    if (error instanceof z.ZodError) {
      throw new Error("Enter a valid future appointment date or cancellation reason.");
    }

    console.error("Patient appointment update failed:", {
      code: appwriteError?.code,
      type: appwriteError?.type,
    });

    throw new Error("The appointment could not be updated. Please try again.");
  }
}
