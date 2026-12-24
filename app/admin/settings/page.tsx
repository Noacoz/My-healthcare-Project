import { notFound } from "next/navigation";

import { TenantSettingsWorkbench } from "@/components/admin/TenantSettingsWorkbench";
import { requireAdminPermission } from "@/lib/auth";
import { getTenantConfig, getTenantSettingsAuditEvents } from "@/lib/server/tenant-settings";

export const dynamic = "force-dynamic";

export default async function AdminTenantSettingsPage() {
  if (process.env.TENANT_CONFIG_ENABLED !== "true") notFound();

  const administrator = await requireAdminPermission("settings:manage").catch(() => null);
  if (!administrator) notFound();

  const [config, auditEvents] = await Promise.all([
    getTenantConfig(),
    getTenantSettingsAuditEvents(),
  ]);
  return <TenantSettingsWorkbench initialConfig={config} initialAuditEvents={auditEvents} />;
}
