import assert from "node:assert/strict";

import { DEFAULT_TENANT_CONFIG, isTenantConfigEnabled } from "../lib/tenant-config-schema.mjs";
import { getTenantThemeStyle } from "../lib/tenant-theme.mjs";

assert.equal(isTenantConfigEnabled({}), false);
assert.equal(getTenantThemeStyle(DEFAULT_TENANT_CONFIG, false), undefined);

assert.deepEqual(getTenantThemeStyle(DEFAULT_TENANT_CONFIG, true), {
  "--tenant-primary": "#24ae7c",
  "--tenant-primary-foreground": "#07130f",
  "--tenant-surface": "#1a1d21",
  "--tenant-surface-foreground": "#e8e9e9",
  "--tenant-accent": "#4f9de8",
  "--tenant-accent-foreground": "#07130f",
});

console.log("Tenant brand theme remains inert by default and resolves validated colors only when enabled.");
