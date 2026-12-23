import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import { DEFAULT_TENANT_CONFIG, isTenantConfigEnabled, resolveTenantConfig } from "../lib/tenant-config-schema.mjs";

const emptyConfig = resolveTenantConfig({});
assert.deepEqual(emptyConfig, DEFAULT_TENANT_CONFIG);
assert.equal(emptyConfig.identity.displayName, "CarePulse");
assert.equal(emptyConfig.locale.language, "en");
assert.equal(emptyConfig.locale.phoneCountry, "KE");
assert.equal(isTenantConfigEnabled({}), false);
assert.equal(isTenantConfigEnabled({ TENANT_CONFIG_ENABLED: "false" }), false);

const [layout, authFrame, dashboardShell, provider, phoneField, styles, calendar, adminActivity, patientAppointments, registerForm, patientActions] = await Promise.all([
  readFile(new URL("../app/layout.tsx", import.meta.url), "utf8"),
  readFile(new URL("../components/auth/AuthFrame.tsx", import.meta.url), "utf8"),
  readFile(new URL("../components/dashboard/DashboardShell.tsx", import.meta.url), "utf8"),
  readFile(new URL("../components/tenant/TenantConfigProvider.tsx", import.meta.url), "utf8"),
  readFile(new URL("../components/CustomFormField.tsx", import.meta.url), "utf8"),
  readFile(new URL("../app/globals.css", import.meta.url), "utf8"),
  readFile(new URL("../components/appointments/AppointmentCalendar.tsx", import.meta.url), "utf8"),
  readFile(new URL("../components/admin/AdminOperationsActivity.tsx", import.meta.url), "utf8"),
  readFile(new URL("../app/patients/[userId]/dashboard/appointments/page.tsx", import.meta.url), "utf8"),
  readFile(new URL("../components/forms/RegisterForm.tsx", import.meta.url), "utf8"),
  readFile(new URL("../lib/actions/patient.actions.ts", import.meta.url), "utf8"),
]);

assert.match(layout, /getTenantConfig\(\)/);
assert.match(layout, /TenantConfigProvider config=\{\{/);
assert.match(layout, /enabled: tenantConfigEnabled/);
assert.match(provider, /enabled: boolean/);
assert.match(authFrame, /replaceTenantBrand\(AUTH_UI_COPY\[language\], tenantName\)/);
assert.match(phoneField, /getTenantDatePickerFormat\(tenantConfig\.locale\.language, tenantConfig\.enabled\)/);
assert.match(calendar, /getTenantIntlLocale\(tenantConfig\.locale\.language, tenantConfig\.enabled\)/);
assert.match(adminActivity, /getTenantIntlLocale\(tenantConfig\.locale\.language, tenantConfig\.enabled\)/);
assert.match(patientAppointments, /getTenantIntlLocale\(tenantConfig\.locale\.language, isTenantConfigEnabled\(\)\)/);
assert.match(layout, /title: config\.identity\.displayName/);
assert.match(layout, /registration: \{ identificationTypes: tenantConfig\.registration\.identificationTypes \}/);
assert.match(provider, /registration: Pick<TenantConfig\["registration"\], "identificationTypes">/);
assert.match(registerForm, /tenantConfig\.registration\.identificationTypes\.map/);
assert.match(patientActions, /tenantConfig\.registration\.identificationTypes\.includes/);
assert.match(layout, /config\.identity\.logoUrl/);
assert.match(layout, /description: config\.identity\.description/);
assert.match(authFrame, /useTenantConfig\(\)/);
assert.match(authFrame, /tenantConfig\.locale\.language/);
assert.match(authFrame, /tenantConfig\.identity\.displayName/);
assert.match(dashboardShell, /useTenantConfig\(\)/);
assert.match(dashboardShell, /tenantConfig\.identity\.displayName/);
assert.match(provider, /createContext<TenantClientConfig \| null>/);
assert.match(layout, /phoneCountry: tenantConfig\.locale\.phoneCountry/);
assert.match(layout, /supportEmail: tenantConfig\.identity\.supportEmail/);
assert.match(layout, /terminology: tenantConfig\.locale\.terminology/);
assert.match(provider, /supportEmail/);
assert.match(provider, /terminology/);
assert.match(authFrame, /support\.supportEmail/);
assert.match(authFrame, /support\.privacyUrl/);
assert.match(authFrame, /rel="noopener noreferrer"/);
assert.match(dashboardShell, /getTenantNavigationTerms\(tenantConfig\.locale\.terminology\)/);
assert.match(dashboardShell, /terminology\.appointments/);
assert.match(dashboardShell, /terminology\.departments/);
assert.match(phoneField, /defaultCountry=\{tenantConfig\.locale\.phoneCountry as CountryCode\}/);
assert.doesNotMatch(phoneField, /defaultCountry="KE"/);
assert.match(layout, /tenantConfigEnabled = isTenantConfigEnabled\(\)/);
assert.match(layout, /style=\{tenantThemeStyle\}/);
assert.match(layout, /data-tenant-theme=\{tenantConfigEnabled \? "enabled" : undefined\}/);
assert.match(styles, /body\[data-tenant-theme="enabled"\] \.cp-dashboard/);
assert.match(styles, /--auth-accent: var\(--tenant-accent\)/);

console.log("Tenant brand and auth locale migration defaults and integration guards passed.");
