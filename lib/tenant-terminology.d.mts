import type { TenantConfig } from "./tenant-config-schema.mjs";

export type TenantNavigationTerms = {
  patient: string; patients: string;
  doctor: string; doctors: string;
  department: string; departments: string;
  appointment: string; appointments: string;
};

export function pluralizeTenantTerm(term: string): string;
export function getTenantNavigationTerms(
  terms: TenantConfig["locale"]["terminology"],
): TenantNavigationTerms;
