import type { ReactNode } from "react";

import { DashboardShell } from "@/components/dashboard/DashboardShell";
import { isCrossRoleAccount, requirePatient } from "@/lib/auth";

export default async function PatientDashboardLayout({ children }: { children: ReactNode }) {
  const account = await requirePatient().catch(() => null);

  return (
    <DashboardShell
      role="patient"
      crossRoleAccess={Boolean(account && isCrossRoleAccount(account))}
      patientUserId={account?.$id}
    >
      {children}
    </DashboardShell>
  );
}
