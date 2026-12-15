import Link from "next/link";

import { AdminNavigation } from "@/components/admin/AdminNavigation";
import { LogoutButton } from "@/components/LogoutButton";
import { PasskeyModal } from "@/components/PasskeyModal";
import { getAdminPatientDirectory } from "@/lib/actions/admin.actions";
import { getRecentAppointmentList } from "@/lib/actions/appointment.actions";
import { getAdminAuditTrail } from "@/lib/actions/audit.actions";
import { getAdminServiceCatalog } from "@/lib/actions/catalog.actions";
import { requireAdmin } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function AdminReportsPage() {
  try {
    await requireAdmin();
  } catch {
    return <PasskeyModal />;
  }

  const [patients, appointments, auditTrail, catalog] = await Promise.all([
    getAdminPatientDirectory(),
    getRecentAppointmentList(),
    getAdminAuditTrail(),
    getAdminServiceCatalog().catch(() => null),
  ]);

  const activeDepartmentCount =
    catalog?.departments.filter((department: { isActive: boolean }) => department.isActive).length || 0;
  const activeServiceCount =
    catalog?.services.filter((service: { isActive: boolean }) => service.isActive).length || 0;

  const rows = appointments.documents as Array<{
    $id: string;
    status: Status;
    schedule: Date | string;
  }>;

  const upcomingInSample = rows.filter((row) => {
    return new Date(String(row.schedule)).getTime() > Date.now() &&
      row.status !== "cancelled";
  }).length;

  return (
    <main className="min-h-screen bg-dark-300 text-white">
      <header className="border-b border-dark-400 bg-dark-200 px-5 py-4 md:px-10">
        <div className="mx-auto flex max-w-7xl flex-col justify-between gap-4 lg:flex-row lg:items-center">
          <Link href="/admin" className="text-xl font-bold tracking-tight">
            Care<span className="text-green-500">Pulse</span>
            <span className="ml-3 text-sm font-normal text-dark-700">Administration</span>
          </Link>
          <div className="flex flex-wrap items-center gap-4">
            <AdminNavigation />
            <LogoutButton />
          </div>
        </div>
      </header>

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
            <p className="mt-3 text-3xl font-bold tabular-nums">{patients.total}</p>
          </article>
          <article className="rounded-2xl border border-dark-400 bg-dark-200 p-5">
            <p className="text-sm text-dark-700">All appointments</p>
            <p className="mt-3 text-3xl font-bold tabular-nums">{appointments.totalCount}</p>
          </article>
          <article className="rounded-2xl border border-dark-400 bg-dark-200 p-5">
            <p className="text-sm text-dark-700">Upcoming in recent sample</p>
            <p className="mt-3 text-3xl font-bold tabular-nums">{upcomingInSample}</p>
          </article>
          <article className="rounded-2xl border border-dark-400 bg-dark-200 p-5">
            <p className="text-sm text-dark-700">{appointments.countsAreRecentSample ? "Completed (latest 25)" : "Completed appointments"}</p>
            <p className="mt-3 text-3xl font-bold tabular-nums">{appointments.completedCount}</p>
          </article>
          <article className="rounded-2xl border border-dark-400 bg-dark-200 p-5">
            <p className="text-sm text-dark-700">{appointments.countsAreRecentSample ? "No-show (latest 25)" : "No-show appointments"}</p>
            <p className="mt-3 text-3xl font-bold tabular-nums">{appointments.noShowCount}</p>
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
            <p className="mt-3 text-3xl font-bold tabular-nums">{rows.length}</p>
            <p className="mt-2 text-xs text-dark-600">Latest appointments returned</p>
          </article>
        </section>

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
              {(auditTrail.events as Array<{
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
