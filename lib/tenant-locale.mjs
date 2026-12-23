export function getTenantIntlLocale(language, enabled) {
  if (!enabled) return undefined;
  return language === "sw" ? "sw-KE" : "en-KE";
}

export function getTenantDatePickerFormat(language, enabled) {
  if (!enabled) return "MM/dd/yyyy";
  return "dd/MM/yyyy";
}
