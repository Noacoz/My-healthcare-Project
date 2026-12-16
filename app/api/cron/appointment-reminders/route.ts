import { createHash, timingSafeEqual } from "node:crypto";

import { NextResponse } from "next/server";
import { Query } from "node-appwrite";

import {
  APPOINTMENT_COLLECTION_ID,
  DATABASE_ID,
  DOCTOR_COLLECTION_ID,
  NOTIFICATION_COLLECTION_ID,
  tablesDB,
} from "@/lib/appwrite.config";
import { getClinicSchedulingRules } from "@/lib/clinic-scheduling-rules";
import { offerWaitlistForCancelledSlot } from "@/lib/server/waitlist";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const OFFSETS = [
  { minutes: 1440, graceMinutes: 240 },
  { minutes: 120, graceMinutes: 180 },
];

function authorised(request: Request) {
  const secret = process.env.CRON_SECRET;
  const supplied = request.headers.get("authorization") || "";
  if (!secret || !supplied.startsWith("Bearer ")) return false;
  const actual = Buffer.from(supplied.slice(7));
  const expected = Buffer.from(secret);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

async function sendReminder(input: {
  appointmentId: string;
  recipientUserId: string;
  recipientRole: "patient" | "doctor";
  schedule: Date;
  offsetMinutes: number;
}) {
  const reminderTable = "appointment_reminders";
  const dedupeKey = [input.appointmentId, input.recipientRole, input.offsetMinutes, input.schedule.toISOString()].join(":");
  const existing = await tablesDB.listRows({
    databaseId: DATABASE_ID!,
    tableId: reminderTable,
    queries: [Query.equal("dedupeKey", [dedupeKey]), Query.limit(1)],
  });
  let reminder = existing.rows[0];
  if (reminder?.status === "sent" || reminder?.status === "skipped") return "already-handled";

  if (!reminder) {
    try {
      reminder = await tablesDB.createRow({
        databaseId: DATABASE_ID!,
        tableId: reminderTable,
        rowId: createHash("sha256").update(dedupeKey).digest("hex").slice(0, 36),
        data: {
          appointmentId: input.appointmentId,
          recipientUserId: input.recipientUserId,
          recipientRole: input.recipientRole,
          reminderOffsetMinutes: input.offsetMinutes,
          scheduledFor: new Date(input.schedule.getTime() - input.offsetMinutes * 60_000).toISOString(),
          status: "pending",
          dedupeKey,
          attemptCount: 0,
        },
      });
    } catch (error: unknown) {
      const appwriteError = error as { code?: number };
      if (appwriteError.code === 409) return "duplicate";
      throw error;
    }
  }

  try {
    try {
      await tablesDB.createRow({
      databaseId: DATABASE_ID!,
      tableId: NOTIFICATION_COLLECTION_ID!,
      rowId: createHash("sha256").update("notification:" + dedupeKey).digest("hex").slice(0, 36),
      data: {
        recipientUserId: input.recipientUserId,
        recipientRole: input.recipientRole,
        type: "appointment_scheduled",
        title: input.recipientRole === "patient" ? "Upcoming appointment reminder" : "Upcoming patient appointment",
        message: input.recipientRole === "patient"
          ? "You have an appointment coming up. Open CarePulse to review the confirmed date and time."
          : "You have a patient appointment coming up. Open CarePulse to review your schedule.",
        resourceType: "appointment",
        resourceId: input.appointmentId,
        isRead: false,
      },
      });
    } catch (error: unknown) {
      const appwriteError = error as { code?: number };
      if (appwriteError.code !== 409) throw error;
    }
    await tablesDB.updateRow({
      databaseId: DATABASE_ID!,
      tableId: reminderTable,
      rowId: reminder.$id,
      data: { status: "sent", sentAt: new Date().toISOString(), attemptCount: Number(reminder.attemptCount || 0) + 1, lastError: "" },
    });
    return "sent";
  } catch (error: unknown) {
    await tablesDB.updateRow({
      databaseId: DATABASE_ID!,
      tableId: reminderTable,
      rowId: reminder.$id,
      data: { status: "failed", attemptCount: Number(reminder.attemptCount || 0) + 1, lastError: "Notification delivery failed." },
    }).catch(() => undefined);
    throw error;
  }
}

export async function GET(request: Request) {
  if (!authorised(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!DATABASE_ID || !APPOINTMENT_COLLECTION_ID || !DOCTOR_COLLECTION_ID || !NOTIFICATION_COLLECTION_ID || !process.env.CRON_SECRET) {
    return NextResponse.json({ error: "Reminder service is not configured." }, { status: 503 });
  }

  try {
    const rules = await getClinicSchedulingRules();
    const now = new Date();
    const expiredOffers = await tablesDB.listRows({
      databaseId: DATABASE_ID,
      tableId: "appointment_waitlist",
      queries: [Query.equal("status", ["offered"]), Query.limit(100)],
    }).catch(() => ({ rows: [] }));
    for (const offer of expiredOffers.rows) {
      if (!offer.offerExpiresAt || new Date(String(offer.offerExpiresAt)).getTime() > now.getTime()) continue;
      await tablesDB.updateRow({
        databaseId: DATABASE_ID,
        tableId: "appointment_waitlist",
        rowId: String(offer.$id),
        data: { status: "expired", updatedAt: now.toISOString() },
      });
      await offerWaitlistForCancelledSlot(String(offer.offeredAppointmentId || "")).catch(() => false);
    }
    if (!rules.remindersEnabled) return NextResponse.json({ success: true, disabled: true, waitlistOffersExpired: expiredOffers.rows.length, sent: 0 });

    const appointments = await tablesDB.listRows({
      databaseId: DATABASE_ID,
      tableId: APPOINTMENT_COLLECTION_ID,
      queries: [Query.equal("status", ["scheduled"]), Query.limit(500)],
    });
    let sent = 0;
    let skipped = 0;
    let failed = 0;

    for (const appointment of appointments.rows) {
      const schedule = new Date(String(appointment.schedule));
      if (!Number.isFinite(schedule.getTime()) || schedule.getTime() <= now.getTime() + 15 * 60_000) continue;
      for (const offset of OFFSETS) {
        const dueAt = schedule.getTime() - offset.minutes * 60_000;
        if (dueAt > now.getTime() || now.getTime() - dueAt > offset.graceMinutes * 60_000) continue;

        const recipients: Array<{ userId: string; role: "patient" | "doctor" }> = [];
        if (typeof appointment.userId === "string" && appointment.userId) recipients.push({ userId: appointment.userId, role: "patient" });
        if (typeof appointment.doctorId === "string" && appointment.doctorId) {
          try {
            const doctor = await tablesDB.getRow({ databaseId: DATABASE_ID, tableId: DOCTOR_COLLECTION_ID, rowId: appointment.doctorId });
            if (doctor.isActive === true && typeof doctor.userId === "string") recipients.push({ userId: doctor.userId, role: "doctor" });
          } catch { /* An unlinked doctor must not prevent the patient reminder. */ }
        }

        for (const recipient of recipients) {
          try {
            const result = await sendReminder({
              appointmentId: String(appointment.$id),
              recipientUserId: recipient.userId,
              recipientRole: recipient.role,
              schedule,
              offsetMinutes: offset.minutes,
            });
            if (result === "sent") sent += 1;
            else skipped += 1;
          } catch {
            failed += 1;
          }
        }
      }
    }

    return NextResponse.json({ success: true, scanned: appointments.rows.length, sent, skipped, failed, generatedAt: now.toISOString() });
  } catch (error: unknown) {
    const appwriteError = error as { code?: number; type?: string };
    console.error("Appointment reminder job failed:", { code: appwriteError.code, type: appwriteError.type });
    return NextResponse.json({ error: "Reminder job failed." }, { status: 500 });
  }
}
