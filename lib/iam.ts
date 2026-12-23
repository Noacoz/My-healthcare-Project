export type CarePulsePermission =
  | "dashboard:admin:read"
  | "patients:read" | "patients:manage"
  | "doctors:read" | "doctors:manage"
  | "appointments:read" | "appointments:manage"
  | "scheduling:manage" | "departments:read" | "departments:manage"
  | "clinical:read" | "clinical:manage"
  | "lab:read" | "lab:manage"
  | "prescriptions:read" | "prescriptions:manage"
  | "records:read" | "records:manage"
  | "reports:read" | "audit:read"
  | "iam:read" | "iam:manage"
  | "billing:read" | "billing:manage"
  | "support:manage" | "settings:manage";

export type CarePulseRoleDefinition = {
  id: string;
  label: string;
  description: string;
  category: "platform" | "operations" | "clinical" | "specialist";
  permissions: CarePulsePermission[];
  assignable: boolean;
  legacyLabel?: string;
};

const allOperationalPermissions: CarePulsePermission[] = [
  "dashboard:admin:read", "patients:read", "patients:manage",
  "doctors:read", "doctors:manage", "appointments:read", "appointments:manage",
  "scheduling:manage", "departments:read", "departments:manage",
  "clinical:read", "clinical:manage", "lab:read", "lab:manage",
  "prescriptions:read", "prescriptions:manage", "records:read", "records:manage",
  "reports:read", "audit:read", "iam:read", "settings:manage",
];

export const CAREPULSE_ROLES: CarePulseRoleDefinition[] = [
  {
    id: "super_admin", label: "Super administrator",
    description: "Platform-wide authority, security configuration and role assignment.",
    category: "platform", permissions: [...allOperationalPermissions, "iam:manage", "billing:read", "billing:manage", "support:manage"],
    assignable: false,
  },
  {
    id: "admin", label: "Clinic administrator",
    description: "Legacy administrator role retained for existing CarePulse admin accounts.",
    category: "platform", permissions: [...allOperationalPermissions, "iam:manage", "billing:read", "billing:manage", "support:manage"],
    assignable: false, legacyLabel: "admin",
  },
  {
    id: "operations_manager", label: "Operations manager",
    description: "Oversees clinic operations, staff directories, appointments, schedules and operational reports.",
    category: "operations",
    permissions: ["dashboard:admin:read", "patients:read", "doctors:read", "doctors:manage", "appointments:read", "appointments:manage", "scheduling:manage", "departments:read", "departments:manage", "reports:read"],
    assignable: true,
  },
  {
    id: "receptionist", label: "Receptionist",
    description: "Handles patient contact details, appointment intake and front-desk coordination without clinical-record access.",
    category: "operations",
    permissions: ["dashboard:admin:read", "patients:read", "doctors:read", "appointments:read", "appointments:manage", "departments:read"],
    assignable: true,
  },
  {
    id: "scheduler", label: "Scheduling coordinator",
    description: "Manages doctor availability, appointment allocation, rescheduling and waitlists.",
    category: "operations",
    permissions: ["dashboard:admin:read", "doctors:read", "appointments:read", "appointments:manage", "scheduling:manage"],
    assignable: true,
  },
  {
    id: "nurse", label: "Nurse",
    description: "Provides patient-directory and appointment coordination. Nursing clinical documentation remains disabled until its dedicated, audited workflow is implemented.",
    category: "clinical",
    permissions: ["dashboard:admin:read", "patients:read", "appointments:read"],
    assignable: true,
  },
  {
    id: "lab_technician", label: "Laboratory technician",
    description: "Receives laboratory orders and records test processing and results; cannot sign a doctor's review.",
    category: "clinical",
    permissions: ["dashboard:admin:read", "patients:read", "doctors:read", "appointments:read", "lab:read", "lab:manage"],
    assignable: true,
  },
  {
    id: "pharmacist", label: "Pharmacist",
    description: "Reserved for prescription reconciliation; assignment is disabled until its dedicated server-side permission checks are complete.",
    category: "clinical",
    permissions: ["dashboard:admin:read", "patients:read", "appointments:read", "clinical:read", "prescriptions:read", "prescriptions:manage"],
    assignable: false,
  },
  {
    id: "medical_records_manager", label: "Medical records manager",
    description: "Reserved for medical-records governance; assignment is disabled until staff document access is enforced server-side.",
    category: "specialist",
    permissions: ["dashboard:admin:read", "patients:read", "clinical:read", "records:read", "records:manage", "audit:read"],
    assignable: false,
  },
  {
    id: "billing_officer", label: "Billing officer",
    description: "Reserved for billing and claims workflows; no billing integration is currently enabled.",
    category: "specialist",
    permissions: ["billing:read", "billing:manage"],
    assignable: false,
  },
  {
    id: "auditor", label: "Compliance auditor",
    description: "Read-only access to operational reports and audit trails.",
    category: "specialist",
    permissions: ["dashboard:admin:read", "reports:read", "audit:read"],
    assignable: true,
  },
  {
    id: "support_agent", label: "Patient support agent",
    description: "Provides limited patient and appointment visibility for support triage; case-management actions remain disabled until a dedicated support workflow exists.",
    category: "operations",
    permissions: ["dashboard:admin:read", "patients:read", "appointments:read"],
    assignable: true,
  },
  {
    id: "doctor", label: "Doctor",
    description: "Uses the doctor workspace and assigned-patient clinical authorization checks.",
    category: "clinical", permissions: [], assignable: false,
  },
  {
    id: "patient", label: "Patient",
    description: "Uses the patient portal and can access only their own patient and clinical records.",
    category: "clinical", permissions: [], assignable: false,
  },
];

export function getCarePulseRolePermissions(labels: string[]): Set<CarePulsePermission> {
  const permissions = new Set<CarePulsePermission>();
  for (const label of labels) {
    const role = CAREPULSE_ROLES.find((candidate) => candidate.id === label);
    if (role) role.permissions.forEach((permission) => permissions.add(permission));
    if (label === "admin") {
      const legacy = CAREPULSE_ROLES.find((candidate) => candidate.id === "admin");
      legacy?.permissions.forEach((permission) => permissions.add(permission));
    }
  }
  return permissions;
}

export function hasCarePulsePermission(labels: string[], permission: CarePulsePermission): boolean {
  return getCarePulseRolePermissions(labels).has(permission);
}
