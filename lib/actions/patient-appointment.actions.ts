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
import { findActiveDoctor } from "@/lib/doctor-directory";
import { createCarePulseAuditEvent, createCarePulseNotification } from "@/lib/server/operations";
import { parseStringify } from "@/lib/utils";


const APPOINTMENT_REQUESTS_ENABLED = process.env.APPOINTMENT_REQUESTS_ENABLED === "true";

const patientAppointmentChangeSchema = z.discriminatedUnion("type", [
  z.object({
    appointmentId: z.string().trim().min(1).max(36),
    type: z.literal("reschedule"),
    schedule: z.coerce.date(),
    reason: z.string().trim().min(2).max(500),
  }).strict(),
  z.object({
    appointmentId: z.string().trim().min(1).max(36),
    type: z.literal("cancel"),
    cancellationReason: z.string().trim().min(2).max(500),
  }).strict(),
]);

export async function updatePatientAppointment(input: unknown) {
  const account = await requirePatient();
  const parsed = patientAppointmentChangeSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false as const, error: "Enter a valid appointment change request." };
  }

  // Never fall back to directly editing an appointment. This workflow stays
  // unavailable until the private request table is provisioned and enabled.
  if (!APPOINTMENT_REQUESTS_ENABLED || !DATABASE_ID || !APPOINTMENT_COLLECTION_ID ||
      !PATIENT_COLLECTION_ID || !DOCTOR_COLLECTION_ID || !APPOINTMENT_REQUESTS_TABLE) {
    return {
      success: false as const,
      error: "Appointment change requests are temporarily unavailable. Your current booking has not been changed. Please contact the clinic.",
    };
  }

  try {
    const values = parsed.data;
    const appointment = await tablesDB.getRow({
      databaseId: DATABASE_ID,
      tableId: APPOINTMENT_COLLECTION_ID,
      rowId: values.appointmentId,
    });

    if (appointment.userId !== account.$id) {
      return { success: false as const, error: "This appointment is not available." };
    }
    if (!["pending", "scheduled"].includes(String(appointment.status))) {
      return { success: false as const, error: "This appointment can no longer be changed." };
    }

    const currentSchedule = new Date(String(appointment.schedule));
    if (!Number.isFinite(currentSchedule.getTime()) || currentSchedule.getTime() <= Date.now()) {
      return { success: false as const, error: "An appointment that has started cannot be changed." };
    }

    const patientRows = await tablesDB.listRows({
      databaseId: DATABASE_ID,
      tableId: PATIENT_COLLECTION_ID,
      queries: [Query.equal("userId", [account.$id]), Query.limit(1)],
    });
    const patientRow = patientRows.rows[0];
    if (!patientRow) return { success: false as const, error: "Complete your patient profile before requesting a change." };

    let requestedSchedule: string | null = null;
    if (values.type === "reschedule") {
      if (!Number.isFinite(values.schedule.getTime()) || values.schedule.getTime() <= Date.now()) {
        return { success: false as const, error: "Choose a valid future appointment time." };
      }
      if (typeof appointment.doctorId !== "string" || !appointment.doctorId) {
        return { success: false as const, error: "Your appointment does not have an assigned doctor. Contact the clinic." };
      }
      const doctor = await findActiveDoctor(String(appointment.primaryPhysician || ""));
      if (!doctor.isValid || doctor.doctorId !== appointment.doctorId) {
        return { success: false as const, error: "The assigned doctor is no longer active. Contact the clinic." };
      }
      requestedSchedule = values.schedule.toISOString();
    }

    const request = await tablesDB.createRow({
      databaseId: DATABASE_ID,
      tableId: APPOINTMENT_REQUESTS_TABLE,
      rowId: ID.unique(),
      data: {
        patientUserId: account.$id,
        patientId: String(patientRow.$id),
        appointmentId: String(appointment.$id),
        doctorId: typeof appointment.doctorId === "string" ? appointment.doctorId : "",
        requestType: values.type,
        status: "pending",
        currentSchedule: currentSchedule.toISOString(),
        requestedSchedule,
        currentAppointmentStatus: String(appointment.status),
        reason: values.type === "cancel" ? values.cancellationReason : values.reason,
        pendingKey: String(appointment.$id),
        appointmentSnapshotUpdatedAt: String(appointment.$updatedAt || ""),
        reviewedByUserId: "",
        reviewedAt: null,
        reviewReason: "",
      },
    });

    const auditRecorded = await createCarePulseAuditEvent({
      actorUserId: account.$id,
      actorRole: "patient",
      action: values.type === "cancel" ? "appointment.cancellation_requested" : "appointment.reschedule_requested",
      resourceType: "appointment_change_request",
      resourceId: String(request.$id),
      patientId: String(patientRow.$id),
      summary: values.type === "cancel"
        ? "Patient submitted an appointment cancellation request."
        : "Patient submitted an appointment reschedule request.",
    });

    await createCarePulseNotification({
      recipientUserId: account.$id,
      recipientRole: "patient",
      type: "appointment_scheduled",
      title: values.type === "cancel" ? "Cancellation request submitted" : "Time-change request submitted",
      message: "Your request has been sent to the clinic for review. Your existing appointment remains unchanged until the clinic approves it.",
      resourceType: "appointment_change_request",
      resourceId: String(request.$id),
    });

    revalidatePath("/admin/appointments");
    revalidatePath("/patients/" + account.$id + "/dashboard/appointments");
    return {
      success: true as const,
      request: parseStringify(request),
      warning: auditRecorded ? undefined : "Your request was submitted, but its audit event needs administrator review.",
      message: "Your request was submitted. Your existing appointment remains unchanged while the clinic reviews it.",
    };
  } catch (error: unknown) {
    const appwriteError = error as { code?: number; type?: string };
    if (appwriteError?.code === 409) {
      return { success: false as const, error: "A change request is already awaiting clinic review." };
    }
    console.error("Patient appointment change request failed:", {
      code: appwriteError?.code,
      type: appwriteError?.type,
    });
    return {
      success: false as const,
      error: "The change request could not be submitted. Your existing appointment has not been changed.",
    };
  }
}
