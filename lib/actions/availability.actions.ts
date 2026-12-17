"use server";

import { revalidatePath } from "next/cache";
import { ID, Query } from "node-appwrite";
import { z } from "zod";

import {
  APPOINTMENT_COLLECTION_ID,
  AVAILABILITY_COLLECTION_ID,
  DATABASE_ID,
  DOCTOR_COLLECTION_ID,
  tablesDB,
} from "@/lib/appwrite.config";
import { requireAdminPermission, requireDoctor, requirePatient } from "@/lib/auth";
import { generateBookableSlots } from "@/lib/availability-slots";
import { getClinicSchedulingRules } from "@/lib/clinic-scheduling-rules";
import { findActiveDoctor } from "@/lib/doctor-directory";
import { createCarePulseAuditEvent } from "@/lib/server/operations";
import { parseStringify } from "@/lib/utils";

const windowSchema = z.object({
  startAt: z.coerce.date(),
  endAt: z.coerce.date(),
  note: z.string().trim().max(250).optional(),
}).strict();

async function getDoctorProfile(userId: string) {
  const result = await tablesDB.listRows({
    databaseId: DATABASE_ID!,
    tableId: DOCTOR_COLLECTION_ID!,
    queries: [
      Query.equal("userId", [userId]),
      Query.equal("isActive", [true]),
      Query.limit(1),
    ],
  });

  return result.rows[0] ?? null;
}

function requireAvailabilityConfig() {
  if (!DATABASE_ID || !AVAILABILITY_COLLECTION_ID || !DOCTOR_COLLECTION_ID) {
    throw new Error("AVAILABILITY_SCHEMA_NOT_READY");
  }
}

type AvailabilityValidationRow = { $id: string; status?: string; startAt?: string | Date; endAt?: string | Date; schedule?: string | Date; durationMinutes?: number | string };

async function listValidationRows(tableId: string, filters: string[]): Promise<AvailabilityValidationRow[]> {
  const rows: Awaited<ReturnType<typeof tablesDB.listRows>>["rows"] = [];
  let total = 0;
  for (let offset = 0; offset < 5000; offset += 500) {
    const page = await tablesDB.listRows({
      databaseId: DATABASE_ID!,
      tableId,
      queries: [...filters, Query.orderAsc("$id"), Query.limit(500), ...(offset ? [Query.offset(offset)] : [])],
    });
    rows.push(...page.rows);
    total = page.total;
    if (rows.length >= total) return rows as unknown as AvailabilityValidationRow[];
    if (page.rows.length < 500) break;
  }
  if (rows.length < total) throw new Error("AVAILABILITY_VALIDATION_LIMIT_EXCEEDED");
  return rows as unknown as AvailabilityValidationRow[];
}

export async function getDoctorAvailability() {
  try {
    const account = await requireDoctor();
    requireAvailabilityConfig();

    const profile = await getDoctorProfile(account.$id);

    if (!profile) {
      throw new Error("DOCTOR_PROFILE_INACTIVE");
    }

    const result = await tablesDB.listRows({
      databaseId: DATABASE_ID!,
      tableId: AVAILABILITY_COLLECTION_ID!,
      queries: [
        Query.equal("doctorId", [String(profile.$id)]),
        Query.orderAsc("startAt"),
        Query.limit(500),
      ],
    });

    return {
      ready: true as const,
      windows: parseStringify(result.rows),
    };
  } catch (error: unknown) {
    const appwriteError = error as { code?: number; type?: string };

    if (
      error instanceof Error &&
      error.message === "AVAILABILITY_SCHEMA_NOT_READY"
    ) {
      return {
        ready: false as const,
        windows: [],
        reason: "Doctor availability will be available after the operations schema is provisioned.",
      };
    }

    if (appwriteError?.code === 400 || appwriteError?.code === 404) {
      return {
        ready: false as const,
        windows: [],
        reason: "Doctor availability is waiting for the Appwrite operations migration and indexes.",
      };
    }

    if (
      error instanceof Error &&
      ["UNAUTHORIZED", "FORBIDDEN", "DOCTOR_PROFILE_INACTIVE"].includes(error.message)
    ) {
      throw new Error("Your doctor session is not authorised.");
    }

    console.error("Doctor availability lookup failed:", {
      code: appwriteError?.code,
      type: appwriteError?.type,
    });

    return {
      ready: false as const,
      windows: [],
      reason: "Availability could not be retrieved right now.",
    };
  }
}

