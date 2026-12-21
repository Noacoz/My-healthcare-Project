"use server";

import { revalidatePath } from "next/cache";
import { ID, Query } from "node-appwrite";
import { z } from "zod";

import { buildWaitlistMembershipLock } from "@/lib/appointment-schedule-lock-logic";
import {
  APPOINTMENT_COLLECTION_ID,
  APPOINTMENT_SCHEDULE_LOCK_SECRET,
  DATABASE_ID,
  DOCTOR_COLLECTION_ID,
  PATIENT_COLLECTION_ID,
  tablesDB,
} from "@/lib/appwrite.config";
import { requireAdminPermission, requireDoctor, requirePatient } from "@/lib/auth";
import { getClinicSchedulingRules } from "@/lib/clinic-scheduling-rules";
import { assertDoctorAvailability, assertPatientAvailability } from "@/lib/doctor-availability";
import { withAppointmentScheduleLocks } from "@/lib/server/appointment-schedule-locks";
import { createCarePulseAuditEvent, createCarePulseNotification } from "@/lib/server/operations";
import { offerWaitlistForCancelledAppointment } from "@/lib/server/waitlist";
import {
  updateRowIfSnapshotCurrent,
  updateRowIfSnapshotCurrentInTransaction,
} from "@/lib/transactional-row";
import { parseStringify } from "@/lib/utils";
import { resolveWaitlistAppointmentReason } from "@/lib/waitlist-scheduling-logic";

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
  if (!DATABASE_ID || !APPOINTMENT_COLLECTION_ID || !PATIENT_COLLECTION_ID || !DOCTOR_COLLECTION_ID ||
      !APPOINTMENT_SCHEDULE_LOCK_SECRET || APPOINTMENT_SCHEDULE_LOCK_SECRET.length < 32) {
    return { success: false as const, error: "Waitlist storage is not configured." };
  }

  const databaseId = DATABASE_ID;
  const appointmentTableId = APPOINTMENT_COLLECTION_ID;
  const patientTableId = PATIENT_COLLECTION_ID;
  const doctorTableId = DOCTOR_COLLECTION_ID;

  const { appointmentId, preferredStartAt, preferredEndAt } = parsed.data;
  if (preferredStartAt.getTime() <= Date.now() ||
      preferredEndAt.getTime() <= preferredStartAt.getTime() ||
      preferredEndAt.getTime() - preferredStartAt.getTime() > 90 * 24 * 60 * 60 * 1000) {
    return { success: false as const, error: "The preferred window must be in the future and no longer than 90 days." };
  }

  const duplicateMessage = "You already have an active waitlist request for this doctor. Cancel that request before joining again.";
  let waitlistDoctorId = "";

  try {
    const appointment = await tablesDB.getRow({
      databaseId,
      tableId: appointmentTableId,
      rowId: appointmentId,
    });
    if (appointment.userId !== account.$id || appointment.status !== "cancelled" || typeof appointment.doctorId !== "string") {
      return { success: false as const, error: "Only your cancelled appointment with an assigned doctor can be added to the waitlist." };
    }

    waitlistDoctorId = String(appointment.doctorId);
    const cancelledSchedule = new Date(String(appointment.schedule));
    if (!Number.isFinite(cancelledSchedule.getTime()) || cancelledSchedule.getTime() <= Date.now()) {
      return { success: false as const, error: "The cancelled appointment time has already passed. Choose a future appointment to join its waitlist." };
    }

    const doctor = await tablesDB.getRow({
      databaseId,
      tableId: doctorTableId,
      rowId: waitlistDoctorId,
    });
    if (doctor.isActive !== true) {
      return { success: false as const, error: "The doctor is no longer active. Contact the clinic to find another provider." };
    }

    const patientRows = await tablesDB.listRows({
      databaseId,
      tableId: patientTableId,
      queries: [Query.equal("userId", [account.$id]), Query.limit(1)],
    });
    if (!patientRows.rows[0]) {
      return { success: false as const, error: "Complete your patient profile before joining the waitlist." };
    }

    const durationMinutes = Number.isInteger(Number(appointment.durationMinutes)) &&
      Number(appointment.durationMinutes) >= 5 && Number(appointment.durationMinutes) <= 480
      ? Number(appointment.durationMinutes)
      : 30;
    const membershipLock = buildWaitlistMembershipLock(
      account.$id,
      waitlistDoctorId,
      APPOINTMENT_SCHEDULE_LOCK_SECRET,
    );

    const result = await withAppointmentScheduleLocks({
      doctorId: waitlistDoctorId,
      patientUserId: account.$id,
      schedule: cancelledSchedule,
      durationMinutes,
      timeZone: rules.timezone,
      doctorBufferMinutes: rules.bufferMinutes,
      additionalLocks: [membershipLock],
    }, async transactionId => {
      // The provider-day mutex also serializes this join with an administrator
      // or doctor changing the cancelled appointment's time/status.
      const currentAppointment = await tablesDB.getRow({
        databaseId,
        tableId: appointmentTableId,
        rowId: appointmentId,
        transactionId,
      });
      const currentDuration = Number.isInteger(Number(currentAppointment.durationMinutes)) &&
        Number(currentAppointment.durationMinutes) >= 5 &&
        Number(currentAppointment.durationMinutes) <= 480
        ? Number(currentAppointment.durationMinutes)
        : 30;
      if (currentAppointment.userId !== account.$id ||
          currentAppointment.status !== "cancelled" ||
          currentAppointment.doctorId !== waitlistDoctorId ||
          new Date(String(currentAppointment.schedule)).getTime() !== cancelledSchedule.getTime() ||
          currentDuration !== durationMinutes) {
        throw new Error("WAITLIST_SOURCE_APPOINTMENT_CHANGED");
      }

      // The global membership mutex is identical across preferred date ranges,
      // so only one join for this patient/doctor pair can commit at a time.
      const existing = await tablesDB.listRows({
        databaseId,
        tableId: WAITLIST_TABLE,
        queries: [
          Query.equal("userId", [account.$id]),
          Query.equal("doctorId", [waitlistDoctorId]),
          Query.equal("status", ["waiting", "offered"]),
          Query.limit(100),
        ],
      });
      if (existing.rows.some(row => row.status === "waiting" || row.status === "offered")) {
        return { duplicate: true as const, entryId: null };
      }

      const entry = await tablesDB.createRow({
        databaseId,
        tableId: WAITLIST_TABLE,
        rowId: ID.unique(),
        transactionId,
        data: {
          userId: account.$id,
          patientId: String(patientRows.rows[0].$id),
          doctorId: waitlistDoctorId,
          primaryPhysician: String(currentAppointment.primaryPhysician),
          serviceId: typeof currentAppointment.serviceId === "string" ? currentAppointment.serviceId : "",
          durationMinutes,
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
      return { duplicate: false as const, entryId: String(entry.$id) };
    });

    if (result.duplicate) return { success: false as const, error: duplicateMessage };

    await offerWaitlistForCancelledAppointment(appointmentId).catch(error => {
      const matchingError = error as { code?: number; type?: string };
      console.error("Immediate waitlist matching failed:", {
        code: matchingError?.code,
        type: matchingError?.type,
      });
    });
    const refreshedEntry = await tablesDB.getRow({
      databaseId,
      tableId: WAITLIST_TABLE,
      rowId: String(result.entryId),
    });
    await createCarePulseAuditEvent({
      actorUserId: account.$id,
      actorRole: "patient",
      action: "waitlist.joined",
      resourceType: "appointment_waitlist",
      resourceId: String(result.entryId),
      patientId: String(patientRows.rows[0].$id),
      summary: "Patient joined a doctor cancellation waitlist.",
    });
    revalidatePath("/patients/" + account.$id + "/dashboard/appointments");
    return { success: true as const, entry: parseStringify(refreshedEntry) };
  } catch (error) {
    if (error instanceof Error && error.message === "WAITLIST_SOURCE_APPOINTMENT_CHANGED") {
      return { success: false as const, error: "The cancelled appointment changed while you were joining. Refresh your appointments and try again." };
    }
    if (error instanceof Error && error.message === "APPOINTMENT_SCHEDULE_CONFLICT") {
      const existing = await tablesDB.listRows({
        databaseId,
        tableId: WAITLIST_TABLE,
        queries: [
          Query.equal("userId", [account.$id]),
          Query.equal("doctorId", [waitlistDoctorId]),
          Query.equal("status", ["waiting", "offered"]),
          Query.limit(100),
        ],
      }).catch(() => null);
      if (existing?.rows.some(row => row.status === "waiting" || row.status === "offered")) {
        return { success: false as const, error: duplicateMessage };
      }
      return { success: false as const, error: "Another waitlist request was saved at the same time. Refresh your appointments and review the queue." };
    }

    const appwriteError = error as { code?: number; type?: string };
    console.error("Waitlist join failed:", { code: appwriteError?.code, type: appwriteError?.type });
    return { success: false as const, error: appwriteError?.code === 404
      ? "The clinic waitlist is not provisioned yet. Ask the administrator to run the operations schema migration."
      : "Your waitlist request could not be saved." };
  }
}

export async function getMyAppointmentWaitlist() {
  const account = await requirePatient();
  if (!DATABASE_ID || !APPOINTMENT_COLLECTION_ID) return { ready: false as const, entries: [], cancelledAppointmentIds: [], cancelledAppointmentsTruncated: false };
  try {
    const [result, cancelledAppointments] = await Promise.all([
      tablesDB.listRows({
        databaseId: DATABASE_ID!,
        tableId: WAITLIST_TABLE,
        queries: [Query.equal("userId", [account.$id]), Query.orderDesc("$createdAt"), Query.limit(50)],
      }),
      tablesDB.listRows({
        databaseId: DATABASE_ID,
        tableId: APPOINTMENT_COLLECTION_ID!,
        queries: [
          Query.equal("userId", [account.$id]),
          Query.equal("status", ["cancelled"]),
          Query.greaterThan("schedule", new Date().toISOString()),
          Query.orderAsc("schedule"),
          Query.limit(500),
        ],
      }),
    ]);
    return {
      ready: true as const,
      entries: parseStringify(result.rows),
      cancelledAppointmentIds: cancelledAppointments.rows
        .filter(row => typeof row.doctorId === "string" && row.doctorId.length > 0)
        .map(row => String(row.$id)),
      cancelledAppointmentsTruncated: cancelledAppointments.total > cancelledAppointments.rows.length,
    };
  } catch (error) {
    const appwriteError = error as { code?: number };
    if (appwriteError?.code === 404 || appwriteError?.code === 400) return { ready: false as const, entries: [], cancelledAppointmentIds: [], cancelledAppointmentsTruncated: false };
    throw error;
  }
}

export async function getMyWaitlistActivity() {
  const account = await requirePatient();
  if (!DATABASE_ID) return { ready: false as const, entries: [] };

  try {
    const result = await tablesDB.listRows({
      databaseId: DATABASE_ID,
      tableId: WAITLIST_TABLE,
      queries: [
        Query.equal("userId", [account.$id]),
        Query.orderDesc("$createdAt"),
        Query.limit(50),
      ],
    });

    return {
      ready: true as const,
      entries: result.rows.map((entry) => ({
        id: String(entry.$id),
        status: String(entry.status || ""),
      })),
    };
  } catch (error) {
    const appwriteError = error as { code?: number };
    if (appwriteError?.code === 404 || appwriteError?.code === 400) {
      return { ready: false as const, entries: [] };
    }
    throw error;
  }
}

export async function respondToWaitlistOffer(entryId: string, response: "accept" | "decline") {
  const account = await requirePatient();
  if (!DATABASE_ID || !APPOINTMENT_COLLECTION_ID || !DOCTOR_COLLECTION_ID || !PATIENT_COLLECTION_ID) {
    return { success: false as const, error: "Waitlist storage is not configured." };
  }

  const databaseId = DATABASE_ID;
  const appointmentTableId = APPOINTMENT_COLLECTION_ID;
  const doctorTableId = DOCTOR_COLLECTION_ID;
  const patientTableId = PATIENT_COLLECTION_ID;
  if (typeof entryId !== "string" || !entryId.trim() || entryId.length > 36 || !["accept", "decline"].includes(response)) {
    return { success: false as const, error: "Invalid waitlist response." };
  }

  try {
    const entry = await tablesDB.getRow({ databaseId, tableId: WAITLIST_TABLE, rowId: entryId });
    if (entry.userId !== account.$id) return { success: false as const, error: "This waitlist offer does not belong to your account." };

    const appointmentId = String(entry.$id);
    const patientNotificationId = entryId.slice(0, 30) + "_p";
    const doctorNotificationId = entryId.slice(0, 30) + "_d";

    if (entry.status === "accepted" && typeof entry.acceptedAppointmentId === "string" && entry.acceptedAppointmentId) {
      const existingAppointment = await tablesDB.getRow({ databaseId, tableId: appointmentTableId, rowId: entry.acceptedAppointmentId });
      if (existingAppointment.userId !== account.$id) return { success: false as const, error: "The linked booking could not be verified." };
      const doctor = await tablesDB.getRow({ databaseId, tableId: doctorTableId, rowId: String(entry.doctorId) });
      await Promise.all([
        createCarePulseNotification({
          notificationId: patientNotificationId, recipientUserId: account.$id, recipientRole: "patient",
          type: "appointment_created", title: "Waitlist slot requested",
          message: "Your request for the released slot has been sent to the doctor for confirmation.",
          resourceType: "appointment", resourceId: String(existingAppointment.$id),
        }),
        ...(doctor.isActive === true && typeof doctor.userId === "string" ? [createCarePulseNotification({
          notificationId: doctorNotificationId, recipientUserId: doctor.userId, recipientRole: "doctor",
          type: "appointment_created", title: "New waitlist appointment request",
          message: "A patient accepted a released appointment slot. Review the new booking request.",
          resourceType: "appointment", resourceId: String(existingAppointment.$id),
        })] : []),
      ]);
      return { success: true as const, appointment: parseStringify(existingAppointment) };
    }

    if (entry.status !== "offered" || !entry.offeredSchedule || !entry.offeredAppointmentId) {
      return { success: false as const, error: "This waitlist offer is no longer available." };
    }
    if (!entry.offerExpiresAt || new Date(String(entry.offerExpiresAt)).getTime() <= Date.now()) {
      await updateRowIfSnapshotCurrent(tablesDB, {
        databaseId,
        tableId: WAITLIST_TABLE,
        rowId: entryId,
        expectedUpdatedAt: String(entry.$updatedAt || ""),
        data: { status: "expired" },
      });
      await offerWaitlistForCancelledAppointment(String(entry.offeredAppointmentId)).catch(() => undefined);
      return { success: false as const, error: "This offer has expired. The next matching patient will be contacted if the slot remains free." };
    }

    if (response === "decline") {
      await updateRowIfSnapshotCurrent(tablesDB, {
        databaseId,
        tableId: WAITLIST_TABLE,
        rowId: entryId,
        expectedUpdatedAt: String(entry.$updatedAt || ""),
        data: { status: "declined" },
      });
      await createCarePulseAuditEvent({ actorUserId: account.$id, actorRole: "patient", action: "waitlist.offer_declined", resourceType: "appointment_waitlist", resourceId: entryId, summary: "Patient declined a cancellation waitlist offer." });
      await offerWaitlistForCancelledAppointment(String(entry.offeredAppointmentId)).catch(() => undefined);
      revalidatePath("/patients/" + account.$id + "/dashboard/appointments");
      return { success: true as const, message: "Offer declined. The next matching patient can now be contacted." };
    }

    const slotAppointment = await tablesDB.getRow({ databaseId, tableId: appointmentTableId, rowId: String(entry.offeredAppointmentId) });
    const offeredSchedule = new Date(String(entry.offeredSchedule));
    const slotSchedule = new Date(String(slotAppointment.schedule));
    if (slotAppointment.status !== "cancelled" || slotAppointment.doctorId !== entry.doctorId ||
        !Number.isFinite(offeredSchedule.getTime()) || !Number.isFinite(slotSchedule.getTime()) ||
        offeredSchedule.getTime() !== slotSchedule.getTime()) {
      await updateRowIfSnapshotCurrent(tablesDB, {
        databaseId,
        tableId: WAITLIST_TABLE,
        rowId: entryId,
        expectedUpdatedAt: String(entry.$updatedAt || ""),
        data: { status: "expired" },
      });
      if (slotAppointment.status === "cancelled" && slotAppointment.doctorId === entry.doctorId) {
        await offerWaitlistForCancelledAppointment(String(entry.offeredAppointmentId)).catch(() => undefined);
      }
      return { success: false as const, error: "That appointment slot is no longer available." };
    }

    const doctor = await tablesDB.getRow({ databaseId, tableId: doctorTableId, rowId: String(entry.doctorId) });
    if (doctor.isActive !== true || typeof doctor.userId !== "string") {
      await updateRowIfSnapshotCurrent(tablesDB, {
        databaseId,
        tableId: WAITLIST_TABLE,
        rowId: entryId,
        expectedUpdatedAt: String(entry.$updatedAt || ""),
        data: { status: "expired" },
      });
      return { success: false as const, error: "The assigned doctor is no longer active. Contact the clinic for another appointment." };
    }

    const patientRows = await tablesDB.listRows({
      databaseId, tableId: patientTableId,
      queries: [Query.equal("userId", [account.$id]), Query.limit(1)],
    });
    const patient = patientRows.rows[0];
    if (!patient) return { success: false as const, error: "Your patient profile could not be verified." };

    const schedule = offeredSchedule;
    const durationMinutes = Number(entry.durationMinutes) >= 5 && Number(entry.durationMinutes) <= 480
      ? Number(entry.durationMinutes)
      : 30;
    const schedulingRules = await getClinicSchedulingRules();

    const appointment = await withAppointmentScheduleLocks({
      doctorId: String(entry.doctorId),
      patientUserId: account.$id,
      schedule,
      durationMinutes,
      timeZone: schedulingRules.timezone,
      doctorBufferMinutes: schedulingRules.bufferMinutes,
    }, async transactionId => {
      const currentSlotAppointment = await tablesDB.getRow({
        databaseId,
        tableId: appointmentTableId,
        rowId: String(entry.offeredAppointmentId),
        transactionId,
      });
      if (currentSlotAppointment.status !== "cancelled" ||
          currentSlotAppointment.doctorId !== entry.doctorId ||
          new Date(String(currentSlotAppointment.schedule)).getTime() !== schedule.getTime()) {
        throw new Error("WAITLIST_SLOT_NO_LONGER_AVAILABLE");
      }

      await assertDoctorAvailability(
        String(entry.doctorId),
        schedule,
        durationMinutes,
        appointmentId,
        entryId,
      );
      await assertPatientAvailability(
        account.$id,
        schedule,
        durationMinutes,
        appointmentId,
        entryId,
      );

      let existingAppointment: Record<string, unknown> | null = null;
      try {
        existingAppointment = await tablesDB.getRow({
          databaseId,
          tableId: appointmentTableId,
          rowId: appointmentId,
          transactionId,
        }) as unknown as Record<string, unknown>;
      } catch (error: unknown) {
        if ((error as { code?: number })?.code !== 404) throw error;
      }

      let booking: Record<string, unknown>;
      if (existingAppointment) {
        if (existingAppointment.userId !== account.$id ||
            existingAppointment.doctorId !== entry.doctorId ||
            new Date(String(existingAppointment.schedule)).getTime() !== schedule.getTime()) {
          throw new Error("WAITLIST_APPOINTMENT_IDENTITY_CONFLICT");
        }
        booking = existingAppointment;
      } else {
        booking = await tablesDB.createRow({
          databaseId,
          tableId: appointmentTableId,
          rowId: appointmentId,
          transactionId,
          data: {
            userId: account.$id,
            patient: patient.$id,
            primaryPhysician: String(entry.primaryPhysician),
            doctorId: String(entry.doctorId),
            schedule: schedule.toISOString(),
            status: "pending",
            reason: resolveWaitlistAppointmentReason(entry.reason),
            durationMinutes,
            ...(entry.serviceId ? { serviceId: String(entry.serviceId) } : {}),
          },
        }) as unknown as Record<string, unknown>;
      }

      await updateRowIfSnapshotCurrentInTransaction(tablesDB, {
        databaseId,
        tableId: WAITLIST_TABLE,
        rowId: entryId,
        expectedUpdatedAt: String(entry.$updatedAt || ""),
        data: { status: "accepted", acceptedAppointmentId: String(booking.$id) },
      }, transactionId);

      return booking;
    });

    await Promise.all([
      createCarePulseNotification({
        notificationId: patientNotificationId, recipientUserId: account.$id, recipientRole: "patient",
        type: "appointment_created", title: "Waitlist slot requested",
        message: "Your request for the released slot has been sent to the doctor for confirmation.",
        resourceType: "appointment", resourceId: String(appointment.$id),
      }),
      createCarePulseNotification({
        notificationId: doctorNotificationId, recipientUserId: doctor.userId, recipientRole: "doctor",
        type: "appointment_created", title: "New waitlist appointment request",
        message: "A patient accepted a released appointment slot. Review the new booking request.",
        resourceType: "appointment", resourceId: String(appointment.$id),
      }),
      createCarePulseAuditEvent({
        actorUserId: account.$id, actorRole: "patient", action: "waitlist.offer_accepted",
        resourceType: "appointment_waitlist", resourceId: entryId, patientId: String(patient.$id),
        summary: "Patient accepted a released appointment slot and submitted a new booking request.",
      }),
    ]);
    revalidatePath("/patients/" + account.$id + "/dashboard/appointments");
    revalidatePath("/doctor/appointments");
    revalidatePath("/admin/appointments");
    return { success: true as const, appointment: parseStringify(appointment) };
  } catch (error) {
    const appwriteError = error as { code?: number; type?: string };
    const message = error instanceof Error ? error.message : "";
    if (message === "APPOINTMENT_STATE_CONFLICT") {
      return { success: false as const, error: "This waitlist offer changed while you were responding. Refresh the page and review its current status." };
    }
    if (message === "APPOINTMENT_SCHEDULE_CONFLICT") {
      return { success: false as const, error: "That time has just been reserved by another booking. Refresh the page and review other available appointments." };
    }
    if (message === "WAITLIST_SLOT_NO_LONGER_AVAILABLE") {
      return { success: false as const, error: "That cancellation slot is no longer available. Refresh your waitlist and appointments." };
    }
    if (message === "PATIENT_TIME_CONFLICT") {
      const failedEntry = await tablesDB.getRow({
        databaseId,
        tableId: WAITLIST_TABLE,
        rowId: entryId,
      }).catch(() => null);
      if (failedEntry) {
        await updateRowIfSnapshotCurrent(tablesDB, {
          databaseId,
          tableId: WAITLIST_TABLE,
          rowId: entryId,
          expectedUpdatedAt: String(failedEntry.$updatedAt || ""),
          data: { status: "declined" },
        }).catch(() => undefined);
      }
      await createCarePulseAuditEvent({ actorUserId: account.$id, actorRole: "patient", action: "waitlist.offer_unusable", resourceType: "appointment_waitlist", resourceId: entryId, summary: "Patient could not accept the offer because of another active appointment." });
      if (failedEntry && typeof failedEntry.offeredAppointmentId === "string") {
        await offerWaitlistForCancelledAppointment(failedEntry.offeredAppointmentId).catch(() => undefined);
      }
      return { success: false as const, error: "You already have another appointment at that time. The slot has been released to the next matching patient." };
    }
    if ([
      "DOCTOR_TIME_CONFLICT", "DOCTOR_NOT_AVAILABLE", "DOCTOR_AVAILABILITY_NOT_CONFIGURED",
      "DOCTOR_PROFILE_INACTIVE", "DOCTOR_PROFILE_NOT_FOUND", "CLINIC_MINIMUM_NOTICE",
      "CLINIC_MAX_ADVANCE", "CLINIC_SLOT_INTERVAL", "CLINIC_DAILY_LIMIT",
    ].includes(message)) {
      const failedEntry = await tablesDB.getRow({
        databaseId,
        tableId: WAITLIST_TABLE,
        rowId: entryId,
      }).catch(() => null);
      if (failedEntry) {
        await updateRowIfSnapshotCurrent(tablesDB, {
          databaseId,
          tableId: WAITLIST_TABLE,
          rowId: entryId,
          expectedUpdatedAt: String(failedEntry.$updatedAt || ""),
          data: { status: "expired" },
        }).catch(() => undefined);
      }
      return { success: false as const, error: "That slot no longer satisfies the clinic's scheduling rules. Your waitlist offer has been closed." };
    }
    if (message === "DOCTOR_NOT_AVAILABLE") return { success: false as const, error: "The released slot is no longer inside the doctor's published availability." };
    if (message === "CLINIC_MINIMUM_NOTICE" || message === "CLINIC_MAX_ADVANCE" || message === "CLINIC_SLOT_INTERVAL" || message === "CLINIC_DAILY_LIMIT") {
      return { success: false as const, error: "The released slot no longer satisfies the clinic's scheduling rules." };
    }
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
  await requireAdminPermission("appointments:manage");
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
    await updateRowIfSnapshotCurrent(tablesDB, {
      databaseId: DATABASE_ID,
      tableId: WAITLIST_TABLE,
      rowId: entryId,
      expectedUpdatedAt: String(entry.$updatedAt || ""),
      data: { status: "cancelled" },
    });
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
    if (error instanceof Error && error.message === "APPOINTMENT_STATE_CONFLICT") {
      return { success: false as const, error: "This waitlist request changed while you were cancelling it. Refresh and review the latest status." };
    }
    console.error("Waitlist cancellation failed:", { code: appwriteError?.code, type: appwriteError?.type });
    return { success: false as const, error: "The waitlist request could not be cancelled." };
  }
}
