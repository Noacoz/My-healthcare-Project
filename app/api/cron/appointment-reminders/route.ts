import { NextResponse } from "next/server";
import { ID, Query } from "node-appwrite";

import {
  APPOINTMENT_COLLECTION_ID,
  DATABASE_ID,
  DOCTOR_COLLECTION_ID,
  tablesDB,
} from "@/lib/appwrite.config";
import { getClinicSchedulingRules } from "@/lib/clinic-scheduling-rules";
import { isAuthorizedCronRequest } from "@/lib/cron-auth";
import { decideReminderClaim, getReminderAppointmentWindow, getReminderRunHealth } from "@/lib/reminder-scheduler-logic";
import { expireWaitlistOffers } from "@/lib/server/waitlist";
import { APPWRITE_TRANSACTION_TTL_SECONDS } from "@/lib/transactional-row";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const REMINDERS_TABLE = "appointment_reminders";
const FIFTEEN_MINUTES = 15 * 60 * 1000;
const MAX_REMINDER_LATE_MS = 60 * 60 * 1000;
const REMINDER_MAX_ATTEMPTS = 3;
const REMINDER_LOCK_MS = 5 * 60 * 1000;
const APPOINTMENT_PAGE_SIZE = 500;
const APPOINTMENT_SCAN_LIMIT = 5000;
const DUE_PAGE_SIZE = 100;
const PROCESS_CONCURRENCY = 6;

type ReminderAppointment = {
  $id: string;
  schedule: string;
  status: string;
  userId?: string;
  doctorId?: string;
};

type ReminderRow = {
  $id: string;
  appointmentId: string;
  appointmentSchedule: string;
  recipientUserId: string;
  recipientRole: "patient" | "doctor";
  reminderOffsetMinutes: number;
  scheduledFor: string;
  status: string;
  attempts?: number;
  lockedUntil?: string | null;
};

type ClaimResult =
  | { kind: "claimed"; reminder: ReminderRow }
  | { kind: "skipped" }
  | { kind: "ignored" };

function appwriteErrorCode(error: unknown) {
  return (error as { code?: number } | null)?.code;
}

function isConflict(error: unknown) {
  return appwriteErrorCode(error) === 409;
}

async function rollbackTransaction(transactionId: string) {
  try {
    await tablesDB.updateTransaction({ transactionId, rollback: true });
  } catch {
    // The transaction may already have expired or been finalized.
  }
}

function mapWithConcurrency<T>(
  items: T[],
  concurrency: number,
  task: (item: T) => Promise<void>,
) {
  let nextIndex = 0;
  const workerCount = Math.min(Math.max(1, concurrency), items.length);
  return Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (nextIndex < items.length) {
        const item = items[nextIndex];
        nextIndex += 1;
        await task(item);
      }
    }),
  );
}

function authorized(request: Request) {
  return isAuthorizedCronRequest(request.headers.get("authorization"), process.env.CRON_SECRET);
}

async function createReminderIfMissing(input: {
  appointmentId: string;
  appointmentSchedule: string;
  recipientUserId: string;
  recipientRole: "patient" | "doctor";
  offset: number;
}) {
  if (!DATABASE_ID) return false;

  const scheduledFor = new Date(
    new Date(input.appointmentSchedule).getTime() - input.offset * 60 * 1000,
  );

  try {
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
  } catch (error) {
    // The live schema has an available unique index over appointment, recipient,
    // offset and schedule. The index is the concurrency-safe deduplication guard.
    if (isConflict(error)) return false;
    throw error;
  }
}

async function listAppointmentsForReminderOffset(now: Date, offsetMinutes: number) {
  const window = getReminderAppointmentWindow(
    now.getTime(),
    offsetMinutes,
    MAX_REMINDER_LATE_MS,
    FIFTEEN_MINUTES,
  );
  const appointments: ReminderAppointment[] = [];
  let total = 0;

  for (let pageOffset = 0; pageOffset < APPOINTMENT_SCAN_LIMIT; pageOffset += APPOINTMENT_PAGE_SIZE) {
    const page = await tablesDB.listRows({
      databaseId: DATABASE_ID!,
      tableId: APPOINTMENT_COLLECTION_ID!,
      queries: [
        Query.equal("status", ["scheduled"]),
        Query.greaterThanEqual("schedule", window.startAt),
        Query.lessThanEqual("schedule", window.endAt),
        Query.orderAsc("schedule"),
        Query.limit(APPOINTMENT_PAGE_SIZE),
        ...(pageOffset ? [Query.offset(pageOffset)] : []),
      ],
    });

    appointments.push(...page.rows as unknown as ReminderAppointment[]);
    total = page.total;
    if (appointments.length >= total || page.rows.length < APPOINTMENT_PAGE_SIZE) break;
  }

  if (appointments.length < total) {
    throw new Error("REMINDER_APPOINTMENT_SCAN_LIMIT_EXCEEDED");
  }
  return appointments;
}

