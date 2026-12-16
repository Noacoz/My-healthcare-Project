import Image from "next/image";
import Link from "next/link";

import { AdminAppointmentsTable } from "@/components/admin/AdminAppointmentsTable";
import { AdminNavigation } from "@/components/admin/AdminNavigation";
import { DashboardAnalytics } from "@/components/dashboard/DashboardAnalytics";
import { LogoutButton } from "@/components/LogoutButton";
import { NotificationCenter } from "@/components/notifications/NotificationCenter";
import { PasskeyModal } from "@/components/PasskeyModal";
import { StatCard } from "@/components/StatCard";
import { getRecentAppointmentList } from "@/lib/actions/appointment.actions";
import { getAdminServiceCatalog } from "@/lib/actions/catalog.actions";
import { getMyNotifications } from "@/lib/actions/notification.actions";
import { requireAdmin } from "@/lib/auth";
import { appointmentStatusChartData, monthlyRecordChartData } from "@/lib/dashboard-analytics";
import { getActiveDoctorDirectory } from "@/lib/doctor-directory";
import type { Appointment } from "@/types/appwrite.types";

const AdminPage = async () => {
  try {
    await requireAdmin();
  } catch {
    return <PasskeyModal />;
  }

  const [appointments, doctorDirectory, notifications, serviceCatalog] = await Promise.all([
    getRecentAppointmentList(),
    getActiveDoctorDirectory(),
    getMyNotifications(),
    getAdminServiceCatalog().catch(() => null),
  ]);
  const appointmentRows = appointments.documents as unknown as Array<{ status: string; schedule: string | Date }>;
  const statusChart = appointmentStatusChartData({
    pending: appointments.pendingCount,
    scheduled: appointments.scheduledCount,
    cancelled: appointments.cancelledCount,
    completed: appointments.completedCount,
    no_show: appointments.noShowCount,
  });
  const appointmentTrend = monthlyRecordChartData(appointmentRows, "schedule");

  return (
    <div className="mx-auto flex max-w-7xl flex-col space-y-14">
      <header className="admin-header">
        <Link href="/" className="cursor-pointer">
          <Image
            src="/assets/icons/logo-full.svg"
            height={32}
            width={162}
            alt="logo"
            className="h-8 w-fit"
          />
        </Link>

        <div className="flex items-center gap-4">
          <p className="text-16-semibold">Admin Dashboard</p>
          <LogoutButton />
        </div>
      </header>

      <main className="admin-main">
        <section className="w-full space-y-4">
          <h1 className="header">Welcome 👋</h1>
          <p className="text-dark-700">
            Start the day with managing new appointments
          </p>
        </section>

        <AdminNavigation />
        {(!doctorDirectory.ready || !doctorDirectory.registryAvailable) && (
          <section role="status" className="rounded-xl border border-amber-900/70 bg-amber-950/30 p-4 text-sm leading-6 text-amber-100/80">
            <h2 className="font-semibold text-amber-200">Doctor registry setup required</h2>
            <p className="mt-1">
              {doctorDirectory.reason || "The clinic is using the legacy doctor directory."}
            </p>
            <p className="mt-2">
              Patient requests may still be received, but appointment confirmation is disabled until verified doctor accounts are linked and those doctors publish availability windows.
            </p>
          </section>
        )}

        <NotificationCenter
          ready={notifications.ready}
          items={notifications.items as Array<{
            $id: string;
            title: string;
            message: string;
            type: string;
            isRead: boolean;
            $createdAt: string;
          }>}
          unreadCount={notifications.unreadCount}
          reason={notifications.ready ? undefined : notifications.reason}
        />

        <section className="admin-stat">
          <StatCard
            type="appointments"
            count={appointments.scheduledCount}
            label={appointments.countsAreRecentSample ? "Scheduled (latest 25)" : "Scheduled appointments"}
            icon={"/assets/icons/appointments.svg"}
          />
          <StatCard
            type="pending"
            count={appointments.pendingCount}
            label={appointments.countsAreRecentSample ? "Pending (latest 25)" : "Pending appointments"}
            icon={"/assets/icons/pending.svg"}
          />
          <StatCard
            type="cancelled"
            count={appointments.cancelledCount}
            label={appointments.countsAreRecentSample ? "Cancelled (latest 25)" : "Cancelled appointments"}
            icon={"/assets/icons/cancelled.svg"}
          />
          <StatCard
            type="completed"
            count={appointments.completedCount}
            label={appointments.countsAreRecentSample ? "Completed (latest 25)" : "Completed appointments"}
            icon={"/assets/icons/check.svg"}
          />
          <StatCard
            type="no_show"
            count={appointments.noShowCount}
            label={appointments.countsAreRecentSample ? "No-show (latest 25)" : "No-show appointments"}
            icon={"/assets/icons/cancelled.svg"}
          />
        </section>

        <DashboardAnalytics
          title="Clinic activity"
          description="Appointment outcomes and recent monthly activity across the clinic."
          statusData={statusChart}
          trendTitle="Appointments by month"
          trendData={appointmentTrend}
          statusNote={appointments.countsAreRecentSample ? "Status totals reflect the latest 25 appointments because full counts are unavailable." : "Status totals use Appwrite counts across the appointment table."}
          trendNote="Monthly bars are calculated from the latest 25 appointment rows returned to this dashboard."
        />

        <AdminAppointmentsTable
          appointments={appointments.documents as unknown as Appointment[]}
          doctors={doctorDirectory.doctors}
          services={(serviceCatalog?.services || []) as unknown as Array<{
            id: string;
            name: string;
            description?: string;
            durationMinutes: number;
            departmentName?: string;
          }>}
        />
      </main>
    </div>
  );
};

export default AdminPage;

export const dynamic = "force-dynamic";
