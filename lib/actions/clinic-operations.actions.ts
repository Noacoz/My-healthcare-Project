"use server";

import { createHash } from "node:crypto";

import { revalidatePath } from "next/cache";
import { ID, Query } from "node-appwrite";
import { z } from "zod";

import { APPOINTMENT_COLLECTION_ID, AUDIT_LOG_COLLECTION_ID, DATABASE_ID, DOCTOR_COLLECTION_ID, PATIENT_COLLECTION_ID, tablesDB } from "@/lib/appwrite.config";
import { requireAdmin, requirePatient } from "@/lib/auth";
import { assertClinicAppointmentPolicy, getClinicSchedulingRules } from "@/lib/clinic-scheduling-rules";
import { assertDoctorAvailability } from "@/lib/doctor-availability";
import { findActiveDoctor } from "@/lib/doctor-directory";
import { createCarePulseAuditEvent, createCarePulseNotification } from "@/lib/server/operations";
import { offerExistingCancelledSlots, offerWaitlistForCancelledSlot } from "@/lib/server/waitlist";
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
  durationMinutes: z.number().int().min(5).max(480).optional(),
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
  let selectedDoctorId = "";
  if (value.doctorName) {
    const doctor = await findActiveDoctor(value.doctorName);
    if (!doctor.isValid || !doctor.doctorId) return { success: false as const, error: "Select an active doctor from the clinic directory." };
    selectedDoctorId = doctor.doctorId;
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
      doctorName: value.doctorName || "", doctorId: selectedDoctorId,
      preferredStart: value.preferredStart.toISOString(), preferredEnd: value.preferredEnd.toISOString(),
      flexibility: value.flexibility, status: "active", offeredAppointmentId: "",
      offerExpiresAt: null, offeredStart: null, offeredEnd: null,
      reason: value.reason, durationMinutes: value.durationMinutes ?? rules.defaultDurationMinutes,
      serviceId: "", notes: value.notes || "",
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    },
  });
  await createCarePulseAuditEvent({ actorUserId: account.$id, actorRole: "patient", action: "waitlist.joined", resourceType: "appointment_waitlist", resourceId: String(row.$id), patientId: String(patient.$id), summary: "Patient joined the appointment cancellation waitlist." });
  await offerExistingCancelledSlots().catch(() => 0);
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
  if (row.status === "offered" && row.offeredAppointmentId) await offerWaitlistForCancelledSlot(String(row.offeredAppointmentId)).catch(() => false);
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
  const sourceAppointmentId = String(row.offeredAppointmentId || "");
  const source = await tablesDB.getRow({ databaseId: DATABASE_ID!, tableId: APPOINTMENT_COLLECTION_ID!, rowId: sourceAppointmentId }).catch(() => null);
  const schedule = new Date(String(row.offeredStart || source?.schedule || ""));
  if (!source || source.status !== "cancelled" || source.cancelledFromStatus !== "scheduled" || !source.doctorId || !Number.isFinite(schedule.getTime()) || schedule.getTime() <= Date.now()) {
    await tablesDB.updateRow({ databaseId: DATABASE_ID!, tableId: "appointment_waitlist", rowId: entryId, data: { status: "expired", updatedAt: new Date().toISOString() } });
    return { success: false as const, error: "That slot is no longer available. Your waitlist offer has expired." };
  }
  const duration = Number(row.durationMinutes) >= 5 && Number(row.durationMinutes) <= 480 ? Number(row.durationMinutes) : 30;
  try {
    await assertClinicAppointmentPolicy({ doctorId: String(source.doctorId), schedule, durationMinutes: duration });
    await assertDoctorAvailability(String(source.doctorId), schedule, duration);
  } catch {
    await tablesDB.updateRow({ databaseId: DATABASE_ID!, tableId: "appointment_waitlist", rowId: entryId, data: { status: "expired", updatedAt: new Date().toISOString() } });
    return { success: false as const, error: "That slot has since been taken or is no longer bookable. Your waitlist offer has expired." };
  }
  const newAppointmentId = "wl" + createHash("sha256").update(entryId).digest("hex").slice(0, 34);
  let created;
  try {
    created = await tablesDB.createRow({
      databaseId: DATABASE_ID!,
      tableId: APPOINTMENT_COLLECTION_ID!,
      rowId: newAppointmentId,
      data: {
        userId: account.$id,
        patient: String(row.patientId),
        primaryPhysician: String(source.primaryPhysician),
        doctorId: String(source.doctorId),
        schedule: schedule.toISOString(),
        status: "scheduled",
        durationMinutes: duration,
        ...(row.serviceId ? { serviceId: String(row.serviceId) } : {}),
        reason: String(row.reason || "Appointment from cancellation waitlist"),
      },
    });
  } catch (error: unknown) {
    const appwriteError = error as { code?: number };
    if (appwriteError.code !== 409) throw error;
    created = await tablesDB.getRow({ databaseId: DATABASE_ID!, tableId: process.env.APPOINTMENT_COLLECTION_ID || "appointments", rowId: newAppointmentId });
    if (created.userId !== account.$id) return { success: false as const, error: "This waitlist offer has already been used." };
  }
  await tablesDB.updateRow({
    databaseId: DATABASE_ID!, tableId: "appointment_waitlist", rowId: entryId,
    data: { status: "accepted", offeredAppointmentId: newAppointmentId, updatedAt: new Date().toISOString() },
  });
  const doctorProfile = DOCTOR_COLLECTION_ID ? await tablesDB.getRow({ databaseId: DATABASE_ID!, tableId: DOCTOR_COLLECTION_ID, rowId: String(source.doctorId) }).catch(() => null) : null;
  const doctorUserId = doctorProfile?.isActive === true && typeof doctorProfile.userId === "string" ? doctorProfile.userId : "";
  await Promise.all([
    createCarePulseNotification({ recipientUserId: account.$id, recipientRole: "patient", type: "appointment_scheduled", title: "Waitlist slot confirmed", message: "You accepted the available appointment slot. Your appointment is confirmed.", resourceType: "appointment", resourceId: newAppointmentId }),
    ...(doctorUserId ? [createCarePulseNotification({ recipientUserId: doctorUserId, recipientRole: "doctor", type: "appointment_scheduled", title: "Waitlist appointment confirmed", message: "A patient accepted an available appointment slot from the cancellation waitlist.", resourceType: "appointment", resourceId: newAppointmentId })] : []),
    createCarePulseAuditEvent({ actorUserId: account.$id, actorRole: "patient", action: "waitlist.offer_accepted", resourceType: "appointment_waitlist", resourceId: entryId, patientId: String(row.patientId), summary: "Patient accepted a cancellation waitlist offer." }),
  ]);
  revalidatePath("/patients/" + account.$id + "/dashboard/appointments");
  revalidatePath("/doctor/appointments");
  revalidatePath("/admin/appointments");
  return { success: true as const, appointment: parseStringify(created) };
}

