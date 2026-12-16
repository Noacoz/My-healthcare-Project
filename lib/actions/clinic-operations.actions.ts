"use server";

import { revalidatePath } from "next/cache";
import { ID, Query } from "node-appwrite";
import { z } from "zod";

import { DATABASE_ID, PATIENT_COLLECTION_ID, tablesDB } from "@/lib/appwrite.config";
import { requireAdmin, requirePatient } from "@/lib/auth";
import { DEFAULT_CLINIC_RULES, getClinicSchedulingRules } from "@/lib/clinic-scheduling-rules";
import { createCarePulseAuditEvent, createCarePulseNotification } from "@/lib/server/operations";
import { offerWaitlistForCancelledSlot } from "@/lib/server/waitlist";
import { parseStringify } from "@/lib/utils";

const rulesSchema = z.object({
  timezone: z.string().trim().min(3).max(80),
  minLeadMinutes: z.number().int().min(0).max(10080),
  maxAdvanceDays: z.number().int().min(1).max(730),
  cancellationCutoffHours: z.number().int().min(0).max(720),
  slotIntervalMinutes: z.number().int().min(5).max(120),
  defaultDurationMinutes: z.number().int().min(5).max(480),
  bufferMinutes: z.number().int().min(0).max(120),
  maxDailyAppointments: z.number().int().min(1).max(200),
  allowPatientCancellation: z.boolean(),
  allowPatientReschedule: z.boolean(),
  waitlistEnabled: z.boolean(),
  remindersEnabled: z.boolean(),
}).strict().superRefine((value, ctx) => {
  try { new Intl.DateTimeFormat("en", { timeZone: value.timezone }).format(new Date()); }
  catch { ctx.addIssue({ code: "custom", path: ["timezone"], message: "Enter a valid IANA time zone." }); }
});

const waitlistSchema = z.object({
  doctorName: z.string().trim().max(255).optional(),
  preferredStart: z.coerce.date(),
  preferredEnd: z.coerce.date(),
  flexibility: z.enum(["exact", "same_day", "same_week"]),
  reason: z.string().trim().min(2).max(500),
  durationMinutes: z.number().int().min(5).max(480).default(30),
  serviceId: z.string().trim().max(36).optional(),
  notes: z.string().trim().max(1000).optional(),
}).strict();

function requireOperationsSchema() {
  if (!DATABASE_ID) throw new Error("Clinic operations storage is not configured.");
}

export async function getAdminClinicSchedulingRules() {
  await requireAdmin();
  return parseStringify(await getClinicSchedulingRules());
}

export async function saveClinicSchedulingRules(input: unknown) {
  const account = await requireAdmin();
  requireOperationsSchema();
  const parsed = rulesSchema.safeParse(input);
  if (!parsed.success) return { success: false as const, error: "Review the clinic scheduling values and time zone." };
  const tableId = "clinic_scheduling_rules";
  const existing = await tablesDB.listRows({ databaseId: DATABASE_ID!, tableId, queries: [Query.equal("ruleKey", ["clinic-default"]), Query.limit(1)] });
  const data = { ruleKey: "clinic-default", ...parsed.data };
  const row = existing.rows[0]
    ? await tablesDB.updateRow({ databaseId: DATABASE_ID!, tableId, rowId: existing.rows[0].$id, data })
    : await tablesDB.createRow({ databaseId: DATABASE_ID!, tableId, rowId: "clinic-default", data });
  await createCarePulseAuditEvent({ actorUserId: account.$id, actorRole: "admin", action: "clinic.scheduling_rules.updated", resourceType: "clinic_scheduling_rules", resourceId: String(row.$id), summary: "Administrator updated clinic-wide scheduling rules." });
  revalidatePath("/admin/scheduling");
  revalidatePath("/admin");
  return { success: true as const, rules: parseStringify(row) };
}

