export type AdminDashboardWidgetId = "appointment-status" | "appointment-volume" | "patient-registrations";
export type AdminDashboardWidgetDefinition = {
  id: AdminDashboardWidgetId;
  title: string;
  description: string;
  permission: string;
  module?: string;
  dataKey: "appointmentStatus" | "appointmentVolume" | "patientRegistrations";
};
export const ADMIN_DASHBOARD_WIDGETS: readonly AdminDashboardWidgetDefinition[];
export function isAdminIntelligenceEnabled(
  environment?: Readonly<Record<string, string | undefined>>,
): boolean;
export function resolveDashboardWidgets(args: {
  role: string;
  permissions?: Iterable<string>;
  modules?: Readonly<Record<string, boolean>>;
  layout?: readonly string[];
}): AdminDashboardWidgetDefinition[];
