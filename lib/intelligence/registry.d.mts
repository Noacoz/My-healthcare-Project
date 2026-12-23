export type AdminWidgetId = "appointment-status" | "appointment-trend" | "patient-registrations" | "department-service-mix";
export const ADMIN_WIDGET_REGISTRY: ReadonlyArray<{ id: AdminWidgetId; permission: string; module: string | null }>;
export function getVisibleAdminWidgets(permissions: string[], modules?: Record<string, boolean>, layout?: string[]): AdminWidgetId[];