async function queueAppointmentsForOffset(now: Date, offsetMinutes: number) {
  const appointments = await listAppointmentsForReminderOffset(now, offsetMinutes);
  let queued = 0;

  await mapWithConcurrency(appointments, PROCESS_CONCURRENCY, async appointment => {
    const schedule = new Date(String(appointment.schedule));
    if (!Number.isFinite(schedule.getTime()) || appointment.status !== "scheduled") return;

    const recipients: Array<{ userId: string; role: "patient" | "doctor" }> = [];
    if (typeof appointment.userId === "string" && appointment.userId) {
      recipients.push({ userId: appointment.userId, role: "patient" });
    }

    if (typeof appointment.doctorId === "string" && appointment.doctorId) {
      try {
        const doctor = await tablesDB.getRow({
          databaseId: DATABASE_ID!,
          tableId: DOCTOR_COLLECTION_ID!,
          rowId: appointment.doctorId,
        });
        if (doctor.isActive === true && typeof doctor.userId === "string" &&
            doctor.userId && !recipients.some(item => item.userId === doctor.userId)) {
          recipients.push({ userId: doctor.userId, role: "doctor" });
        }
      } catch (error) {
        // A genuinely missing doctor profile must not suppress the patient reminder.
        // Permission, network and server failures must be surfaced for a retry.
        if (appwriteErrorCode(error) !== 404) throw error;
      }
    }

    for (const recipient of recipients) {
      if (await createReminderIfMissing({
        appointmentId: String(appointment.$id),
        appointmentSchedule: schedule.toISOString(),
        recipientUserId: recipient.userId,
        recipientRole: recipient.role,
        offset: offsetMinutes,
      })) {
        queued += 1;
      }
    }
  });

  return { queued, checkedAppointments: appointments.length };
}

async function queueDueAppointmentReminders(now: Date, rules: Awaited<ReturnType<typeof getClinicSchedulingRules>>) {
  if (!rules.remindersEnabled) return { queued: 0, checkedAppointments: 0 };

  const offsets = [
    ...(rules.reminder24hEnabled ? [1440] : []),
    ...(rules.reminder2hEnabled ? [120] : []),
  ];
  let queued = 0;
  let checkedAppointments = 0;

  for (const offset of offsets) {
    const result = await queueAppointmentsForOffset(now, offset);
    queued += result.queued;
    checkedAppointments += result.checkedAppointments;
  }

  return { queued, checkedAppointments };
}

async function claimReminder(reminderId: string): Promise<ClaimResult> {
  const transaction = await tablesDB.createTransaction({ ttl: APPWRITE_TRANSACTION_TTL_SECONDS });
  let transactionOpen = true;

  try {
    const reminder = await tablesDB.getRow({
      databaseId: DATABASE_ID!,
      tableId: REMINDERS_TABLE,
      rowId: reminderId,
      transactionId: transaction.$id,
    }) as unknown as ReminderRow;

    const decision = decideReminderClaim(
      reminder,
      Date.now(),
      MAX_REMINDER_LATE_MS,
      REMINDER_MAX_ATTEMPTS,
    );

    if (decision === "busy" || decision === "terminal") {
      await rollbackTransaction(transaction.$id);
      transactionOpen = false;
      return { kind: "ignored" };
    }

    if (decision === "skip-late" || decision === "skip-attempts") {
      await tablesDB.updateRow({
        databaseId: DATABASE_ID!,
        tableId: REMINDERS_TABLE,
        rowId: reminderId,
        data: {
          status: "skipped",
          lockedUntil: null,
          lastError: decision === "skip-late"
            ? "Reminder delivery window has passed."
            : "Maximum delivery attempts reached.",
        },
        transactionId: transaction.$id,
      });
      await tablesDB.updateTransaction({ transactionId: transaction.$id, commit: true });
      transactionOpen = false;
      return { kind: "skipped" };
    }

    const attempts = Number(reminder.attempts) || 0;
    const lockedUntil = new Date(Date.now() + REMINDER_LOCK_MS).toISOString();
    await tablesDB.updateRow({
      databaseId: DATABASE_ID!,
      tableId: REMINDERS_TABLE,
      rowId: reminderId,
      data: {
        status: "processing",
        lockedUntil,
        attempts: attempts + 1,
      },
      transactionId: transaction.$id,
    });
    await tablesDB.updateTransaction({ transactionId: transaction.$id, commit: true });
    transactionOpen = false;

    return {
      kind: "claimed",
      reminder: { ...reminder, status: "processing", attempts: attempts + 1, lockedUntil },
    };
  } catch (error) {
    if (transactionOpen) await rollbackTransaction(transaction.$id);
    if (isConflict(error) || appwriteErrorCode(error) === 404) return { kind: "ignored" };
    throw error;
  }
}

