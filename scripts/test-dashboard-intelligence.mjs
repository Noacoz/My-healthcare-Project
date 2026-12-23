import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import { isAdminIntelligenceEnabled, resolveDashboardWidgets } from "../lib/dashboard-widget-registry.mjs";
import { aggregateAppointmentStatus, aggregateMonthlyCounts, suppressSmallCells } from "../lib/intelligence-aggregates.mjs";
import { collectPaginatedRows } from "../lib/server/analytics-pagination.mjs";

assert.equal(isAdminIntelligenceEnabled({}), false);
assert.equal(isAdminIntelligenceEnabled({ CAREPULSE_ADMIN_INTELLIGENCE_ENABLED: "false" }), false);
assert.equal(isAdminIntelligenceEnabled({ CAREPULSE_ADMIN_INTELLIGENCE_ENABLED: "true" }), true);
assert.equal(isAdminIntelligenceEnabled({ CAREPULSE_ADMIN_INTELLIGENCE_ENABLED: "TRUE" }), false);

const defaultWidgets = resolveDashboardWidgets({
  role: "admin",
  permissions: ["appointments:read", "patients:read"],
  modules: { appointments: true },
  layout: [],
});
assert.deepEqual(defaultWidgets.map((widget) => widget.id), [
  "appointment-status", "appointment-volume", "patient-registrations",
]);
assert.deepEqual(resolveDashboardWidgets({
  role: "doctor",
  permissions: ["appointments:read", "patients:read"],
  modules: { appointments: true },
}), []);
assert.deepEqual(resolveDashboardWidgets({
  role: "admin",
  permissions: ["appointments:read", "patients:read"],
  modules: { appointments: false },
}).map((widget) => widget.id), ["patient-registrations"]);
assert.deepEqual(resolveDashboardWidgets({
  role: "admin",
  permissions: ["appointments:read", "patients:read"],
  modules: { appointments: true },
  layout: ["patient-registrations", "appointment-volume", "appointment-volume", "unknown"],
}).map((widget) => widget.id), ["patient-registrations", "appointment-volume"]);

const secondarySuppression = suppressSmallCells([
  { key: "a", label: "A", value: 2 },
  { key: "b", label: "B", value: 7 },
  { key: "c", label: "C", value: 12 },
]);
assert.deepEqual(secondarySuppression.map((cell) => cell.suppressed), [true, true, false]);
assert.equal(secondarySuppression[0].value, null);
assert.equal(secondarySuppression[1].value, null);
assert.equal(secondarySuppression[2].value, 12);

const statusCells = aggregateAppointmentStatus([
  ...Array.from({ length: 2 }, () => ({ status: "pending" })),
  ...Array.from({ length: 8 }, () => ({ status: "scheduled" })),
  ...Array.from({ length: 12 }, () => ({ status: "completed" })),
  ...Array.from({ length: 10 }, () => ({ status: "no_show" })),
  ...Array.from({ length: 10 }, () => ({ status: "cancelled" })),
]);
assert.ok(statusCells.every((cell) => cell.suppressed || cell.value >= 5));
assert.equal(statusCells.find((cell) => cell.key === "pending")?.value, null);
assert.equal(statusCells.find((cell) => cell.key === "scheduled")?.value, null);
assert.equal(statusCells.find((cell) => cell.key === "completed")?.value, 12);

const monthly = aggregateMonthlyCounts([
  { schedule: "2026-12-03T10:00:00.000Z" },
  { schedule: "2026-12-04T10:00:00.000Z" },
  { schedule: "2026-12-05T10:00:00.000Z" },
  { schedule: "2026-12-06T10:00:00.000Z" },
  { schedule: "2026-12-07T10:00:00.000Z" },
  { schedule: "2026-12-08T10:00:00.000Z" },
  { schedule: "2026-11-03T10:00:00.000Z" },
  { schedule: "2026-11-04T10:00:00.000Z" },
], "schedule", 3, new Date("2026-12-15T00:00:00.000Z"));
assert.equal(monthly.length, 3);
assert.ok(monthly.every((cell) => cell.suppressed || cell.value >= 5));
assert.equal(monthly.find((cell) => cell.key === "2026-12")?.value, 6);
assert.equal(monthly.find((cell) => cell.key === "2026-11")?.value, null);

const fixtureRows = Array.from({ length: 1200 }, (_, index) => ({ sequence: index }));
const pageCalls = [];
const paginated = await collectPaginatedRows(async ({ limit, offset }) => {
  pageCalls.push({ limit, offset });
  return { rows: fixtureRows.slice(offset, offset + limit), total: fixtureRows.length };
}, { pageSize: 500, maxRows: 1100 });
assert.equal(paginated.rows.length, 1100);
assert.equal(paginated.total, 1200);
assert.equal(paginated.truncated, true);
assert.deepEqual(pageCalls, [
  { limit: 500, offset: 0 },
  { limit: 500, offset: 500 },
  { limit: 100, offset: 1000 },
]);

const [action, adminPage] = await Promise.all([
  readFile(new URL("../lib/actions/admin-intelligence.actions.ts", import.meta.url), "utf8"),
  readFile(new URL("../app/admin/page.tsx", import.meta.url), "utf8"),
]);
assert.match(action, /Query\.offset\(offset\)/);
assert.match(action, /Query\.lessThanEqual\(dateField, upperBound\)/);
assert.ok(action.includes("Query.select(selectedFields)"));
assert.ok(action.includes('readAggregateSource(APPOINTMENT_COLLECTION_ID, "schedule", ["$id", "schedule", "status"])'));
assert.ok(action.includes('readAggregateSource(PATIENT_COLLECTION_ID, "$createdAt", ["$id", "$createdAt"])'));
assert.match(action, /aggregateAppointmentStatus/);
assert.match(action, /aggregateMonthlyCounts/);
assert.doesNotMatch(action, /patient\.name|identificationNumber|clinicalNotes/);
assert.match(adminPage, /isAdminIntelligenceEnabled\(\)/);
assert.match(adminPage, /intelligenceEnabled \? \(\s*<AdminIntelligenceWidgetGrid/);

console.log("Admin widget registry, server pagination and small-cell suppression passed.");
