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
import { isAppointmentScheduleLockServiceReady, withAppointmentScheduleLocks } from "@/lib/server/appointment-schedule-locks";
import { createCarePulseAuditEvent } from "@/lib/server/operations";
import { parseStringify } from "@/lib/utils";
import { hasActiveWaitlistOfferOverlap } from "@/lib/waitlist-scheduling-logic";

const WAITLIST_TABLE = "appointment_waitlist";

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

type AvailabilityValidationRow = {
  $id: string;
  status?: string;
  startAt?: string | Date;
  endAt?: string | Date;
  schedule?: string | Date;
  durationMinutes?: number | string;
  offeredSchedule?: string | Date;
  offerExpiresAt?: string | Date;
};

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
      return { success: false as const, error: "Enter a valid availability start and end time." };
    }

    const values = parsed.data;
    const durationMs = values.endAt.getTime() - values.startAt.getTime();
    if (!Number.isFinite(values.startAt.getTime()) ||
        !Number.isFinite(values.endAt.getTime()) ||
        values.startAt.getTime() <= Date.now() ||
        durationMs <= 0 ||
        durationMs > 12 * 60 * 60 * 1000) {
      return { success: false as const, error: "Availability must start in the future and last no more than 12 hours." };
    }

    const profile = await getDoctorProfile(account.$id);
    if (!profile?.$id) throw new Error("DOCTOR_PROFILE_INACTIVE");

    const databaseId = DATABASE_ID!;
    const availabilityTableId = AVAILABILITY_COLLECTION_ID!;
    const schedulingRules = await getClinicSchedulingRules();
    const durationMinutes = Math.max(5, Math.ceil(durationMs / 60_000));
    const rowId = ID.unique();

    const row = await withAppointmentScheduleLocks({
      doctorId: String(profile.$id),
      schedule: values.startAt,
      durationMinutes,
      timeZone: schedulingRules.timezone,
      doctorBufferMinutes: schedulingRules.bufferMinutes,
    }, async transactionId => {
      const existing = await listValidationRows(availabilityTableId, [
        Query.equal("doctorId", [String(profile.$id)]),
      ]);

      const newStart = values.startAt.getTime();
      const newEnd = values.endAt.getTime();
      const overlap = existing.some(window => {
        if (window.status === "cancelled") return false;
        const start = new Date(String(window.startAt)).getTime();
        const end = new Date(String(window.endAt)).getTime();
        return start < newEnd && newStart < end;
      });
      if (overlap) throw new Error("AVAILABILITY_WINDOW_OVERLAP");

      return tablesDB.createRow({
        databaseId,
        tableId: availabilityTableId,
        rowId,
        transactionId,
        data: {
          doctorId: String(profile.$id),
          createdByUserId: account.$id,
          startAt: values.startAt.toISOString(),
          endAt: values.endAt.toISOString(),
          status: "available",
          note: values.note || "",
        },
      });
    });

    const auditRecorded = await createCarePulseAuditEvent({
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
      warning: auditRecorded ? undefined : "The availability window was saved, but the administrator activity log could not be updated.",
    };
  } catch (error: unknown) {
    const appwriteError = error as { code?: number; type?: string };
    if (error instanceof Error && error.message === "AVAILABILITY_WINDOW_OVERLAP") {
      return { success: false as const, error: "This availability window overlaps an existing availability or block." };
    }
    if (error instanceof Error && error.message === "APPOINTMENT_SCHEDULE_CONFLICT") {
      return { success: false as const, error: "Another booking or availability change happened at the same time. Refresh your calendar and try again." };
    }
    if (appwriteError?.code === 404 || error instanceof z.ZodError) {
      return { success: false as const, error: "Availability is not ready. Ask an administrator to complete the operations schema migration." };
    }
    if (error instanceof Error &&
        ["UNAUTHORIZED", "FORBIDDEN", "DOCTOR_PROFILE_INACTIVE"].includes(error.message)) {
      return { success: false as const, error: "Your doctor account is not authorised to manage availability." };
    }

    console.error("Doctor availability creation failed:", {
      code: appwriteError?.code,
      type: appwriteError?.type,
    });
    return { success: false as const, error: "The availability window could not be saved." };
  }
}

