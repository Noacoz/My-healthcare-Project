export const ADMIN_WIDGET_REGISTRY = Object.freeze([
  { id: "appointment-status", permission: "appointments:read", module: "appointments" },
  { id: "appointment-trend", permission: "appointments:read", module: "appointments" },
  { id: "patient-registrations", permission: "patients:read", module: null },
  { id: "department-service-mix", permission: "departments:read", module: null },
]);

export function getVisibleAdminWidgets(permissions, modules = {}, layout = []) {
  const permissionSet = new Set(Array.isArray(permissions) ? permissions : []);
  const visible = ADMIN_WIDGET_REGISTRY.filter((widget) =>
    permissionSet.has(widget.permission) && (widget.module === null || modules[widget.module] !== false),
  );
  const order = Array.isArray(layout) ? layout.filter((id) => visible.some((widget) => widget.id === id)) : [];
  return [
    ...order,
    ...visible.map((widget) => widget.id).filter((id) => !order.includes(id)),
  ];
}
