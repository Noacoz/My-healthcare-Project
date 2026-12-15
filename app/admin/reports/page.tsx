import Link from "next/link";

import { AdminNavigation } from "@/components/admin/AdminNavigation";
import { LogoutButton } from "@/components/LogoutButton";
import { PasskeyModal } from "@/components/PasskeyModal";
import { getAdminPatientDirectory } from "@/lib/actions/admin.actions";
import { getRecentAppointmentList } from "@/lib/actions/appointment.actions";
import { requireAdmin } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function AdminReportsPage() {
  try {
    await requireAdmin();
  } catch {
    return <PasskeyModal />;
  }

  const [patients, appointments] = await Promise.all([
    getAdminPatientDirectory(),
    getRecentAppointmentList(),
  ]);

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
            <p className="text-sm text-dark-700">Sample size</p>
            <p className="mt-3 text-3xl font-bold tabular-nums">{rows.length}</p>
            <p className="mt-2 text-xs text-dark-600">Latest appointments returned</p>
          </article>
        </section>

        <section className="rounded-2xl border border-dark-400 bg-dark-200 p-5">
          <h2 className="font-semibold">Reporting boundary</h2>
          <p className="mt-2 text-sm leading-6 text-dark-700">
            This snapshot uses the current appointment status model. Completed visits, no-shows, billing, department performance and prescription metrics are not included because those workflows and schema states have not been provisioned. This page does not invent operational figures.
          </p>
        </section>
      </div>
    </main>
  );
}
