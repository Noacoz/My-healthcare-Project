import { timingSafeEqual } from "node:crypto";

import { NextResponse } from "next/server";
import { ID, Query } from "node-appwrite";

import {
  APPOINTMENT_COLLECTION_ID,
  DATABASE_ID,
  DOCTOR_COLLECTION_ID,
  messaging,
  tablesDB,
} from "@/lib/appwrite.config";
import { getClinicSchedulingRules } from "@/lib/clinic-scheduling-rules";
import { expireWaitlistOffers } from "@/lib/server/waitlist";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const REMINDERS_TABLE = "appointment_reminders";
const FIFTEEN_MINUTES = 15 * 60 * 1000;

function authorized(request: Request) {
  const secret = process.env.CRON_SECRET;
  const header = request.headers.get("authorization") || "";
  const supplied = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!secret || !supplied || secret.length !== supplied.length) return false;
  return timingSafeEqual(Buffer.from(secret), Buffer.from(supplied));
}

async function createReminderIfMissing(input: {
  appointmentId: string;
  appointmentSchedule: string;
  recipientUserId: string;
  recipientRole: "patient" | "doctor";
  offset: number;
}) {
  if (!DATABASE_ID) return false;
  const existing = await tablesDB.listRows({
    databaseId: DATABASE_ID,
    tableId: REMINDERS_TABLE,
    queries: [
      Query.equal("appointmentId", [input.appointmentId]),
      Query.equal("recipientUserId", [input.recipientUserId]),
      Query.equal("reminderOffsetMinutes", [input.offset]),
      Query.limit(1),
    ],
  });
  if (existing.rows.length) return false;

  const scheduledFor = new Date(new Date(input.appointmentSchedule).getTime() - input.offset * 60 * 1000);
  await tablesDB.createRow({
    databaseId: DATABASE_ID,
    tableId: REMINDERS_TABLE,
    rowId: ID.unique(),
    data: {
      appointmentId: input.appointmentId,
      appointmentSchedule: input.appointmentSchedule,
      recipientUserId: input.recipientUserId,
      recipientRole: input.recipientRole,
      reminderOffsetMinutes: input.offset,
      scheduledFor: scheduledFor.toISOString(),
      status: "pending",
      attempts: 0,
      smsStatus: "not_requested",
    },
  });
  return true;
}