export async function getClinicDoctorWorkload() {
  await requireAdmin();
  requireOperationsSchema();
  const [doctorResult, appointmentResult, rules] = await Promise.all([
    tablesDB.listRows({ databaseId: DATABASE_ID!, tableId: DOCTOR_COLLECTION_ID!, queries: [Query.select(["$id", "name", "isActive"]), Query.limit(200)] }),
    tablesDB.listRows({ databaseId: DATABASE_ID!, tableId: APPOINTMENT_COLLECTION_ID!, queries: [Query.orderDesc("$createdAt"), Query.select(["$id", "doctorId", "schedule", "status", "durationMinutes"]), Query.limit(500)] }),
    getClinicSchedulingRules(),
  ]);
  const now = new Date();
  const todayKey = now.toLocaleDateString("en-CA", { timeZone: rules.timezone });
  const weekEnd = now.getTime() + 7 * 24 * 60 * 60_000;
  const appointmentRows = appointmentResult.rows as unknown as Array<{ $id: string; doctorId?: string; schedule: string; status: string; durationMinutes?: number }>;
  const workload = doctorResult.rows.filter(doctor => doctor.isActive === true).map(doctor => {
    const rows = appointmentRows.filter(row => row.doctorId === doctor.$id);
    const valid = rows.map(row => ({ ...row, date: new Date(String(row.schedule)) })).filter(row => Number.isFinite(row.date.getTime()));
    const active = valid.filter(row => ["pending", "scheduled"].includes(String(row.status)));
    const today = active.filter(row => row.date.toLocaleDateString("en-CA", { timeZone: rules.timezone }) === todayKey);
    const nextSevenDays = active.filter(row => row.date.getTime() >= now.getTime() && row.date.getTime() < weekEnd);
    return {
      id: String(doctor.$id),
      name: String(doctor.name || "Doctor"),
      totalInSample: rows.length,
      today: today.length,
      nextSevenDays: nextSevenDays.length,
      pending: valid.filter(row => row.status === "pending").length,
      scheduled: valid.filter(row => row.status === "scheduled").length,
      cancelled: valid.filter(row => row.status === "cancelled").length,
    };
  }).sort((a,b) => b.nextSevenDays - a.nextSevenDays);
  return parseStringify({ workload, appointmentsInSample: appointmentRows.length, timezone: rules.timezone, truncated: appointmentResult.total > appointmentRows.length });
}

