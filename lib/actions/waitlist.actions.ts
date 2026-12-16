"use server";

import { revalidatePath } from "next/cache";
import { ID, Query } from "node-appwrite";
import { z } from "zod";

import {
  APPOINTMENT_COLLECTION_ID,
  DATABASE_ID,
  DOCTOR_COLLECTION_ID,
  PATIENT_COLLECTION_ID,
  tablesDB,
} from "@/lib/appwrite.config";
import { requireAdmin, requireDoctor, requirePatient } from "@/lib/auth";
import { assertDoctorAvailability } from "@/lib/doctor-availability";
import { getClinicSchedulingRules } from "@/lib/clinic-scheduling-rules";
import { createCarePulseAuditEvent, createCarePulseNotification } from "@/lib/server/operations";
import { offerWaitlistForCancelledAppointment } from "@/lib/server/waitlist";
import { parseStringify } from "@/lib/utils";

const WAITLIST_TABLE = "appointment_waitlist";
const joinSchema = z.object({
  appointmentId: z.string().trim().min(1).max(36),
  preferredStartAt: z.coerce.date(),
  preferredEndAt: z.coerce.date(),
  reason: z.string().trim().max(500).optional(),
}).strict();

export async function joinAppointmentWaitlist(input: unknown) {
  const account = await requirePatient();
  const parsed = joinSchema.safeParse(input);
  if (!parsed.success) return { success: false as const, error: "Choose a valid preferred date range." };
  const rules = await getClinicSchedulingRules();
  if (!rules.waitlistEnabled) return { success: false as const, error: "The clinic waitlist is currently disabled." };
  if (!DATABASE_ID || !APPOINTMENT_COLLECTION_ID || !PATIENT_COLLECTION_ID) return { success: false as const, error: "Waitlist storage is not configured." };

  const { appointmentId, preferredStartAt, preferredEndAt } = parsed.data;
  if (preferredStartAt.getTime() <= Date.now() || preferredEndAt.getTime() <= preferredStartAt.getTime() || preferredEndAt.getTime() - preferredStartAt.getTime() > 90 * 24 * 60 * 60 * 1000) {
    return { success: false as const, error: "The preferred window must be in the future and no longer than 90 days." };
  }

  try {
    const appointment = await tablesDB.getRow({ databaseId: DATABASE_ID, tableId: APPOINTMENT_COLLECTION_ID, rowId: appointmentId });
    if (appointment.userId !== account.$id || appointment.status !== "cancelled" || typeof appointment.doctorId !== "string") {
      return { success: false as const, error: "Only your cancelled appointment with an assigned doctor can be added to the waitlist." };
    }
    const existing = await tablesDB.listRows({
      databaseId: DATABASE_ID,
      tableId: WAITLIST_TABLE,
      queries: [Query.equal("userId", [account.$id]), Query.equal("doctorId", [appointment.doctorId]), Query.equal("status", ["waiting", "offered"]), Query.limit(20)],
    });
    if (existing.rows.some(row => row.status === "waiting" || row.status === "offered")) {
      return { success: false as const, error: "You already have an active waitlist request for this doctor. Update or cancel that request first." };
    }

    const patientRows = await tablesDB.listRows({
      databaseId: DATABASE_ID,
      tableId: PATIENT_COLLECTION_ID,
      queries: [Query.equal("userId", [account.$id]), Query.limit(1)],
    });
    if (!patientRows.rows[0]) return { success: false as const, error: "Complete your patient profile before joining the waitlist." };

    const entry = await tablesDB.createRow({
      databaseId: DATABASE_ID,
      tableId: WAITLIST_TABLE,
      rowId: ID.unique(),
      data: {
        userId: account.$id,
        patientId: String(patientRows.rows[0].$id),
        doctorId: appointment.doctorId,
        primaryPhysician: String(appointment.primaryPhysician),
        serviceId: typeof appointment.serviceId === "string" ? appointment.serviceId : "",
        durationMinutes: Number(appointment.durationMinutes) || 30,
        preferredStartAt: preferredStartAt.toISOString(),
        preferredEndAt: preferredEndAt.toISOString(),
        reason: parsed.data.reason || "",
        status: "waiting",
        offeredAppointmentId: "",
        offeredSchedule: null,
        offerExpiresAt: null,
        acceptedAppointmentId: "",
      },
    });
    await createCarePulseAuditEvent({
      actorUserId: account.$id,
      actorRole: "patient",
      action: "waitlist.joined",
      resourceType: "appointment_waitlist",
      resourceId: String(entry.$id),
      patientId: String(patientRows.rows[0].$id),
      summary: "Patient joined a doctor cancellation waitlist.",
    });
    revalidatePath("/patients/" + account.$id + "/dashboard/appointments");
    return { success: true as const, entry: parseStringify(entry) };
  } catch (error) {
    const appwriteError = error as { code?: number; type?: string };
    console.error("Waitlist join failed:", { code: appwriteError?.code, type: appwriteError?.type });
    return { success: false as const, error: appwriteError?.code === 404
      ? "The clinic waitlist is not provisioned yet. Ask the administrator to run the operations schema migration."
      : "Your waitlist request could not be saved." };
  }
}

