import "server-only";

import { Query } from "node-appwrite";

import {
  APPOINTMENT_COLLECTION_ID,
  DATABASE_ID,
  DOCTOR_COLLECTION_ID,
  tablesDB,
} from "@/lib/appwrite.config";
import { getClinicSchedulingRules } from "@/lib/clinic-scheduling-rules";
import { assertDoctorAvailability, assertPatientAvailability } from "@/lib/doctor-availability";
import { withAppointmentScheduleLocks } from "@/lib/server/appointment-schedule-locks";
import { APPWRITE_TRANSACTION_TTL_SECONDS } from "@/lib/transactional-row";
import { createCarePulseAuditEvent, createCarePulseNotification } from "@/lib/server/operations";

const WAITLIST_TABLE = "appointment_waitlist";

type WaitlistRow = {
  $id: string;
  userId: string;
  doctorId: string;
  serviceId?: string | null;
  durationMinutes: number;
  preferredStartAt: string;
  preferredEndAt: string;
  status: string;
  offeredAppointmentId?: string | null;
  offeredSchedule?: string | null;
  offerExpiresAt?: string | null;
};

function appwriteErrorCode(error: unknown) {
  return (error as { code?: number } | null)?.code;
}

async function rollbackTransaction(transactionId: string) {
  try {
    await tablesDB.updateTransaction({ transactionId, rollback: true });
  } catch {
    // The transaction may already have expired or been finalized.
  }
}

function candidateMatchesSlot(
  candidate: Pick<WaitlistRow, "preferredStartAt" | "preferredEndAt" | "serviceId" | "durationMinutes">,
  serviceId: unknown,
  slotStartMs: number,
) {
  const start = new Date(String(candidate.preferredStartAt)).getTime();
  const end = new Date(String(candidate.preferredEndAt)).getTime();
  const serviceMatches = !candidate.serviceId || candidate.serviceId === serviceId;
  const duration = Number(candidate.durationMinutes);
  const slotDuration = Number.isInteger(duration) && duration >= 5 && duration <= 480 ? duration : 30;

  return Number.isFinite(start) && Number.isFinite(end) && start <= slotStartMs &&
    slotStartMs + slotDuration * 60_000 <= end && serviceMatches;
}

async function claimWaitlistCandidate(
  candidateId: string,
  appointmentId: string,
  serviceId: unknown,
  slot: Date,
  expiresAt: Date,
  transactionId?: string,
): Promise<WaitlistRow | null> {
  if (transactionId) {
    const candidate = await tablesDB.getRow({
      databaseId: DATABASE_ID!,
      tableId: WAITLIST_TABLE,
      rowId: candidateId,
      transactionId,
    }) as unknown as WaitlistRow;

    if (candidate.status !== "waiting" ||
        !candidateMatchesSlot(candidate, serviceId, slot.getTime())) {
      return null;
    }

    await tablesDB.updateRow({
      databaseId: DATABASE_ID!,
      tableId: WAITLIST_TABLE,
      rowId: candidateId,
      transactionId,
      data: {
        status: "offered",
        offeredAppointmentId: appointmentId,
        offeredSchedule: slot.toISOString(),
        offerExpiresAt: expiresAt.toISOString(),
      },
    });

    return {
      ...candidate,
      status: "offered",
      offeredAppointmentId: appointmentId,
      offeredSchedule: slot.toISOString(),
      offerExpiresAt: expiresAt.toISOString(),
    };
  }

  const transaction = await tablesDB.createTransaction({ ttl: APPWRITE_TRANSACTION_TTL_SECONDS });
  let transactionOpen = true;

  try {
    const candidate = await tablesDB.getRow({
      databaseId: DATABASE_ID!,
      tableId: WAITLIST_TABLE,
      rowId: candidateId,
      transactionId: transaction.$id,
    }) as unknown as WaitlistRow;

    if (candidate.status !== "waiting" ||
        !candidateMatchesSlot(candidate, serviceId, slot.getTime())) {
      await rollbackTransaction(transaction.$id);
      transactionOpen = false;
      return null;
    }

    await tablesDB.updateRow({
      databaseId: DATABASE_ID!,
      tableId: WAITLIST_TABLE,
      rowId: candidateId,
      data: {
        status: "offered",
        offeredAppointmentId: appointmentId,
        offeredSchedule: slot.toISOString(),
        offerExpiresAt: expiresAt.toISOString(),
      },
      transactionId: transaction.$id,
    });

    await tablesDB.updateTransaction({ transactionId: transaction.$id, commit: true });
    transactionOpen = false;
    return { ...candidate, status: "offered", offeredAppointmentId: appointmentId, offeredSchedule: slot.toISOString(), offerExpiresAt: expiresAt.toISOString() };
  } catch (error) {
    if (transactionOpen) await rollbackTransaction(transaction.$id);
    if (appwriteErrorCode(error) === 409 || appwriteErrorCode(error) === 404) return null;
    throw error;
  }
}


