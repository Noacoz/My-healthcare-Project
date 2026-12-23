import { resolveTenantConfig } from "./tenant-config-schema.mjs";

export function selectActiveTenantSettingsRow(rows) {
  const activeRows = rows.filter((row) => row?.isActive === true);
  if (activeRows.length > 1) {
    throw new Error("MULTIPLE_ACTIVE_TENANT_SETTINGS_ROWS");
  }
  return activeRows[0] ?? null;
}

export function nextTenantSettingsVersion(latestRow) {
  if (!latestRow) return 1;
  const version = Number(latestRow.version);
  if (!Number.isSafeInteger(version) || version < 1) {
    throw new Error("INVALID_TENANT_SETTINGS_VERSION");
  }
  return version + 1;
}

export function parseTenantSettingsRow(row) {
  if (!row) return resolveTenantConfig({});
  if (typeof row.config !== "string") {
    throw new Error("INVALID_TENANT_SETTINGS_CONFIG");
  }
  return resolveTenantConfig(JSON.parse(row.config));
}
