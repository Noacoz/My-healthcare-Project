"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { useAuthCopy } from "@/components/auth/AuthFrame";
import { doctorLogin } from "@/lib/actions/auth.actions";

export function DoctorLoginForm({ variant = "legacy" }: { variant?: "legacy" | "night-ward" }) {
  const router = useRouter();
  const copy = useAuthCopy();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [capsLock, setCapsLock] = useState(false);

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPending(true);
    setError("");
    try {
      const result = await doctorLogin(email, password);
      if (!result.ok) { setError("These credentials do not have an active doctor account."); return; }
      router.replace("/doctor");
      router.refresh();
    } catch {
      setError("Sign-in failed. Please try again.");
    } finally {
      setPending(false);
    }
  };

  if (variant === "night-ward") {
    return (
      <form onSubmit={submit} className="authv2-form">
        <label className="authv2-label" htmlFor="doctor-auth-email">{copy.email}
          <input id="doctor-auth-email" type="email" required autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} className="authv2-input" placeholder="name@clinic.example" />
        </label>
        <label className="authv2-label" htmlFor="doctor-auth-password">{copy.password}
          <span className="authv2-password-wrap">
            <input id="doctor-auth-password" type={showPassword ? "text" : "password"} required autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} onKeyUp={(event) => setCapsLock(event.getModifierState("CapsLock"))} onBlur={() => setCapsLock(false)} className="authv2-input" placeholder={copy.password} />
            <button className="authv2-password-toggle" type="button" aria-label={showPassword ? copy.hidePassword : copy.showPassword} onClick={() => setShowPassword((value) => !value)}>{showPassword ? copy.hidePassword : copy.showPassword}</button>
          </span>
        </label>
        <p className="authv2-caps-hint" role="status" aria-live="polite">{capsLock ? copy.capsLock : ""}</p>
        {error && <p role="alert" aria-live="polite" className="authv2-error">{error}</p>}
        <button type="submit" disabled={pending} className="authv2-primary">{pending ? copy.verifying : copy.signInDoctor}</button>
      </form>
    );
  }

  return (
    <form onSubmit={submit} className="w-full space-y-5">
      <label className="block space-y-2 text-sm font-medium text-dark-700"><span>Email address</span><input type="email" required autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} className="shad-input w-full rounded-lg border p-3" placeholder="doctor@clinic.com" /></label>
      <label className="block space-y-2 text-sm font-medium text-dark-700"><span>Password</span><input type="password" required autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} className="shad-input w-full rounded-lg border p-3" placeholder="Enter your password" /></label>
      {error && <p role="alert" aria-live="polite" className="text-sm text-red-400">{error}</p>}
      <button type="submit" disabled={pending} className="w-full rounded-lg bg-green-600 px-5 py-3 font-semibold text-white transition hover:bg-green-500 disabled:cursor-not-allowed disabled:opacity-50">{pending ? "Signing in..." : "Sign in to doctor workspace"}</button>
    </form>
  );
}
