import { notFound } from "next/navigation";

import { TenantSettingsWorkbench } from "@/components/admin/TenantSettingsWorkbench";
import { resolveTenantConfig } from "@/lib/tenant-config-schema.mjs";

export const dynamic = "force-dynamic";

export default async function TenantSettingsFixturePage({
  searchParams,
}: {
  searchParams: Promise<{ theme?: string }>;
}) {
  if (process.env.CAREPULSE_TENANT_SETTINGS_FIXTURE_ENABLED !== "true") notFound();

  const params = await searchParams;
  const theme = params.theme === "dark" ? "dark" : "light";
  const fixtureConfig = resolveTenantConfig({
    identity: { displayName: "Northstar Fixture Clinic" },
    locale: { timezone: "Africa/Nairobi" },
  });
  return (
    <div data-theme={theme} className={theme === "dark" ? "min-h-screen bg-slate-950 text-slate-100" : "min-h-screen bg-slate-100 text-slate-900"}>
      <TenantSettingsWorkbench initialConfig={fixtureConfig} fixtureMode theme={theme} />
    </div>
  );
}
