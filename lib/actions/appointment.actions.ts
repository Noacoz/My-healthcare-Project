"use server";

import { revalidatePath } from "next/cache";
import { ID, Query } from "node-appwrite";
import { z } from "zod";

import { Doctors } from "@/constants";
import { requireAdmin, requirePatient } from "@/lib/auth";

import {
  APPOINTMENT_COLLECTION_ID,
  DATABASE_ID,
  DOCTOR_COLLECTION_ID,
  PATIENT_COLLECTION_ID,
  messaging,
  tablesDB,
} from "../appwrite.config";
import { parseStringify } from "../utils";

const SMS_NOTIFICATIONS_ENABLED: boolean = false;

function tableConfig(tableId: string | undefined) {
  if (!DATABASE_ID || !tableId) {
    throw new Error("Appointment storage is not configured.");
  }

  return {
    databaseId: DATABASE_ID,
    tableId,
  };
}

async function resolveDoctorAssignment(name: string) {
  if (!DATABASE_ID || !DOCTOR_COLLECTION_ID) {
    return { registryAvailable: false as const };
  }

  try {
    const result = await tablesDB.listRows({
      databaseId: DATABASE_ID,
      tableId: DOCTOR_COLLECTION_ID,
      queries: [
        Query.equal("name", [name]),
        Query.equal("isActive", [true]),
        Query.limit(2),
      ],
    });

    if (result.rows.length > 1) {
      throw new Error("AMBIGUOUS_DOCTOR_PROFILE");
    }

    return {
      registryAvailable: true as const,
      doctorId: result.rows[0]?.$id,
    };
  } catch (error: unknown) {
    if ((error as { code?: number })?.code === 404) {
      return { registryAvailable: false as const };
    }

    throw error;
  }
}

const createSchema = z.object({
  primaryPhysician: z.string().trim().min(2).max(255),
  schedule: z.coerce.date(),
  reason: z.string().trim().min(2).max(500),
  note: z.string().trim().max(2000).optional(),
}).strict();

const scheduleSchema = z.object({
  primaryPhysician: z.string().trim().min(2).max(255),
  schedule: z.coerce.date(),
}).strict();

const cancelSchema = z.object({
  cancellationReason: z.string().trim().min(2).max(500),
}).strict();

async function sendAppointmentSms(userId: string, content: string) {
  try {
    await messaging.createSms({
      messageId: ID.unique(),
      content,
      users: [userId],
    });
  } catch (error: unknown) {
    const appwriteError = error as { code?: number; type?: string };

    console.error("Appointment SMS delivery failed:", {
      code: appwriteError?.code,
      type: appwriteError?.type,
    });
  }
}

// A patient can create an appointment only for their own account.
export const createAppointment = async (input: CreateAppointmentParams) => {
  try {
    const account = await requirePatient();
    const values = createSchema.parse(input);

    if (!Doctors.some((doctor) => doctor.name === values.primaryPhysician)) {
      throw new Error("INVALID_PHYSICIAN");
    }

    const patientConfig = tableConfig(PATIENT_COLLECTION_ID);
    const appointmentConfig = tableConfig(APPOINTMENT_COLLECTION_ID);

    const patientRows = await tablesDB.listRows({
      ...patientConfig,
      queries: [
        Query.equal("userId", [account.$id]),
        Query.limit(1),
      ],
    });

    const patient = patientRows.rows[0];

    if (!patient?.$id) {
      throw new Error("PATIENT_PROFILE_REQUIRED");
    }

    const doctorAssignment = await resolveDoctorAssignment(
      values.primaryPhysician
    );

    if (
      doctorAssignment.registryAvailable &&
      !doctorAssignment.doctorId
    ) {
      throw new Error("DOCTOR_PROFILE_NOT_FOUND");
    }

    const data = {
      userId: account.$id,
      patient: patient.$id,
      primaryPhysician: values.primaryPhysician,
      schedule: values.schedule.toISOString(),
      reason: values.reason,
      status: "pending",
      ...(doctorAssignment.registryAvailable && doctorAssignment.doctorId
        ? { doctorId: doctorAssignment.doctorId }
        : {}),
      ...(values.note ? { note: values.note } : {}),
    };

    const created = await tablesDB.createRow({
      ...appointmentConfig,
      rowId: ID.unique(),
      data,
    });

    revalidatePath("/admin");
    return parseStringify(created);
  } catch (error: unknown) {
    const appwriteError = error as { code?: number; type?: string };

    console.error("Appointment creation failed:", {
      code: appwriteError?.code,
      type: appwriteError?.type,
      reason: error instanceof Error ? error.message : "UNKNOWN",
    });

    throw new Error("We could not create your appointment. Please try again.");
  }
};

