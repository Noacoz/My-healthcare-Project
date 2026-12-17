
import { DashboardAnalytics } from "@/components/dashboard/DashboardAnalytics";
import { PasskeyModal } from "@/components/PasskeyModal";
import { getAdminPatientDirectory } from "@/lib/actions/admin.actions";
import { getAdminAppointmentAnalytics, getAdminPatientRegistrationAnalytics } from "@/lib/actions/analytics.actions";
import { getRecentAppointmentList } from "@/lib/actions/appointment.actions";
import { getAdminAuditTrail } from "@/lib/actions/audit.actions";
import { getAdminServiceCatalog } from "@/lib/actions/catalog.actions";
import { requireAdminPermission } from "@/lib/auth";
import { appointmentStatusDataByRange, departmentServiceChartData, monthlyRecordChartData } from "@/lib/dashboard-analytics";
import { getCarePulseRolePermissions } from "@/lib/iam";

export const dynamic = "force-dynamic";

export default async function AdminReportsPage() {
  const account = await requireAdminPermission("reports:read").catch(() => null);
  if (!account) return <PasskeyModal />;
  const permissions = getCarePulseRolePermissions(account.labels);
  const emptyAppointments = {
    documents: [], totalCount: 0, scheduledCount: 0, pendingCount: 0,
    cancelledCount: 0, completedCount: 0, noShowCount: 0, countsAreRecentSample: false,
  };
  const emptyAnalytics = { ready: false as const, rows: [], total: 0, truncated: false, reason: "Analytics access is not included in this role." };
  const [patients, appointments, auditTrail, catalog, appointmentAnalytics, patientAnalytics] = await Promise.all([
    permissions.has("patients:read") ? getAdminPatientDirectory() : Promise.resolve({ total: 0, patients: [] }),
    permissions.has("appointments:read") ? getRecentAppointmentList() : Promise.resolve(emptyAppointments),
    permissions.has("audit:read") ? getAdminAuditTrail() : Promise.resolve({ ready: false, events: [], reason: "Your role does not include audit-trail access." }),
    permissions.has("departments:read") ? getAdminServiceCatalog().catch(() => null) : Promise.resolve(null),
    permissions.has("appointments:read") ? getAdminAppointmentAnalytics(24) : Promise.resolve(emptyAnalytics),
    permissions.has("patients:read") ? getAdminPatientRegistrationAnalytics(24) : Promise.resolve(emptyAnalytics),
  ]);

  const activeDepartmentCount =
    catalog?.departments.filter((department) => department.isActive === true).length || 0;
  const activeServiceCount =
    catalog?.services.filter((service) => service.isActive === true).length || 0;

  const rows = appointments.documents as unknown as Array<{
    $id: string;
    status: Status;
    schedule: Date | string;
  }>;

  const analyticsRows = appointmentAnalytics.rows as Array<{ status: string; schedule: string | Date }>;
  const statusDataByRange = appointmentStatusDataByRange(analyticsRows);
  const statusChart = statusDataByRange[6];
  const appointmentTrend = monthlyRecordChartData(analyticsRows, "schedule", 24);
  const patientTrend = monthlyRecordChartData(patientAnalytics.rows as Array<{ $createdAt: string }>, "$createdAt", 24);
  const departmentServiceChart = catalog ? departmentServiceChartData(catalog.departments as unknown as Array<{ $id: string; name: string; isActive?: boolean }>, catalog.services as unknown as Array<{ departmentId: string; isActive?: boolean }>) : [];

  const upcomingInSample = rows.filter((row) => {
    return new Date(String(row.schedule)).getTime() > Date.now() &&
      row.status !== "cancelled";
  }).length;

  return (
    <main className="min-h-screen bg-dark-300 text-white">
      <div className="mx-auto max-w-7xl space-y-8 px-5 py-8 md:p-10">
        <section>
          <p className="text-sm font-medium uppercase tracking-[0.18em] text-green-400">Administration</p>
          <h1 className="mt-2 text-3xl font-bold">Operations report</h1>
          <p className="mt-2 text-sm text-dark-700">
            Snapshot of patient registrations and the most recent appointments in the existing Appwrite database.
          </p>
        </section>

        <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <article className="rounded-2xl border border-dark-400 bg-dark-200 p-5">
            <p className="text-sm text-dark-700">Registered patients</p>
            <p className="mt-3 text-3xl font-bold tabular-nums">{permissions.has("patients:read") ? patients.total : "Restricted"}</p>
          </article>
          <article className="rounded-2xl border border-dark-400 bg-dark-200 p-5">
            <p className="text-sm text-dark-700">All appointments</p>
            <p className="mt-3 text-3xl font-bold tabular-nums">{permissions.has("appointments:read") ? appointments.totalCount : "Restricted"}</p>
          </article>
          <article className="rounded-2xl border border-dark-400 bg-dark-200 p-5">
            <p className="text-sm text-dark-700">Upcoming in recent sample</p>
            <p className="mt-3 text-3xl font-bold tabular-nums">{permissions.has("appointments:read") ? upcomingInSample : "Restricted"}</p>
          </article>
          <article className="rounded-2xl border border-dark-400 bg-dark-200 p-5">
            <p className="text-sm text-dark-700">{appointments.countsAreRecentSample ? "Completed (latest 100)" : "Completed appointments"}</p>
            <p className="mt-3 text-3xl font-bold tabular-nums">{permissions.has("appointments:read") ? appointments.completedCount : "Restricted"}</p>
          </article>
          <article className="rounded-2xl border border-dark-400 bg-dark-200 p-5">
            <p className="text-sm text-dark-700">{appointments.countsAreRecentSample ? "No-show (latest 100)" : "No-show appointments"}</p>
            <p className="mt-3 text-3xl font-bold tabular-nums">{permissions.has("appointments:read") ? appointments.noShowCount : "Restricted"}</p>
          </article>
          <article className="rounded-2xl border border-dark-400 bg-dark-200 p-5">
            <p className="text-sm text-dark-700">Active departments</p>
            <p className="mt-3 text-3xl font-bold tabular-nums">{catalog ? activeDepartmentCount : "—"}</p>
          </article>
          <article className="rounded-2xl border border-dark-400 bg-dark-200 p-5">
            <p className="text-sm text-dark-700">Active services</p>
            <p className="mt-3 text-3xl font-bold tabular-nums">{catalog ? activeServiceCount : "—"}</p>
          </article>
          <article className="rounded-2xl border border-dark-400 bg-dark-200 p-5">
            <p className="text-sm text-dark-700">Sample size</p>
            <p className="mt-3 text-3xl font-bold tabular-nums">{permissions.has("appointments:read") ? rows.length : "Restricted"}</p>
            <p className="mt-2 text-xs text-dark-600">Latest appointments returned where your role permits access</p>
          </article>
        </section>

        {permissions.has("appointments:read") && <DashboardAnalytics
          title="Clinic activity"
          description="Explore role-scoped appointment outcomes, patient registrations and active services by department."
          statusData={statusChart}
          statusDataByRange={statusDataByRange}
          trendTitle="Appointments by month"
          trendData={appointmentTrend}
          trendNote={!appointmentAnalytics.ready ? appointmentAnalytics.reason || "Appointment trend could not be loaded." : appointmentAnalytics.truncated ? "Appointment trend is limited to the first 5,000 matching records in the 24-month window." : "Appointment trend uses all matching records in the 24-month window."}
          secondaryTrendTitle={permissions.has("patients:read") ? "Patient registrations by month" : undefined}
          secondaryTrendData={patientTrend}
          secondaryTrendNote={permissions.has("patients:read") ? (!patientAnalytics.ready ? patientAnalytics.reason || "Patient registration history could not be loaded." : patientAnalytics.truncated ? "Patient registration history is limited to the first 5,000 matching records in the 24-month window." : "Patient registration history uses all matching records in the 24-month window.") : undefined}
          tertiaryTrendTitle={catalog ? "Active services by department" : undefined}
          tertiaryTrendData={departmentServiceChart}
          tertiaryTrendNote={catalog ? "Current active services grouped by active department; this catalogue snapshot is not date-filtered." : undefined}
          tertiaryTrendFixed
          statusNote={!appointmentAnalytics.ready ? appointmentAnalytics.reason || "Appointment analytics could not be loaded." : appointmentAnalytics.truncated ? "Status distribution is limited to the first 5,000 matching records in the selected date range." : "Status distribution uses all matching records in the selected date range."}
        />}

        <section className="overflow-hidden rounded-2xl border border-dark-400 bg-dark-200">
          <div className="border-b border-dark-400 px-5 py-4">
            <h2 className="font-semibold">Recent audit activity</h2>
            <p className="mt-1 text-xs text-dark-600">
              Latest administrative, appointment and clinical workflow events.
            </p>
          </div>
          {!auditTrail.ready ? (
            <p role="status" className="p-5 text-sm leading-6 text-dark-700">
              {auditTrail.reason}
            </p>
          ) : auditTrail.events.length === 0 ? (
            <p className="p-5 text-sm text-dark-700">No audit events have been recorded yet.</p>
          ) : (
            <div className="divide-y divide-dark-400">
              {(auditTrail.events as unknown as Array<{
                $id: string;
                actorRole: string;
                action: string;
                resourceType: string;
                summary?: string;
                $createdAt: string;
              }>).map((event) => (
                <article key={event.$id} className="flex flex-col justify-between gap-2 p-4 sm:flex-row sm:items-center">
                  <div>
                    <p className="font-medium">{event.summary || event.action.replaceAll(".", " ")}</p>
                    <p className="mt-1 text-xs capitalize text-dark-600">
                      {event.actorRole} · {event.resourceType} · {event.action.replaceAll(".", " ")}
                    </p>
                  </div>
                  <time className="shrink-0 text-xs text-dark-600">
                    {new Date(event.$createdAt).toLocaleString()}
                  </time>
                </article>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-2xl border border-dark-400 bg-dark-200 p-5">
          <h2 className="font-semibold">Reporting boundary</h2>
          <p className="mt-2 text-sm leading-6 text-dark-700">
            Counts use the existing Appwrite appointment records. Billing and revenue are intentionally excluded because no billing integration is configured. Activity entries below are limited to operational event summaries and do not display clinical note or prescription contents.
          </p>
        </section>
      </div>
    </main>
  );
}
