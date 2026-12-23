import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import { DEFAULT_TENANT_CONFIG, resolveTenantConfig } from "../lib/tenant-config-schema.mjs";

const defaults = resolveTenantConfig({});
assert.deepEqual(defaults.registration, DEFAULT_TENANT_CONFIG.registration);
assert.ok(defaults.registration.identificationTypes.includes("National Identity Card"));
assert.ok(defaults.registration.identificationTypes.includes("Passport"));

const custom = resolveTenantConfig({
  identity: { displayName: "Harbour Health" },
  registration: { identificationTypes: ["National ID", "Passport"] },
});
assert.deepEqual(custom.registration.identificationTypes, ["National ID", "Passport"]);

const action = await readFile(new URL("../lib/actions/patient.actions.ts", import.meta.url), "utf8");
assert.match(action, /const tenantConfig = await getTenantConfig\(\)/);
assert.match(action, /tenantConfig\.registration\.identificationTypes\.includes/);
assert.doesNotMatch(action, /IdentificationTypes\.includes/);

const form = await readFile(new URL("../components/forms/RegisterForm.tsx", import.meta.url), "utf8");
assert.match(form, /tenantConfig\.registration\.identificationTypes\.map/);
assert.match(form, /identificationType: tenantConfig\.registration\.identificationTypes\[0\]/);

console.log("Tenant registration options and server allowlist validation passed.");
