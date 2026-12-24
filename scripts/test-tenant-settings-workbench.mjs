import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import { isTenantConfigEnabled, resolveTenantConfig } from "../lib/tenant-config-schema.mjs";

assert.equal(isTenantConfigEnabled({}), false, "Tenant configuration must remain disabled when unset.");
assert.equal(isTenantConfigEnabled({ TENANT_CONFIG_ENABLED: "false" }), false);
assert.equal(isTenantConfigEnabled({ TENANT_CONFIG_ENABLED: "true" }), true);

const fixture = resolveTenantConfig({
  identity: { displayName: "Northstar Fixture Clinic" },
  locale: { timezone: "Africa/Nairobi" },
});
assert.equal(fixture.identity.displayName, "Northstar Fixture Clinic");
assert.equal(fixture.locale.timezone, "Africa/Nairobi");
assert.equal(fixture.modules.billing, false);
assert.equal(fixture.modules.telehealth, false);

const page = await readFile(new URL("../app/ci-fixtures/tenant-settings/page.tsx", import.meta.url), "utf8");
const component = await readFile(new URL("../components/admin/TenantSettingsWorkbench.tsx", import.meta.url), "utf8");
const adminPage = await readFile(new URL("../app/admin/settings/page.tsx", import.meta.url), "utf8");
const navigation = await readFile(new URL("../components/admin/AdminNavigation.tsx", import.meta.url), "utf8");
const proxy = await readFile(new URL("../proxy.ts", import.meta.url), "utf8");
const server = await readFile(new URL("../lib/server/tenant-settings.ts", import.meta.url), "utf8");
const auditActions = await readFile(new URL("../lib/actions/audit.actions.ts", import.meta.url), "utf8");
const actions = await readFile(new URL("../lib/actions/tenant-settings.actions.ts", import.meta.url), "utf8");
assert.match(page, /CAREPULSE_TENANT_SETTINGS_FIXTURE_ENABLED !== "true"/);
assert.match(proxy, /pathname === "\/ci-fixtures\/tenant-settings"/);
assert.match(proxy, /pathname === "\/admin\/settings"/);
assert.match(proxy, /CAREPULSE_TENANT_SETTINGS_FIXTURE_ENABLED !== "true"/);
assert.match(proxy, /TENANT_CONFIG_ENABLED !== "true"/);
assert.match(adminPage, /TENANT_CONFIG_ENABLED !== "true"/);
assert.match(adminPage, /requireAdminPermission\("settings:manage"\)/);
assert.match(navigation, /TENANT_CONFIG_ENABLED === "true"/);
assert.match(navigation, /Tenant settings/);
assert.match(component, /fixtureMode \? "fixture" : "server"/);
assert.match(component, /rollbackTenantSettings\(\)/);
assert.match(component, /initialPreviousConfig/);
assert.match(component, /data-testid="tenant-audit-list"/);
assert.match(component, /initialAuditEvents/);
assert.match(auditActions, /Query\.equal\("resourceType", \["tenant_settings"\]\)/);
assert.match(auditActions, /requireAdminPermission\("audit:read"\)/);
assert.match(auditActions, /requireAdminPermission\("settings:manage"\)/);
assert.match(server, /getPreviousTenantSettingsConfig/);
assert.match(server, /Query\.limit\(2\)/);
assert.match(server, /tenant\.settings_rolled_back/);
assert.match(actions, /rollbackTenantSettings/);
assert.match(server, /rollbackToPreviousTenantSettingsVersion/);
assert.match(actions, /requireAdminPermission\("settings:manage"\)/);
assert.match(component, /Synthetic fixture only[\s\S]*no Appwrite/);

console.log("Tenant settings workbench flag guards, synthetic fixtures, publish/rollback wiring and audit boundary passed.");
