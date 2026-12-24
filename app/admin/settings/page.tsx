import { notFound } from "next/navigation";

import { TenantSettingsWorkbench } from "@/components/admin/TenantSettingsWorkbench";
import { requireAdminPermission } from "@/lib/auth";
import { getPreviousTenantSettingsConfig, getTenantConfig, getTenantSettingsAuditEvents } from "@/lib/server/tenant-settings";

export const dynamic = "force-dynamic";

export default async function AdminTenantSettingsPage() {
  if (process.env.TENANT_CONFIG_ENABLED !== "true") notFound();

  const administrator = await requireAdminPermission("settings:manage").catch(() => null);
  if (!administrator) notFound();

  const [config, previousConfig, auditEvents] = await Promise.all([
    getTenantConfig(),
    getPreviousTenantSettingsConfig(),
    getTenantSettingsAuditEvents(),
  ]);
  return <TenantSettingsWorkbench initialConfig={config} initialPreviousConfig={previousConfig} initialAuditEvents={auditEvents} />;
}
