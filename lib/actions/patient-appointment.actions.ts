"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import {
  APPOINTMENT_COLLECTION_ID,
  DATABASE_ID,
  DOCTOR_COLLECTION_ID,
  PATIENT_COLLECTION_ID,
  tablesDB,
} from "@/lib/appwrite.config";
import { requirePatient } from "@/lib/auth";
import { assertDoctorAvailability } from "@/lib/doctor-availability";
import { findActiveDoctor } from "@/lib/doctor-directory";
import {
  createCarePulseAuditEvent,
  createCarePulseNotification,
} from "@/lib/server/operations";
import { parseStringify } from "@/lib/utils";

const updateSchema = z.discriminatedUnion("type", [
  z.object({
    appointmentId: z.string().trim().min(1).max(36),
    type: z.literal("reschedule"),
    schedule: z.coerce.date(),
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

function getAppointmentDuration(appointment: Record<string, unknown>) {
  const duration = Number(appointment.durationMinutes);

  return Number.isInteger(duration) && duration >= 5 && duration <= 480
    ? duration
    : 30;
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

    const existingSchedule = new Date(String(existing.schedule)).getTime();

    if (!Number.isFinite(existingSchedule) || existingSchedule <= Date.now()) {
      throw new Error("APPOINTMENT_ALREADY_STARTED");
    }

    let data: Record<string, unknown>;
    let notificationType: "appointment_scheduled" | "appointment_cancelled";
    let notificationTitle: string;
    let notificationMessage: string;
    let auditAction: string;
    let auditSummary: string;

    if (values.type === "reschedule") {
      if (
        !Number.isFinite(values.schedule.getTime()) ||
        values.schedule.getTime() <= Date.now()
      ) {
        throw new Error("INVALID_NEW_SCHEDULE");
      }

      if (
        existing.status === "scheduled" &&
        !(typeof existing.doctorId === "string" && existing.doctorId)
      ) {
        throw new Error("APPOINTMENT_DOCTOR_NOT_ASSIGNED");
      }

      if (typeof existing.doctorId === "string" && existing.doctorId) {
        const doctorAssignment = await findActiveDoctor(
          String(existing.primaryPhysician || "")
        );

        if (
          !doctorAssignment.isValid ||
          doctorAssignment.doctorId !== existing.doctorId ||
          !doctorAssignment.doctorUserId
        ) {
          throw new Error("DOCTOR_PROFILE_NOT_ACTIVE");
        }

        const availability = await assertDoctorAvailability(
          existing.doctorId,
          values.schedule,
          getAppointmentDuration(existing),
          values.appointmentId
        );

        if (!availability.registryAvailable) {
          throw new Error("DOCTOR_AVAILABILITY_NOT_CONFIGURED");
        }
      }

      data = { schedule: values.schedule.toISOString() };
      notificationType = "appointment_scheduled";
      notificationTitle = "Appointment time updated";
      notificationMessage =
        "Your appointment time has been updated. Check your patient portal for the new date and time.";
      auditAction = "appointment.rescheduled";
      auditSummary = "Patient rescheduled their appointment.";
    } else {
      data = {
        status: "cancelled",
        cancellationReason: values.cancellationReason,
      };
      notificationType = "appointment_cancelled";
      notificationTitle = "Appointment cancelled";
      notificationMessage =
        "Your appointment has been cancelled. Contact the clinic if you need help arranging another visit.";
      auditAction = "appointment.cancelled";
      auditSummary = "Patient cancelled their appointment.";
    }

    const updated = await tablesDB.updateRow({
      ...config,
      rowId: values.appointmentId,
      data,
    });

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
              ? "Patient rescheduled an appointment"
              : "Patient cancelled an appointment",
            message: values.type === "reschedule"
              ? "A patient has changed the time of an appointment on your schedule."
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

    if (
      error instanceof Error &&
      [
        "APPOINTMENT_NOT_EDITABLE",
        "APPOINTMENT_ALREADY_STARTED",
        "INVALID_NEW_SCHEDULE",
        "APPOINTMENT_DOCTOR_NOT_ASSIGNED",
      ].includes(error.message)
    ) {
      throw new Error("This appointment can no longer be changed.");
    }

    if (error instanceof Error && error.message === "DOCTOR_NOT_AVAILABLE") {
      throw new Error("The selected time is outside the doctor's published availability.");
    }

    if (error instanceof Error && error.message === "DOCTOR_TIME_CONFLICT") {
      throw new Error("That time conflicts with another appointment. Choose another time.");
    }

    if (error instanceof Error && error.message === "DOCTOR_AVAILABILITY_NOT_CONFIGURED") {
      throw new Error("The clinic has not finished setting up doctor availability. Contact the clinic to change this appointment.");
    }

    if (error instanceof Error && error.message === "DOCTOR_PROFILE_NOT_ACTIVE") {
      throw new Error("Your assigned doctor is no longer active. Contact the clinic before changing this appointment.");
    }

    if (error instanceof z.ZodError) {
      throw new Error("Enter a valid future appointment date or cancellation reason.");
    }

    console.error("Patient appointment update failed:", {
      code: appwriteError?.code,
      type: appwriteError?.type,
      reason: error instanceof Error ? error.message : "UNKNOWN",
    });

    throw new Error("The appointment could not be updated. Please try again.");
  }
}
