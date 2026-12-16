import "server-only";

import { Query } from "node-appwrite";

import {
  APPOINTMENT_COLLECTION_ID,
  DATABASE_ID,
  DOCTOR_COLLECTION_ID,
  tablesDB,
} from "@/lib/appwrite.config";
import { getClinicSchedulingRules } from "@/lib/clinic-scheduling-rules";
import { assertDoctorAvailability } from "@/lib/doctor-availability";
import { createCarePulseAuditEvent, createCarePulseNotification } from "@/lib/server/operations";

const WAITLIST_TABLE = "appointment_waitlist";

export async function offerWaitlistForCancelledAppointment(appointmentId: string) {
  if (!DATABASE_ID || !APPOINTMENT_COLLECTION_ID || !DOCTOR_COLLECTION_ID) return { offered: false as const, reason: "SCHEMA_NOT_READY" };
  const rules = await getClinicSchedulingRules();
  if (!rules.waitlistEnabled) return { offered: false as const, reason: "WAITLIST_DISABLED" };

  const cancelled = await tablesDB.getRow({ databaseId: DATABASE_ID, tableId: APPOINTMENT_COLLECTION_ID, rowId: appointmentId });
  if (cancelled.status !== "cancelled" || typeof cancelled.doctorId !== "string") return { offered: false as const, reason: "NOT_ELIGIBLE" };
  const doctor = await tablesDB.getRow({ databaseId: DATABASE_ID, tableId: DOCTOR_COLLECTION_ID, rowId: cancelled.doctorId });
  if (doctor.isActive !== true) return { offered: false as const, reason: "DOCTOR_INACTIVE" };
  const slot = new Date(String(cancelled.schedule));
  if (!Number.isFinite(slot.getTime()) || slot.getTime() <= Date.now()) return { offered: false as const, reason: "SLOT_PASSED" };
  try {
    await assertDoctorAvailability(
      String(cancelled.doctorId),
      slot,
      Number(cancelled.durationMinutes) >= 5 && Number(cancelled.durationMinutes) <= 480
        ? Number(cancelled.durationMinutes)
        : 30
    );
  } catch {
    return { offered: false as const, reason: "SLOT_NO_LONGER_AVAILABLE" };
  }

  const candidates = await tablesDB.listRows({
    databaseId: DATABASE_ID,
    tableId: WAITLIST_TABLE,
    queries: [Query.equal("doctorId", [cancelled.doctorId]), Query.equal("status", ["waiting"]), Query.orderAsc("$createdAt"), Query.limit(100)],
  });

  const candidate = candidates.rows.find(row => {
    const start = new Date(String(row.preferredStartAt)).getTime();
    const end = new Date(String(row.preferredEndAt)).getTime();
    const serviceMatches = !row.serviceId || row.serviceId === cancelled.serviceId;
    const duration = Number(row.durationMinutes);
    const slotDuration = Number.isInteger(duration) && duration >= 5 && duration <= 480 ? duration : 30;
    return Number.isFinite(start) && Number.isFinite(end) && start <= slot.getTime() &&
      slot.getTime() + slotDuration * 60_000 <= end && serviceMatches;
  });

  if (!candidate) {
    const activeOffer = await tablesDB.listRows({
      databaseId: DATABASE_ID, tableId: WAITLIST_TABLE,
      queries: [Query.equal("offeredAppointmentId", [appointmentId]), Query.equal("status", ["offered"]), Query.limit(1)],
    });
    const existingOffer = activeOffer.rows[0];
    if (!existingOffer) return { offered: false as const, reason: "NO_MATCH" };
    await createCarePulseNotification({
      notificationId: String(existingOffer.$id).slice(0, 28) + "_offer",
      recipientUserId: String(existingOffer.userId), recipientRole: "patient",
      type: "appointment_scheduled", title: "A cancellation slot is available",
      message: "A time matching your appointment waitlist preferences is available. Open your appointments page to accept or decline before the offer expires.",
      resourceType: "appointment", resourceId: appointmentId,
    });
    return { offered: true as const, waitlistEntryId: String(existingOffer.$id), expiresAt: String(existingOffer.offerExpiresAt || "") };
  }

  const expiresAt = new Date(Date.now() + rules.waitlistOfferMinutes * 60 * 1000);
  const updated = await tablesDB.updateRow({
    databaseId: DATABASE_ID,
    tableId: WAITLIST_TABLE,
    rowId: candidate.$id,
    data: {
      status: "offered",
      offeredAppointmentId: appointmentId,
      offeredSchedule: slot.toISOString(),
      offerExpiresAt: expiresAt.toISOString(),
    },
  });

  await Promise.all([
    createCarePulseNotification({
      recipientUserId: String(candidate.userId),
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
      resourceId: String(updated.$id),
      summary: "A released appointment slot was offered to the next matching waitlist entry.",
    }),
  ]);
  return { offered: true as const, waitlistEntryId: String(updated.$id), expiresAt: expiresAt.toISOString() };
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
    if (!row.offerExpiresAt || new Date(String(row.offerExpiresAt)).getTime() > now) continue;
    await tablesDB.updateRow({
      databaseId: DATABASE_ID,
      tableId: WAITLIST_TABLE,
      rowId: row.$id,
      data: { status: "expired" },
    });
    if (typeof row.offeredAppointmentId === "string") {
      await offerWaitlistForCancelledAppointment(row.offeredAppointmentId).catch(error => {
        console.error("Next waitlist offer failed:", error instanceof Error ? error.message : "UNKNOWN");
      });
    }
    expired += 1;
  }
  return expired;
}
