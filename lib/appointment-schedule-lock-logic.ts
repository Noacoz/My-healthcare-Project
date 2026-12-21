import { createHmac } from "node:crypto";

export type ScheduleLockResourceType = "doctor" | "patient" | "waitlist";

/** Appwrite TablesDB accepts transaction TTL values from 60 through 3,600 seconds. */
export const APPOINTMENT_SCHEDULE_TRANSACTION_TTL_SECONDS = 120;

export type ScheduleLockDescriptor = {
  resourceType: ScheduleLockResourceType;
  resourceId: string;
  clinicDate: string;
  rowId: string;
};

/**
 * Validate the private lock table before advertising bookable slots.
 * The lock writer uses deterministic row IDs and expects this exact schema.
 */
export function isAppointmentScheduleLockTableReady(table: unknown): boolean {
  if (!table || typeof table !== "object") return false;
  const metadata = table as Record<string, unknown>;
  if (
    metadata.enabled !== true ||
    metadata.rowSecurity !== true ||
    !Array.isArray(metadata.$permissions) ||
    metadata.$permissions.length !== 0 ||
    !Array.isArray(metadata.columns) ||
    metadata.columns.length !== 4
  ) return false;

  const columns = new Map<string, Record<string, unknown>>();
  for (const item of metadata.columns) {
    if (!item || typeof item !== "object") return false;
    const column = item as Record<string, unknown>;
    if (typeof column.key !== "string" || column.status !== "available" || column.required !== true || column.array === true) {
      return false;
    }
    columns.set(column.key, column);
  }

  const resourceType = columns.get("resourceType");
  const resourceId = columns.get("resourceId");
  const clinicDate = columns.get("clinicDate");
  const revision = columns.get("revision");
  return columns.size === 4 &&
    resourceType?.type === "string" &&
    resourceType.format === "enum" &&
    Array.isArray(resourceType.elements) &&
    resourceType.elements.length === 3 &&
    resourceType.elements.includes("doctor") &&
    resourceType.elements.includes("patient") &&
    resourceType.elements.includes("waitlist") &&
    resourceId?.type === "varchar" && resourceId.size === 36 &&
    clinicDate?.type === "varchar" && clinicDate.size === 10 &&
    revision?.type === "integer" && revision.min === 1 && revision.max === 2147483647;
}

function clinicDateKeyAt(timestamp: number, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(timestamp));
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return values.year + "-" + values.month + "-" + values.day;
}

/** Return every clinic-local date intersected by the half-open interval [startAt, endAt). Provider-only locks also serialize availability-window changes. */
export function getClinicDatesCovered(startAt: number, endAt: number, timeZone: string): string[] {
  if (!Number.isFinite(startAt) || !Number.isFinite(endAt) || endAt <= startAt) {
    throw new RangeError("Invalid schedule-lock interval.");
  }

  const dates = new Set<string>();
  const stepMs = 15 * 60 * 1000;
  const lastInstant = endAt - 1;
  for (let cursor = startAt; cursor <= lastInstant; cursor += stepMs) {
    dates.add(clinicDateKeyAt(cursor, timeZone));
  }
  dates.add(clinicDateKeyAt(lastInstant, timeZone));
  return Array.from(dates).sort();
}

export function deriveScheduleLockRowId(
  resourceType: ScheduleLockResourceType,
  resourceId: string,
  clinicDate: string,
  secret: string,
): string {
  if (!resourceId || resourceId.length > 36 || !clinicDate || !secret) {
    throw new Error("INVALID_SCHEDULE_LOCK_IDENTITY");
  }
  const digest = createHmac("sha256", secret)
    .update(resourceType + "\0" + resourceId + "\0" + clinicDate)
    .digest("hex");
  return "sl-" + digest.slice(0, 33);
}

