import Link from "next/link";

import { AdminDoctorForm } from "@/components/admin/AdminDoctorForm";
import { AdminNavigation } from "@/components/admin/AdminNavigation";
import { DoctorStatusButton } from "@/components/admin/DoctorStatusButton";
import { LogoutButton } from "@/components/LogoutButton";
import { PasskeyModal } from "@/components/PasskeyModal";
import { getAdminDoctorDirectory } from "@/lib/actions/admin.actions";
import { requireAdmin } from "@/lib/auth";

export const dynamic = "force-dynamic";

type AdminDoctorRow = {
  $id: string;
  name: string;
  email: string;
  specialty: string;
  department?: string;
  licenseNumber?: string;
  isActive: boolean;
  userId: string;
};

export default async function AdminDoctorsPage() {
  try {
    await requireAdmin();
  } catch {
    return <PasskeyModal />;
  }

  const result = await getAdminDoctorDirectory();
  const doctors = result.doctors as AdminDoctorRow[];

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
          <h1 className="mt-2 text-3xl font-bold">Doctor directory</h1>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-dark-700">
            Link pre-existing Appwrite accounts to clinician profiles. Never create a doctor from an unverified email address or share a password through this screen.
          </p>
        </section>

        {!result.ready && (
          <section role="status" className="space-y-3 rounded-2xl border border-amber-900/70 bg-amber-950/30 p-5">
            <h2 className="font-semibold text-amber-200">Doctor registry not provisioned</h2>
            <p className="text-sm leading-6 text-amber-100/80">{result.reason}</p>
            <p className="text-xs leading-5 text-amber-100/70">
              The migration is committed but has not been run against the live Appwrite project. Back up and review the existing schema before running <code>npm run appwrite:provision-doctors</code> from the project directory.
            </p>
          </section>
        )}

        {result.ready && <AdminDoctorForm />}

        {result.ready && (
          <section className="overflow-hidden rounded-2xl border border-dark-400 bg-dark-200">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-dark-400 px-5 py-4">
              <div>
                <h2 className="font-semibold">Registered doctors</h2>
                <p className="mt-1 text-xs text-dark-600">{result.total} profiles · showing up to 100</p>
              </div>
            </div>
            {doctors.length === 0 ? (
              <div className="px-5 py-12 text-center text-sm text-dark-700">
                No doctor profiles have been linked yet.
              </div>
            ) : (
              <div className="divide-y divide-dark-400">
                {doctors.map((doctor) => (
                  <article key={doctor.$id} className="grid gap-4 px-5 py-4 md:grid-cols-[1.2fr_1fr_1fr_auto] md:items-center">
                    <div>
                      <p className="font-semibold">{doctor.name}</p>
                      <p className="mt-1 break-all text-xs text-dark-600">{doctor.email}</p>
                    </div>
                    <div>
                      <p className="text-sm">{doctor.specialty}</p>
                      <p className="mt-1 text-xs text-dark-600">{doctor.department || "No department assigned"}</p>
                    </div>
                    <div>
                      <span className={
                        doctor.isActive
                          ? "rounded-full bg-green-950 px-3 py-1 text-xs font-semibold text-green-300"
                          : "rounded-full bg-red-950 px-3 py-1 text-xs font-semibold text-red-300"
                      }>
                        {doctor.isActive ? "Active" : "Inactive"}
                      </span>
                    </div>
                    <DoctorStatusButton doctorId={doctor.$id} isActive={doctor.isActive} />
                  </article>
                ))}
              </div>
            )}
          </section>
        )}
      </div>
    </main>
  );
}
