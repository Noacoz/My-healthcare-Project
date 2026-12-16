import Link from "next/link";
import { redirect } from "next/navigation";

import { DashboardShell } from "@/components/dashboard/DashboardShell";
import { DoctorProfileForm } from "@/components/doctor/DoctorProfileForm";
import { LogoutButton } from "@/components/LogoutButton";
import { getMyDoctorProfile } from "@/lib/actions/doctor-profile.actions";
import { isCrossRoleAccount, requireDoctor } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function DoctorProfilePage() {
  const account = await requireDoctor().catch(() => redirect("/doctor/login"));
  const [result] = await Promise.all([getMyDoctorProfile()]);

  return (
    <DashboardShell
      role="doctor"
      crossRoleAccess={isCrossRoleAccount(account)}
      patientUserId={account.$id}
    >
      <main className="mx-auto min-h-screen w-full max-w-5xl space-y-8 bg-dark-300 px-5 py-8 text-white md:px-10">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-sm font-medium uppercase tracking-[0.18em] text-green-400">
              Clinical workspace
            </p>
            <h1 className="mt-2 text-3xl font-bold tracking-tight">My doctor profile</h1>
            <p className="mt-2 text-sm leading-6 text-dark-700">
              View and maintain your professional details. Clinical privileges remain controlled by administrator approval.
            </p>
          </div>
          <Link href="/doctor" className="text-sm font-semibold text-green-300 hover:text-white">
            Back to dashboard
          </Link>
        </header>

        {!result.ready ? (
          <section role="status" className="rounded-2xl border border-amber-900/70 bg-amber-950/30 p-5">
            <h2 className="font-semibold text-amber-200">Doctor profile storage is not ready</h2>
            <p className="mt-2 text-sm leading-6 text-amber-100/80">{result.reason}</p>
            <p className="mt-3 text-xs leading-5 text-amber-100/70">
              No database changes have been made by this page. Ask the administrator to complete and verify the doctor registry migration.
            </p>
          </section>
        ) : (
          <DoctorProfileForm profile={result.profile as {
            $id: string;
            name: string;
            email: string;
            phone?: string;
            specialty: string;
            department?: string;
            licenseNumber?: string;
            isActive: boolean;
          } | null} />
        )}

        <p className="text-xs leading-5 text-dark-600">
          Your account email and Appwrite user ID are controlled by the authentication system. Profile submissions cannot change your account role or activate clinical access.
        </p>
      </main>
    </DashboardShell>
  );
}
