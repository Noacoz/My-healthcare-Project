export function hasAdminPatientRoleConflict(labels: readonly string[]): boolean {
  return labels.includes("admin") && labels.includes("patient");
}
