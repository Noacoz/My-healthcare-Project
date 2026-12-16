import "server-only";

import { Query } from "node-appwrite";

import { APPOINTMENT_COLLECTION_ID, DATABASE_ID, tablesDB } from "@/lib/appwrite.config";
import { getClinicSchedulingRules } from "@/lib/clinic-scheduling-rules";
import { createCarePulseNotification } from "@/lib/server/operations";

export async function offerWaitlistForCancelledSlot(appointmentId: string) {
  if (!DATABASE_ID || !APPOINTMENT_COLLECTION_ID || !appointmentId) return false;
  const appointment = await tablesDB.getRow({ databaseId: DATABASE_ID, tableId: APPOINTMENT_COLLECTION_ID, rowId: appointmentId }).catch(() => null);
  if (!appointment || appointment.status !== "cancelled" || appointment.cancelledFromStatus !== "scheduled") return false;
  const schedule = new Date(String(appointment.schedule));
  if (!Number.isFinite(schedule.getTime()) || schedule.getTime() <= Date.now()) return false;

  const result = await tablesDB.listRows({
    databaseId: DATABASE_ID,
    tableId: "appointment_waitlist",
    queries: [Query.equal("status", ["active"]), Query.orderAsc("createdAt"), Query.limit(100)],
  });
  const candidates = [...result.rows].sort((a,b) =>
    new Date(String(a.createdAt)).getTime() - new Date(String(b.createdAt)).getTime()
  );
  const rules = await getClinicSchedulingRules();
  if (schedule.getTime() <= Date.now() + rules.minLeadMinutes * 60_000) return false;
  const slotDate = schedule.toLocaleDateString("en-CA", { timeZone: rules.timezone });
  const candidate = candidates.find(entry => {
    if (entry.doctorId && entry.doctorId !== appointment.doctorId) return false;
    if (entry.doctorName && entry.doctorName !== appointment.primaryPhysician) return false;
    const start = new Date(String(entry.preferredStart));
    const end = new Date(String(entry.preferredEnd));
    if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime())) return false;
    const duration = Number(entry.durationMinutes) >= 5 && Number(entry.durationMinutes) <= 480 ? Number(entry.durationMinutes) : 30;
    const slotEnd = schedule.getTime() + duration * 60_000;
    if (entry.flexibility === "same_day") {
      return start.toLocaleDateString("en-CA", { timeZone: rules.timezone }) === slotDate &&
        new Date(slotEnd).toLocaleDateString("en-CA", { timeZone: rules.timezone }) === slotDate;
    }
    if (entry.flexibility === "same_week") {
      const diff = Math.abs(schedule.getTime() - start.getTime());
      return diff <= 7 * 24 * 60 * 60_000 && schedule.getTime() >= start.getTime() && slotEnd <= end.getTime();
    }
    return start.getTime() <= schedule.getTime() && end.getTime() >= slotEnd;
  });
  if (!candidate) return false;

  const expiresAt = new Date(Date.now() + 30 * 60_000);
  const duration = Number(candidate.durationMinutes) >= 5 && Number(candidate.durationMinutes) <= 480 ? Number(candidate.durationMinutes) : 30;
  const updated = await tablesDB.updateRow({
    databaseId: DATABASE_ID,
    tableId: "appointment_waitlist",
    rowId: String(candidate.$id),
    data: {
      status: "offered",
      offeredAppointmentId: appointmentId,
      offeredStart: schedule.toISOString(),
      offeredEnd: new Date(schedule.getTime() + duration * 60_000).toISOString(),
      offerExpiresAt: expiresAt.toISOString(),
      updatedAt: new Date().toISOString(),
    },
  });
  await createCarePulseNotification({
    recipientUserId: String(candidate.patientUserId),
    recipientRole: "patient",
    type: "appointment_scheduled",
    title: "An earlier appointment slot is available",
    message: "A slot matching your waitlist preferences is available. Open your appointments page within 30 minutes to accept or decline it.",
    resourceType: "appointment",
    resourceId: appointmentId,
  });
  return Boolean(updated.$id);
}

export async function offerExistingCancelledSlots() {
  if (!DATABASE_ID || !APPOINTMENT_COLLECTION_ID) return 0;
  const result = await tablesDB.listRows({
    databaseId: DATABASE_ID,
    tableId: APPOINTMENT_COLLECTION_ID,
    queries: [Query.equal("status", ["cancelled"]), Query.limit(500)],
  });
  const slots = [...result.rows].sort((a,b) =>
    new Date(String(a.schedule)).getTime() - new Date(String(b.schedule)).getTime()
  );
  let offers = 0;
  for (const slot of slots) {
    if (new Date(String(slot.schedule)).getTime() <= Date.now()) continue;
    if (await offerWaitlistForCancelledSlot(String(slot.$id))) offers += 1;
  }
  return offers;
}
