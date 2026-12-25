import type { TemplateId, TemplateVariables } from "./contracts";

const ALLOWED_VARIABLES: Record<TemplateId, readonly (keyof TemplateVariables)[]> = {
  appointment_reminder: ["clinicName", "appointmentDateTime", "appointmentTimezone", "supportEmail"],
  contact_verification: ["clinicName", "verificationCode", "supportEmail"],
  payment_receipt: ["clinicName", "amount", "currency", "paymentReference", "supportEmail"],
};

const TEMPLATES: Record<TemplateId, string> = {
  appointment_reminder:
    "{{clinicName}} appointment reminder: {{appointmentDateTime}} ({{appointmentTimezone}}). Help: {{supportEmail}}",
  contact_verification:
    "{{clinicName}} verification code: {{verificationCode}}. Help: {{supportEmail}}",
  payment_receipt:
    "{{clinicName}} payment receipt: {{amount}} {{currency}}. Reference: {{paymentReference}}. Help: {{supportEmail}}",
};

/**
 * Renders plain-text operational templates from an explicit per-template allow-list.
 * Patient/clinical fields are intentionally absent; unknown keys and placeholders fail closed.
 */
export function renderOperationalTemplate(
  templateId: TemplateId,
  variables: TemplateVariables,
): string {
  const allowed = ALLOWED_VARIABLES[templateId];
  if (!allowed) throw new Error("TEMPLATE_NOT_ALLOW_LISTED");

  for (const key of Object.keys(variables)) {
    if (!allowed.includes(key as keyof TemplateVariables)) {
      throw new Error("TEMPLATE_VARIABLE_NOT_ALLOW_LISTED");
    }
  }

  const template = TEMPLATES[templateId];
  return template.replace(/\{\{([A-Za-z][A-Za-z0-9]*)\}\}/g, (_match, rawKey: string) => {
    const key = rawKey as keyof TemplateVariables;
    if (!allowed.includes(key)) throw new Error("TEMPLATE_VARIABLE_NOT_ALLOW_LISTED");
    const value = variables[key];
    if (typeof value !== "string" || !value.trim()) {
      throw new Error("TEMPLATE_VARIABLE_REQUIRED");
    }
    return value.replace(/[\r\n]/g, " ").trim();
  });
}

export function getAllowedTemplateVariables(templateId: TemplateId): readonly string[] {
  return [...ALLOWED_VARIABLES[templateId]];
}
