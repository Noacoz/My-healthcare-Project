import { AdminAppointmentsTable } from "@/components/admin/AdminAppointmentsTable";
import { PasskeyModal } from "@/components/PasskeyModal";
import { getRecentAppointmentList } from "@/lib/actions/appointment.actions";
import { getAdminServiceCatalog } from "@/lib/actions/catalog.actions";
import { requireAdmin } from "@/lib/auth";
import { getActiveDoctorDirectory } from "@/lib/doctor-directory";
import type { Appointment } from "@/types/appwrite.types";

export const dynamic = "force-dynamic";

export default async function AdminAppointmentsPage() {
  try {
    await requireAdmin();
  } catch {
    return <PasskeyModal />;
  }

  const [appointments, directory, catalog] = await Promise.all([
    getRecentAppointmentList(),
    getActiveDoctorDirectory(),
    getAdminServiceCatalog().catch(() => null),
  ]);

  return (
    <main className="mx-auto w-full max-w-7xl space-y-7 px-5 py-8 md:p-10">
      <header className="space-y-2">
        <p className="text-sm font-medium uppercase tracking-[0.18em] text-green-400">Administration</p>
        <h1 className="text-3xl font-bold tracking-tight">Appointment operations</h1>
        <p className="max-w-3xl text-sm leading-6 text-dark-700">
          Review new requests, confirm bookings, resolve schedule changes and monitor cancellations. Doctors handle their own appointment acceptance and proposed times; administrators retain clinic-wide oversight.
        </p>
      </header>
      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <article className="rounded-2xl border border-dark-400 bg-dark-200 p-5"><p className="text-sm text-dark-700">Pending requests</p><p className="mt-3 text-3xl font-bold tabular-nums">{appointments.pendingCount}</p></article>
        <article className="rounded-2xl border border-dark-400 bg-dark-200 p-5"><p className="text-sm text-dark-700">Confirmed</p><p className="mt-3 text-3xl font-bold tabular-nums">{appointments.scheduledCount}</p></article>
        <article className="rounded-2xl border border-dark-400 bg-dark-200 p-5"><p className="text-sm text-dark-700">Cancelled</p><p className="mt-3 text-3xl font-bold tabular-nums">{appointments.cancelledCount}</p></article>
        <article className="rounded-2xl border border-dark-400 bg-dark-200 p-5"><p className="text-sm text-dark-700">Total appointments</p><p className="mt-3 text-3xl font-bold tabular-nums">{appointments.totalCount}</p></article>
      </section>
      <section className="rounded-2xl border border-dark-400 bg-dark-200 p-5 md:p-6">
        <div className="mb-5"><h2 className="text-xl font-semibold">Recent appointments</h2><p className="mt-1 text-sm text-dark-700">Latest 25 records. Patient clinical notes are not displayed in this operational view.</p></div>
        <AdminAppointmentsTable
          appointments={appointments.documents as unknown as Appointment[]}
          doctors={directory.doctors}
          services={(catalog?.services || []) as unknown as Array<{ id: string; name: string; description?: string; durationMinutes: number; departmentName?: string }>}
        />
      </section>
    </main>
  );
}
