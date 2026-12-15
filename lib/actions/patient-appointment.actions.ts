"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import {
  APPOINTMENT_COLLECTION_ID,
  DATABASE_ID,
  tablesDB,
} from "@/lib/appwrite.config";
import { requirePatient } from "@/lib/auth";
import { parseStringify } from "@/lib/utils";

const updateSchema = z.discriminatedUnion("type", [
  z.object({
    appointmentId: z.string().min(1),
    type: z.literal("reschedule"),
    schedule: z.coerce.date(),
  }).strict(),
  z.object({
    appointmentId: z.string().min(1),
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

export async function updatePatientAppointment(
  input: PatientAppointmentUpdate
) {
  try {
    const account = await requirePatient();

    if (!DATABASE_ID || !APPOINTMENT_COLLECTION_ID) {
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

    let data: Record<string, string>;

    if (values.type === "reschedule") {
      if (
        !Number.isFinite(values.schedule.getTime()) ||
        values.schedule.getTime() <= Date.now()
      ) {
        throw new Error("INVALID_NEW_SCHEDULE");
      }

      data = { schedule: values.schedule.toISOString() };
    } else {
      data = {
        status: "cancelled",
        cancellationReason: values.cancellationReason,
      };
    }

    const updated = await tablesDB.updateRow({
      ...config,
      rowId: values.appointmentId,
      data,
    });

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
      ].includes(error.message)
    ) {
      throw new Error("This appointment can no longer be changed.");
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
