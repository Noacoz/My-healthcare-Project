"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { useAuthCopy } from "@/components/auth/AuthFrame";
import { staffLogin } from "@/lib/actions/auth.actions";

export function StaffLoginForm({ variant = "legacy" }: { variant?: "legacy" | "night-ward" }) {
  const router = useRouter();
  const copy = useAuthCopy();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [capsLock, setCapsLock] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const result = await staffLogin(email, password);
      if (!result.ok) { setError("The credentials are invalid or this account has no active CarePulse staff role."); return; }
      router.replace("/admin");
      router.refresh();
    } catch {
      setError("Staff sign-in is temporarily unavailable.");
    } finally {
      setBusy(false);
    }
  }

  if (variant === "night-ward") {
    return (
      <form onSubmit={submit} className="authv2-form">
        <label className="authv2-label" htmlFor="staff-auth-email">{copy.email}
          <input id="staff-auth-email" type="email" required autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} className="authv2-input" placeholder="name@clinic.example" />
        </label>
        <label className="authv2-label" htmlFor="staff-auth-password">{copy.password}
          <span className="authv2-password-wrap">
            <input id="staff-auth-password" type={showPassword ? "text" : "password"} required autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} onKeyUp={(event) => setCapsLock(event.getModifierState("CapsLock"))} onBlur={() => setCapsLock(false)} className="authv2-input" placeholder={copy.password} />
            <button className="authv2-password-toggle" type="button" aria-label={showPassword ? copy.hidePassword : copy.showPassword} onClick={() => setShowPassword((value) => !value)}>{showPassword ? copy.hidePassword : copy.showPassword}</button>
          </span>
        </label>
        <p className="authv2-caps-hint" role="status" aria-live="polite">{capsLock ? copy.capsLock : ""}</p>
        {error && <p role="alert" aria-live="polite" className="authv2-error">{error}</p>}
        <button type="submit" disabled={busy} className="authv2-primary">{busy ? copy.verifying : copy.signInStaff}</button>
      </form>
    );
  }

  return (
    <form onSubmit={submit} className="mt-8 flex flex-col gap-4">
      <label className="grid gap-2 text-sm text-dark-700">Work email<input type="email" required autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} className="shad-input rounded-lg border p-3" placeholder="staff@clinic.example" /></label>
      <label className="grid gap-2 text-sm text-dark-700">Password<input type="password" required autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} className="shad-input rounded-lg border p-3" placeholder="Your Appwrite password" /></label>
      {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
      <button type="submit" disabled={busy} className="rounded-lg bg-green-600 p-3 text-sm font-semibold text-white disabled:opacity-50">{busy ? "Signing in…" : "Sign in to staff workspace"}</button>
    </form>
  );
}
