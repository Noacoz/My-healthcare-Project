import "server-only";

import { DATABASE_ID, tablesDB } from "@/lib/appwrite.config";

export const CLINIC_RULES_TABLE = "clinic_scheduling_rules";

export type ClinicSchedulingRules = {
  timezone: string;
  minNoticeMinutes: number;
  maxAdvanceDays: number;
  slotIntervalMinutes: number;
  bufferMinutes: number;
  maxDailyAppointments: number;
  cancellationNoticeHours: number;
  remindersEnabled: boolean;
  reminder24hEnabled: boolean;
  reminder2hEnabled: boolean;
  waitlistEnabled: boolean;
  waitlistOfferMinutes: number;
};

export const DEFAULT_CLINIC_RULES: ClinicSchedulingRules = {
  timezone: "Africa/Nairobi",
  minNoticeMinutes: 0,
  maxAdvanceDays: 365,
  slotIntervalMinutes: 5,
  bufferMinutes: 0,
  maxDailyAppointments: 0,
  cancellationNoticeHours: 0,
  remindersEnabled: true,
  reminder24hEnabled: true,
  reminder2hEnabled: true,
  waitlistEnabled: true,
  waitlistOfferMinutes: 120,
};

function safeInteger(value: unknown, fallback: number, min: number, max: number) {\n  const number = Number(value);\n  return Number.isInteger(number) ? Math.min(max, Math.max(min, number)) : fallback;\n}\n\nexport async function getClinicSchedulingRules(): Promise<ClinicSchedulingRules> {
  if (!DATABASE_ID) return DEFAULT_CLINIC_RULES;
  try {
    const row = await tablesDB.getRow({
      databaseId: DATABASE_ID,
      tableId: CLINIC_RULES_TABLE,
      rowId: "default",
    });
    return {
      timezone: typeof row.timezone === "string" ? row.timezone : DEFAULT_CLINIC_RULES.timezone,
      minNoticeMinutes: Number(row.minNoticeMinutes ?? DEFAULT_CLINIC_RULES.minNoticeMinutes),
      maxAdvanceDays: Number(row.maxAdvanceDays ?? DEFAULT_CLINIC_RULES.maxAdvanceDays),
      slotIntervalMinutes: Number(row.slotIntervalMinutes ?? DEFAULT_CLINIC_RULES.slotIntervalMinutes),
      bufferMinutes: Number(row.bufferMinutes ?? DEFAULT_CLINIC_RULES.bufferMinutes),
      maxDailyAppointments: Number(row.maxDailyAppointments ?? DEFAULT_CLINIC_RULES.maxDailyAppointments),
      cancellationNoticeHours: Number(row.cancellationNoticeHours ?? DEFAULT_CLINIC_RULES.cancellationNoticeHours),
      remindersEnabled: row.remindersEnabled !== false,
      reminder24hEnabled: row.reminder24hEnabled !== false,
      reminder2hEnabled: row.reminder2hEnabled !== false,
      waitlistEnabled: row.waitlistEnabled !== false,
      waitlistOfferMinutes: safeInteger(row.waitlistOfferMinutes, DEFAULT_CLINIC_RULES.waitlistOfferMinutes, 15, 1440),
    };
  } catch (error) {
    const appwriteError = error as { code?: number };
    if (appwriteError?.code === 404) return DEFAULT_CLINIC_RULES;
    throw error;
  }
}

export function clinicDateKey(date: Date, timezone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return values.year + "-" + values.month + "-" + values.day;
}