export async function cancelDoctorAvailability(windowId: string) {
  try {
    const account = await requireDoctor();
    requireAvailabilityConfig();

    if (typeof windowId !== "string" || !windowId.trim() || windowId.length > 36) {
      return { success: false as const, error: "Invalid availability window." };
    }

    const profile = await getDoctorProfile(account.$id);
    if (!profile?.$id) throw new Error("DOCTOR_PROFILE_INACTIVE");

    const databaseId = DATABASE_ID!;
    const availabilityTableId = AVAILABILITY_COLLECTION_ID!;
    const appointmentTableId = APPOINTMENT_COLLECTION_ID!;
    const initial = await tablesDB.getRow({
      databaseId,
      tableId: availabilityTableId,
      rowId: windowId,
    });

    if (initial.doctorId !== profile.$id ||
        !["available", "unavailable"].includes(String(initial.status)) ||
        new Date(String(initial.startAt)).getTime() <= Date.now()) {
      return { success: false as const, error: "This availability window can no longer be cancelled." };
    }

    const startAt = new Date(String(initial.startAt));
    const endAt = new Date(String(initial.endAt));
    const durationMs = endAt.getTime() - startAt.getTime();
    if (!Number.isFinite(durationMs) || durationMs <= 0 || durationMs > 12 * 60 * 60 * 1000) {
      return { success: false as const, error: "The stored availability window is invalid. Contact the clinic administrator." };
    }
    const rules = await getClinicSchedulingRules();
    const durationMinutes = Math.max(5, Math.ceil(durationMs / 60_000));

    const updated = await withAppointmentScheduleLocks({
      doctorId: String(profile.$id),
      schedule: startAt,
      durationMinutes,
      timeZone: rules.timezone,
      doctorBufferMinutes: rules.bufferMinutes,
    }, async transactionId => {
      const row = await tablesDB.getRow({
        databaseId,
        tableId: availabilityTableId,
        rowId: windowId,
        transactionId,
      });

      if (row.doctorId !== profile.$id ||
          !["available", "unavailable"].includes(String(row.status)) ||
          new Date(String(row.startAt)).getTime() <= Date.now() ||
          new Date(String(row.startAt)).getTime() !== startAt.getTime() ||
          new Date(String(row.endAt)).getTime() !== endAt.getTime()) {
        throw new Error("AVAILABILITY_WINDOW_NOT_CANCELLABLE");
      }

      const [appointments, activeOffers] = await Promise.all([
        listValidationRows(appointmentTableId, [
          Query.equal("doctorId", [String(profile.$id)]),
          Query.equal("status", ["pending", "scheduled"]),
        ]),
        listValidationRows(WAITLIST_TABLE, [
          Query.equal("doctorId", [String(profile.$id)]),
          Query.equal("status", ["offered"]),
        ]),
      ]);
      const windowStart = startAt.getTime();
      const windowEnd = endAt.getTime();
      const bufferMs = rules.bufferMinutes * 60 * 1000;
      const hasAppointment = appointments.some(appointment => {
        const appointmentStart = new Date(String(appointment.schedule)).getTime();
        const storedDuration = Number(appointment.durationMinutes);
        const appointmentDuration = Number.isInteger(storedDuration) && storedDuration >= 5 && storedDuration <= 480
          ? storedDuration
          : 30;
        const appointmentEnd = appointmentStart + appointmentDuration * 60 * 1000;
        return appointmentStart < windowEnd + bufferMs &&
          windowStart - bufferMs < appointmentEnd;
      });
      const hasWaitlistOffer = hasActiveWaitlistOfferOverlap(
        activeOffers,
        windowStart,
        windowEnd,
        rules.bufferMinutes,
      );

      if (hasAppointment || hasWaitlistOffer) throw new Error("AVAILABILITY_WINDOW_HAS_BOOKING");

      return tablesDB.updateRow({
        databaseId,
        tableId: availabilityTableId,
        rowId: windowId,
        transactionId,
        data: { status: "cancelled" },
      });
    });

    const auditRecorded = await createCarePulseAuditEvent({
      actorUserId: account.$id,
      actorRole: "doctor",
      action: "doctor_availability.cancelled",
      resourceType: "doctor_availability",
      resourceId: String(updated.$id),
      summary: "Doctor cancelled a future availability window.",
    });

    revalidatePath("/doctor");
    revalidatePath("/admin/doctors");
    return {
      success: true as const,
      warning: auditRecorded ? undefined : "The availability change was saved, but the administrator activity log could not be updated.",
    };
  } catch (error: unknown) {
    const appwriteError = error as { code?: number; type?: string };
    if (error instanceof Error && error.message === "AVAILABILITY_WINDOW_NOT_CANCELLABLE") {
      return { success: false as const, error: "This availability window changed and can no longer be cancelled. Refresh your calendar." };
    }
    if (error instanceof Error && error.message === "AVAILABILITY_WINDOW_HAS_BOOKING") {
      return { success: false as const, error: "This window contains an active appointment or waitlist hold. Reschedule the appointment or let the offer expire before cancelling availability." };
    }
    if (error instanceof Error && error.message === "APPOINTMENT_SCHEDULE_CONFLICT") {
      return { success: false as const, error: "A booking or availability change happened at the same time. Refresh your calendar and try again." };
    }

    console.error("Doctor availability cancellation failed:", {
      code: appwriteError?.code,
      type: appwriteError?.type,
    });
    return { success: false as const, error: "The availability window could not be cancelled." };
  }
}

