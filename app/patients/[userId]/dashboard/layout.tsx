import type { ReactNode } from "react";

import { DashboardShell } from "@/components/dashboard/DashboardShell";

export default function PatientDashboardLayout({ children }: { children: ReactNode }) {
  return <DashboardShell role="patient">{children}</DashboardShell>;
}
