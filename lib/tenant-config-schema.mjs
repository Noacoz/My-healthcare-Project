import { z } from "zod";

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;
function linear(hex, offset) {
  const value = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255;
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}
function luminance(hex) {
  return 0.2126 * linear(hex, 1) + 0.7152 * linear(hex, 3) + 0.0722 * linear(hex, 5);
}
function contrastRatio(a, b) {
  const pair = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (pair[0] + 0.05) / (pair[1] + 0.05);
}
const colorPair = z.object({
  background: z.string().regex(HEX_COLOR),
  foreground: z.string().regex(HEX_COLOR),
}).strict().superRefine((pair, context) => {
  if (contrastRatio(pair.foreground, pair.background) < 4.5) {
    context.addIssue({ code: "custom", path: ["foreground"], message: "Text contrast must meet WCAG AA 4.5:1." });
  }
});
const defaultColors = {
  primary: { background: "#24ae7c", foreground: "#07130f" },
  surface: { background: "#1a1d21", foreground: "#e8e9e9" },
  accent: { background: "#4f9de8", foreground: "#07130f" },
};
const colorsSchema = z.object({
  primary: colorPair.default(defaultColors.primary),
  surface: colorPair.default(defaultColors.surface),
  accent: colorPair.default(defaultColors.accent),
}).strict();
const identitySchema = z.object({
  displayName: z.string().trim().min(1).max(100).default("CarePulse"),
  description: z.string().trim().min(1).max(300).default("An AI-assisted healthcare management platform with a role-aware assistant for explaining authorised appointment metrics and guiding patients, clinicians, and administrators."),
  legalName: z.string().trim().min(1).max(150).optional(),
  logoUrl: z.string().url().max(2048).refine((value) => value.startsWith("https://"), "Logo URLs must use HTTPS.").optional(),
  supportEmail: z.string().email().max(254).optional(),
  supportPhone: z.string().regex(/^\+\d{10,15}$/).optional(),
  privacyUrl: z.string().url().max(2048).refine((value) => value.startsWith("https://"), "Privacy URLs must use HTTPS.").optional(),
  termsUrl: z.string().url().max(2048).refine((value) => value.startsWith("https://"), "Terms URLs must use HTTPS.").optional(),
  colors: colorsSchema.default(defaultColors),
}).strict();
const terminologySchema = z.object({
  patient: z.string().trim().min(1).max(40).default("Patient"),
  doctor: z.string().trim().min(1).max(40).default("Doctor"),
  department: z.string().trim().min(1).max(40).default("Department"),
  appointment: z.string().trim().min(1).max(40).default("Appointment"),
}).strict();
const localeSchema = z.object({
  language: z.enum(["en", "sw"]).default("en"),
  timezone: z.string().trim().min(1).max(80).default("Africa/Nairobi").refine((value) => {
    try { new Intl.DateTimeFormat("en", { timeZone: value }); return true; }
    catch { return false; }
  }, "Use a valid IANA timezone."),
  phoneCountry: z.string().regex(/^[A-Z]{2}$/).default("KE"),
  terminology: terminologySchema.default({ patient: "Patient", doctor: "Doctor", department: "Department", appointment: "Appointment" }),
}).strict();
const modulesSchema = z.object({
  appointments: z.boolean().default(true),
  clinicalRecords: z.boolean().default(true),
  prescriptions: z.boolean().default(true),
  laboratory: z.boolean().default(true),
  waitlist: z.boolean().default(true),
  billing: z.boolean().default(false),
  telehealth: z.boolean().default(false),
}).strict();
const registrationSchema = z.object({
  identificationTypes: z.array(z.string().trim().min(1).max(80)).min(1).max(30)
    .refine((values) => new Set(values.map((value) => value.toLocaleLowerCase())) .size === values.length, "Identification types must be unique.")
    .default(["Birth Certificate","Driver's License","Medical Insurance Card/Policy","Military ID Card","National Identity Card","Passport","Resident Alien Card (Green Card)","Social Security Card","State ID Card","Student ID Card","Voter ID Card"]),
}).strict();
const dashboardLayoutsSchema = z.object({
  admin: z.array(z.string().regex(/^[a-z][a-z0-9_.-]{1,63}$/)).max(40).default([]),
  doctor: z.array(z.string().regex(/^[a-z][a-z0-9_.-]{1,63}$/)).max(40).default([]),
  patient: z.array(z.string().regex(/^[a-z][a-z0-9_.-]{1,63}$/)).max(40).default([]),
}).strict();

export const DEFAULT_TENANT_CONFIG = Object.freeze({
  version: 1,
  identity: { displayName: "CarePulse", description: "An AI-assisted healthcare management platform with a role-aware assistant for explaining authorised appointment metrics and guiding patients, clinicians, and administrators.", colors: defaultColors },
  locale: {
    language: "en", timezone: "Africa/Nairobi", phoneCountry: "KE",
    terminology: { patient: "Patient", doctor: "Doctor", department: "Department", appointment: "Appointment" },
  },
  modules: { appointments: true, clinicalRecords: true, prescriptions: true, laboratory: true, waitlist: true, billing: false, telehealth: false },
  registration: { identificationTypes: ["Birth Certificate","Driver's License","Medical Insurance Card/Policy","Military ID Card","National Identity Card","Passport","Resident Alien Card (Green Card)","Social Security Card","State ID Card","Student ID Card","Voter ID Card"] },
  dashboardLayouts: { admin: [], doctor: [], patient: [] },
});
function deepFreeze(value) {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(deepFreeze);
  }
  return value;
}
deepFreeze(DEFAULT_TENANT_CONFIG);

export const tenantConfigSchema = z.object({
  version: z.literal(1).default(1),
  identity: identitySchema.default(DEFAULT_TENANT_CONFIG.identity),
  locale: localeSchema.default(DEFAULT_TENANT_CONFIG.locale),
  modules: modulesSchema.default(DEFAULT_TENANT_CONFIG.modules),
  registration: registrationSchema.default(DEFAULT_TENANT_CONFIG.registration),
  dashboardLayouts: dashboardLayoutsSchema.default(DEFAULT_TENANT_CONFIG.dashboardLayouts),
}).strict();

export function parseTenantConfig(input) {
  return tenantConfigSchema.parse(input);
}
export function resolveTenantConfig(input) {
  if (input === null || input === undefined) return structuredClone(DEFAULT_TENANT_CONFIG);
  return parseTenantConfig(input);
}
export function isTenantConfigEnabled(environment = process.env) {
  return environment.TENANT_CONFIG_ENABLED === "true";
}