export async function createDoctorAvailability(input: unknown) {
  try {
    const account = await requireDoctor();
    requireAvailabilityConfig();

    const parsed = windowSchema.safeParse(input);

    if (!parsed.success) {
      return {
        success: false as const,
        error: "Enter a valid availability start and end time.",
      };
    }

    const values = parsed.data;

    if (
      !Number.isFinite(values.startAt.getTime()) ||
      !Number.isFinite(values.endAt.getTime()) ||
      values.startAt.getTime() <= Date.now() ||
      values.endAt.getTime() <= values.startAt.getTime() ||
      values.endAt.getTime() - values.startAt.getTime() > 12 * 60 * 60 * 1000
    ) {
      return {
        success: false as const,
        error: "Availability must start in the future and last no more than 12 hours.",
      };
    }

    const profile = await getDoctorProfile(account.$id);

    if (!profile) {
      throw new Error("DOCTOR_PROFILE_INACTIVE");
    }

    const existing = { rows: await listValidationRows(AVAILABILITY_COLLECTION_ID!, [Query.equal("doctorId", [String(profile.$id)])]) };

    const newStart = values.startAt.getTime();
    const newEnd = values.endAt.getTime();
    const overlap = existing.rows.some((window) => {
      if (window.status === "cancelled") return false;

      const start = new Date(String(window.startAt)).getTime();
      const end = new Date(String(window.endAt)).getTime();

      return start < newEnd && newStart < end;
    });

    if (overlap) {
      return {
        success: false as const,
        error: "This availability window overlaps an existing availability or block.",
      };
    }

    const row = await tablesDB.createRow({
      databaseId: DATABASE_ID!,
      tableId: AVAILABILITY_COLLECTION_ID!,
      rowId: ID.unique(),
      data: {
        doctorId: String(profile.$id),
        createdByUserId: account.$id,
        startAt: values.startAt.toISOString(),
        endAt: values.endAt.toISOString(),
        status: "available",
        note: values.note || "",
      },
    });

    await createCarePulseAuditEvent({
      actorUserId: account.$id,
      actorRole: "doctor",
      action: "doctor_availability.created",
      resourceType: "doctor_availability",
      resourceId: String(row.$id),
      summary: "Doctor published an availability window.",
    });

    revalidatePath("/doctor");
    revalidatePath("/admin/doctors");

    return {
      success: true as const,
      window: parseStringify(row),
    };
  } catch (error: unknown) {
    const appwriteError = error as { code?: number; type?: string };

    if (appwriteError?.code === 404 || error instanceof z.ZodError) {
      return {
        success: false as const,
        error: "Availability is not ready. Ask an administrator to complete the operations schema migration.",
      };
    }

    if (
      error instanceof Error &&
      ["UNAUTHORIZED", "FORBIDDEN", "DOCTOR_PROFILE_INACTIVE"].includes(error.message)
    ) {
      return {
        success: false as const,
        error: "Your doctor account is not authorised to manage availability.",
      };
    }

    console.error("Doctor availability creation failed:", {
      code: appwriteError?.code,
      type: appwriteError?.type,
    });

    return {
      success: false as const,
      error: "The availability window could not be saved.",
    };
  }
}

