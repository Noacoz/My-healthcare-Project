import "server-only";

import { Query } from "node-appwrite";

import {
  APPOINTMENT_COLLECTION_ID,
  DATABASE_ID,
  tablesDB,
} from "@/lib/appwrite.config";

export const DEFAULT_CLINIC_RULES = {
  ruleKey: "clinic-default",
  timezone: "Africa/Nairobi",
  minLeadMinutes: 120,
  maxAdvanceDays: 180,
  cancellationCutoffHours: 24,
  slotIntervalMinutes: 15,
  defaultDurationMinutes: 30,
  bufferMinutes: 0,
  maxDailyAppointments: 40,
  allowPatientCancellation: true,
  allowPatientReschedule: true,
  waitlistEnabled: true,
  remindersEnabled: true,
};

export type ClinicSchedulingRules = {
  ruleKey: string;
  timezone: string;
  minLeadMinutes: number;
  maxAdvanceDays: number;
  cancellationCutoffHours: number;
  slotIntervalMinutes: number;
  defaultDurationMinutes: number;
  bufferMinutes: number;
  maxDailyAppointments: number;
  allowPatientCancellation: boolean;
  allowPatientReschedule: boolean;
  waitlistEnabled: boolean;
  remindersEnabled: boolean;
};

export async function getClinicSchedulingRules(): Promise<ClinicSchedulingRules> {
  if (!DATABASE_ID) return DEFAULT_CLINIC_RULES;
  try {
    const result = await tablesDB.listRows({
      databaseId: DATABASE_ID,
      tableId: "clinic_scheduling_rules",
      queries: [Query.equal("ruleKey", ["clinic-default"]), Query.limit(1)],
    });
    const row = result.rows[0];
    if (!row) return DEFAULT_CLINIC_RULES;
    const timezone = typeof row.timezone === "string" ? row.timezone : DEFAULT_CLINIC_RULES.timezone;
    try { new Intl.DateTimeFormat("en", { timeZone: timezone }).format(new Date()); }
    catch { throw new Error("CLINIC_TIMEZONE_INVALID"); }
    return { ...DEFAULT_CLINIC_RULES, ...row, timezone } as ClinicSchedulingRules;
  } catch (error: unknown) {
    const appwriteError = error as { code?: number };
    if (appwriteError.code === 400 || appwriteError.code === 404) return DEFAULT_CLINIC_RULES;
    throw error;
  }
}

function clinicDateKey(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return values.year + "-" + values.month + "-" + values.day;
}

function clinicMinuteOfDay(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return Number(values.hour) * 60 + Number(values.minute);
}

export async function assertClinicAppointmentPolicy(input: {
  doctorId: string;
  schedule: Date;
  durationMinutes: number;
  excludeAppointmentId?: string;
}) {
  const rules = await getClinicSchedulingRules();
  const start = input.schedule.getTime();
  const now = Date.now();
  if (!Number.isFinite(start) || start <= now + rules.minLeadMinutes * 60_000) {
    throw new Error("CLINIC_MINIMUM_LEAD_TIME");
  }
  if (start > now + rules.maxAdvanceDays * 24 * 60 * 60_000) {
    throw new Error("CLINIC_MAX_ADVANCE");
  }
  if (clinicMinuteOfDay(input.schedule, rules.timezone) % rules.slotIntervalMinutes !== 0 ||
      input.schedule.getSeconds() !== 0 || input.schedule.getMilliseconds() !== 0) {
    throw new Error("CLINIC_SLOT_ALIGNMENT");
  }
  if (!DATABASE_ID || !APPOINTMENT_COLLECTION_ID) return rules;

  const result = await tablesDB.listRows({
    databaseId: DATABASE_ID,
    tableId: APPOINTMENT_COLLECTION_ID,
    queries: [
      Query.equal("doctorId", [input.doctorId]),
      Query.equal("status", ["pending", "scheduled"]),
      Query.limit(500),
    ],
  });
  const candidateDate = clinicDateKey(input.schedule, rules.timezone);
  const candidateEnd = start + input.durationMinutes * 60_000;
  let dailyCount = 0;
  for (const row of result.rows) {
    if (input.excludeAppointmentId && row.$id === input.excludeAppointmentId) continue;
    const existingStart = new Date(String(row.schedule));
    if (!Number.isFinite(existingStart.getTime())) continue;
    if (clinicDateKey(existingStart, rules.timezone) === candidateDate) dailyCount += 1;
    const storedDuration = Number(row.durationMinutes);
    const duration = Number.isInteger(storedDuration) && storedDuration >= 5 && storedDuration <= 480
      ? storedDuration : rules.defaultDurationMinutes;
    const existingEnd = existingStart.getTime() + duration * 60_000;
    const buffer = rules.bufferMinutes * 60_000;
    if (existingStart.getTime() - buffer < candidateEnd && start - buffer < existingEnd) {
      throw new Error("CLINIC_BUFFER_CONFLICT");
    }
  }
  if (dailyCount >= rules.maxDailyAppointments) throw new Error("CLINIC_DAILY_LIMIT");
  return rules;
}

export async function assertPatientChangePolicy(type: "cancel" | "reschedule", schedule: Date) {
  const rules = await getClinicSchedulingRules();
  if (type === "cancel") {
    if (!rules.allowPatientCancellation) throw new Error("PATIENT_CANCELLATION_DISABLED");
    if (schedule.getTime() - Date.now() < rules.cancellationCutoffHours * 60 * 60_000) {
      throw new Error("PATIENT_CANCELLATION_CUTOFF");
    }
  } else if (!rules.allowPatientReschedule) {
    throw new Error("PATIENT_RESCHEDULE_DISABLED");
  }
  return rules;
}
