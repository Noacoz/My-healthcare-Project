import { notFound } from "next/navigation";

import { TenantSettingsWorkbench } from "@/components/admin/TenantSettingsWorkbench";
import { requireAdminPermission } from "@/lib/auth";
import { getTenantConfig } from "@/lib/server/tenant-settings";

export const dynamic = "force-dynamic";

export default async function AdminTenantSettingsPage() {
  if (process.env.TENANT_CONFIG_ENABLED !== "true") notFound();

  const administrator = await requireAdminPermission("settings:manage").catch(() => null);
  if (!administrator) notFound();

  const config = await getTenantConfig();
  return <TenantSettingsWorkbench initialConfig={config} />;
}
