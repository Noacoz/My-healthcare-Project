import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import { DEFAULT_TENANT_CONFIG, resolveTenantConfig } from "../lib/tenant-config-schema.mjs";
import { getTenantAuthCopy } from "../lib/auth-ui-copy.ts";

const defaults = resolveTenantConfig({});
assert.deepEqual(defaults.registration, DEFAULT_TENANT_CONFIG.registration);
assert.ok(defaults.registration.identificationTypes.includes("National Identity Card"));
assert.ok(defaults.registration.identificationTypes.includes("Passport"));

const custom = resolveTenantConfig({
  identity: { displayName: "Harbour Health" },
  registration: { identificationTypes: ["National ID", "Passport"] },
});
assert.deepEqual(custom.registration.identificationTypes, ["National ID", "Passport"]);

const auth = getTenantAuthCopy("en", "Harbour Health");
assert.match(auth.secureNote, /Harbour Health/);
assert.doesNotMatch(auth.secureNote, /CarePulse/);
assert.match(auth.modes.doctor.heroDescription, /Harbour Health/);
assert.doesNotMatch(auth.modes.doctor.heroDescription, /CarePulse/);
const swahili = getTenantAuthCopy("sw", "Afya Harbour");
assert.match(swahili.secureNote, /Afya Harbour/);

const action = await readFile(new URL("../lib/actions/patient.actions.ts", import.meta.url), "utf8");
assert.match(action, /const tenantConfig = await getTenantConfig\(\)/);
assert.match(action, /tenantConfig\.registration\.identificationTypes\.includes/);
assert.doesNotMatch(action, /IdentificationTypes\.includes/);

console.log("Tenant registration options and auth-brand substitution passed.");
