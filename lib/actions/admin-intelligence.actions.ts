"use server";

import { Query } from "node-appwrite";

import type { AdminIntelligenceSnapshot } from "@/lib/admin-intelligence-types";
import {
  APPOINTMENT_COLLECTION_ID,
  DATABASE_ID,
  PATIENT_COLLECTION_ID,
  tablesDB,
} from "@/lib/appwrite.config";
import { requireAdminWorkspace } from "@/lib/auth";
import { isAdminIntelligenceEnabled, resolveDashboardWidgets } from "@/lib/dashboard-widget-registry.mjs";
import { getCarePulseRolePermissions } from "@/lib/iam";
import { aggregateAppointmentStatus, aggregateMonthlyCounts } from "@/lib/intelligence-aggregates.mjs";
import { collectPaginatedRows } from "@/lib/server/analytics-pagination.mjs";
import { getTenantConfig } from "@/lib/server/tenant-settings";

const PAGE_SIZE = 500;
const MAX_ROWS = 5000;
const RANGE_MONTHS = 12;

function getCutoffDate(months = RANGE_MONTHS) {
  const date = new Date();
  date.setUTCDate(1);
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCMonth(date.getUTCMonth() - months + 1);
  return date.toISOString();
}

async function readAggregateSource(tableId: string | undefined, dateField: string, selectedFields: string[]) {
  const databaseId = DATABASE_ID;
  if (!databaseId || !tableId) throw new Error("AGGREGATE_SOURCE_NOT_CONFIGURED");
  const cutoff = getCutoffDate();
  const upperBound = new Date().toISOString();
  return collectPaginatedRows(
    ({ limit, offset }) => tablesDB.listRows({
      databaseId,
      tableId,
      queries: [
        Query.greaterThanEqual(dateField, cutoff),
        Query.lessThanEqual(dateField, upperBound),
        Query.orderAsc("$id"),
        Query.limit(limit),
        Query.offset(offset),
        Query.select(selectedFields),
      ],
    }).then((result) => ({ rows: result.rows, total: result.total })),
    { pageSize: PAGE_SIZE, maxRows: MAX_ROWS },
  );
}

function getErrorMetadata(error: unknown) {
  const appwriteError = error as { code?: number; type?: string };
  return { code: appwriteError?.code, type: appwriteError?.type };
}

export async function getAdminIntelligenceSnapshot(): Promise<AdminIntelligenceSnapshot> {
  if (!isAdminIntelligenceEnabled()) return { enabled: false as const, widgets: [] };

  const account = await requireAdminWorkspace();
  const permissions = getCarePulseRolePermissions(account.labels);
  const tenantConfig = await getTenantConfig();
  const definitions = resolveDashboardWidgets({
    role: "admin",
    permissions,
    modules: tenantConfig.modules,
    layout: tenantConfig.dashboardLayouts.admin,
  });

  if (definitions.length === 0) {
    return { enabled: true as const, widgets: [], minimumCellSize: 5, generatedAt: new Date().toISOString() };
  }

  const needsAppointments = definitions.some((widget) =>
    widget.dataKey === "appointmentStatus" || widget.dataKey === "appointmentVolume"
  );
  const needsPatients = definitions.some((widget) => widget.dataKey === "patientRegistrations");

  const [appointmentResult, patientResult] = await Promise.all([
    needsAppointments
      ? readAggregateSource(APPOINTMENT_COLLECTION_ID, "schedule", ["$id", "schedule", "status"])
        .catch((error) => {
          console.error("Admin appointment aggregate failed:", getErrorMetadata(error));
          return null;
        })
      : Promise.resolve(null),
    needsPatients
      ? readAggregateSource(PATIENT_COLLECTION_ID, "$createdAt", ["$id", "$createdAt"])
        .catch((error) => {
          console.error("Admin patient registration aggregate failed:", getErrorMetadata(error));
          return null;
        })
      : Promise.resolve(null),
  ]);

  const referenceDate = new Date();
  const widgets = definitions.map((definition) => {
    if (definition.dataKey === "appointmentStatus") {
      return {
        id: definition.id,
        title: definition.title,
        description: definition.description,
        available: Boolean(appointmentResult),
        cells: appointmentResult ? aggregateAppointmentStatus(appointmentResult.rows as Array<{ status?: string }>) : [],
        truncated: appointmentResult?.truncated ?? false,
        reason: appointmentResult ? undefined : "Appointment aggregates are unavailable.",
      };
    }
    if (definition.dataKey === "appointmentVolume") {
      return {
        id: definition.id,
        title: definition.title,
        description: definition.description,
        available: Boolean(appointmentResult),
        cells: appointmentResult
          ? aggregateMonthlyCounts(appointmentResult.rows as Array<{ schedule?: string | Date }>, "schedule", RANGE_MONTHS, referenceDate)
          : [],
        truncated: appointmentResult?.truncated ?? false,
        reason: appointmentResult ? undefined : "Appointment aggregates are unavailable.",
      };
    }
    return {
      id: definition.id,
      title: definition.title,
      description: definition.description,
      available: Boolean(patientResult),
      cells: patientResult
        ? aggregateMonthlyCounts(patientResult.rows as Array<{ $createdAt?: string | Date }>, "$createdAt", RANGE_MONTHS, referenceDate)
        : [],
      truncated: patientResult?.truncated ?? false,
      reason: patientResult ? undefined : "Patient registration aggregates are unavailable.",
    };
  });

  return {
    enabled: true as const,
    minimumCellSize: 5,
    generatedAt: referenceDate.toISOString(),
    widgets,
  };
}
