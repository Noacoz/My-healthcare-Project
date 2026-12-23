export function pluralizeTenantTerm(term) {
  const value = typeof term === "string" ? term.trim() : "";
  if (!value || /s$/i.test(value)) return value;
  return `${value}s`;
}

export function getTenantNavigationTerms(terms) {
  return {
    patient: terms.patient,
    patients: pluralizeTenantTerm(terms.patient),
    doctor: terms.doctor,
    doctors: pluralizeTenantTerm(terms.doctor),
    department: terms.department,
    departments: pluralizeTenantTerm(terms.department),
    appointment: terms.appointment,
    appointments: pluralizeTenantTerm(terms.appointment),
  };
}
