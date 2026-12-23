import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import {
  createAppointmentIntelligenceAccumulator,
  createPatientRegistrationIntelligenceAccumulator,
  suppressSmallCells,
} from "../lib/intelligence/aggregation.mjs";
import { isAdminIntelligenceEnabled } from "../lib/intelligence/flags.mjs";
import { getVisibleAdminWidgets } from "../lib/intelligence/registry.mjs";

assert.equal(isAdminIntelligenceEnabled({}), false);
assert.equal(isAdminIntelligenceEnabled({ CAREPULSE_ADMIN_INTELLIGENCE_ENABLED: "true" }), true);
assert.equal(isAdminIntelligenceEnabled({ CAREPULSE_ADMIN_INTELLIGENCE_ENABLED: "1" }), false);

assert.deepEqual(suppressSmallCells([
  { label: "A", value: 2 },
  { label: "B", value: 3 },
  { label: "C", value: 7 },
]), [
  { label: "C", value: 7 },
  { label: "Other", value: 5, color: "#94a3b8" },
]);
assert.deepEqual(suppressSmallCells([{ label: "A", value: 2 }, { label: "B", value: 2 }]), []);

const reference = new Date("2026-12-24T12:00:00.000Z");
const appointments = createAppointmentIntelligenceAccumulator(reference);
for (let i = 0; i < 2; i++) appointments.add({ schedule: "2026-12-10T10:00:00.000Z", status: "pending" });
for (let i = 0; i < 3; i++) appointments.add({ schedule: "2026-11-10T10:00:00.000Z", status: "scheduled" });
for (let i = 0; i < 5; i++) appointments.add({ schedule: "2026-10-10T10:00:00.000Z", status: "completed" });
const appointmentResult = appointments.finish();
assert.deepEqual(appointmentResult.statusDataByRange[3].map(({ label, value }) => ({ label, value })), [
  { label: "Completed", value: 5 },
  { label: "Other statuses", value: 5 },
]);
assert.deepEqual(appointmentResult.trendDataByRange[3].map(({ value }) => value), [5, 5]);
assert.ok(Object.values(appointmentResult.statusDataByRange).flat().every((cell) => cell.value >= 5));
assert.ok(Object.values(appointmentResult.trendDataByRange).flat().every((cell) => cell.value >= 5));

const registrations = createPatientRegistrationIntelligenceAccumulator(reference);
for (let i = 0; i < 2; i++) registrations.add({ $createdAt: "2026-12-10T10:00:00.000Z" });
for (let i = 0; i < 3; i++) registrations.add({ $createdAt: "2026-11-10T10:00:00.000Z" });
const patientResult = registrations.finish();
assert.deepEqual(patientResult.trendDataByRange[3], [
  { label: "Other months", value: 5, color: "#94a3b8" },
]);

assert.deepEqual(getVisibleAdminWidgets(
  ["appointments:read", "patients:read", "departments:read"],
  { appointments: true },
  ["patient-registrations", "appointment-trend"],
), ["patient-registrations", "appointment-trend", "appointment-status", "department-service-mix"]);
assert.deepEqual(getVisibleAdminWidgets(["appointments:read"], { appointments: false }), []);

const analyticsActionSource = await readFile(new URL("../lib/actions/analytics.actions.ts", import.meta.url), "utf8");
const appointmentAction = analyticsActionSource.slice(
  analyticsActionSource.indexOf("export async function getAdminAppointmentIntelligence"),
  analyticsActionSource.indexOf("export async function getAdminPatientRegistrationIntelligence"),
);
const patientAction = analyticsActionSource.slice(
  analyticsActionSource.indexOf("export async function getAdminPatientRegistrationIntelligence"),
);
assert.match(analyticsActionSource, /Query\.offset\(offset\)/);
assert.match(analyticsActionSource, /const pageLimit = Math\.min\(INTELLIGENCE_PAGE_SIZE, MAX_ANALYTICS_ROWS - offset\)/);
assert.match(analyticsActionSource, /Query\.limit\(pageLimit\)/);
assert.match(appointmentAction, /\["schedule", "status"\]/);
assert.match(patientAction, /\["\$createdAt"\]/);
assert.doesNotMatch(appointmentAction, /Query\.select\([^)]*\$id/);
assert.doesNotMatch(patientAction, /Query\.select\([^)]*\$id/);

console.log("Admin intelligence registry, paginated aggregate privacy and small-cell suppression passed.");
