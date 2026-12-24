
import { AdminAppointmentsTable } from "@/components/admin/AdminAppointmentsTable";
import { AdminIntelligenceWidgetGrid } from "@/components/admin/AdminIntelligenceWidgetGrid";
import { AdminOperationsActivity } from "@/components/admin/AdminOperationsActivity";
import { DashboardActionCenter } from "@/components/dashboard/DashboardActionCenter";
import { DashboardAnalytics } from "@/components/dashboard/DashboardAnalytics";
import { PasskeyModal } from "@/components/PasskeyModal";
import { StatCard } from "@/components/StatCard";
import { getAdminIntelligenceSnapshot } from "@/lib/actions/admin-intelligence.actions";
import { getAdminAppointmentAnalytics, getAdminPatientRegistrationAnalytics } from "@/lib/actions/analytics.actions";
import { getRecentAppointmentList } from "@/lib/actions/appointment.actions";
import { getAdminAuditTrail } from "@/lib/actions/audit.actions";
import { getAdminServiceCatalog } from "@/lib/actions/catalog.actions";
import { getAdminAppointmentWaitlist } from "@/lib/actions/waitlist.actions";
import { requireAdminWorkspace } from "@/lib/auth";
import { getClinicSchedulingRules } from "@/lib/clinic-scheduling-rules";
import { appointmentStatusDataByRange, departmentServiceChartData, monthlyRecordChartData } from "@/lib/dashboard-analytics";
import { isAdminIntelligenceEnabled } from "@/lib/dashboard-widget-registry.mjs";
import { getActiveDoctorDirectory } from "@/lib/doctor-directory";
import { getCarePulseRolePermissions } from "@/lib/iam";
import type { Appointment } from "@/types/appwrite.types";

