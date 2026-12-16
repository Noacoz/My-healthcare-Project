import type { ReactNode } from "react";

import { DashboardShell } from "@/components/dashboard/DashboardShell";
import { isCrossRoleAccount, requireAdmin } from "@/lib/auth";

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const account = await requireAdmin().catch(() => null);

  if (!account) return children;

  return (
    <DashboardShell
      role="admin"
      crossRoleAccess={isCrossRoleAccount(account)}
      patientUserId={account.$id}
    >
      {children}
    </DashboardShell>
  );
}