export async function getMyAppointmentWaitlist() {
  const account = await requirePatient();
  if (!DATABASE_ID) return { ready: false as const, entries: [] };
  try {
    const result = await tablesDB.listRows({
      databaseId: DATABASE_ID,
      tableId: WAITLIST_TABLE,
      queries: [Query.equal("userId", [account.$id]), Query.orderDesc("$createdAt"), Query.limit(50)],
    });
    return { ready: true as const, entries: parseStringify(result.rows) };
  } catch (error) {
    const appwriteError = error as { code?: number };
    if (appwriteError?.code === 404 || appwriteError?.code === 400) return { ready: false as const, entries: [] };
    throw error;
  }
}

export async function respondToWaitlistOffer(entryId: string, response: "accept" | "decline") {
  const account = await requirePatient();
  if (!DATABASE_ID || !APPOINTMENT_COLLECTION_ID || !DOCTOR_COLLECTION_ID || !PATIENT_COLLECTION_ID) {
    return { success: false as const, error: "Waitlist storage is not configured." };
  }
  if (typeof entryId !== "string" || !entryId.trim() || entryId.length > 36 || !["accept", "decline"].includes(response)) {
    return { success: false as const, error: "Invalid waitlist response." };
  }
  try {
    const entry = await tablesDB.getRow({ databaseId: DATABASE_ID, tableId: WAITLIST_TABLE, rowId: entryId });
    if (entry.userId !== account.$id || entry.status !== "offered" || !entry.offeredSchedule || !entry.offeredAppointmentId) {
      return { success: false as const, error: "This waitlist offer is no longer available." };
    }
    if (!entry.offerExpiresAt || new Date(String(entry.offerExpiresAt)).getTime() <= Date.now()) {
      await tablesDB.updateRow({ databaseId: DATABASE_ID, tableId: WAITLIST_TABLE, rowId: entryId, data: { status: "expired" } });
      return { success: false as const, error: "This offer has expired. You can remain on the waitlist by submitting a new request." };
    }
    if (response === "decline") {
      await tablesDB.updateRow({ databaseId: DATABASE_ID, tableId: WAITLIST_TABLE, rowId: entryId, data: { status: "declined" } });
      await createCarePulseAuditEvent({ actorUserId: account.$id, actorRole: "patient", action: "waitlist.offer_declined", resourceType: "appointment_waitlist", resourceId: entryId, summary: "Patient declined a cancellation waitlist offer." });
      await offerWaitlistForCancelledAppointment(String(entry.offeredAppointmentId)).catch(() => undefined);
      revalidatePath("/patients/" + account.$id + "/dashboard/appointments");
      return { success: true as const, message: "Offer declined. The next matching patient can now be contacted." };
    }

    const slotAppointment = await tablesDB.getRow({ databaseId: DATABASE_ID, tableId: APPOINTMENT_COLLECTION_ID, rowId: String(entry.offeredAppointmentId) });
    if (slotAppointment.status !== "cancelled" || slotAppointment.doctorId !== entry.doctorId) {
      return { success: false as const, error: "That appointment slot is no longer available." };
    }
    const schedule = new Date(String(entry.offeredSchedule));
    await assertDoctorAvailability(String(entry.doctorId), schedule, Number(entry.durationMinutes) || 30);
    const patientRows = await tablesDB.listRows({ databaseId: DATABASE_ID, tableId: PATIENT_COLLECTION_ID, queries: [Query.equal("userId", [account.$id]), Query.limit(1)] });
    const patient = patientRows.rows[0];
    if (!patient) return { success: false as const, error: "Your patient profile could not be verified." };

    const appointment = await tablesDB.createRow({
      databaseId: DATABASE_ID,
      tableId: APPOINTMENT_COLLECTION_ID,
      rowId: ID.unique(),
      data: {
        userId: account.$id,
        patient: patient.$id,
        primaryPhysician: String(entry.primaryPhysician),
        doctorId: String(entry.doctorId),
        schedule: schedule.toISOString(),
        status: "pending",
        reason: String(entry.reason || "Appointment requested from cancellation waitlist"),
        durationMinutes: Number(entry.durationMinutes) || 30,
        ...(entry.serviceId ? { serviceId: String(entry.serviceId) } : {}),
      },
    });
    await tablesDB.updateRow({
      databaseId: DATABASE_ID,
      tableId: WAITLIST_TABLE,
      rowId: entryId,
      data: { status: "accepted", acceptedAppointmentId: String(appointment.$id) },
    });
    const doctor = await tablesDB.getRow({ databaseId: DATABASE_ID, tableId: DOCTOR_COLLECTION_ID, rowId: String(entry.doctorId) });
    if (typeof doctor.userId === "string") await createCarePulseNotification({
      recipientUserId: doctor.userId,
      recipientRole: "doctor",
      type: "appointment_created",
      title: "New waitlist appointment request",
      message: "A patient accepted a released appointment slot. Review the new booking request.",
      resourceType: "appointment",
      resourceId: String(appointment.$id),
    });
    await Promise.all([
      createCarePulseNotification({ recipientUserId: account.$id, recipientRole: "patient", type: "appointment_created", title: "Waitlist slot requested", message: "Your request for the released slot has been sent to the doctor for confirmation.", resourceType: "appointment", resourceId: String(appointment.$id) }),
      createCarePulseAuditEvent({ actorUserId: account.$id, actorRole: "patient", action: "waitlist.offer_accepted", resourceType: "appointment_waitlist", resourceId: entryId, patientId: String(patient.$id), summary: "Patient accepted a released appointment slot and submitted a new booking request." }),
    ]);
    revalidatePath("/patients/" + account.$id + "/dashboard/appointments");
    revalidatePath("/doctor/appointments");
    revalidatePath("/admin/appointments");
    return { success: true as const, appointment: parseStringify(appointment) };
  } catch (error) {
    const appwriteError = error as { code?: number; type?: string };
    const message = error instanceof Error ? error.message : "";
    if (message === "DOCTOR_TIME_CONFLICT") return { success: false as const, error: "Another patient has taken this slot. Your waitlist request is still visible in your history." };
    if (message === "DOCTOR_NOT_AVAILABLE") return { success: false as const, error: "The released slot is no longer inside the doctor's published availability." };
    console.error("Waitlist response failed:", { code: appwriteError?.code, type: appwriteError?.type });
    return { success: false as const, error: "The waitlist response could not be completed." };
  }
}


