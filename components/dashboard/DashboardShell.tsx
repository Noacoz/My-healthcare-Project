"use client";

import {
  Activity, Building2, CalendarDays, CalendarClock, FileText, FlaskConical, HeartPulse,
  LayoutDashboard, Stethoscope, Users, UserRound, ListChecks, ShieldCheck, type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

import { AdminActivityNotifier } from "@/components/admin/AdminActivityNotifier";
import { AdminAppointmentRequestNotifier } from "@/components/admin/AdminAppointmentRequestNotifier";
import { DoctorWaitlistActivity } from "@/components/doctor/DoctorWaitlistActivity";
import { LogoutButton } from "@/components/LogoutButton";
import { NotificationCenter } from "@/components/notifications/NotificationCenter";
import { PatientWaitlistActivity } from "@/components/patient/PatientWaitlistActivity";
import { useTenantConfig } from "@/components/tenant/TenantConfigProvider";
import { getTenantNavigationTerms, type TenantNavigationTerms } from "@/lib/tenant-terminology.mjs";

type DashboardRole = "admin" | "doctor" | "patient";
type NavigationItem = { href: string; label: string; icon: LucideIcon; permission?: string };

function getNavigation(role: DashboardRole, patientUserId: string | undefined, adminPermissions: string[] | undefined, terminology: TenantNavigationTerms) {
  const patientBase = patientUserId
    ? `/patients/${encodeURIComponent(patientUserId)}/dashboard`
    : "/patients";
  const navigation: Record<DashboardRole, { label: string; items: NavigationItem[] }> = {
    admin: {
      label: "Administration",
      items: [
        { href: "/admin", label: "Overview", icon: LayoutDashboard, permission: "dashboard:admin:read" },
        { href: "/admin/appointments", label: terminology.appointments, icon: CalendarDays, permission: "appointments:manage" },
        { href: "/admin/scheduling", label: "Scheduling rules", icon: CalendarClock, permission: "scheduling:manage" },
        { href: "/admin/waitlist", label: "Cancellation waitlist", icon: ListChecks, permission: "appointments:manage" },
        { href: "/admin/patients", label: terminology.patients, icon: Users, permission: "patients:read" },
        { href: "/admin/doctors", label: terminology.doctors, icon: Stethoscope, permission: "doctors:read" },
        { href: "/admin/laboratory", label: "Laboratory", icon: FlaskConical, permission: "lab:manage" },
        { href: "/admin/services", label: `${terminology.departments} & services`, icon: Building2, permission: "departments:read" },
        { href: "/admin/reports", label: "Reports", icon: FileText, permission: "reports:read" },
        { href: "/admin/iam", label: "Access & roles", icon: ShieldCheck, permission: "iam:read" },
      ],
    },
    doctor: {
      label: terminology.doctor === "Doctor" ? "Clinical workspace" : `${terminology.doctor} workspace`,
      items: [
        { href: "/doctor", label: "Overview", icon: LayoutDashboard },
        { href: "/doctor/appointments", label: terminology.appointments, icon: CalendarDays },
        { href: "/doctor/availability", label: "Availability", icon: Activity },
        { href: "/doctor/waitlist", label: "Waitlist", icon: ListChecks },
        { href: "/doctor/profile", label: "My profile", icon: UserRound },
      ],
    },
    patient: {
      label: terminology.patient === "Patient" ? "Patient portal" : `${terminology.patient} portal`,
      items: [
        { href: patientBase, label: "Overview", icon: LayoutDashboard },
        { href: `${patientBase}/appointments`, label: terminology.appointments, icon: CalendarDays },
        { href: `${patientBase}/profile`, label: "My profile", icon: HeartPulse },
      ],
    },
  };
  const config = navigation[role];
  if (role !== "admin" || !adminPermissions) return config;
  return { ...config, items: config.items.filter((item) => !item.permission || adminPermissions.includes(item.permission)) };
}

function SidebarLinks({ items, pathname, ariaLabel }: {
  items: NavigationItem[]; pathname: string; ariaLabel: string;
}) {
  return (
    <nav aria-label={ariaLabel} className="cp-nav-list">
      {items.map((item) => {
        const active = item.href === "/admin" || item.href === "/doctor" || item.href.endsWith("/dashboard")
          ? pathname === item.href
          : pathname === item.href || pathname.startsWith(item.href + "/");
        const Icon = item.icon;
        return (
          <Link key={item.href} href={item.href} aria-current={active ? "page" : undefined}
            className={active ? "cp-nav-link cp-nav-link-active" : "cp-nav-link"}>
            <Icon aria-hidden="true" size={18} strokeWidth={1.8} />
            <span>{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}

export function DashboardShell({
  role,
  children,
  crossRoleAccess = false,
  patientUserId,
  adminPermissions,
  appointmentRequestsEnabled = false,
}: {
  role: DashboardRole;
  children: ReactNode;
  crossRoleAccess?: boolean;
  patientUserId?: string;
  adminPermissions?: string[];
  appointmentRequestsEnabled?: boolean;
}) {
  const pathname = usePathname();
  const tenantConfig = useTenantConfig();
  const tenantName = tenantConfig.identity.displayName;
  const terminology = getTenantNavigationTerms(tenantConfig.locale.terminology);
  const config = getNavigation(role, patientUserId, adminPermissions, terminology);

  return (
    <div className="cp-dashboard">
      <aside className="cp-sidebar">
        <Link href="/" className="cp-brand" aria-label={`${tenantName} home`}>
          <span className="cp-brand-mark"><HeartPulse size={22} strokeWidth={2.2} /></span>
          <span>{tenantName === "CarePulse" ? <>Care<span>Pulse</span></> : tenantName}</span>
        </Link>
        <div className="cp-sidebar-caption">{config.label}</div>
        <SidebarLinks items={config.items} pathname={pathname} ariaLabel={config.label} />
        <div className="cp-sidebar-footer">
          <div className="cp-sidebar-footer-icon"><Activity size={18} /></div>
          <div><p>{tenantName} workspace</p><span>Secure clinical operations</span></div>
        </div>
      </aside>

      <div className="cp-dashboard-main">
        <header className="cp-topbar">
          <div className="cp-topbar-leading">
            <details className="cp-mobile-menu">
              <summary aria-label="Open dashboard navigation">
                <span className="cp-menu-lines" aria-hidden="true"><i /><i /><i /></span>
                <span>Menu</span>
              </summary>
              <div className="cp-mobile-panel">
                <SidebarLinks items={config.items} pathname={pathname} ariaLabel={config.label} />
              </div>
            </details>
            <div>
              <p className="cp-topbar-eyebrow">{tenantName} / {config.label}</p>
              <p className="cp-topbar-title">
                {role === "admin" ? "Clinic overview" : role === "doctor" ? `${terminology.doctor} dashboard` : "Your health"}
              </p>
            </div>
          </div>
          <div className="cp-topbar-actions">
            <NotificationCenter />
            {role === "admin" && pathname !== "/admin" && adminPermissions?.includes("audit:read") && <AdminActivityNotifier />}
            {role === "admin" && appointmentRequestsEnabled && adminPermissions?.includes("appointments:manage") && <AdminAppointmentRequestNotifier />}
            {role === "doctor" && <DoctorWaitlistActivity />}
            {role === "patient" && <PatientWaitlistActivity />}
            {crossRoleAccess && (
              <nav aria-label={`Switch ${tenantName} portal`} className="flex flex-wrap items-center gap-2">
                <Link href="/admin" className="text-xs font-semibold text-green-300 transition hover:text-white">Admin</Link>
                <Link href="/doctor" className="text-xs font-semibold text-green-300 transition hover:text-white">{terminology.doctor}</Link>
                {patientUserId && (
                  <Link href={`/patients/${encodeURIComponent(patientUserId)}/dashboard`}
                    className="text-xs font-semibold text-green-300 transition hover:text-white">{terminology.patient}</Link>
                )}
              </nav>
            )}
            <span className="cp-secure-label"><span /> Secure workspace</span>
            <LogoutButton />
          </div>
        </header>
        <div className="cp-dashboard-content">{children}</div>
      </div>
    </div>
  );
}
