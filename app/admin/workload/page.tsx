import { redirect } from "next/navigation";

import { DashboardShell } from "@/components/dashboard/DashboardShell";
import { getClinicDoctorWorkload } from "@/lib/actions/clinic-operations.actions";
import { requireAdmin } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function AdminWorkloadPage() {
  await requireAdmin().catch(() => redirect("/"));
  const result = await getClinicDoctorWorkload();
  return <DashboardShell role="admin">
    <main className="mx-auto w-full max-w-7xl space-y-7 p-5 md:p-10">
      <header><p className="text-sm uppercase tracking-[0.18em] text-green-400">Administration</p><h1 className="mt-2 text-3xl font-bold">Doctor workload</h1><p className="mt-2 text-sm text-dark-700">Clinic-wide operational demand by active doctor. No patient names, diagnoses or clinical notes are included.</p></header>
      <section className="grid gap-4 sm:grid-cols-3">
        <article className="rounded-2xl border border-dark-400 bg-dark-200 p-5"><p className="text-sm text-dark-700">Active doctors</p><p className="mt-2 text-3xl font-bold">{result.workload.length}</p></article>
        <article className="rounded-2xl border border-dark-400 bg-dark-200 p-5"><p className="text-sm text-dark-700">Appointments analysed</p><p className="mt-2 text-3xl font-bold">{result.appointmentsInSample}</p></article>
        <article className="rounded-2xl border border-dark-400 bg-dark-200 p-5"><p className="text-sm text-dark-700">Clinic time zone</p><p className="mt-2 text-lg font-semibold">{result.timezone}</p></article>
      </section>
      <section className="space-y-3 rounded-2xl border border-dark-400 bg-dark-200 p-5 md:p-6">
        <h2 className="text-xl font-semibold">Workload by doctor</h2>
        {result.workload.length === 0 ? <p className="rounded-xl border border-dashed border-dark-500 p-6 text-center text-sm text-dark-700">No active doctor profiles were found.</p> :
          <div className="overflow-x-auto"><table className="w-full min-w-[720px] text-left text-sm"><thead><tr className="border-b border-dark-400 text-xs text-dark-600"><th className="py-3 pr-4">Doctor</th><th className="py-3 pr-4">Today</th><th className="py-3 pr-4">Next 7 days</th><th className="py-3 pr-4">Pending</th><th className="py-3 pr-4">Confirmed</th><th className="py-3 pr-4">Completed</th><th className="py-3 pr-4">No-show</th></tr></thead><tbody>{result.workload.map((doctor: { id: string; name: string; today: number; nextSevenDays: number; pending: number; scheduled: number; completed: number; noShow: number })=><tr key={doctor.id} className="border-b border-dark-400/70"><td className="py-4 pr-4 font-medium">{doctor.name}</td><td className="py-4 pr-4">{doctor.today}</td><td className="py-4 pr-4 font-semibold">{doctor.nextSevenDays}</td><td className="py-4 pr-4">{doctor.pending}</td><td className="py-4 pr-4">{doctor.scheduled}</td><td className="py-4 pr-4">{doctor.completed}</td><td className="py-4 pr-4">{doctor.noShow}</td></tr>)}</tbody></table></div>}
      </section>
      <p className="text-xs leading-5 text-dark-600">This is a snapshot of up to 500 recent appointment rows, not a complete lifetime performance score. Workload counts pending and scheduled visits; completed, cancelled and no-show totals are shown separately. Use the clinic time zone for daily boundaries.</p>
      {result.truncated && <p role="status" className="rounded-xl border border-amber-900 bg-amber-950/30 p-4 text-sm text-amber-100">The appointment sample reached 500 rows. The displayed totals are partial; a paginated historical reporting view is needed for full-clinic lifetime totals.</p>}
    </main>
  </DashboardShell>;
}
