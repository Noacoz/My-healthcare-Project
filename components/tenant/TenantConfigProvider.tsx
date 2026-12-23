"use client";

import { createContext, useContext, type ReactNode } from "react";

import type { TenantConfig } from "@/lib/tenant-config-schema.mjs";

export type TenantClientConfig = {
  enabled: boolean;
  identity: Pick<TenantConfig["identity"], "displayName" | "logoUrl" | "supportEmail" | "supportPhone" | "privacyUrl" | "termsUrl">;
  locale: Pick<TenantConfig["locale"], "language" | "phoneCountry" | "terminology">;
  registration: Pick<TenantConfig["registration"], "identificationTypes">;
};

const TenantConfigContext = createContext<TenantClientConfig | null>(null);

export function TenantConfigProvider({
  config,
  children,
}: {
  config: TenantClientConfig;
  children: ReactNode;
}) {
  return (
    <TenantConfigContext.Provider value={config}>
      {children}
    </TenantConfigContext.Provider>
  );
}

export function useTenantConfig(): TenantClientConfig {
  const config = useContext(TenantConfigContext);
  if (!config) throw new Error("TenantConfigProvider is missing from the application tree.");
  return config;
}