async function setReminderState(
  reminderId: string,
  status: "sent" | "failed" | "skipped",
  data: Record<string, unknown>,
) {
  await tablesDB.updateRow({
    databaseId: DATABASE_ID!,
    tableId: REMINDERS_TABLE,
    rowId: reminderId,
    data: { status, lockedUntil: null, ...data },
  });
}

async function deliverClaimedReminder(reminder: ReminderRow, rules: Awaited<ReturnType<typeof getClinicSchedulingRules>>) {
  try {
    const appointment = await tablesDB.getRow({
      databaseId: DATABASE_ID!,
      tableId: APPOINTMENT_COLLECTION_ID!,
      rowId: String(reminder.appointmentId),
    });

    const currentSchedule = new Date(String(appointment.schedule));
    const queuedSchedule = new Date(String(reminder.appointmentSchedule));
    if (appointment.status !== "scheduled" || !Number.isFinite(currentSchedule.getTime()) ||
        !Number.isFinite(queuedSchedule.getTime()) ||
        currentSchedule.getTime() !== queuedSchedule.getTime()) {
      await setReminderState(reminder.$id, "skipped", {
        lastError: "Appointment was cancelled, completed or rescheduled.",
      });
      return "skipped" as const;
    }

    const offset = Number(reminder.reminderOffsetMinutes);
    const offsetEnabled = offset === 1440
      ? rules.reminder24hEnabled
      : offset === 120
        ? rules.reminder2hEnabled
        : false;

    if (!rules.remindersEnabled || !offsetEnabled) {
      await setReminderState(reminder.$id, "skipped", {
        lastError: "This reminder type is disabled by current clinic settings.",
      });
      return "skipped" as const;
    }

    if (reminder.recipientRole === "patient" && appointment.userId !== reminder.recipientUserId) {
      await setReminderState(reminder.$id, "skipped", {
        lastError: "Patient recipient no longer matches the appointment owner.",
      });
      return "skipped" as const;
    }

    if (reminder.recipientRole === "doctor") {
      if (typeof appointment.doctorId !== "string" || !appointment.doctorId) {
        await setReminderState(reminder.$id, "skipped", {
          lastError: "Appointment has no active doctor assignment.",
        });
        return "skipped" as const;
      }

      const doctor = await tablesDB.getRow({
        databaseId: DATABASE_ID!,
        tableId: DOCTOR_COLLECTION_ID!,
        rowId: appointment.doctorId,
      });
      if (doctor.isActive !== true || doctor.userId !== reminder.recipientUserId) {
        await setReminderState(reminder.$id, "skipped", {
          lastError: "Doctor recipient is no longer active or assigned.",
        });
        return "skipped" as const;
      }
    } else if (reminder.recipientRole !== "patient") {
      await setReminderState(reminder.$id, "skipped", {
        lastError: "Unsupported reminder recipient role.",
      });
      return "skipped" as const;
    }

    const offsetLabel = offset === 1440 ? "24-hour" : "2-hour";
    const message = reminder.recipientRole === "doctor"
      ? "You have a patient appointment coming up. Open CarePulse to review your schedule."
      : "Your CarePulse appointment is coming up. Open your patient portal to review the date and time.";

    try {
      await tablesDB.createRow({
        databaseId: DATABASE_ID!,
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
    } catch (error) {
      // A prior attempt may have created the deterministic notification row and
      // failed before the reminder status was updated. A 409 is idempotent success.
      if (!isConflict(error)) throw error;
    }

    await setReminderState(reminder.$id, "sent", {
      sentAt: new Date().toISOString(),
      smsStatus: "not_requested",
      lastError: "",
    });
    return "sent" as const;
  } catch (error) {
    if (appwriteErrorCode(error) === 404) {
      await setReminderState(reminder.$id, "skipped", {
        lastError: "The appointment or assigned doctor record no longer exists.",
      });
      return "skipped" as const;
    }

    await setReminderState(reminder.$id, "failed", {
      lastError: error instanceof Error ? error.message.slice(0, 500) : "Unknown delivery error.",
    });
    return "failed" as const;
  }
}

async function processDueReminders(rules: Awaited<ReturnType<typeof getClinicSchedulingRules>>) {
  const [pendingDue, retryableProcessing, unlockedProcessing] = await Promise.all([
    tablesDB.listRows({
      databaseId: DATABASE_ID!,
      tableId: REMINDERS_TABLE,
      queries: [
        Query.equal("status", ["pending", "failed"]),
        Query.lessThanEqual("scheduledFor", new Date().toISOString()),
        Query.orderAsc("scheduledFor"),
        Query.limit(DUE_PAGE_SIZE),
      ],
    }),
    tablesDB.listRows({
      databaseId: DATABASE_ID!,
      tableId: REMINDERS_TABLE,
      queries: [
        Query.equal("status", ["processing"]),
        Query.lessThanEqual("scheduledFor", new Date().toISOString()),
        Query.lessThanEqual("lockedUntil", new Date().toISOString()),
        Query.orderAsc("scheduledFor"),
        Query.limit(DUE_PAGE_SIZE),
      ],
    }),
    tablesDB.listRows({
      databaseId: DATABASE_ID!,
      tableId: REMINDERS_TABLE,
      queries: [
        Query.equal("status", ["processing"]),
        Query.lessThanEqual("scheduledFor", new Date().toISOString()),
        Query.isNull("lockedUntil"),
        Query.orderAsc("scheduledFor"),
        Query.limit(DUE_PAGE_SIZE),
      ],
    }),
  ]);

  const dueRows = Array.from(new Map(
    [...pendingDue.rows, ...retryableProcessing.rows, ...unlockedProcessing.rows]
      .map(row => [String(row.$id), row as unknown as ReminderRow]),
  ).values());

  const counts = { sent: 0, failed: 0, skipped: 0 };
  await mapWithConcurrency(dueRows, PROCESS_CONCURRENCY, async reminder => {
    const claim = await claimReminder(reminder.$id);
    if (claim.kind === "skipped") {
      counts.skipped += 1;
      return;
    }
    if (claim.kind === "ignored") return;

    const result = await deliverClaimedReminder(claim.reminder, rules);
    counts[result] += 1;
  });

  return counts;
}

async function runReminders() {
  if (!DATABASE_ID || !APPOINTMENT_COLLECTION_ID || !DOCTOR_COLLECTION_ID) {
    return NextResponse.json(
      { success: false, error: "Reminder schema is not configured." },
      { status: 503 },
    );
  }

  const rules = await getClinicSchedulingRules();

  // Process the already-due queue first. A queue-generation scan failure must
  // never prevent existing reminders from being delivered.
  const delivery = await processDueReminders(rules);

  let queued = 0;
  let checkedAppointments = 0;
  let queueScanFailed = false;
  try {
    const queueResult = await queueDueAppointmentReminders(new Date(), rules);
    queued = queueResult.queued;
    checkedAppointments = queueResult.checkedAppointments;
  } catch (error) {
    queueScanFailed = true;
    const appwriteError = error as { code?: number; type?: string };
    console.error("Appointment reminder queue scan failed:", {
      code: appwriteError?.code,
      type: appwriteError?.type,
      reason: error instanceof Error ? error.message : "UNKNOWN",
    });
  }

  let expiredOffers = 0;
  let waitlistSweepFailed = false;
  try {
    expiredOffers = await expireWaitlistOffers();
  } catch (error) {
    waitlistSweepFailed = true;
    console.error("Waitlist expiry sweep failed:", error instanceof Error ? error.message : "UNKNOWN");
  }

  const health = getReminderRunHealth({
    queueScanFailed,
    deliveryFailed: delivery.failed,
    waitlistSweepFailed,
  });
  const body = {
    success: health.success,
    queued,
    sent: delivery.sent,
    failed: delivery.failed,
    skipped: delivery.skipped,
    expiredOffers,
    checkedAppointments,
    queueScanComplete: health.queueScanComplete,
    deliveryComplete: health.deliveryComplete,
    waitlistSweepComplete: health.waitlistSweepComplete,
    checkedAt: new Date().toISOString(),
  };

  return NextResponse.json(body, { status: health.statusCode });
}

export async function POST(request: Request) {
  if (!authorized(request)) {
    return NextResponse.json({ success: false, error: "Unauthorized." }, { status: 401 });
  }

  try {
    return await runReminders();
  } catch (error) {
    const appwriteError = error as { code?: number; type?: string };
    console.error("Appointment reminder cron failed:", {
      code: appwriteError?.code,
      type: appwriteError?.type,
    });
    return NextResponse.json(
      { success: false, error: "Reminder processing failed. Check server logs." },
      { status: 500 },
    );
  }
}

export async function GET() {
  return NextResponse.json(
    { success: false, error: "Method not allowed. Use POST." },
    { status: 405, headers: { Allow: "POST" } },
  );
}
