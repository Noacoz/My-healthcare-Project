import "server-only";

import { Query } from "node-appwrite";

import {
  APPOINTMENT_COLLECTION_ID,
  AVAILABILITY_COLLECTION_ID,
  DATABASE_ID,
  DOCTOR_COLLECTION_ID,
  tablesDB,
} from "@/lib/appwrite.config";
import { clinicDateKey, getClinicSchedulingRules } from "@/lib/clinic-scheduling-rules";

const DEFAULT_APPOINTMENT_DURATION_MINUTES = 30;
const WAITLIST_TABLE = "appointment_waitlist";

type ValidationRow = {
  $id: string;
  status?: string;
  schedule?: string | Date;
  durationMinutes?: string | number;
  startAt?: string | Date;
  endAt?: string | Date;
  userId?: string;
  offeredSchedule?: string | Date;
  offerExpiresAt?: string | Date;
};

async function listValidationRows(tableId: string, filters: string[]): Promise<ValidationRow[]> {
  const rows: Awaited<ReturnType<typeof tablesDB.listRows>>["rows"] = [];
  let total = 0;
  for (let offset = 0; offset < 5000; offset += 500) {
    const page = await tablesDB.listRows({
      databaseId: DATABASE_ID!,
      tableId,
      queries: [...filters, Query.orderAsc("$id"), Query.limit(500), ...(offset ? [Query.offset(offset)] : [])],
    });
    rows.push(...page.rows);
    total = page.total;
    if (rows.length >= total) return rows as unknown as ValidationRow[];
    if (page.rows.length < 500) break;
  }
  if (rows.length < total) throw new Error("APPOINTMENT_VALIDATION_LIMIT_EXCEEDED");
  return rows as unknown as ValidationRow[];
}

type AvailabilityWindow = {
  $id: string;
  startAt: string | Date;
  endAt: string | Date;
  status: string;
};

