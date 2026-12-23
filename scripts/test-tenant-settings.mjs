import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import { DEFAULT_TENANT_CONFIG, resolveTenantConfig } from "../lib/tenant-config-schema.mjs";
import { DEFAULT_TENANT_CONFIG, resolveTenantConfig } from "../lib/tenant-config-schema.mjs";
import {
  nextTenantSettingsVersion,
  parseTenantSettingsRow,
  selectActiveTenantSettingsRow,
} from "../lib/tenant-settings-core.mjs";

assert.deepEqual(parseTenantSettingsRow(null), DEFAULT_TENANT_CONFIG);
assert.deepEqual(parseTenantSettingsRow({ config: "{}" }), resolveTenantConfig({}));
assert.equal(
  parseTenantSettingsRow({ config: JSON.stringify({ identity: { displayName: "North Clinic" } }) }).identity.displayName,
  "North Clinic",
);
assert.throws(() => parseTenantSettingsRow({ config: "not-json" }));
assert.throws(() => parseTenantSettingsRow({ config: JSON.stringify({ unexpected: true }) }));
assert.equal(selectActiveTenantSettingsRow([]), null);
assert.equal(selectActiveTenantSettingsRow([{ $id: "row-1", isActive: true }]).$id, "row-1");
assert.throws(() => selectActiveTenantSettingsRow([
  { $id: "row-1", isActive: true },
  { $id: "row-2", isActive: true },
]), /MULTIPLE_ACTIVE/);
assert.equal(nextTenantSettingsVersion(null), 1);
assert.equal(nextTenantSettingsVersion({ version: 4 }), 5);
assert.throws(() => nextTenantSettingsVersion({ version: 0 }), /INVALID_TENANT_SETTINGS_VERSION/);

const iam = await readFile(new URL("../lib/iam.ts", import.meta.url), "utf8");
assert.match(iam, /"settings:manage"/);
assert.equal((iam.match(/"settings:manage"/g) || []).length, 2, "settings:manage must exist only in the permission type and administrator permission set");
const operationalRoles = iam.split('id: "operations_manager"')[1]?.split("  },")[0] || "";
const receptionistRole = iam.split('id: "receptionist"')[1]?.split("  },")[0] || "";
const doctorRole = iam.split('id: "doctor"')[1]?.split("  },")[0] || "";
assert.doesNotMatch(operationalRoles, /settings:manage/);
assert.doesNotMatch(receptionistRole, /settings:manage/);
assert.doesNotMatch(doctorRole, /settings:manage/);

console.log("Tenant settings row selection, versioning and IAM role boundaries passed.");
