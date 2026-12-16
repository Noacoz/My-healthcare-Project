import Link from "next/link";

import { AdminNavigation } from "@/components/admin/AdminNavigation";
import { LogoutButton } from "@/components/LogoutButton";
import { PasskeyModal } from "@/components/PasskeyModal";
import { getAdminPatientDirectory } from "@/lib/actions/admin.actions";
import { requireAdmin } from "@/lib/auth";

export const dynamic = "force-dynamic";

type AdminPatientRow = {
  $id: string;
  $createdAt: string;
  name: string;
  email: string;
  phone: string;
  primaryPhysician: string;
};

export default async function AdminPatientsPage() {
  try {
    await requireAdmin();
  } catch {
    return <PasskeyModal />;
  }

  const result = await getAdminPatientDirectory();
  const patients = result.patients as unknown as AdminPatientRow[];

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

      <div className="mx-auto max-w-7xl space-y-7 px-5 py-8 md:p-10">
        <section>
          <p className="text-sm font-medium uppercase tracking-[0.18em] text-green-400">Administration</p>
          <h1 className="mt-2 text-3xl font-bold">Patient directory</h1>
          <p className="mt-2 text-sm text-dark-700">
            Contact and primary-clinician details for registered patients. Medical histories and identification documents are deliberately excluded from this overview.
          </p>
        </section>

        <section className="grid gap-4 sm:grid-cols-2">
          <article className="rounded-2xl border border-dark-400 bg-dark-200 p-5">
            <p className="text-sm text-dark-700">Registered patients</p>
            <p className="mt-3 text-3xl font-bold tabular-nums">{result.total}</p>
          </article>
          <article className="rounded-2xl border border-dark-400 bg-dark-200 p-5">
            <p className="text-sm text-dark-700">Displayed in this view</p>
            <p className="mt-3 text-3xl font-bold tabular-nums">{patients.length}</p>
            <p className="mt-2 text-xs text-dark-600">Maximum 100 latest records</p>
          </article>
        </section>

        <section className="overflow-hidden rounded-2xl border border-dark-400 bg-dark-200">
          <div className="border-b border-dark-400 px-5 py-4">
            <h2 className="font-semibold">Patient contacts</h2>
          </div>
          {patients.length === 0 ? (
            <div className="px-5 py-12 text-center text-sm text-dark-700">
              No registered patient profiles were found.
            </div>
          ) : (
            <div className="divide-y divide-dark-400">
              {patients.map((patient) => (
                <article key={patient.$id} className="grid gap-3 px-5 py-4 md:grid-cols-[1.2fr_1.2fr_1fr_1fr] md:items-center">
                  <div>
                    <p className="font-semibold">{patient.name}</p>
                    <p className="mt-1 text-xs text-dark-600">
                      Registered {new Date(patient.$createdAt).toLocaleDateString()}
                    </p>
                  </div>
                  <div className="min-w-0">
                    <p className="break-all text-sm">{patient.email}</p>
                  </div>
                  <p className="text-sm text-dark-700">{patient.phone}</p>
                  <p className="text-sm text-dark-700">Dr. {patient.primaryPhysician}</p>
                </article>
              ))}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