export async function getDoctorAppointmentWaitlist() {
  const account = await requireDoctor();
  if (!DATABASE_ID || !DOCTOR_COLLECTION_ID) return { ready: false as const, entries: [] };
  const doctors = await tablesDB.listRows({ databaseId: DATABASE_ID, tableId: DOCTOR_COLLECTION_ID, queries: [Query.equal("userId", [account.$id]), Query.equal("isActive", [true]), Query.limit(1)] });
  const doctor = doctors.rows[0];
  if (!doctor) return { ready: true as const, entries: [] };
  try {
    const result = await tablesDB.listRows({ databaseId: DATABASE_ID, tableId: WAITLIST_TABLE, queries: [Query.equal("doctorId", [String(doctor.$id)]), Query.equal("status", ["waiting", "offered"]), Query.orderAsc("$createdAt"), Query.limit(100)] });
    return { ready: true as const, entries: parseStringify(result.rows) };
  } catch (error) {
    const appwriteError = error as { code?: number };
    if (appwriteError?.code === 404 || appwriteError?.code === 400) return { ready: false as const, entries: [] };
    throw error;
  }
}

export async function getAdminAppointmentWaitlist() {
  await requireAdmin();
  if (!DATABASE_ID) return { ready: false as const, entries: [] };
  try {
    const result = await tablesDB.listRows({ databaseId: DATABASE_ID, tableId: WAITLIST_TABLE, queries: [Query.orderDesc("$createdAt"), Query.limit(200)] });
    return { ready: true as const, entries: parseStringify(result.rows) };
  } catch (error) {
    const appwriteError = error as { code?: number };
    if (appwriteError?.code === 404 || appwriteError?.code === 400) return { ready: false as const, entries: [] };
    throw error;
  }
}


export async function cancelAppointmentWaitlistEntry(entryId: string) {
  const account = await requirePatient();
  if (!DATABASE_ID || typeof entryId !== "string" || !entryId.trim() || entryId.length > 36) {
    return { success: false as const, error: "Invalid waitlist request." };
  }
  try {
    const entry = await tablesDB.getRow({ databaseId: DATABASE_ID, tableId: WAITLIST_TABLE, rowId: entryId });
    if (entry.userId !== account.$id || !["waiting", "offered"].includes(String(entry.status))) {
      return { success: false as const, error: "This waitlist request can no longer be cancelled." };
    }
    await tablesDB.updateRow({ databaseId: DATABASE_ID, tableId: WAITLIST_TABLE, rowId: entryId, data: { status: "cancelled" } });
    await createCarePulseAuditEvent({
      actorUserId: account.$id,
      actorRole: "patient",
      action: "waitlist.cancelled",
      resourceType: "appointment_waitlist",
      resourceId: entryId,
      summary: "Patient withdrew a cancellation waitlist request.",
    });
    if (entry.status === "offered" && typeof entry.offeredAppointmentId === "string") {
      await offerWaitlistForCancelledAppointment(entry.offeredAppointmentId).catch(() => undefined);
    }
    revalidatePath("/patients/" + account.$id + "/dashboard/appointments");
    return { success: true as const };
  } catch (error) {
    const appwriteError = error as { code?: number; type?: string };
    console.error("Waitlist cancellation failed:", { code: appwriteError?.code, type: appwriteError?.type });
    return { success: false as const, error: "The waitlist request could not be cancelled." };
  }
}