export function buildAppointmentScheduleLocks(input: {
  doctorId?: string | null;
  patientUserId?: string | null;
  schedule: string | Date;
  durationMinutes: number;
  timeZone: string;
  doctorBufferMinutes: number;
  previous?: {
    doctorId?: string | null;
    patientUserId?: string | null;
    schedule: string | Date;
    durationMinutes: number;
  } | null;
}, secret: string): ScheduleLockDescriptor[] {
  const hasDoctor = typeof input.doctorId === "string" && input.doctorId.length > 0;
  const hasPatient = typeof input.patientUserId === "string" && input.patientUserId.length > 0;
  const maximumDuration = hasPatient ? 480 : 720;
  if ((!hasDoctor && !hasPatient) ||
      (input.doctorId && input.doctorId.length > 36) ||
      (input.patientUserId && input.patientUserId.length > 36) ||
      !Number.isInteger(input.durationMinutes) || input.durationMinutes < 5 || input.durationMinutes > maximumDuration ||
      !Number.isInteger(input.doctorBufferMinutes) || input.doctorBufferMinutes < 0 || input.doctorBufferMinutes > 120) {
    throw new RangeError("Invalid appointment schedule-lock input.");
  }

  const resources: Array<{ type: ScheduleLockResourceType; id: string; start: number; end: number }> = [];
  const scheduleMs = new Date(input.schedule).getTime();
  if (!Number.isFinite(scheduleMs)) throw new RangeError("Invalid appointment time.");

  const durationMs = input.durationMinutes * 60_000;
  const bufferMs = input.doctorBufferMinutes * 60_000;

  if (input.doctorId) {
    resources.push({
      type: "doctor",
      id: input.doctorId,
      start: scheduleMs - bufferMs,
      end: scheduleMs + durationMs + bufferMs,
    });
  }
  if (input.patientUserId) {
    resources.push({
      type: "patient",
      id: input.patientUserId,
      start: scheduleMs,
      end: scheduleMs + durationMs,
    });
  }

  if (input.previous) {
    const previousStart = new Date(input.previous.schedule).getTime();
    const previousHasPatient = typeof input.previous.patientUserId === "string" && input.previous.patientUserId.length > 0;
    const previousMaximumDuration = previousHasPatient ? 480 : 720;
    if (!Number.isFinite(previousStart) ||
        !Number.isInteger(input.previous.durationMinutes) ||
        input.previous.durationMinutes < 5 ||
        input.previous.durationMinutes > previousMaximumDuration) {
      throw new RangeError("Invalid previous appointment time.");
    }
    if (input.previous.doctorId) {
      resources.push({
        type: "doctor",
        id: input.previous.doctorId,
        start: previousStart - bufferMs,
        end: previousStart + input.previous.durationMinutes * 60_000 + bufferMs,
      });
    }
    if (input.previous.patientUserId) {
      resources.push({
        type: "patient",
        id: input.previous.patientUserId,
        start: previousStart,
        end: previousStart + input.previous.durationMinutes * 60_000,
      });
    }
  }

  const unique = new Map<string, ScheduleLockDescriptor>();
  for (const resource of resources) {
    for (const clinicDate of getClinicDatesCovered(resource.start, resource.end, input.timeZone)) {
      const rowId = deriveScheduleLockRowId(resource.type, resource.id, clinicDate, secret);
      unique.set(rowId, { resourceType: resource.type, resourceId: resource.id, clinicDate, rowId });
    }
  }
  return Array.from(unique.values()).sort((left, right) => left.rowId.localeCompare(right.rowId));
}

/**
 * Stable mutex for one active waitlist entry per patient/doctor. Both the
 * resource ID and row ID are keyed digests; neither stores raw identities.
 */
export function buildWaitlistMembershipLock(
  patientUserId: string,
  doctorId: string,
  secret: string,
): ScheduleLockDescriptor {
  if (!patientUserId || patientUserId.length > 36 ||
      !doctorId || doctorId.length > 36 || secret.length < 32) {
    throw new Error("INVALID_WAITLIST_MEMBERSHIP_LOCK");
  }

  const resourceId = "wm-" + createHmac("sha256", secret)
    .update("waitlist-membership\\0" + patientUserId + "\\0" + doctorId)
    .digest("hex")
    .slice(0, 33);
  const clinicDate = "membership";

  return {
    resourceType: "waitlist",
    resourceId,
    clinicDate,
    rowId: deriveScheduleLockRowId("waitlist", resourceId, clinicDate, secret),
  };
}


/**
 * A clinic timezone change alters clinic-day lock identifiers. Once schedule
 * locks are active, timezone changes require a controlled maintenance migration.
 */
export function isClinicTimezoneChangeAllowed(
  currentTimezone: string,
  nextTimezone: string,
  scheduleLocksActive: boolean,
): boolean {
  return !scheduleLocksActive || currentTimezone === nextTimezone;
}
