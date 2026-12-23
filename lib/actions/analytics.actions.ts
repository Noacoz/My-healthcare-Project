"use server";

import { Query } from "node-appwrite";

import {
  APPOINTMENT_COLLECTION_ID,
  DATABASE_ID,
  DOCTOR_COLLECTION_ID,
  PATIENT_COLLECTION_ID,
  tablesDB,
} from "@/lib/appwrite.config";
import { requireAdminPermission, requireDoctor, requirePatient } from "@/lib/auth";
import { createAppointmentIntelligenceAccumulator, createPatientRegistrationIntelligenceAccumulator } from "@/lib/intelligence/aggregation.mjs";
import { parseStringify } from "@/lib/utils";

const MAX_ANALYTICS_ROWS = 5000;

function cutoffDate(months: number) {
  const safeMonths = Math.max(3, Math.min(24, Math.trunc(Number.isFinite(months) ? months : 24)));
  const date = new Date();
  date.setUTCDate(1);
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCMonth(date.getUTCMonth() - safeMonths + 1);
  return date.toISOString();
}

export async function getAdminAppointmentAnalytics(months = 24) {
  await requireAdminPermission("appointments:read");
  if (!DATABASE_ID || !APPOINTMENT_COLLECTION_ID) {
    return { ready: false as const, rows: [], total: 0, truncated: false, reason: "Appointment analytics are not configured." };
  }
  try {
    const pageLimit = Math.min(INTELLIGENCE_PAGE_SIZE, MAX_ANALYTICS_ROWS - offset);
    const result = await tablesDB.listRows({
      databaseId: DATABASE_ID,
      tableId: APPOINTMENT_COLLECTION_ID,
      queries: [
        Query.greaterThanEqual("schedule", cutoffDate(months)),
        Query.orderAsc("schedule"),
        Query.limit(MAX_ANALYTICS_ROWS),
        Query.select(["$id", "schedule", "status", "doctorId"]),
      ],
    });
    return {
      ready: true as const,
      rows: parseStringify(result.rows),
      total: result.total,
      truncated: result.total > result.rows.length,
      rangeMonths: Math.max(3, Math.min(24, Math.trunc(Number.isFinite(months) ? months : 24))),
    };
  } catch (error) {
    const appwriteError = error as { code?: number; type?: string };
    console.error("Admin appointment analytics failed:", { code: appwriteError?.code, type: appwriteError?.type });
    return { ready: false as const, rows: [], total: 0, truncated: false, reason: "Appointment analytics could not be retrieved." };
  }
}

export async function getAdminPatientRegistrationAnalytics(months = 24) {
  await requireAdminPermission("patients:read");
  if (!DATABASE_ID || !PATIENT_COLLECTION_ID) {
    return { ready: false as const, rows: [], total: 0, truncated: false, reason: "Patient registration analytics are not configured." };
  }
  try {
    const result = await tablesDB.listRows({
      databaseId: DATABASE_ID,
      tableId: PATIENT_COLLECTION_ID,
      queries: [
        Query.greaterThanEqual("$createdAt", cutoffDate(months)),
        Query.orderAsc("$createdAt"),
        Query.limit(MAX_ANALYTICS_ROWS),
        Query.select(["$id", "$createdAt"]),
      ],
    });
    return {
      ready: true as const,
      rows: parseStringify(result.rows),
      total: result.total,
      truncated: result.total > result.rows.length,
    };
  } catch (error) {
    const appwriteError = error as { code?: number; type?: string };
    console.error("Patient registration analytics failed:", { code: appwriteError?.code, type: appwriteError?.type });
    return { ready: false as const, rows: [], total: 0, truncated: false, reason: "Patient registration analytics could not be retrieved." };
  }
}

export async function getDoctorAppointmentAnalytics(months = 24) {
  const account = await requireDoctor();
  if (!DATABASE_ID || !APPOINTMENT_COLLECTION_ID || !DOCTOR_COLLECTION_ID) {
    return { ready: false as const, rows: [], total: 0, truncated: false, reason: "The verified doctor profile is not available." };
  }
  try {
    const doctorProfiles = await tablesDB.listRows({
      databaseId: DATABASE_ID,
      tableId: DOCTOR_COLLECTION_ID,
      queries: [Query.equal("userId", [account.$id]), Query.equal("isActive", [true]), Query.limit(1), Query.select(["$id"])],
    });
    const doctor = doctorProfiles.rows[0];
    if (!doctor) return { ready: false as const, rows: [], total: 0, truncated: false, reason: "Your active doctor profile is not available." };
    const result = await tablesDB.listRows({
      databaseId: DATABASE_ID,
      tableId: APPOINTMENT_COLLECTION_ID,
      queries: [
        Query.equal("doctorId", [String(doctor.$id)]),
        Query.greaterThanEqual("schedule", cutoffDate(months)),
        Query.orderAsc("schedule"),
        Query.limit(MAX_ANALYTICS_ROWS),
        Query.select(["$id", "schedule", "status"]),
      ],
    });
    return {
      ready: true as const,
      rows: parseStringify(result.rows),
      total: result.total,
      truncated: result.total > result.rows.length,
    };
  } catch (error) {
    const appwriteError = error as { code?: number; type?: string };
    console.error("Doctor appointment analytics failed:", { code: appwriteError?.code, type: appwriteError?.type });
    return { ready: false as const, rows: [], total: 0, truncated: false, reason: "Your appointment analytics could not be retrieved." };
  }
}

