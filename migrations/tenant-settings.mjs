export const tenantSettingsMigration = Object.freeze({
  id: "tenant-settings-v1",
  table: { id: "tenant_settings", name: "Tenant Settings", enabled: true, rowSecurity: true, permissions: [] },
  columns: [
    { key: "tenantId", type: "varchar", size: 64, required: true },
    { key: "version", type: "integer", required: true, min: 1 },
    { key: "config", type: "text", required: true },
    { key: "isActive", type: "boolean", required: true, default: true },
    { key: "createdByUserId", type: "varchar", size: 36, required: true },
    { key: "updatedByUserId", type: "varchar", size: 36, required: true },
    { key: "publishedAt", type: "datetime", required: false },
  ],
  indexes: [
    { key: "tenantId_version_unique", type: "unique", columns: ["tenantId", "version"] },
    { key: "tenantId_active_idx", type: "key", columns: ["tenantId", "isActive"] },
  ],
});
export function assertTenantSettingsMigrationTarget({ projectId, targetEnvironment }) {
  if (targetEnvironment !== "non-production") throw new Error("TENANT_SETTINGS_MIGRATION_REQUIRES_NON_PRODUCTION_TARGET");
  if (!projectId || projectId === "6b1b9adc000adb91ce55") throw new Error("TENANT_SETTINGS_MIGRATION_PRODUCTION_TARGET_BLOCKED");
  return true;
}