async function expireWaitlistOfferIfDue(offerId: string, now: number) {
  const transaction = await tablesDB.createTransaction({ ttl: APPWRITE_TRANSACTION_TTL_SECONDS });
  let transactionOpen = true;

  try {
    const offer = await tablesDB.getRow({
      databaseId: DATABASE_ID!,
      tableId: WAITLIST_TABLE,
      rowId: offerId,
      transactionId: transaction.$id,
    }) as unknown as WaitlistRow;

    const expiresAt = offer.offerExpiresAt ? new Date(offer.offerExpiresAt).getTime() : Number.NaN;
    if (offer.status !== "offered" || !Number.isFinite(expiresAt) || expiresAt > now) {
      await rollbackTransaction(transaction.$id);
      transactionOpen = false;
      return null;
    }

    await tablesDB.updateRow({
      databaseId: DATABASE_ID!,
      tableId: WAITLIST_TABLE,
      rowId: offerId,
      data: { status: "expired" },
      transactionId: transaction.$id,
    });
    await tablesDB.updateTransaction({ transactionId: transaction.$id, commit: true });
    transactionOpen = false;
    return offer;
  } catch (error) {
    if (transactionOpen) await rollbackTransaction(transaction.$id);
    if (appwriteErrorCode(error) === 409 || appwriteErrorCode(error) === 404) return null;
    throw error;
  }
}