const AdminPage = async () => {
  const account = await requireAdminWorkspace().catch(() => null);
  if (!account) return <PasskeyModal />;
  const permissions = getCarePulseRolePermissions(account.labels);
  const intelligenceEnabled = isAdminIntelligenceEnabled();
  const emptyAppointments = {
    documents: [], totalCount: 0, scheduledCount: 0, pendingCount: 0,
    cancelledCount: 0, completedCount: 0, noShowCount: 0, countsAreRecentSample: false,
  };

  const emptyAnalytics = { ready: false as const, rows: [], total: 0, truncated: false, reason: "Analytics access is not included in this role." };
  const [appointments, doctorDirectory, auditTrail, adminWaitlist, serviceCatalog, schedulingRules, appointmentAnalytics, patientAnalytics, intelligenceSnapshot] = await Promise.all([
    permissions.has("appointments:read") ? getRecentAppointmentList() : Promise.resolve(emptyAppointments),
    permissions.has("doctors:read") ? getActiveDoctorDirectory() : Promise.resolve({ ready: true, registryAvailable: true, usingLegacyDirectory: false, doctors: [], reason: undefined }),
    permissions.has("audit:read") ? getAdminAuditTrail() : Promise.resolve({ ready: false as const, events: [], reason: "Audit access is not included in this role." }),
    permissions.has("appointments:manage") ? getAdminAppointmentWaitlist() : Promise.resolve({ ready: false as const, entries: [] }),
    permissions.has("departments:read") ? getAdminServiceCatalog().catch(() => null) : Promise.resolve(null),
    getClinicSchedulingRules(),
    permissions.has("appointments:read") && !intelligenceEnabled ? getAdminAppointmentAnalytics(24) : Promise.resolve(emptyAnalytics),
    permissions.has("patients:read") && !intelligenceEnabled ? getAdminPatientRegistrationAnalytics(24) : Promise.resolve(emptyAnalytics),
    intelligenceEnabled ? getAdminIntelligenceSnapshot() : Promise.resolve(null),
  ]);
  const analyticsRows = appointmentAnalytics.rows as Array<{ status: string; schedule: string | Date }>;
  const statusDataByRange = appointmentStatusDataByRange(analyticsRows);
  const statusChart = statusDataByRange[6];
  const appointmentTrend = monthlyRecordChartData(analyticsRows, "schedule", 24);
  const patientTrend = monthlyRecordChartData(patientAnalytics.rows as Array<{ $createdAt: string }>, "$createdAt", 24);
  const recentAppointmentRows = appointments.documents as unknown as Appointment[];
  const departmentServiceChart = serviceCatalog ? departmentServiceChartData(serviceCatalog.departments as unknown as Array<{ $id: string; name: string; isActive?: boolean }>, serviceCatalog.services as unknown as Array<{ departmentId: string; isActive?: boolean }>) : [];
  const activeWaitlistCount = adminWaitlist.ready
    ? adminWaitlist.entries.filter((entry) => ["waiting", "offered"].includes(String(entry.status))).length
    : 0;
  const adminActions = [
    ...(permissions.has("appointments:manage") ? [{ title: "Appointment calendar & queue", description: "Review incoming requests, the clinic-wide calendar, workload and daily capacity.", href: "/admin/appointments", status: appointments.pendingCount < 5 ? "Hidden" : appointments.pendingCount + " pending", tone: appointments.pendingCount > 0 ? "attention" as const : "good" as const }] : []),
    ...(permissions.has("appointments:manage") ? [{ title: "Cancellation waitlist", description: "Review patients waiting for released appointment slots and monitor active offers.", href: "/admin/waitlist", status: adminWaitlist.ready ? (activeWaitlistCount < 5 ? "Hidden" : activeWaitlistCount + " active requests") : "Not configured", tone: adminWaitlist.ready ? "neutral" as const : "attention" as const }] : []),
    ...(permissions.has("doctors:read") ? [{ title: "Clinical workforce", description: doctorDirectory.registryAvailable ? "Review active doctor profiles and their published availability." : "The doctor registry needs administrator attention before confirmations can proceed.", href: "/admin/doctors", status: doctorDirectory.registryAvailable ? doctorDirectory.doctors.length + " active profiles" : "Setup required", tone: doctorDirectory.registryAvailable ? "good" as const : "attention" as const }] : []),
    ...(permissions.has("patients:read") ? [{ title: "Patient directory", description: "Find patient contact profiles and coordinate non-clinical front-desk workflows.", href: "/admin/patients", status: "Open patient directory", tone: "neutral" as const }] : []),
    ...(permissions.has("lab:manage") ? [{ title: "Laboratory operations", description: "Track laboratory processing and result-review queues using your assigned permissions.", href: "/admin/laboratory", status: "Open lab queue", tone: "neutral" as const }] : []),
    ...(permissions.has("scheduling:manage") ? [{ title: "Clinic scheduling rules", description: "Review booking windows, clinic timezone, capacity and scheduling constraints.", href: "/admin/scheduling", status: "Review rules", tone: "neutral" as const }] : []),
    ...(permissions.has("departments:read") ? [{ title: "Departments and services", description: "Maintain the active service catalogue used in patient appointment booking.", href: "/admin/services", status: serviceCatalog ? serviceCatalog.totalDepartments + " departments · " + serviceCatalog.totalServices + " services" : "Catalogue unavailable", tone: serviceCatalog ? "good" as const : "attention" as const }] : []),
    ...(permissions.has("audit:read") && (auditTrail.ready || permissions.has("reports:read")) ? [{ title: "Operations activity", description: "Review recent changes, including clinician availability and appointment workflow events.", href: permissions.has("reports:read") ? "/admin/reports" : "#operations-activity", status: auditTrail.ready ? auditTrail.events.length + " recent events" : "Activity unavailable", tone: auditTrail.ready ? "neutral" as const : "attention" as const }] : []),
    ...(permissions.has("iam:read") ? [{ title: "Access governance", description: "Review team roles and least-privilege access assignments.", href: "/admin/iam", status: "Review access", tone: "neutral" as const }] : []),
  ];

  return (
    <div className="mx-auto flex max-w-7xl flex-col space-y-14">
      <main className="admin-main">
        <section className="w-full space-y-4">
          <h1 className="header">Welcome 👋</h1>
          <p className="text-dark-700">
            Start the day with managing new appointments
          </p>
        </section>
{permissions.has("doctors:read") && (!doctorDirectory.ready || !doctorDirectory.registryAvailable) && (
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

        <DashboardActionCenter
          title="Operational priorities"
          description="A permission-aware view of the work queues and governance areas that may need attention next."
          actions={adminActions}
        />

        {permissions.has("audit:read") && auditTrail.ready && (
          <AdminOperationsActivity
            initialEvents={auditTrail.events as unknown as Array<{
              $id: string;
              actorRole: string;
              action: string;
              resourceType: string;
              summary?: string;
              $createdAt: string;
            }>}
            timezone={schedulingRules.timezone}
            showAuditTrailLink={permissions.has("reports:read")}
          />
        )}

        {permissions.has("appointments:read") && <section className="admin-stat">
          <StatCard
            type="appointments"
            count={appointments.scheduledCount < 5 ? "Hidden" : appointments.scheduledCount}
            label={appointments.countsAreRecentSample ? "Scheduled (latest 100)" : "Scheduled appointments"}
            icon={"/assets/icons/appointments.svg"}
          />
          <StatCard
            type="pending"
            count={appointments.pendingCount < 5 ? "Hidden" : appointments.pendingCount}
            label={appointments.countsAreRecentSample ? "Pending (latest 100)" : "Pending appointments"}
            icon={"/assets/icons/pending.svg"}
          />
          <StatCard
            type="cancelled"
            count={appointments.cancelledCount < 5 ? "Hidden" : appointments.cancelledCount}
            label={appointments.countsAreRecentSample ? "Cancelled (latest 100)" : "Cancelled appointments"}
            icon={"/assets/icons/cancelled.svg"}
          />
          <StatCard
            type="completed"
            count={appointments.completedCount < 5 ? "Hidden" : appointments.completedCount}
            label={appointments.countsAreRecentSample ? "Completed (latest 100)" : "Completed appointments"}
            icon={"/assets/icons/check.svg"}
          />
          <StatCard
            type="no_show"
            count={appointments.noShowCount < 5 ? "Hidden" : appointments.noShowCount}
            label={appointments.countsAreRecentSample ? "No-show (latest 100)" : "No-show appointments"}
            icon={"/assets/icons/cancelled.svg"}
          />
        </section>}

        {intelligenceEnabled ? (
          <AdminIntelligenceWidgetGrid snapshot={intelligenceSnapshot} />
        ) : permissions.has("appointments:read") ? <DashboardAnalytics
          title="Clinic activity"
          description="Appointment outcomes and recent monthly activity across the clinic. Categories below five are hidden, including secondary suppression."
          statusData={statusChart}
          statusDataByRange={statusDataByRange}
          trendTitle="Appointments by month"
          trendData={appointmentTrend}
          statusNote={!appointmentAnalytics.ready ? appointmentAnalytics.reason || "Appointment analytics could not be loaded." : appointmentAnalytics.truncated ? "Status distribution is limited to the first 5,000 matching appointments in the selected date range." : "Status distribution uses all matching appointments in the selected date range."}
          trendNote={!appointmentAnalytics.ready ? appointmentAnalytics.reason || "Appointment trend could not be loaded." : appointmentAnalytics.truncated ? "Trend is limited to the first 5,000 matching appointments in the 24-month window." : "Trend uses all matching appointments in the 24-month window."}
          secondaryTrendTitle={permissions.has("patients:read") ? "Patient registrations by month" : undefined}
          secondaryTrendData={patientTrend}
          secondaryTrendNote={permissions.has("patients:read") ? (!patientAnalytics.ready ? patientAnalytics.reason || "Patient registration history could not be loaded." : patientAnalytics.truncated ? "Registration history is limited to the first 5,000 matching patients in the 24-month window." : "Registration history uses all matching patients in the 24-month window.") : undefined}
          tertiaryTrendTitle={serviceCatalog && permissions.has("departments:read") ? "Active services by department" : undefined}
          tertiaryTrendData={departmentServiceChart}
          tertiaryTrendNote={serviceCatalog && permissions.has("departments:read") ? "Current active services grouped by active department; this catalogue snapshot is not date-filtered." : undefined}
          tertiaryTrendFixed
        /> : null}

        <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {permissions.has("iam:read") && <a href="/admin/iam" className="rounded-2xl border border-dark-400 bg-dark-200 p-5 transition hover:border-green-700">
            <p className="text-xs font-semibold uppercase tracking-wide text-green-300">Security</p>
            <h2 className="mt-2 font-semibold">Identity & access</h2>
            <p className="mt-1 text-sm text-dark-700">Review staff roles, responsibilities and permission boundaries.</p>
          </a>}
          {permissions.has("departments:read") && <a href="/admin/services" className="rounded-2xl border border-dark-400 bg-dark-200 p-5 transition hover:border-green-700">
            <p className="text-xs font-semibold uppercase tracking-wide text-green-300">Clinical catalogue</p>
            <h2 className="mt-2 font-semibold">{serviceCatalog?.totalDepartments ?? "—"} departments</h2>
            <p className="mt-1 text-sm text-dark-700">{serviceCatalog?.totalServices ?? 0} configured services.</p>
          </a>}
          {permissions.has("doctors:read") && <a href="/admin/doctors" className="rounded-2xl border border-dark-400 bg-dark-200 p-5 transition hover:border-green-700">
            <p className="text-xs font-semibold uppercase tracking-wide text-green-300">Clinical workforce</p>
            <h2 className="mt-2 font-semibold">{doctorDirectory.doctors.length} doctor profiles</h2>
            <p className="mt-1 text-sm text-dark-700">Manage verified clinician profiles and availability.</p>
          </a>}
          {permissions.has("reports:read") && <a href="/admin/reports" className="rounded-2xl border border-dark-400 bg-dark-200 p-5 transition hover:border-green-700">
            <p className="text-xs font-semibold uppercase tracking-wide text-green-300">Reporting</p>
            <h2 className="mt-2 font-semibold">Operational reports</h2>
            <p className="mt-1 text-sm text-dark-700">Review clinic trends and recorded audit activity.</p>
          </a>}
        </section>

        {permissions.has("appointments:manage") ? <AdminAppointmentsTable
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
        /> : permissions.has("appointments:read") ? (
          <section className="overflow-hidden rounded-2xl border border-dark-400 bg-dark-200">
            <div className="border-b border-dark-400 p-5"><h2 className="font-semibold">Recent appointments</h2><p className="mt-1 text-xs text-dark-600">Read-only view for your assigned role.</p></div>
            {appointments.documents.length === 0 ? <p className="p-5 text-sm text-dark-700">No recent appointments are available.</p> : <div className="divide-y divide-dark-400">{recentAppointmentRows.map((item) => <article key={item.$id} className="flex flex-wrap justify-between gap-2 p-4 text-sm"><div><p className="font-semibold">{item.primaryPhysician || "Doctor unassigned"}</p><p className="mt-1 text-xs text-dark-600">{new Date(String(item.schedule)).toLocaleString()} · {String(item.status).replaceAll("_", " ")}</p></div><p className="text-xs text-dark-700">{item.reason}</p></article>)}</div>}
          </section>
        ) : null}
      </main>
    </div>
  );
};

export default AdminPage;

export const dynamic = "force-dynamic";
