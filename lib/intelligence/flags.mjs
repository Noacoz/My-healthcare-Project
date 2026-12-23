export function isAdminIntelligenceEnabled(environment = {}) {
  return environment.CAREPULSE_ADMIN_INTELLIGENCE_ENABLED === "true";
}
