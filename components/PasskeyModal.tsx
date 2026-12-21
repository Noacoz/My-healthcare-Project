"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { useAuthCopy } from "@/components/auth/AuthFrame";
import { AlertDialog, AlertDialogContent, AlertDialogDescription, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { adminLogin } from "@/lib/actions/auth.actions";

export const PasskeyModal = ({ variant = "legacy" }: { variant?: "legacy" | "night-ward" }) => {
  const router = useRouter();
  const copy = useAuthCopy();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [capsLock, setCapsLock] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError("");
    const res = await adminLogin(email, password);
    setLoading(false);
    if (res.ok) router.push("/admin");
    else setError(copy.adminInvalid);
  };

  if (variant === "night-ward") {
    return (
      <form onSubmit={submit} className="authv2-form">
        <label className="authv2-label" htmlFor="admin-auth-email">{copy.email}<input id="admin-auth-email" type="email" required autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} className="authv2-input" placeholder="name@clinic.example" /></label>
        <div className="authv2-label">
          <label htmlFor="admin-auth-password">{copy.password}</label>
          <span className="authv2-password-wrap">
            <input id="admin-auth-password" type={showPassword ? "text" : "password"} required autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} onKeyUp={(event) => setCapsLock(event.getModifierState("CapsLock"))} onBlur={() => setCapsLock(false)} className="authv2-input" placeholder={copy.password} />
            <button className="authv2-password-toggle" type="button" aria-label={showPassword ? copy.hidePassword : copy.showPassword} onClick={() => setShowPassword((value) => !value)}>{showPassword ? copy.hidePassword : copy.showPassword}</button>
          </span>
        </div>
        <p className="authv2-caps-hint" role="status" aria-live="polite">{capsLock ? copy.capsLock : ""}</p>
        {error && <p className="authv2-error" role="alert" aria-live="polite">{error}</p>}
        <button type="submit" disabled={loading} className="authv2-primary">{loading ? copy.verifying : copy.signInAdmin}</button>
      </form>
    );
  }

  return (
    <AlertDialog open>
      <AlertDialogContent className="shad-alert-dialog">
        <AlertDialogHeader><AlertDialogTitle className="flex items-start justify-between">Admin Sign In<Image src="/assets/icons/close.svg" alt="close" width={20} height={20} onClick={() => router.push("/")} className="cursor-pointer" /></AlertDialogTitle><AlertDialogDescription>Sign in with your admin account.</AlertDialogDescription></AlertDialogHeader>
        <form onSubmit={submit} className="flex flex-col gap-4">
          <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email" className="shad-input rounded-md border p-3" />
          <input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password" className="shad-input rounded-md border p-3" />
          {error && <p className="shad-error text-14-regular">{error}</p>}
          <button type="submit" disabled={loading} className="shad-primary-btn w-full rounded-md p-3">{loading ? "Signing in..." : "Sign in"}</button>
        </form>
        <p className="text-center text-xs text-dark-600">Delegated staff? <Link href="/admin/staff-login" className="font-semibold text-green-400 hover:text-green-300">Use staff sign in</Link></p>
      </AlertDialogContent>
    </AlertDialog>
  );
};