export async function getClinicCalendarData() {
  await requireAdmin();
  requireOperationsSchema();
  const result = await tablesDB.listRows({
    databaseId: DATABASE_ID!,
    tableId: APPOINTMENT_COLLECTION_ID!,
    queries: [
      Query.greaterThanEqual("schedule", (() => { const today = new Date(); today.setHours(0, 0, 0, 0); return today.toISOString(); })()),
      Query.orderAsc("schedule"),
      Query.limit(500),
      Query.select(["$id", "$createdAt", "schedule", "status", "reason", "durationMinutes", "primaryPhysician", "doctorId", "patient.$id", "patient.name"]),
    ],
  });
  return parseStringify({
    appointments: result.rows,
    total: result.total,
    truncated: result.total > result.rows.length,
  });
}

export async function getPatientAppointmentTimeline(appointmentId: string) {
  const account = await requirePatient();
  if (!appointmentId.trim() || appointmentId.length > 36 || !DATABASE_ID || !APPOINTMENT_COLLECTION_ID) return [];
  const appointment = await tablesDB.getRow({ databaseId: DATABASE_ID, tableId: APPOINTMENT_COLLECTION_ID, rowId: appointmentId }).catch(() => null);
  if (!appointment || appointment.userId !== account.$id) return [];
  if (!AUDIT_LOG_COLLECTION_ID) return [];
  try {
    const result = await tablesDB.listRows({
      databaseId: DATABASE_ID,
      tableId: AUDIT_LOG_COLLECTION_ID,
      queries: [
        Query.equal("resourceId", [appointmentId]),
        Query.orderAsc("$createdAt"),
        Query.limit(50),
        Query.select(["$id", "$createdAt", "actorRole", "action", "summary"]),
      ],
    });
    return parseStringify(result.rows);
  } catch (error: unknown) {
    const appwriteError = error as { code?: number };
    if (appwriteError.code === 400 || appwriteError.code === 404) return [];
    throw new Error("Appointment history is temporarily unavailable.");
  }
}

export async function getAdminAppointmentWaitlist() {
  await requireAdmin();
  requireOperationsSchema();
  const result = await tablesDB.listRows({
    databaseId: DATABASE_ID!,
    tableId: "appointment_waitlist",
    queries: [
      Query.orderAsc("createdAt"),
      Query.limit(200),
      Query.select(["$id", "doctorName", "preferredStart", "preferredEnd", "flexibility", "status", "offeredStart", "offerExpiresAt", "reason", "createdAt"]),
    ],
  });
  return parseStringify(result.rows);
}