async function runReminders() {
  if (!DATABASE_ID || !APPOINTMENT_COLLECTION_ID || !DOCTOR_COLLECTION_ID) {
    return NextResponse.json({ success: false, error: "Reminder schema is not configured." }, { status: 503 });
  }

  const rules = await getClinicSchedulingRules();
  const now = new Date();
  const horizon = new Date(now.getTime() + 25 * 60 * 60 * 1000);
  const appointments = await tablesDB.listRows({
    databaseId: DATABASE_ID,
    tableId: APPOINTMENT_COLLECTION_ID,
    queries: [
      Query.equal("status", ["scheduled"]),
      Query.greaterThanEqual("schedule", now.toISOString()),
      Query.lessThanEqual("schedule", horizon.toISOString()),
      Query.limit(500),
    ],
  });

  let queued = 0;
  if (rules.remindersEnabled) {
    for (const appointment of appointments.rows) {
      const schedule = new Date(String(appointment.schedule));
      if (!Number.isFinite(schedule.getTime())) continue;
      const recipients: Array<{ userId: string; role: "patient" | "doctor" }> = [];
      if (typeof appointment.userId === "string") recipients.push({ userId: appointment.userId, role: "patient" });
      if (typeof appointment.doctorId === "string") {
        try {
          const doctor = await tablesDB.getRow({ databaseId: DATABASE_ID, tableId: DOCTOR_COLLECTION_ID, rowId: appointment.doctorId });
          if (doctor.isActive === true && typeof doctor.userId === "string" && !recipients.some(item => item.userId === doctor.userId)) {
            recipients.push({ userId: doctor.userId, role: "doctor" });
          }
        } catch { /* A missing doctor profile must not prevent the patient reminder. */ }
      }
      const offsets = [
        ...(rules.reminder24hEnabled ? [1440] : []),
        ...(rules.reminder2hEnabled ? [120] : []),
      ];
      for (const recipient of recipients) {
        for (const offset of offsets) {
          const reminderAt = schedule.getTime() - offset * 60 * 1000;
          if (reminderAt > now.getTime() + FIFTEEN_MINUTES) continue;
          if (reminderAt < now.getTime() - 24 * 60 * 60 * 1000) continue;
          try {
            if (await createReminderIfMissing({
              appointmentId: String(appointment.$id),
              appointmentSchedule: schedule.toISOString(),
              recipientUserId: recipient.userId,
              recipientRole: recipient.role,
              offset,
            })) queued += 1;
          } catch (error) {
            const appwriteError = error as { code?: number };
            if (appwriteError?.code !== 409) throw error;
          }
        }
      }
    }
  }

  const due = await tablesDB.listRows({
    databaseId: DATABASE_ID,
    tableId: REMINDERS_TABLE,
    queries: [
      Query.equal("status", ["pending", "failed", "processing"]),
      Query.lessThanEqual("scheduledFor", now.toISOString()),
      Query.limit(100),
    ],
  });

  let sent = 0;
  let failed = 0;
  let skipped = 0;
  for (const reminder of due.rows) {
    if (reminder.status === "processing" && reminder.lockedUntil && new Date(String(reminder.lockedUntil)).getTime() > Date.now()) continue;
    const attempts = Number(reminder.attempts) || 0;
    if (attempts >= 3) {
      await tablesDB.updateRow({ databaseId: DATABASE_ID, tableId: REMINDERS_TABLE, rowId: reminder.$id, data: { status: "skipped", lastError: "Maximum delivery attempts reached." } });
      skipped += 1;
      continue;
    }

    await tablesDB.updateRow({
      databaseId: DATABASE_ID,
      tableId: REMINDERS_TABLE,
      rowId: reminder.$id,
      data: { status: "processing", lockedUntil: new Date(Date.now() + 5 * 60 * 1000).toISOString(), attempts: attempts + 1 },
    });

    try {
      const appointment = await tablesDB.getRow({ databaseId: DATABASE_ID, tableId: APPOINTMENT_COLLECTION_ID, rowId: String(reminder.appointmentId) });
      const currentSchedule = new Date(String(appointment.schedule));
      const queuedSchedule = new Date(String(reminder.appointmentSchedule));
      if (appointment.status !== "scheduled" || !Number.isFinite(currentSchedule.getTime()) ||
          !Number.isFinite(queuedSchedule.getTime()) || currentSchedule.getTime() !== queuedSchedule.getTime()) {
        await tablesDB.updateRow({ databaseId: DATABASE_ID, tableId: REMINDERS_TABLE, rowId: reminder.$id, data: { status: "skipped", lockedUntil: null, lastError: "Appointment was cancelled, completed or rescheduled." } });
        skipped += 1;
        continue;
      }

      const offset = Number(reminder.reminderOffsetMinutes);
      const offsetEnabled = offset === 1440 ? rules.reminder24hEnabled : offset === 120 ? rules.reminder2hEnabled : false;
      if (!rules.remindersEnabled || !offsetEnabled) {
        await tablesDB.updateRow({ databaseId: DATABASE_ID, tableId: REMINDERS_TABLE, rowId: reminder.$id, data: { status: "skipped", lockedUntil: null, lastError: "This reminder type is disabled by current clinic settings." } });
        skipped += 1;
        continue;
      }

      if (reminder.recipientRole === "patient" && appointment.userId !== reminder.recipientUserId) {
        await tablesDB.updateRow({ databaseId: DATABASE_ID, tableId: REMINDERS_TABLE, rowId: reminder.$id, data: { status: "skipped", lockedUntil: null, lastError: "Patient recipient no longer matches the appointment owner." } });
        skipped += 1;
        continue;
      }
      if (reminder.recipientRole === "doctor") {
        if (typeof appointment.doctorId !== "string") {
          await tablesDB.updateRow({ databaseId: DATABASE_ID, tableId: REMINDERS_TABLE, rowId: reminder.$id, data: { status: "skipped", lockedUntil: null, lastError: "Appointment has no active doctor assignment." } });
          skipped += 1;
          continue;
        }
        const doctor = await tablesDB.getRow({ databaseId: DATABASE_ID, tableId: DOCTOR_COLLECTION_ID, rowId: appointment.doctorId });
        if (doctor.isActive !== true || doctor.userId !== reminder.recipientUserId) {
          await tablesDB.updateRow({ databaseId: DATABASE_ID, tableId: REMINDERS_TABLE, rowId: reminder.$id, data: { status: "skipped", lockedUntil: null, lastError: "Doctor recipient is no longer active or assigned." } });
          skipped += 1;
          continue;
        }
      }

      const offsetLabel = offset === 1440 ? "24-hour" : "2-hour";
      const message = reminder.recipientRole === "doctor"
        ? "You have a patient appointment coming up. Open CarePulse to review your schedule."
        : "Your CarePulse appointment is coming up. Open your patient portal to review the date and time.";
      let notificationSent = false;
      try {
        await tablesDB.createRow({
          databaseId: DATABASE_ID,
          tableId: "notifications",
          rowId: String(reminder.$id),
          data: {
            recipientUserId: String(reminder.recipientUserId),
            recipientRole: reminder.recipientRole,
            type: "appointment_reminder",
            title: offsetLabel + " appointment reminder",
            message,
            resourceType: "appointment",
            resourceId: String(reminder.appointmentId),
            isRead: false,
          },
        });
        notificationSent = true;
      } catch (error) {
        const appwriteError = error as { code?: number };
        if (appwriteError?.code === 409) notificationSent = true;
        else throw error;
      }

      let smsStatus: "not_requested" | "sent" | "failed" = "not_requested";
      if (process.env.CARE_PULSE_SMS_REMINDERS_ENABLED === "true" && reminder.smsStatus !== "sent") {
        try {
          await messaging.createSms({
            messageId: String(reminder.$id),
            content: "CarePulse reminder: You have an appointment soon. Please sign in to review your appointment details.",
            users: [String(reminder.recipientUserId)],
          });
          smsStatus = "sent";
        } catch (error) {
          const appwriteError = error as { code?: number; type?: string };
          smsStatus = appwriteError?.code === 409 ? "sent" : "failed";
          if (smsStatus === "failed") console.error("Appointment reminder SMS failed:", { code: appwriteError?.code, type: appwriteError?.type });
        }
      } else if (reminder.smsStatus === "sent") {
        smsStatus = "sent";
      }

      if (!notificationSent && smsStatus !== "sent") throw new Error("NO_DELIVERY_CHANNEL_SUCCEEDED");
      await tablesDB.updateRow({
        databaseId: DATABASE_ID,
        tableId: REMINDERS_TABLE,
        rowId: reminder.$id,
        data: { status: "sent", sentAt: new Date().toISOString(), lockedUntil: null, smsStatus, lastError: notificationSent ? "" : "In-app notification failed; SMS delivered." },
      });
      sent += 1;
    } catch (error) {
      await tablesDB.updateRow({
        databaseId: DATABASE_ID,
        tableId: REMINDERS_TABLE,
        rowId: reminder.$id,
        data: { status: "failed", lockedUntil: null, lastError: error instanceof Error ? error.message.slice(0, 500) : "Unknown delivery error." },
      });
      failed += 1;
    }
  }

  let expiredOffers = 0;
  try { expiredOffers = await expireWaitlistOffers(); }
  catch (error) { console.error("Waitlist expiry sweep failed:", error instanceof Error ? error.message : "UNKNOWN"); }

  return NextResponse.json({ success: true, queued, sent, failed, skipped, expiredOffers, checkedAppointments: appointments.rows.length, checkedAt: new Date().toISOString() });
}

async function handler(request: Request) {
  if (!authorized(request)) return NextResponse.json({ success: false, error: "Unauthorized." }, { status: 401 });
  try { return await runReminders(); }
  catch (error) {
    const appwriteError = error as { code?: number; type?: string };
    console.error("Appointment reminder cron failed:", { code: appwriteError?.code, type: appwriteError?.type });
    return NextResponse.json({ success: false, error: "Reminder processing failed. Check server logs." }, { status: 500 });
  }
}

export async function GET(request: Request) { return handler(request); }
export async function POST(request: Request) { return handler(request); }