export async function offerWaitlistForCancelledAppointment(appointmentId: string) {
  if (!DATABASE_ID || !APPOINTMENT_COLLECTION_ID || !DOCTOR_COLLECTION_ID) {
    return { offered: false as const, reason: "SCHEMA_NOT_READY" };
  }

  const databaseId = DATABASE_ID;
  const appointmentTableId = APPOINTMENT_COLLECTION_ID;
  const doctorTableId = DOCTOR_COLLECTION_ID;
  const rules = await getClinicSchedulingRules();
  if (!rules.waitlistEnabled) return { offered: false as const, reason: "WAITLIST_DISABLED" };

  const cancelled = await tablesDB.getRow({
    databaseId,
    tableId: appointmentTableId,
    rowId: appointmentId,
  });
  if (cancelled.status !== "cancelled" || typeof cancelled.doctorId !== "string") {
    return { offered: false as const, reason: "NOT_ELIGIBLE" };
  }

  const doctor = await tablesDB.getRow({
    databaseId,
    tableId: doctorTableId,
    rowId: cancelled.doctorId,
  });
  if (doctor.isActive !== true) return { offered: false as const, reason: "DOCTOR_INACTIVE" };

  const slot = new Date(String(cancelled.schedule));
  if (!Number.isFinite(slot.getTime()) || slot.getTime() <= Date.now()) {
    return { offered: false as const, reason: "SLOT_PASSED" };
  }

  try {
    await assertDoctorAvailability(
      String(cancelled.doctorId),
      slot,
      Number(cancelled.durationMinutes) >= 5 && Number(cancelled.durationMinutes) <= 480
        ? Number(cancelled.durationMinutes)
        : 30,
    );
  } catch {
    return { offered: false as const, reason: "SLOT_NO_LONGER_AVAILABLE" };
  }

  const candidates = await tablesDB.listRows({
    databaseId,
    tableId: WAITLIST_TABLE,
    queries: [
      Query.equal("doctorId", [cancelled.doctorId]),
      Query.equal("status", ["waiting"]),
      Query.orderAsc("$createdAt"),
      Query.limit(100),
    ],
  });

  let selected: WaitlistRow | null = null;
  for (const candidate of candidates.rows as unknown as WaitlistRow[]) {
    if (!candidateMatchesSlot(candidate, cancelled.serviceId, slot.getTime())) continue;

    const candidateDuration = Number(candidate.durationMinutes) >= 5 && Number(candidate.durationMinutes) <= 480
      ? Number(candidate.durationMinutes)
      : Number(cancelled.durationMinutes) >= 5 && Number(cancelled.durationMinutes) <= 480
        ? Number(cancelled.durationMinutes)
        : 30;
    const expiresAt = new Date(Date.now() + rules.waitlistOfferMinutes * 60 * 1000);

    try {
      selected = await withAppointmentScheduleLocks({
        doctorId: String(cancelled.doctorId),
        patientUserId: String(candidate.userId),
        schedule: slot,
        durationMinutes: candidateDuration,
        timeZone: rules.timezone,
        doctorBufferMinutes: rules.bufferMinutes,
      }, async transactionId => {
        const currentCancelled = await tablesDB.getRow({
          databaseId,
          tableId: appointmentTableId,
          rowId: appointmentId,
          transactionId,
        });
        if (currentCancelled.status !== "cancelled" ||
            new Date(String(currentCancelled.schedule)).getTime() !== slot.getTime()) {
          return null;
        }

        // All offer workers for the same provider/date take the same doctor
        // mutex. Rechecking after acquiring it ensures only one active offer
        // exists for this released appointment.
        const currentOffers = await tablesDB.listRows({
          databaseId,
          tableId: WAITLIST_TABLE,
          queries: [
            Query.equal("offeredAppointmentId", [appointmentId]),
            Query.equal("status", ["offered"]),
            Query.limit(100),
          ],
        });
        const activeOffer = currentOffers.rows.find(row => {
          const expiry = new Date(String(row.offerExpiresAt || "")).getTime();
          return !Number.isFinite(expiry) || expiry > Date.now();
        });
        if (activeOffer) return null;

        await assertDoctorAvailability(
          String(cancelled.doctorId),
          slot,
          candidateDuration,
        );
        await assertPatientAvailability(
          String(candidate.userId),
          slot,
          candidateDuration,
        );

        return claimWaitlistCandidate(
          candidate.$id,
          appointmentId,
          cancelled.serviceId,
          slot,
          expiresAt,
          transactionId,
        );
      });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : "";
      if (message === "APPOINTMENT_SCHEDULE_CONFLICT") break;
      if (message === "PATIENT_TIME_CONFLICT") continue;
      if (message === "DOCTOR_TIME_CONFLICT" || message === "DOCTOR_NOT_AVAILABLE") break;
      throw error;
    }

    if (selected) break;
  }

  if (!selected) {
    const activeOffer = await tablesDB.listRows({
      databaseId,
      tableId: WAITLIST_TABLE,
      queries: [
        Query.equal("offeredAppointmentId", [appointmentId]),
        Query.equal("status", ["offered"]),
        Query.limit(100),
      ],
    });
    const existingOffer = activeOffer.rows.find(row => {
      const expiry = new Date(String(row.offerExpiresAt || "")).getTime();
      return !Number.isFinite(expiry) || expiry > Date.now();
    });
    if (!existingOffer) return { offered: false as const, reason: "NO_MATCH" };

    await createCarePulseNotification({
      notificationId: String(existingOffer.$id).slice(0, 28) + "_offer",
      recipientUserId: String(existingOffer.userId),
      recipientRole: "patient",
      type: "appointment_scheduled",
      title: "A cancellation slot is available",
      message: "A time matching your appointment waitlist preferences is available. Open your appointments page to accept or decline before the offer expires.",
      resourceType: "appointment",
      resourceId: appointmentId,
    });
    return {
      offered: true as const,
      waitlistEntryId: String(existingOffer.$id),
      expiresAt: String(existingOffer.offerExpiresAt || ""),
    };
  }

  await Promise.all([
    createCarePulseNotification({
      recipientUserId: String(selected.userId),
      recipientRole: "patient",
      type: "appointment_scheduled",
      title: "A cancellation slot is available",
      message: "A time matching your appointment waitlist preferences is available. Open your appointments page to accept or decline before the offer expires.",
      resourceType: "appointment",
      resourceId: appointmentId,
    }),
    createCarePulseAuditEvent({
      actorUserId: "system",
      actorRole: "system",
      action: "waitlist.slot_offered",
      resourceType: "appointment_waitlist",
      resourceId: selected.$id,
      summary: "A released appointment slot was offered to the next matching waitlist entry.",
    }),
  ]);

  return {
    offered: true as const,
    waitlistEntryId: selected.$id,
    expiresAt: String(selected.offerExpiresAt || ""),
  };
}

export async function expireWaitlistOffers() {
  if (!DATABASE_ID) return 0;

  const now = Date.now();
  const result = await tablesDB.listRows({
    databaseId: DATABASE_ID,
    tableId: WAITLIST_TABLE,
    queries: [
      Query.equal("status", ["offered"]),
      Query.lessThanEqual("offerExpiresAt", new Date(now).toISOString()),
      Query.orderAsc("offerExpiresAt"),
      Query.limit(100),
    ],
  });

  let expired = 0;
  for (const row of result.rows) {
    const claimedOffer = await expireWaitlistOfferIfDue(String(row.$id), now);
    if (!claimedOffer) continue;

    if (typeof claimedOffer.offeredAppointmentId === "string") {
      await offerWaitlistForCancelledAppointment(claimedOffer.offeredAppointmentId).catch(error => {
        const appwriteError = error as { code?: number; type?: string };
        console.error("Next waitlist offer failed:", {
          code: appwriteError?.code,
          type: appwriteError?.type,
        });
      });
    }
    expired += 1;
  }
  return expired;
}