export async function blockDoctorAvailability(input: unknown) {
  try {
    const account = await requireDoctor();
    requireAvailabilityConfig();

    const parsed = windowSchema.safeParse(input);
    if (!parsed.success) {
      return { success: false as const, error: "Enter a valid block start and end time." };
    }

    const values = parsed.data;
    const durationMs = values.endAt.getTime() - values.startAt.getTime();
    if (!Number.isFinite(values.startAt.getTime()) ||
        !Number.isFinite(values.endAt.getTime()) ||
        values.startAt.getTime() <= Date.now() ||
        durationMs <= 0 ||
        durationMs > 12 * 60 * 60 * 1000) {
      return { success: false as const, error: "A time-off block must start in the future and last no more than 12 hours." };
    }

    const profile = await getDoctorProfile(account.$id);
    if (!profile?.$id) throw new Error("DOCTOR_PROFILE_INACTIVE");

    const databaseId = DATABASE_ID!;
    const availabilityTableId = AVAILABILITY_COLLECTION_ID!;
    const appointmentTableId = APPOINTMENT_COLLECTION_ID!;
    const rules = await getClinicSchedulingRules();
    const durationMinutes = Math.max(5, Math.ceil(durationMs / 60_000));
    const rowId = ID.unique();

    const row = await withAppointmentScheduleLocks({
      doctorId: String(profile.$id),
      schedule: values.startAt,
      durationMinutes,
      timeZone: rules.timezone,
      doctorBufferMinutes: rules.bufferMinutes,
    }, async transactionId => {
      const [appointments, activeOffers] = await Promise.all([
        listValidationRows(appointmentTableId, [
          Query.equal("doctorId", [String(profile.$id)]),
          Query.equal("status", ["pending", "scheduled"]),
        ]),
        listValidationRows(WAITLIST_TABLE, [
          Query.equal("doctorId", [String(profile.$id)]),
          Query.equal("status", ["offered"]),
        ]),
      ]);
      const start = values.startAt.getTime();
      const end = values.endAt.getTime();
      const bufferMs = rules.bufferMinutes * 60 * 1000;
      const conflicts = appointments.some(appointment => {
        const appointmentStart = new Date(String(appointment.schedule)).getTime();
        const storedDuration = Number(appointment.durationMinutes);
        const appointmentDuration = Number.isInteger(storedDuration) && storedDuration >= 5 && storedDuration <= 480
          ? storedDuration
          : 30;
        const appointmentEnd = appointmentStart + appointmentDuration * 60 * 1000;
        return appointmentStart < end + bufferMs &&
          start - bufferMs < appointmentEnd;
      });
      const waitlistConflict = hasActiveWaitlistOfferOverlap(
        activeOffers,
        start,
        end,
        rules.bufferMinutes,
      );

      if (conflicts || waitlistConflict) throw new Error("AVAILABILITY_BLOCK_HAS_BOOKING");

      return tablesDB.createRow({
        databaseId,
        tableId: availabilityTableId,
        rowId,
        transactionId,
        data: {
          doctorId: String(profile.$id),
          createdByUserId: account.$id,
          startAt: values.startAt.toISOString(),
          endAt: values.endAt.toISOString(),
          status: "unavailable",
          note: values.note || "Doctor time off",
        },
      });
    });

    const auditRecorded = await createCarePulseAuditEvent({
      actorUserId: account.$id,
      actorRole: "doctor",
      action: "doctor_availability.blocked",
      resourceType: "doctor_availability",
      resourceId: String(row.$id),
      summary: "Doctor blocked a future period of availability.",
    });

    revalidatePath("/doctor");
    revalidatePath("/admin/doctors");
    return {
      success: true as const,
      window: parseStringify(row),
      warning: auditRecorded ? undefined : "The time-off block was saved, but the administrator activity log could not be updated.",
    };
  } catch (error: unknown) {
    const appwriteError = error as { code?: number; type?: string };
    if (error instanceof Error && error.message === "AVAILABILITY_BLOCK_HAS_BOOKING") {
      return { success: false as const, error: "This period contains an active appointment or waitlist hold. Reschedule the appointment or let the offer expire before blocking the time." };
    }
    if (error instanceof Error && error.message === "APPOINTMENT_SCHEDULE_CONFLICT") {
      return { success: false as const, error: "A booking or availability change happened at the same time. Refresh your calendar and try again." };
    }
    if (error instanceof Error &&
        ["UNAUTHORIZED", "FORBIDDEN", "DOCTOR_PROFILE_INACTIVE"].includes(error.message)) {
      return { success: false as const, error: "Your doctor account is not authorised to block availability." };
    }

    console.error("Doctor availability block failed:", {
      code: appwriteError?.code,
      type: appwriteError?.type,
    });
    return { success: false as const, error: "The time-off block could not be saved." };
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
    if (!(await isAppointmentScheduleLockServiceReady())) {
      return {
        ready: false as const,
        windows: [],
        reason: "Online booking is temporarily unavailable. Please contact the clinic to arrange an appointment.",
      };
    }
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
