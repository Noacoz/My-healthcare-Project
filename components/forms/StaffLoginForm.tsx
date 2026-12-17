"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { staffLogin } from "@/lib/actions/auth.actions";

export function StaffLoginForm() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setError("");
    try {
      const result = await staffLogin(email, password);
      if (!result.ok) {
        setError("The credentials are invalid or this account has no active CarePulse staff role.");
        return;
      }
      router.replace("/admin");
      router.refresh();
    } catch {
      setError("Staff sign-in is temporarily unavailable.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="mt-8 flex flex-col gap-4">
      <label className="grid gap-2 text-sm text-dark-700">Work email
        <input type="email" required autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} className="shad-input rounded-lg border p-3" placeholder="staff@clinic.example" />
      </label>
      <label className="grid gap-2 text-sm text-dark-700">Password
        <input type="password" required autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} className="shad-input rounded-lg border p-3" placeholder="Your Appwrite password" />
      </label>
      {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
      <button type="submit" disabled={busy} className="rounded-lg bg-green-600 p-3 text-sm font-semibold text-white disabled:opacity-50">{busy ? "Signing in…" : "Sign in to staff workspace"}</button>
    </form>
  );
}