export async function cancelDoctorAvailability(windowId: string) {
  try {
    const account = await requireDoctor();
    requireAvailabilityConfig();

    if (typeof windowId !== "string" || !windowId.trim() || windowId.length > 36) {
      return {
        success: false as const,
        error: "Invalid availability window.",
      };
    }

    const profile = await getDoctorProfile(account.$id);

    if (!profile) {
      throw new Error("DOCTOR_PROFILE_INACTIVE");
    }

    const row = await tablesDB.getRow({
      databaseId: DATABASE_ID!,
      tableId: AVAILABILITY_COLLECTION_ID!,
      rowId: windowId,
    });

    if (
      row.doctorId !== profile.$id ||
      !["available", "unavailable"].includes(String(row.status)) ||
      new Date(String(row.startAt)).getTime() <= Date.now()
    ) {
      return {
        success: false as const,
        error: "This availability window can no longer be cancelled.",
      };
    }

    const appointments = { rows: await listValidationRows(APPOINTMENT_COLLECTION_ID!, [
      Query.equal("doctorId", [String(profile.$id)]),
      Query.equal("status", ["pending", "scheduled"]),
    ]) };

    const windowStart = new Date(String(row.startAt)).getTime();
    const windowEnd = new Date(String(row.endAt)).getTime();
    const hasAppointment = appointments.rows.some((appointment) => {
      const appointmentStart = new Date(String(appointment.schedule)).getTime();
      const storedDuration = Number(appointment.durationMinutes);
      const duration =
        Number.isInteger(storedDuration) &&
        storedDuration >= 5 &&
        storedDuration <= 480
          ? storedDuration
          : 30;
      const appointmentEnd = appointmentStart + duration * 60 * 1000;
      return appointmentStart < windowEnd && windowStart < appointmentEnd;
    });

    if (hasAppointment) {
      return {
        success: false as const,
        error: "This window contains an active appointment. Reschedule the appointment before cancelling availability.",
      };
    }

    const updated = await tablesDB.updateRow({
      databaseId: DATABASE_ID!,
      tableId: AVAILABILITY_COLLECTION_ID!,
      rowId: windowId,
      data: { status: "cancelled" },
    });

    await createCarePulseAuditEvent({
      actorUserId: account.$id,
      actorRole: "doctor",
      action: "doctor_availability.cancelled",
      resourceType: "doctor_availability",
      resourceId: String(updated.$id),
      summary: "Doctor cancelled a future availability window.",
    });

    revalidatePath("/doctor");
    revalidatePath("/admin/doctors");

    return { success: true as const };
  } catch (error: unknown) {
    const appwriteError = error as { code?: number; type?: string };
    console.error("Doctor availability cancellation failed:", {
      code: appwriteError?.code,
      type: appwriteError?.type,
    });

    return {
      success: false as const,
      error: "The availability window could not be cancelled.",
    };
  }
}

export async function blockDoctorAvailability(input: unknown) {
  try {
    const account = await requireDoctor();
    requireAvailabilityConfig();

    const parsed = windowSchema.safeParse(input);

    if (!parsed.success) {
      return {
        success: false as const,
        error: "Enter a valid block start and end time.",
      };
    }

    const values = parsed.data;

    if (
      values.startAt.getTime() <= Date.now() ||
      values.endAt.getTime() <= values.startAt.getTime() ||
      values.endAt.getTime() - values.startAt.getTime() > 12 * 60 * 60 * 1000
    ) {
      return {
        success: false as const,
        error: "A time-off block must start in the future and last no more than 12 hours.",
      };
    }

    const profile = await getDoctorProfile(account.$id);

    if (!profile) {
      throw new Error("DOCTOR_PROFILE_INACTIVE");
    }

    const appointments = { rows: await listValidationRows(APPOINTMENT_COLLECTION_ID!, [
      Query.equal("doctorId", [String(profile.$id)]),
      Query.equal("status", ["pending", "scheduled"]),
    ]) };

    const start = values.startAt.getTime();
    const end = values.endAt.getTime();
    const conflicts = appointments.rows.some((appointment) => {
      const appointmentStart = new Date(String(appointment.schedule)).getTime();
      const storedDuration = Number(appointment.durationMinutes);
      const duration =
        Number.isInteger(storedDuration) &&
        storedDuration >= 5 &&
        storedDuration <= 480
          ? storedDuration
          : 30;
      const appointmentEnd = appointmentStart + duration * 60 * 1000;
      return appointmentStart < end && start < appointmentEnd;
    });

    if (conflicts) {
      return {
        success: false as const,
        error: "This period contains an active appointment. Reschedule it before blocking the time.",
      };
    }

    const row = await tablesDB.createRow({
      databaseId: DATABASE_ID!,
      tableId: AVAILABILITY_COLLECTION_ID!,
      rowId: ID.unique(),
      data: {
        doctorId: String(profile.$id),
        createdByUserId: account.$id,
        startAt: values.startAt.toISOString(),
        endAt: values.endAt.toISOString(),
        status: "unavailable",
        note: values.note || "Doctor time off",
      },
    });

    await createCarePulseAuditEvent({
      actorUserId: account.$id,
      actorRole: "doctor",
      action: "doctor_availability.blocked",
      resourceType: "doctor_availability",
      resourceId: String(row.$id),
      summary: "Doctor blocked a future period of availability.",
    });

    revalidatePath("/doctor");
    revalidatePath("/admin/doctors");

    return { success: true as const, window: parseStringify(row) };
  } catch (error: unknown) {
    const appwriteError = error as { code?: number; type?: string };

    if (
      error instanceof Error &&
      ["UNAUTHORIZED", "FORBIDDEN", "DOCTOR_PROFILE_INACTIVE"].includes(error.message)
    ) {
      return {
        success: false as const,
        error: "Your doctor account is not authorised to block availability.",
      };
    }

    console.error("Doctor availability block failed:", {
      code: appwriteError?.code,
      type: appwriteError?.type,
    });

    return {
      success: false as const,
      error: "The time-off block could not be saved.",
    };
  }
}

