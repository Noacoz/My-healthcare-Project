import { redirect } from "next/navigation";

import { DashboardShell } from "@/components/dashboard/DashboardShell";
import { PatientProfileEditor } from "@/components/PatientProfileEditor";
import { getAvailableDoctors } from "@/lib/actions/doctor-directory.actions";
import { getPatientPortalData } from "@/lib/actions/portal.actions";
import { requirePatient } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function PatientProfilePage({ params }: SearchParamProps) {
  const { userId } = await params;
  const account = await requirePatient().catch(() => redirect("/"));
  if (account.$id !== userId) redirect("/");
  const [data, directory] = await Promise.all([getPatientPortalData(), getAvailableDoctors()]);
  if (!data.patient) redirect("/patients/" + account.$id + "/register");
  return <DashboardShell role="patient" patientUserId={account.$id}>
    <main className="mx-auto w-full max-w-5xl space-y-6 p-5 md:p-10">
      <header><p className="text-sm uppercase tracking-[0.18em] text-green-400">Patient portal</p><h1 className="mt-2 text-3xl font-bold">My profile</h1><p className="mt-2 text-sm text-dark-700">Review and update your contact details and care preferences.</p></header>
      <PatientProfileEditor patient={data.patient as unknown as { name: string; email: string; phone: string; address: string; occupation: string; emergencyContactName: string; emergencyContactNumber: string; primaryPhysician: string }} doctors={directory.doctors} doctorDirectoryReady={directory.ready} />
      <section className="rounded-xl border border-dark-400 bg-dark-200 p-5"><h2 className="font-semibold">Account security</h2><p className="mt-2 text-sm leading-6 text-dark-700">Your sign-in identity and account permissions are managed by CarePulse authentication. Profile editing cannot change your account role.</p></section>
    </main>
  </DashboardShell>;
}
