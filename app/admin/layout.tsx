import type { ReactNode } from "react";

import { DashboardShell } from "@/components/dashboard/DashboardShell";
import { isCrossRoleAccount, requireAdmin } from "@/lib/auth";

export default async function AdminLayout({ children }: { children: ReactNode }) {
  try {
    const account = await requireAdmin();

    return (
      <DashboardShell
        role="admin"
        crossRoleAccess={isCrossRoleAccount(account)}
        patientUserId={account.$id}
      >
        {children}
      </DashboardShell>
    );
  } catch {
    return children;
  }
}