export async function getDoctorBookableAvailability(doctorName: string, durationMinutes = 30) {
  const account = await requirePatient();

  if (typeof doctorName !== "string" || !doctorName.trim() || doctorName.length > 255) {
    return { ready: false as const, windows: [], reason: "Select a doctor to view published appointment slots." };
  }
  if (!Number.isInteger(durationMinutes) || durationMinutes < 5 || durationMinutes > 480) {
    return { ready: false as const, windows: [], reason: "Select a valid appointment service first." };
  }

  const doctor = await findActiveDoctor(doctorName);
  if (!doctor.isValid || !doctor.doctorId) {
    return { ready: false as const, windows: [], reason: "This doctor is not currently available for online booking." };
  }

  try {
    requireAvailabilityConfig();
    const rules = await getClinicSchedulingRules();
    const [availabilityResult, doctorAppointments, patientAppointments] = await Promise.all([
      tablesDB.listRows({
        databaseId: DATABASE_ID!,
        tableId: AVAILABILITY_COLLECTION_ID!,
        queries: [Query.equal("doctorId", [doctor.doctorId]), Query.limit(500)],
      }),
      tablesDB.listRows({
        databaseId: DATABASE_ID!,
        tableId: APPOINTMENT_COLLECTION_ID!,
        queries: [Query.equal("doctorId", [doctor.doctorId]), Query.equal("status", ["pending", "scheduled"]), Query.limit(500)],
      }),
      tablesDB.listRows({
        databaseId: DATABASE_ID!,
        tableId: APPOINTMENT_COLLECTION_ID!,
        queries: [Query.equal("userId", [account.$id]), Query.equal("status", ["pending", "scheduled"]), Query.limit(500)],
      }),
    ]);

    if (availabilityResult.total > availabilityResult.rows.length ||
        doctorAppointments.total > doctorAppointments.rows.length ||
        patientAppointments.total > patientAppointments.rows.length) {
      return {
        ready: false as const,
        windows: [],
        reason: "The schedule is too large to verify safely in one booking lookup. Contact the clinic to book without risking a conflicting slot.",
      };
    }

    const windows = availabilityResult.rows;
    const generated = generateBookableSlots({
      availableWindows: windows.filter(window => window.status === "available") as unknown as Array<{ $id: string; startAt: string; endAt: string }>,
      unavailableWindows: windows.filter(window => window.status === "unavailable") as unknown as Array<{ $id: string; startAt: string; endAt: string }>,
      doctorAppointments: doctorAppointments.rows as unknown as Array<{ $id: string; schedule: string; durationMinutes?: number }>,
      patientAppointments: patientAppointments.rows as unknown as Array<{ $id: string; schedule: string; durationMinutes?: number }>,
      timezone: rules.timezone,
      durationMinutes,
      rules,
      now: Date.now(),
      maxSlots: 200,
    });

    return {
      ready: true as const,
      windows: generated.slots,
      truncated: generated.truncated,
      reason: generated.slots.length ? undefined : "No appointment slots match this service, the doctor's published hours and current clinic rules. Try another doctor or date.",
    };
  } catch (error: unknown) {
    const appwriteError = error as { code?: number; type?: string };
    if (appwriteError?.code === 400 || appwriteError?.code === 404) {
      return { ready: false as const, windows: [], reason: "Online availability is not fully provisioned. Contact the clinic to book." };
    }
    console.error("Patient availability lookup failed:", { code: appwriteError?.code, type: appwriteError?.type });
    return { ready: false as const, windows: [], reason: "Doctor availability could not be retrieved right now." };
  }
}

export async function getAvailabilityDirectory() {
  await requireAdminPermission("scheduling:manage");
  requireAvailabilityConfig();

  const result = await tablesDB.listRows({
    databaseId: DATABASE_ID!,
    tableId: AVAILABILITY_COLLECTION_ID!,
    queries: [
      Query.orderAsc("startAt"),
      Query.limit(100),
    ],
  });

  return parseStringify(result.rows);
}
