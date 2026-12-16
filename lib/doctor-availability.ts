import "server-only";

import { Query } from "node-appwrite";

import {
  APPOINTMENT_COLLECTION_ID,
  AVAILABILITY_COLLECTION_ID,
  DATABASE_ID,
  tablesDB,
} from "@/lib/appwrite.config";

const DEFAULT_APPOINTMENT_DURATION_MINUTES = 30;

export async function assertDoctorAvailability(
  doctorId: string,
  startAt: Date,
  durationMinutes = DEFAULT_APPOINTMENT_DURATION_MINUTES,
  excludeAppointmentId?: string
) {
  if (!DATABASE_ID || !AVAILABILITY_COLLECTION_ID) {
    return { registryAvailable: false as const };
  }

  let availability;

  try {
    availability = await tablesDB.listRows({
      databaseId: DATABASE_ID,
      tableId: AVAILABILITY_COLLECTION_ID,
      queries: [
        Query.equal("doctorId", [doctorId]),
        Query.limit(500),
      ],
    });
  } catch (error: unknown) {
    const appwriteError = error as { code?: number };

    if (appwriteError?.code === 404) {
      return { registryAvailable: false as const };
    }

    throw error;
  }

  const requestedStart = startAt.getTime();
  const requestedEnd =
    requestedStart + durationMinutes * 60 * 1000;

  const windows = availability.rows as unknown as Array<{
    $id: string;
    startAt: string | Date;
    endAt: string | Date;
    status: string;
  }>;

  const overlapsUnavailable = windows.some((window) => {
    if (window.status !== "unavailable") return false;

    const windowStart = new Date(String(window.startAt)).getTime();
    const windowEnd = new Date(String(window.endAt)).getTime();

    return windowStart < requestedEnd + rules.bufferMinutes * 60 * 1000 && requestedStart - rules.bufferMinutes * 60 * 1000 < windowEnd;
  });

  const coveredByAvailability = windows.some((window) => {
    if (window.status !== "available") return false;

    const windowStart = new Date(String(window.startAt)).getTime();
    const windowEnd = new Date(String(window.endAt)).getTime();

    return windowStart <= requestedStart && windowEnd >= requestedEnd;
  });

  if (!coveredByAvailability || overlapsUnavailable) {
    throw new Error("DOCTOR_NOT_AVAILABLE");
  }

  if (!APPOINTMENT_COLLECTION_ID) {
    throw new Error("APPOINTMENT_STORAGE_NOT_CONFIGURED");
  }

  const existing = await tablesDB.listRows({
    databaseId: DATABASE_ID,
    tableId: APPOINTMENT_COLLECTION_ID,
    queries: [
      Query.equal("doctorId", [doctorId]),
      Query.equal("status", ["pending", "scheduled"]),
      Query.limit(500),
    ],
  });

  const conflict = existing.rows.some((appointment) => {
    if (
      excludeAppointmentId &&
      appointment.$id === excludeAppointmentId
    ) {
      return false;
    }

    const existingStart = new Date(String(appointment.schedule)).getTime();

    if (!Number.isFinite(existingStart)) return false;

    const existingDuration = Number(appointment.durationMinutes);
    const duration =
      Number.isInteger(existingDuration) &&
      existingDuration >= 5 &&
      existingDuration <= 480
        ? existingDuration
        : DEFAULT_APPOINTMENT_DURATION_MINUTES;
    const existingEnd = existingStart + duration * 60 * 1000;

    return existingStart < requestedEnd + rules.bufferMinutes * 60 * 1000 && requestedStart - rules.bufferMinutes * 60 * 1000 < existingEnd;
  });

  if (conflict) {
    throw new Error("DOCTOR_TIME_CONFLICT");
  }

  return { registryAvailable: true as const };
}
