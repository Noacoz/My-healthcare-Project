import Link from "next/link";

import { AuthFrame } from "@/components/auth/AuthFrame";
import { StaffLoginForm } from "@/components/forms/StaffLoginForm";

export default function StaffLoginPage() {
  if (process.env.NEXT_PUBLIC_AUTH_UI_V2 === "true") {
    return <AuthFrame mode="staff"><StaffLoginForm variant="night-ward" /></AuthFrame>;
  }
  return (
    <main className="flex min-h-screen items-center justify-center bg-dark-300 px-5 py-12 text-white">
      <section className="w-full max-w-md rounded-2xl border border-dark-400 bg-dark-200 p-7 shadow-xl md:p-9">
        <Link href="/" className="text-xl font-bold tracking-tight">Care<span className="text-green-500">Pulse</span></Link>
        <p className="mt-8 text-sm font-medium uppercase tracking-[0.18em] text-green-400">Clinic operations</p>
        <h1 className="mt-2 text-3xl font-bold">Staff sign in</h1>
        <p className="mt-3 text-sm leading-6 text-dark-700">Use the existing Appwrite account assigned to your CarePulse staff role. Your access is limited by that role and by record-level authorization.</p>
        <StaffLoginForm />
        <p className="mt-6 text-center text-sm text-dark-700"><Link href="/admin" className="text-green-400 hover:text-green-300">Administrator sign in</Link></p>
      </section>
    </main>
  );
}
