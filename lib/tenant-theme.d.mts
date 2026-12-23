import type { TenantConfig } from "./tenant-config-schema.mjs";

export function getTenantThemeStyle(
  config: TenantConfig,
  enabled: boolean,
): Record<string, string> | undefined;
