export const ADMIN_DASHBOARD_WIDGETS = Object.freeze([
  Object.freeze({
    id: "appointment-status",
    title: "Appointment status",
    description: "A privacy-safe distribution of appointment workflow statuses over the last 12 months.",
    permission: "appointments:read",
    module: "appointments",
    dataKey: "appointmentStatus",
  }),
  Object.freeze({
    id: "appointment-volume",
    title: "Appointment activity",
    description: "Monthly appointment activity across the clinic, with small groups suppressed.",
    permission: "appointments:read",
    module: "appointments",
    dataKey: "appointmentVolume",
  }),
  Object.freeze({
    id: "patient-registrations",
    title: "Patient registrations",
    description: "Monthly registration counts only. Patient names and identifiers are never returned.",
    permission: "patients:read",
    dataKey: "patientRegistrations",
  }),
]);

export function isAdminIntelligenceEnabled(environment = process.env) {
  return environment.CAREPULSE_ADMIN_INTELLIGENCE_ENABLED === "true";
}

export function resolveDashboardWidgets({ role, permissions = [], modules = {}, layout = [] }) {
  if (role !== "admin") return [];

  const granted = permissions instanceof Set ? permissions : new Set(permissions);
  const allowed = ADMIN_DASHBOARD_WIDGETS.filter((widget) =>
    granted.has(widget.permission) &&
    (!widget.module || modules[widget.module] !== false)
  );

  if (!Array.isArray(layout) || layout.length === 0) return [...allowed];

  const byId = new Map(allowed.map((widget) => [widget.id, widget]));
  const seen = new Set();
  const ordered = [];
  for (const id of layout) {
    if (typeof id !== "string" || seen.has(id)) continue;
    const widget = byId.get(id);
    if (!widget) continue;
    seen.add(id);
    ordered.push(widget);
  }
  return ordered;
}