export async function getPatientAppointmentAnalytics(months = 24) {
  const account = await requirePatient();
  if (!DATABASE_ID || !APPOINTMENT_COLLECTION_ID) {
    return { ready: false as const, rows: [], total: 0, truncated: false, reason: "Appointment analytics are not configured." };
  }
  try {
    const result = await tablesDB.listRows({
      databaseId: DATABASE_ID,
      tableId: APPOINTMENT_COLLECTION_ID,
      queries: [
        Query.equal("userId", [account.$id]),
        Query.greaterThanEqual("schedule", cutoffDate(months)),
        Query.orderAsc("schedule"),
        Query.limit(MAX_ANALYTICS_ROWS),
        Query.select(["$id", "schedule", "status"]),
      ],
    });
    return {
      ready: true as const,
      rows: parseStringify(result.rows),
      total: result.total,
      truncated: result.total > result.rows.length,
    };
  } catch (error) {
    const appwriteError = error as { code?: number; type?: string };
    console.error("Patient appointment analytics failed:", { code: appwriteError?.code, type: appwriteError?.type });
    return { ready: false as const, rows: [], total: 0, truncated: false, reason: "Your appointment analytics could not be retrieved." };
  }
}


const INTELLIGENCE_PAGE_SIZE = 500;

async function aggregateAnalyticsPages(
  tableId: string,
  filterQueries: string[],
  sortField: string,
  selectedFields: string[],
  consume: (row: Record<string, unknown>) => void,
) {
  let offset = 0;
  let total = 0;
  while (offset < MAX_ANALYTICS_ROWS) {
    const result = await tablesDB.listRows({
      databaseId: DATABASE_ID,
      tableId,
      queries: [
        ...filterQueries,
        Query.orderAsc(sortField),
        Query.orderAsc("$id"),
        Query.limit(pageLimit),
        Query.offset(offset),
        Query.select(selectedFields),
      ],
    });
    total = result.total;
    const rows = result.rows as unknown as Array<Record<string, unknown>>;
    for (const row of rows) consume(row);
    offset += rows.length;
    if (rows.length < pageLimit) break;
  }
  return { truncated: total > offset };
}

/** Returns only privacy-suppressed aggregates; no appointment identifiers or patient fields leave the server. */
export async function getAdminAppointmentIntelligence() {
  await requireAdminPermission("appointments:read");
  if (!DATABASE_ID || !APPOINTMENT_COLLECTION_ID) {
    return { ready: false as const, statusDataByRange: {}, trendDataByRange: {}, truncated: false, reason: "Appointment intelligence is not configured." };
  }
  try {
    const accumulator = createAppointmentIntelligenceAccumulator();
    const paging = await aggregateAnalyticsPages(
      APPOINTMENT_COLLECTION_ID,
      [Query.greaterThanEqual("schedule", cutoffDate(24))],
      "schedule",
      ["schedule", "status"],
      (row) => accumulator.add(row),
    );
    return { ready: true as const, ...accumulator.finish(), truncated: paging.truncated };
  } catch (error) {
    const appwriteError = error as { code?: number; type?: string };
    console.error("Admin appointment intelligence failed:", { code: appwriteError?.code, type: appwriteError?.type });
    return { ready: false as const, statusDataByRange: {}, trendDataByRange: {}, truncated: false, reason: "Appointment intelligence could not be retrieved." };
  }
}

/** Returns only privacy-suppressed registration aggregates; no patient identifiers leave the server. */
export async function getAdminPatientRegistrationIntelligence() {
  await requireAdminPermission("patients:read");
  if (!DATABASE_ID || !PATIENT_COLLECTION_ID) {
    return { ready: false as const, trendDataByRange: {}, truncated: false, reason: "Patient registration intelligence is not configured." };
  }
  try {
    const accumulator = createPatientRegistrationIntelligenceAccumulator();
    const paging = await aggregateAnalyticsPages(
      PATIENT_COLLECTION_ID,
      [Query.greaterThanEqual("$createdAt", cutoffDate(24))],
      "$createdAt",
      ["$createdAt"],
      (row) => accumulator.add(row),
    );
    return { ready: true as const, ...accumulator.finish(), truncated: paging.truncated };
  } catch (error) {
    const appwriteError = error as { code?: number; type?: string };
    console.error("Patient registration intelligence failed:", { code: appwriteError?.code, type: appwriteError?.type });
    return { ready: false as const, trendDataByRange: {}, truncated: false, reason: "Patient registration intelligence could not be retrieved." };
  }
}