export async function joinAppointmentWaitlist(input: unknown) {
  const account = await requirePatient();
  requireOperationsSchema();
  const rules = await getClinicSchedulingRules();
  if (!rules.waitlistEnabled) return { success: false as const, error: "The clinic waitlist is currently unavailable." };
  const parsed = waitlistSchema.safeParse(input);
  if (!parsed.success) return { success: false as const, error: "Enter a valid date range, reason and appointment duration." };
  const value = parsed.data;
  const now = Date.now();
  if (value.preferredStart.getTime() <= now || value.preferredEnd.getTime() <= value.preferredStart.getTime() ||
      value.preferredEnd.getTime() - value.preferredStart.getTime() > 31 * 24 * 60 * 60_000) {
    return { success: false as const, error: "The preferred window must be in the future and no longer than 31 days." };
  }
  const patientRows = await tablesDB.listRows({ databaseId: DATABASE_ID!, tableId: PATIENT_COLLECTION_ID!, queries: [Query.equal("userId", [account.$id]), Query.limit(1)] });
  const patient = patientRows.rows[0];
  if (!patient) return { success: false as const, error: "Complete your patient profile before joining the waitlist." };
  const active = await tablesDB.listRows({ databaseId: DATABASE_ID!, tableId: "appointment_waitlist", queries: [Query.equal("patientUserId", [account.$id]), Query.equal("status", ["active", "offered"]), Query.limit(10)] });
  if (active.total >= 3) return { success: false as const, error: "You can have up to three active waitlist requests. Cancel one before adding another." };

  const row = await tablesDB.createRow({
    databaseId: DATABASE_ID!, tableId: "appointment_waitlist", rowId: ID.unique(),
    data: {
      patientUserId: account.$id, patientId: String(patient.$id),
      doctorName: value.doctorName || "", doctorId: "",
      preferredStart: value.preferredStart.toISOString(), preferredEnd: value.preferredEnd.toISOString(),
      flexibility: value.flexibility, status: "active", offeredAppointmentId: "",
      offerExpiresAt: null, offeredStart: null, offeredEnd: null,
      reason: value.reason, durationMinutes: value.durationMinutes,
      serviceId: value.serviceId || "", notes: value.notes || "",
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    },
  });
  await createCarePulseAuditEvent({ actorUserId: account.$id, actorRole: "patient", action: "waitlist.joined", resourceType: "appointment_waitlist", resourceId: String(row.$id), patientId: String(patient.$id), summary: "Patient joined the appointment cancellation waitlist." });
  revalidatePath("/patients/" + account.$id + "/dashboard/appointments");
  return { success: true as const, entry: parseStringify(row) };
}

export async function getMyAppointmentWaitlist() {
  const account = await requirePatient();
  requireOperationsSchema();
  const result = await tablesDB.listRows({ databaseId: DATABASE_ID!, tableId: "appointment_waitlist", queries: [Query.equal("patientUserId", [account.$id]), Query.limit(20)] });
  return parseStringify(result.rows.sort((a,b) => new Date(String(b.createdAt)).getTime() - new Date(String(a.createdAt)).getTime()));
}

export async function cancelAppointmentWaitlist(entryId: string) {
  const account = await requirePatient();
  if (!entryId.trim() || entryId.length > 36) return { success: false as const, error: "Invalid waitlist request." };
  const row = await tablesDB.getRow({ databaseId: DATABASE_ID!, tableId: "appointment_waitlist", rowId: entryId });
  if (row.patientUserId !== account.$id || !["active", "offered"].includes(String(row.status))) return { success: false as const, error: "This waitlist request is no longer available." };
  await tablesDB.updateRow({ databaseId: DATABASE_ID!, tableId: "appointment_waitlist", rowId: entryId, data: { status: "cancelled", updatedAt: new Date().toISOString() } });
  revalidatePath("/patients/" + account.$id + "/dashboard/appointments");
  return { success: true as const };
}

export async function respondToWaitlistOffer(entryId: string, response: "accept" | "decline") {
  const account = await requirePatient();
  if (!entryId.trim() || entryId.length > 36 || !["accept", "decline"].includes(response)) return { success: false as const, error: "Invalid waitlist response." };
  const row = await tablesDB.getRow({ databaseId: DATABASE_ID!, tableId: "appointment_waitlist", rowId: entryId });
  if (row.patientUserId !== account.$id || row.status !== "offered") return { success: false as const, error: "This offer is no longer available." };
  if (!row.offerExpiresAt || new Date(String(row.offerExpiresAt)).getTime() <= Date.now()) {
    await tablesDB.updateRow({ databaseId: DATABASE_ID!, tableId: "appointment_waitlist", rowId: entryId, data: { status: "expired", updatedAt: new Date().toISOString() } });
    return { success: false as const, error: "This offer has expired. You can remain on the waitlist by joining again." };
  }
  if (response === "decline") {
    await tablesDB.updateRow({ databaseId: DATABASE_ID!, tableId: "appointment_waitlist", rowId: entryId, data: { status: "declined", updatedAt: new Date().toISOString() } });
    await offerWaitlistForCancelledSlot(String(row.offeredAppointmentId || ""));
    revalidatePath("/patients/" + account.$id + "/dashboard/appointments");
    return { success: true as const };
  }
  return { success: false as const, error: "Offer acceptance is being validated by the clinic. Please refresh and try again." };
}
