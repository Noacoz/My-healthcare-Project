
import { AdminAppointmentsTable } from "@/components/admin/AdminAppointmentsTable";
import { DashboardAnalytics } from "@/components/dashboard/DashboardAnalytics";
import { WorldTimeZonePanel } from "@/components/dashboard/WorldTimeZonePanel";
import { NotificationCenter } from "@/components/notifications/NotificationCenter";
import { PasskeyModal } from "@/components/PasskeyModal";
import { StatCard } from "@/components/StatCard";
import { getRecentAppointmentList } from "@/lib/actions/appointment.actions";
import { getAdminServiceCatalog } from "@/lib/actions/catalog.actions";
import { getMyNotifications } from "@/lib/actions/notification.actions";
import { requireAdminWorkspace } from "@/lib/auth";
import { getClinicSchedulingRules } from "@/lib/clinic-scheduling-rules";
import { appointmentStatusChartData, monthlyRecordChartData } from "@/lib/dashboard-analytics";
import { getActiveDoctorDirectory } from "@/lib/doctor-directory";
import type { Appointment } from "@/types/appwrite.types";

const AdminPage = async () => {
  try {
    await requireAdminWorkspace();
  } catch {
    return <PasskeyModal />;
  }

  const [appointments, doctorDirectory, notifications, serviceCatalog, schedulingRules] = await Promise.all([
    getRecentAppointmentList(),
    getActiveDoctorDirectory(),
    getMyNotifications(),
    getAdminServiceCatalog().catch(() => null),
    getClinicSchedulingRules(),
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
      <main className="admin-main">
        <section className="w-full space-y-4">
          <h1 className="header">Welcome 👋</h1>
          <p className="text-dark-700">
            Start the day with managing new appointments
          </p>
        </section>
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

        <WorldTimeZonePanel clinicTimeZone={schedulingRules.timezone} />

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

        <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <a href="/admin/iam" className="rounded-2xl border border-dark-400 bg-dark-200 p-5 transition hover:border-green-700">
            <p className="text-xs font-semibold uppercase tracking-wide text-green-300">Security</p>
            <h2 className="mt-2 font-semibold">Identity & access</h2>
            <p className="mt-1 text-sm text-dark-700">Review staff roles, responsibilities and permission boundaries.</p>
          </a>
          <a href="/admin/services" className="rounded-2xl border border-dark-400 bg-dark-200 p-5 transition hover:border-green-700">
            <p className="text-xs font-semibold uppercase tracking-wide text-green-300">Clinical catalogue</p>
            <h2 className="mt-2 font-semibold">{serviceCatalog?.totalDepartments ?? "—"} departments</h2>
            <p className="mt-1 text-sm text-dark-700">{serviceCatalog?.totalServices ?? 0} configured services.</p>
          </a>
          <a href="/admin/doctors" className="rounded-2xl border border-dark-400 bg-dark-200 p-5 transition hover:border-green-700">
            <p className="text-xs font-semibold uppercase tracking-wide text-green-300">Clinical workforce</p>
            <h2 className="mt-2 font-semibold">{doctorDirectory.total ?? doctorDirectory.doctors.length} doctor profiles</h2>
            <p className="mt-1 text-sm text-dark-700">Manage verified clinician profiles and availability.</p>
          </a>
          <a href="/admin/reports" className="rounded-2xl border border-dark-400 bg-dark-200 p-5 transition hover:border-green-700">
            <p className="text-xs font-semibold uppercase tracking-wide text-green-300">Reporting</p>
            <h2 className="mt-2 font-semibold">Operational reports</h2>
            <p className="mt-1 text-sm text-dark-700">Review clinic trends and recorded audit activity.</p>
          </a>
        </section>

        <AdminAppointmentsTable
          appointments={appointments.documents as unknown as Appointment[]}
          doctors={doctorDirectory.doctors}
          timezone={schedulingRules.timezone}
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
