import type { Metadata } from "next";
import "./globals.css";
import { Plus_Jakarta_Sans as FontSans } from "next/font/google";
import { headers } from "next/headers";
import { ThemeProvider } from "next-themes";

import { AuthAwareAssistant } from "@/components/auth/AuthAwareAssistant";
import { DashboardFeedbackProvider } from "@/components/feedback/DashboardFeedbackProvider";
import { TenantConfigProvider } from "@/components/tenant/TenantConfigProvider";
import { getTenantConfig } from "@/lib/server/tenant-settings";
import { isTenantConfigEnabled } from "@/lib/tenant-config-schema.mjs";
import { getTenantThemeStyle } from "@/lib/tenant-theme.mjs";
import { cn } from "@/lib/utils";

const fontSans = FontSans({
  subsets: ["latin"],
  weight: ["300", "400", "500", "600", "700"],
  variable: "--font-sans",
});

const metadataDescription =
  "An AI-assisted healthcare management platform with a role-aware assistant for explaining authorised appointment metrics and guiding patients, clinicians, and administrators.";

export async function generateMetadata(): Promise<Metadata> {
  const config = await getTenantConfig();
  return {
    title: config.identity.displayName,
    description: metadataDescription,
    icons: { icon: config.identity.logoUrl || "/assets/icons/logo-icon.svg" },
  };
}

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const nonce = (await headers()).get("x-nonce") || undefined;
  const tenantConfig = await getTenantConfig();
  const tenantConfigEnabled = isTenantConfigEnabled();
  const tenantThemeStyle = getTenantThemeStyle(tenantConfig, tenantConfigEnabled) as React.CSSProperties | undefined;

  return (
    <html lang={tenantConfig.locale.language}>
      <body
        className={cn("min-h-screen bg-dark-300 font-sans antialiased", fontSans.variable)}
        style={tenantThemeStyle}
        data-tenant-theme={tenantConfigEnabled ? "enabled" : undefined}
      >
        <ThemeProvider attribute="class" defaultTheme="dark" nonce={nonce}>
          <TenantConfigProvider config={{
            enabled: tenantConfigEnabled,
            identity: {
              displayName: tenantConfig.identity.displayName,
              logoUrl: tenantConfig.identity.logoUrl,
              supportEmail: tenantConfig.identity.supportEmail,
              supportPhone: tenantConfig.identity.supportPhone,
              privacyUrl: tenantConfig.identity.privacyUrl,
              termsUrl: tenantConfig.identity.termsUrl,
            },
            locale: {
              language: tenantConfig.locale.language,
              phoneCountry: tenantConfig.locale.phoneCountry,
              terminology: tenantConfig.locale.terminology,
            },
          }}>
            <DashboardFeedbackProvider>
              {children}
              <AuthAwareAssistant />
            </DashboardFeedbackProvider>
          </TenantConfigProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
