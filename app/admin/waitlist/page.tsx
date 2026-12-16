import { redirect } from "next/navigation";

import { DashboardShell } from "@/components/dashboard/DashboardShell";
import { getAdminAppointmentWaitlist } from "@/lib/actions/clinic-operations.actions";
import { requireAdmin } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function AdminWaitlistPage() {
  await requireAdmin().catch(() => redirect("/"));
  const entries = await getAdminAppointmentWaitlist() as Array<{
    $id: string; patientUserId: string; doctorName?: string; preferredStart: string;
    preferredEnd: string; flexibility: string; status: string; offeredStart?: string;
    offerExpiresAt?: string; reason: string; createdAt: string;
  }>;
  const active = entries.filter(entry => ["active", "offered"].includes(entry.status)).length;
  return <DashboardShell role="admin">
    <main className="mx-auto w-full max-w-7xl space-y-6 p-5 md:p-10">
      <header><p className="text-sm uppercase tracking-[0.18em] text-green-400">Administration</p><h1 className="mt-2 text-3xl font-bold">Cancellation waitlist</h1><p className="mt-2 text-sm text-dark-700">Monitor queue status and expiring slot offers. Matching and offer delivery are automated; patient acceptance is required before a booking is created.</p></header>
      <section className="grid gap-4 sm:grid-cols-3">
        <article className="rounded-2xl border border-dark-400 bg-dark-200 p-5"><p className="text-sm text-dark-700">Active / offered</p><p className="mt-2 text-3xl font-bold">{active}</p></article>
        <article className="rounded-2xl border border-dark-400 bg-dark-200 p-5"><p className="text-sm text-dark-700">Accepted</p><p className="mt-2 text-3xl font-bold">{entries.filter(entry=>entry.status==="accepted").length}</p></article>
        <article className="rounded-2xl border border-dark-400 bg-dark-200 p-5"><p className="text-sm text-dark-700">Total records</p><p className="mt-2 text-3xl font-bold">{entries.length}</p></article>
      </section>
      <section className="space-y-3 rounded-2xl border border-dark-400 bg-dark-200 p-5">
        <h2 className="text-xl font-semibold">Queue</h2>
        {entries.length === 0 ? <p className="rounded-xl border border-dashed border-dark-500 p-6 text-center text-sm text-dark-700">No waitlist requests have been submitted.</p> : entries.map(entry=><article key={entry.$id} className="flex flex-col justify-between gap-3 rounded-xl border border-dark-400 bg-dark-300 p-4 sm:flex-row sm:items-center">
          <div><p className="font-semibold">{entry.doctorName || "Any doctor"}</p><p className="mt-1 text-xs text-dark-700">Patient account: {entry.patientUserId}</p><p className="mt-1 text-sm">{new Date(entry.preferredStart).toLocaleString()} – {new Date(entry.preferredEnd).toLocaleString()}</p><p className="mt-1 text-xs text-dark-600">{entry.reason}</p>{entry.offeredStart && <p className="mt-1 text-xs text-green-300">Offered: {new Date(entry.offeredStart).toLocaleString()} · expires {entry.offerExpiresAt ? new Date(entry.offerExpiresAt).toLocaleTimeString() : "soon"}</p>}</div>
          <span className="rounded-full border border-dark-500 px-3 py-1 text-xs capitalize">{entry.status.replaceAll("_"," ")}</span>
        </article>)}
      </section>
      <p className="text-xs text-dark-600">Queue ordering is first-in, first-out among matching active requests. Each offer expires after 30 minutes; the next matching patient is then considered.</p>
    </main>
  </DashboardShell>;
}