// Only administrators can retrieve the dashboard appointment list.
// Patient relationship selection is deliberately restricted.
export const getRecentAppointmentList = async () => {
  try {
    await requireAdmin();

    const result = await tablesDB.listRows({
      ...tableConfig(APPOINTMENT_COLLECTION_ID),
      queries: [
        Query.orderDesc("$createdAt"),
        Query.limit(25),
        Query.select(["*", "patient.$id", "patient.name"]),
      ],
    });

    const countFor = async (status: string) => {
      const res = await tablesDB.listRows({
        ...tableConfig(APPOINTMENT_COLLECTION_ID),
        queries: [Query.equal("status", [status]), Query.limit(1)],
      });
      return res.total;
    };

    let scheduledCount: number;
    let pendingCount: number;
    let cancelledCount: number;
    let countsAreRecentSample = false;

    try {
      [scheduledCount, pendingCount, cancelledCount] = await Promise.all([
        countFor("scheduled"),
        countFor("pending"),
        countFor("cancelled"),
      ]);
    } catch (countError: unknown) {
      const queryError = countError as { code?: number; type?: string };

      if (queryError?.code !== 400) throw countError;

      const sampleCounts = result.rows.reduce(
        (counts, appointment) => {
          if (appointment.status === "scheduled") counts.scheduled += 1;
          if (appointment.status === "pending") counts.pending += 1;
          if (appointment.status === "cancelled") counts.cancelled += 1;
          return counts;
        },
        { scheduled: 0, pending: 0, cancelled: 0 }
      );

      scheduledCount = sampleCounts.scheduled;
      pendingCount = sampleCounts.pending;
      cancelledCount = sampleCounts.cancelled;
      countsAreRecentSample = true;
    }

    return parseStringify({
      totalCount: result.total,
      scheduledCount,
      pendingCount,
      cancelledCount,
      countsAreRecentSample,
      documents: result.rows,
    });
  } catch (error: unknown) {
    const appwriteError = error as { code?: number; type?: string };

    console.error("Admin appointment listing failed:", {
      code: appwriteError?.code,
      type: appwriteError?.type,
    });

    throw new Error("Appointments could not be retrieved.");
  }
};

// Only administrators can schedule or cancel appointments.
// The recipient is read from the stored appointment, never from the browser.
export const updateAppointment = async (input: UpdateAppointmentParams) => {
  try {
    await requireAdmin();

    if (
      !input ||
      typeof input.appointmentId !== "string" ||
      !input.appointmentId.trim()
    ) {
      throw new Error("INVALID_APPOINTMENT_ID");
    }

    const config = tableConfig(APPOINTMENT_COLLECTION_ID);

    const existing = await tablesDB.getRow({
      ...config,
      rowId: input.appointmentId,
    });

    if (!["pending", "scheduled"].includes(String(existing.status))) {
      throw new Error("INVALID_STATUS_TRANSITION");
    }

    let data: Record<string, string>;
    let smsMessage: string;

    if (input.type === "schedule") {
      const values = scheduleSchema.parse(input.appointment);

      if (!Doctors.some((doctor) => doctor.name === values.primaryPhysician)) {
        throw new Error("INVALID_PHYSICIAN");
      }

      const doctorAssignment = await resolveDoctorAssignment(
        values.primaryPhysician
      );

      if (
        doctorAssignment.registryAvailable &&
        !doctorAssignment.doctorId
      ) {
        throw new Error("DOCTOR_PROFILE_NOT_FOUND");
      }

      data = {
        primaryPhysician: values.primaryPhysician,
        schedule: values.schedule.toISOString(),
        status: "scheduled",
        ...(doctorAssignment.registryAvailable && doctorAssignment.doctorId
          ? { doctorId: doctorAssignment.doctorId }
          : {}),
      };

      smsMessage =
        `CarePulse: Your appointment is scheduled for ` +
        `${values.schedule.toISOString()} (UTC) with Dr. ${values.primaryPhysician}.`;
    } else if (input.type === "cancel") {
      const values = cancelSchema.parse(input.appointment);

      data = {
        status: "cancelled",
        cancellationReason: values.cancellationReason,
      };

      smsMessage =
        `CarePulse: Your appointment has been cancelled. ` +
        `Reason: ${values.cancellationReason}.`;
    } else {
      throw new Error("INVALID_UPDATE_TYPE");
    }

    const updated = await tablesDB.updateRow({
      ...config,
      rowId: input.appointmentId,
      data,
    });

    const recipient =
      typeof existing.userId === "string" ? existing.userId : "";

    if (recipient && SMS_NOTIFICATIONS_ENABLED) {
      await sendAppointmentSms(recipient, smsMessage);
    }

    revalidatePath("/admin");
    return parseStringify(updated);
  } catch (error: unknown) {
    const appwriteError = error as { code?: number; type?: string };

    console.error("Appointment update failed:", {
      code: appwriteError?.code,
      type: appwriteError?.type,
      reason: error instanceof Error ? error.message : "UNKNOWN",
    });

    throw new Error("The appointment could not be updated.");
  }
};

// Patient retrieval is restricted to the authenticated patient's own row.
export const getAppointment = async (appointmentId: string) => {
  let patient;
  try {
    patient = await requirePatient();
  } catch {
    return null;
  }

  if (typeof appointmentId !== "string" || !appointmentId.trim()) {
    return null;
  }

  try {
    const appointment = await tablesDB.getRow({
      ...tableConfig(APPOINTMENT_COLLECTION_ID),
      rowId: appointmentId,
    });

    if (appointment.userId !== patient.$id) {
      return null;
    }

    return parseStringify(appointment);
  } catch (error: unknown) {
    const appwriteError = error as { code?: number; type?: string };

    if (appwriteError?.code === 404) {
      return null;
    }

    console.error("Appointment retrieval failed:", {
      code: appwriteError?.code,
      type: appwriteError?.type,
    });

    throw new Error("The appointment could not be retrieved.");
  }
};