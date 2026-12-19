"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { APPOINTMENT_SCHEDULE_LOCK_SECRET, DATABASE_ID, tablesDB } from "@/lib/appwrite.config";
import { requireAdminPermission } from "@/lib/auth";
import { DEFAULT_CLINIC_RULES, getClinicSchedulingRules } from "@/lib/clinic-scheduling-rules";
import { isClinicTimezoneChangeAllowed } from "@/lib/appointment-schedule-lock-logic";
import { createCarePulseAuditEvent } from "@/lib/server/operations";

const schema = z.object({
  timezone: z.string().trim().min(3).max(80),
  minNoticeMinutes: z.number().int().min(0).max(10080),
  maxAdvanceDays: z.number().int().min(1).max(730),
  slotIntervalMinutes: z.number().int().min(5).max(120),
  bufferMinutes: z.number().int().min(0).max(120),
  maxDailyAppointments: z.number().int().min(0).max(100),
  cancellationNoticeHours: z.number().int().min(0).max(720),
  remindersEnabled: z.boolean(),
  reminder24hEnabled: z.boolean(),
  reminder2hEnabled: z.boolean(),
  waitlistEnabled: z.boolean(),
  waitlistOfferMinutes: z.number().int().min(15).max(1440),
}).strict();

const tableId = "clinic_scheduling_rules";

export async function saveClinicSchedulingRules(input: unknown) {
  const administrator = await requireAdminPermission("scheduling:manage");
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { success: false as const, error: "One or more scheduling settings are invalid." };
  try {
    new Intl.DateTimeFormat("en", { timeZone: parsed.data.timezone }).format(new Date());
  } catch {
    return { success: false as const, error: "Enter a valid IANA timezone, for example Africa/Nairobi." };
  }
  if (!DATABASE_ID) return { success: false as const, error: "Clinic database is not configured." };

  try {
    let exists = true;
    let currentRules: Record<string, unknown> | null = null;
    try {
      currentRules = await tablesDB.getRow({ databaseId: DATABASE_ID, tableId, rowId: "default" });
    } catch (error) {
      const appwriteError = error as { code?: number };
      if (appwriteError?.code === 404) exists = false;
      else throw error;
    }

    const currentTimezone = typeof currentRules?.timezone === "string"
      ? currentRules.timezone
      : DEFAULT_CLINIC_RULES.timezone;
    if (currentTimezone !== parsed.data.timezone) {
      let scheduleLocksProvisioned = true;
      try {
        await tablesDB.getTable({ databaseId: DATABASE_ID, tableId: "appointment_schedule_locks" });
      } catch (error) {
        const appwriteError = error as { code?: number };
        if (appwriteError?.code === 404) scheduleLocksProvisioned = false;
        else throw error;
      }

      const scheduleLocksActive = Boolean(APPOINTMENT_SCHEDULE_LOCK_SECRET) || scheduleLocksProvisioned;
      if (!isClinicTimezoneChangeAllowed(currentTimezone, parsed.data.timezone, scheduleLocksActive)) {
        return {
          success: false as const,
          error: "Clinic timezone cannot be changed while scheduling locks are active. Contact the platform owner for a controlled timezone migration.",
        };
      }
    }

    const saved = exists
      ? await tablesDB.updateRow({ databaseId: DATABASE_ID, tableId, rowId: "default", data: parsed.data })
      : await tablesDB.createRow({ databaseId: DATABASE_ID, tableId, rowId: "default", data: parsed.data });
    await createCarePulseAuditEvent({
      actorUserId: administrator.$id,
      actorRole: "admin",
      action: "clinic.scheduling_rules_updated",
      resourceType: "clinic_scheduling_rules",
      resourceId: "default",
      summary: "Administrator updated clinic-wide scheduling rules.",
    });
    revalidatePath("/admin/scheduling");
    revalidatePath("/admin/appointments");
    revalidatePath("/doctor");
    revalidatePath("/doctor/appointments");
    return { success: true as const, rules: saved };
  } catch (error) {
    const appwriteError = error as { code?: number; type?: string };
    console.error("Clinic scheduling rules save failed:", { code: appwriteError?.code, type: appwriteError?.type });
    return { success: false as const, error: appwriteError?.code === 404
      ? "The scheduling rules table has not been provisioned yet. Run the operations schema migration."
      : "Scheduling rules could not be saved. No appointment records were changed." };
  }
}

export async function getClinicSchedulingRulesForAdmin() {
  await requireAdminPermission("scheduling:manage");
  if (!DATABASE_ID) return { ready: false as const, rules: DEFAULT_CLINIC_RULES, reason: "Clinic database is not configured." };
  try {
    await tablesDB.getRow({ databaseId: DATABASE_ID, tableId, rowId: "default" });
    return { ready: true as const, rules: await getClinicSchedulingRules() };
  } catch (error) {
    const appwriteError = error as { code?: number };
    if (appwriteError?.code === 404) return { ready: false as const, rules: DEFAULT_CLINIC_RULES, reason: "Scheduling rules have not been provisioned. Run the operations schema migration before saving." };
    throw error;
  }
}
