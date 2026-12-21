import type { ReactNode } from "react";

import { DashboardShell } from "@/components/dashboard/DashboardShell";
import { isCrossRoleAccount, requireAdminWorkspace } from "@/lib/auth";
import { getCarePulseRolePermissions } from "@/lib/iam";

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const account = await requireAdminWorkspace().catch(() => null);

  if (!account) return children;

  return (
    <DashboardShell
      role="admin"
      crossRoleAccess={isCrossRoleAccount(account)}
      patientUserId={account.$id}
      adminPermissions={Array.from(getCarePulseRolePermissions(account.labels))}
      appointmentRequestsEnabled={process.env.APPOINTMENT_REQUESTS_ENABLED === "true"}
    >
      {children}
    </DashboardShell>
  );
}