export async function assertDoctorAvailability(
  doctorId: string,
  startAt: Date,
  durationMinutes = DEFAULT_APPOINTMENT_DURATION_MINUTES,
  excludeAppointmentId?: string,
  excludeWaitlistEntryId?: string,
) {
  if (!DATABASE_ID || !AVAILABILITY_COLLECTION_ID || !APPOINTMENT_COLLECTION_ID || !DOCTOR_COLLECTION_ID) {
    throw new Error("DOCTOR_AVAILABILITY_NOT_CONFIGURED");
  }
  if (typeof doctorId !== "string" || !doctorId.trim()) {
    throw new Error("DOCTOR_PROFILE_NOT_FOUND");
  }
  if (!Number.isInteger(durationMinutes) || durationMinutes < 5 || durationMinutes > 480) {
    throw new Error("INVALID_APPOINTMENT_DURATION");
  }
  let doctorProfile;
  try {
    doctorProfile = await tablesDB.getRow({ databaseId: DATABASE_ID, tableId: DOCTOR_COLLECTION_ID, rowId: doctorId });
  } catch (error) {
    const appwriteError = error as { code?: number };
    if (appwriteError?.code === 404) throw new Error("DOCTOR_PROFILE_NOT_FOUND");
    throw error;
  }
  if (doctorProfile.isActive !== true) throw new Error("DOCTOR_PROFILE_INACTIVE");

  const rules = await getClinicSchedulingRules();
  const requestedStart = startAt.getTime();
  if (!Number.isFinite(requestedStart) || requestedStart <= Date.now()) {
    throw new Error("INVALID_APPOINTMENT_SCHEDULE");
  }
  const requestedEnd = requestedStart + durationMinutes * 60 * 1000;
  const now = Date.now();

  if (requestedStart < now + rules.minNoticeMinutes * 60 * 1000) {
    throw new Error("CLINIC_MINIMUM_NOTICE");
  }
  if (requestedStart > now + rules.maxAdvanceDays * 24 * 60 * 60 * 1000) {
    throw new Error("CLINIC_MAX_ADVANCE");
  }

  const localParts = new Intl.DateTimeFormat("en-GB", {
    timeZone: rules.timezone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(startAt);
  const localHour = Number(localParts.find(part => part.type === "hour")?.value || 0);
  const localMinute = Number(localParts.find(part => part.type === "minute")?.value || 0);
  if ((localHour * 60 + localMinute) % rules.slotIntervalMinutes !== 0) {
    throw new Error("CLINIC_SLOT_INTERVAL");
  }

  let availabilityRows;
  try {
    availabilityRows = { rows: await listValidationRows(AVAILABILITY_COLLECTION_ID, [Query.equal("doctorId", [doctorId])]) };
  } catch (error: unknown) {
    const appwriteError = error as { code?: number };
    if (appwriteError?.code === 404) throw new Error("DOCTOR_AVAILABILITY_NOT_CONFIGURED");
    throw error;
  }

  const windows = availabilityRows.rows as unknown as AvailabilityWindow[];
  const overlapsUnavailable = windows.some(window => {
    if (window.status !== "unavailable") return false;
    const windowStart = new Date(String(window.startAt)).getTime();
    const windowEnd = new Date(String(window.endAt)).getTime();
    return Number.isFinite(windowStart) && Number.isFinite(windowEnd) &&
      windowStart < requestedEnd && requestedStart < windowEnd;
  });
  const coveredByAvailability = windows.some(window => {
    if (window.status !== "available") return false;
    const windowStart = new Date(String(window.startAt)).getTime();
    const windowEnd = new Date(String(window.endAt)).getTime();
    return Number.isFinite(windowStart) && Number.isFinite(windowEnd) &&
      windowStart <= requestedStart && windowEnd >= requestedEnd;
  });

  if (!coveredByAvailability || overlapsUnavailable) throw new Error("DOCTOR_NOT_AVAILABLE");

  const existing = { rows: await listValidationRows(APPOINTMENT_COLLECTION_ID, [
    Query.equal("doctorId", [doctorId]),
    Query.equal("status", ["pending", "scheduled"]),
  ]) };

  const bufferMs = rules.bufferMinutes * 60 * 1000;
  const activeOnClinicDay = existing.rows.filter(appointment => {
    if (excludeAppointmentId && appointment.$id === excludeAppointmentId) return false;
    if (!["pending", "scheduled"].includes(String(appointment.status))) return false;
    const scheduled = new Date(String(appointment.schedule));
    return Number.isFinite(scheduled.getTime()) &&
      clinicDateKey(scheduled, rules.timezone) === clinicDateKey(startAt, rules.timezone);
  });

  const conflict = existing.rows.some(appointment => {
    if (excludeAppointmentId && appointment.$id === excludeAppointmentId) return false;
    if (!["pending", "scheduled"].includes(String(appointment.status))) return false;

    const existingStart = new Date(String(appointment.schedule)).getTime();
    if (!Number.isFinite(existingStart)) return false;
    const existingDuration = Number(appointment.durationMinutes);
    const existingMinutes = Number.isInteger(existingDuration) &&
      existingDuration >= 5 && existingDuration <= 480
      ? existingDuration
      : DEFAULT_APPOINTMENT_DURATION_MINUTES;
    const existingEnd = existingStart + existingMinutes * 60 * 1000;
    return existingStart < requestedEnd + bufferMs &&
      requestedStart - bufferMs < existingEnd;
  });

  const activeOffers = await listValidationRows(WAITLIST_TABLE, [
    Query.equal("doctorId", [doctorId]),
    Query.equal("status", ["offered"]),
  ]);
  const offeredConflict = activeOffers.some(offer => {
    if (excludeWaitlistEntryId && offer.$id === excludeWaitlistEntryId) return false;
    const expiresAt = new Date(String(offer.offerExpiresAt || "")).getTime();
    const offeredStart = new Date(String(offer.offeredSchedule || "")).getTime();
    if (!Number.isFinite(expiresAt) || !Number.isFinite(offeredStart)) return true;
    if (expiresAt <= now) return false;
    const rawDuration = Number(offer.durationMinutes);
    const offeredDuration = Number.isInteger(rawDuration) && rawDuration >= 5 && rawDuration <= 480
      ? rawDuration
      : DEFAULT_APPOINTMENT_DURATION_MINUTES;
    const offeredEnd = offeredStart + offeredDuration * 60 * 1000;
    return offeredStart < requestedEnd + bufferMs &&
      requestedStart - bufferMs < offeredEnd;
  });

  const activeOffersOnClinicDay = activeOffers.filter(offer => {
    if (excludeWaitlistEntryId && offer.$id === excludeWaitlistEntryId) return false;
    const expiresAt = new Date(String(offer.offerExpiresAt || "")).getTime();
    const offeredStart = new Date(String(offer.offeredSchedule || "")).getTime();
    return Number.isFinite(offeredStart) &&
      (!Number.isFinite(expiresAt) || expiresAt > now) &&
      clinicDateKey(new Date(offeredStart), rules.timezone) === clinicDateKey(startAt, rules.timezone);
  });

  if (conflict || offeredConflict) throw new Error("DOCTOR_TIME_CONFLICT");
  if (rules.maxDailyAppointments > 0 &&
      activeOnClinicDay.length + activeOffersOnClinicDay.length >= rules.maxDailyAppointments) {
    throw new Error("CLINIC_DAILY_LIMIT");
  }

  return { registryAvailable: true as const };
}


export async function assertPatientAvailability(
  patientUserId: string,
  startAt: Date,
  durationMinutes = DEFAULT_APPOINTMENT_DURATION_MINUTES,
  excludeAppointmentId?: string,
  excludeWaitlistEntryId?: string
) {
  if (!DATABASE_ID || !APPOINTMENT_COLLECTION_ID) {
    throw new Error("PATIENT_AVAILABILITY_NOT_CONFIGURED");
  }
  if (typeof patientUserId !== "string" || !patientUserId.trim()) {
    throw new Error("PATIENT_ACCOUNT_NOT_FOUND");
  }
  if (!Number.isInteger(durationMinutes) || durationMinutes < 5 || durationMinutes > 480 ||
      !Number.isFinite(startAt.getTime()) || startAt.getTime() <= Date.now()) {
    throw new Error("INVALID_PATIENT_APPOINTMENT_SCHEDULE");
  }

  const requestedStart = startAt.getTime();
  const requestedEnd = requestedStart + durationMinutes * 60 * 1000;
  const result = { rows: await listValidationRows(APPOINTMENT_COLLECTION_ID, [
    Query.equal("userId", [patientUserId]),
    Query.equal("status", ["pending", "scheduled"]),
  ]) };

  const conflict = result.rows.some(appointment => {
    if (excludeAppointmentId && appointment.$id === excludeAppointmentId) return false;
    const existingStart = new Date(String(appointment.schedule)).getTime();
    if (!Number.isFinite(existingStart)) return false;
    const rawDuration = Number(appointment.durationMinutes);
    const existingDuration = Number.isInteger(rawDuration) && rawDuration >= 5 && rawDuration <= 480
      ? rawDuration
      : DEFAULT_APPOINTMENT_DURATION_MINUTES;
    const existingEnd = existingStart + existingDuration * 60 * 1000;
    return existingStart < requestedEnd && requestedStart < existingEnd;
  });

  const activeOffers = await listValidationRows(WAITLIST_TABLE, [
    Query.equal("userId", [patientUserId]),
    Query.equal("status", ["offered"]),
  ]);
  const offeredConflict = activeOffers.some(offer => {
    if (excludeWaitlistEntryId && offer.$id === excludeWaitlistEntryId) return false;
    const expiresAt = new Date(String(offer.offerExpiresAt || "")).getTime();
    const offeredStart = new Date(String(offer.offeredSchedule || "")).getTime();
    if (!Number.isFinite(expiresAt) || !Number.isFinite(offeredStart)) return true;
    if (expiresAt <= Date.now()) return false;
    const rawDuration = Number(offer.durationMinutes);
    const offeredDuration = Number.isInteger(rawDuration) && rawDuration >= 5 && rawDuration <= 480
      ? rawDuration
      : DEFAULT_APPOINTMENT_DURATION_MINUTES;
    const offeredEnd = offeredStart + offeredDuration * 60 * 1000;
    return offeredStart < requestedEnd && requestedStart < offeredEnd;
  });

  if (conflict || offeredConflict) throw new Error("PATIENT_TIME_CONFLICT");
  return { patientAvailable: true as const };
}
