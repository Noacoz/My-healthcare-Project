import type { z } from "zod";
export type TenantConfig = {
  version: 1;
  identity: {
    displayName: string; description: string; legalName?: string; logoUrl?: string; supportEmail?: string;
    supportPhone?: string; privacyUrl?: string; termsUrl?: string;
    colors: {
      primary: { background: string; foreground: string };
      surface: { background: string; foreground: string };
      accent: { background: string; foreground: string };
    };
  };
  locale: {
    language: "en" | "sw"; timezone: string; phoneCountry: string;
    terminology: { patient: string; doctor: string; department: string; appointment: string };
  };
  modules: {
    appointments: boolean; clinicalRecords: boolean; prescriptions: boolean;
    laboratory: boolean; waitlist: boolean; billing: boolean; telehealth: boolean;
  };
  registration: { identificationTypes: string[] };
  dashboardLayouts: { admin: string[]; doctor: string[]; patient: string[] };
};
export const DEFAULT_TENANT_CONFIG: Readonly<TenantConfig>;
export const tenantConfigSchema: z.ZodType<TenantConfig>;
export function parseTenantConfig(input: unknown): TenantConfig;
export function resolveTenantConfig(input: unknown): TenantConfig;
export function isTenantConfigEnabled(environment?: Readonly<Record<string, string | undefined>>): boolean;
