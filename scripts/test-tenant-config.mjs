import assert from "node:assert/strict";

import { DEFAULT_TENANT_CONFIG, isTenantConfigEnabled, parseTenantConfig, resolveTenantConfig } from "../lib/tenant-config-schema.mjs";
import { tenantSettingsMigration, assertTenantSettingsMigrationTarget } from "../migrations/tenant-settings.mjs";

const snapshot = JSON.stringify({
  version: 1,
  identity: { displayName: "CarePulse", description: "An AI-assisted healthcare management platform with a role-aware assistant for explaining authorised appointment metrics and guiding patients, clinicians, and administrators.", colors: {
    primary: { background: "#24ae7c", foreground: "#07130f" },
    surface: { background: "#1a1d21", foreground: "#e8e9e9" },
    accent: { background: "#4f9de8", foreground: "#07130f" },
  }},
  locale: { language: "en", timezone: "Africa/Nairobi", phoneCountry: "KE", terminology: {
    patient: "Patient", doctor: "Doctor", department: "Department", appointment: "Appointment",
  }},
  modules: { appointments: true, clinicalRecords: true, prescriptions: true, laboratory: true, waitlist: true, billing: false, telehealth: false },
  registration: { identificationTypes: ["Birth Certificate","Driver's License","Medical Insurance Card/Policy","Military ID Card","National Identity Card","Passport","Resident Alien Card (Green Card)","Social Security Card","State ID Card","Student ID Card","Voter ID Card"] },
  dashboardLayouts: { admin: [], doctor: [], patient: [] },
});
assert.equal(JSON.stringify(DEFAULT_TENANT_CONFIG), snapshot, "empty tenant fallback snapshot must remain stable");
assert.deepEqual(resolveTenantConfig({}), DEFAULT_TENANT_CONFIG);
assert.deepEqual(resolveTenantConfig(null), DEFAULT_TENANT_CONFIG);
const partial = parseTenantConfig({ identity: { displayName: "Example Clinic" }, locale: { language: "sw" } });
assert.equal(partial.identity.displayName, "Example Clinic");
assert.equal(partial.modules.appointments, true);
assert.equal(partial.modules.billing, false);
assert.deepEqual(partial.dashboardLayouts, { admin: [], doctor: [], patient: [] });
assert.deepEqual(partial.registration.identificationTypes, ["Birth Certificate","Driver's License","Medical Insurance Card/Policy","Military ID Card","National Identity Card","Passport","Resident Alien Card (Green Card)","Social Security Card","State ID Card","Student ID Card","Voter ID Card"]);
assert.throws(() => parseTenantConfig({ registration: { identificationTypes: [] } }));
assert.throws(() => parseTenantConfig({ registration: { identificationTypes: ["Passport", "passport"] } }), /unique/);
assert.throws(() => parseTenantConfig({ registration: { identificationTypes: ["xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"] } }));
assert.throws(() => parseTenantConfig({ unexpected: true }), /Unrecognized key/);
assert.throws(() => parseTenantConfig({ identity: { unexpected: true } }), /Unrecognized key/);
assert.throws(() => parseTenantConfig({ locale: { timezone: "Not/A_Timezone" } }), /valid IANA timezone/);
assert.throws(() => parseTenantConfig({ locale: { phoneCountry: "ke" } }));
assert.throws(() => parseTenantConfig({ identity: { logoUrl: "http://example.test/logo.svg" } }), /HTTPS/);
assert.throws(() => parseTenantConfig({ identity: { colors: { primary: { background: "#ffffff", foreground: "#eeeeee" } } } }), /WCAG AA/);
assert.equal(isTenantConfigEnabled({}), false);
assert.equal(isTenantConfigEnabled({ TENANT_CONFIG_ENABLED: "false" }), false);
assert.equal(isTenantConfigEnabled({ TENANT_CONFIG_ENABLED: "true" }), true);
assert.equal(tenantSettingsMigration.table.id, "tenant_settings");
assert.equal(tenantSettingsMigration.table.rowSecurity, true);
assert.deepEqual(tenantSettingsMigration.table.permissions, []);
assert.ok(tenantSettingsMigration.columns.some((column) => column.key === "config" && column.type === "text"));
assert.ok(tenantSettingsMigration.indexes.some((index) => index.type === "unique" && index.columns.join(",") === "tenantId,version"));
assert.equal(tenantSettingsMigration.columns.some((column) => column.key.toLowerCase().includes("schedule")), false);
assert.throws(() => assertTenantSettingsMigrationTarget({ projectId: "6b1b9adc000adb91ce55", targetEnvironment: "non-production" }), /PRODUCTION_TARGET_BLOCKED/);
assert.throws(() => assertTenantSettingsMigrationTarget({ projectId: "staging", targetEnvironment: "production" }), /REQUIRES_NON_PRODUCTION_TARGET/);
assert.equal(assertTenantSettingsMigrationTarget({ projectId: "synthetic-staging", targetEnvironment: "non-production" }), true);
console.log("Tenant configuration schema, default snapshot and migration guards passed.");
