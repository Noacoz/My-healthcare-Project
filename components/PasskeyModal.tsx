"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { adminLogin } from "@/lib/actions/auth.actions";

export const PasskeyModal = () => {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError("");
    const res = await adminLogin(email, password);
    setLoading(false);
    if (res.ok) {
      router.push("/admin");
    } else {
      setError("Invalid credentials.");
    }
  };

  return (
    <AlertDialog open>
      <AlertDialogContent className="shad-alert-dialog">
        <AlertDialogHeader>
          <AlertDialogTitle className="flex items-start justify-between">
            Admin Sign In
            <Image
              src="/assets/icons/close.svg"
              alt="close"
              width={20}
              height={20}
              onClick={() => router.push("/")}
              className="cursor-pointer"
            />
          </AlertDialogTitle>
          <AlertDialogDescription>
            Sign in with your admin account.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <form onSubmit={submit} className="flex flex-col gap-4">
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="Email"
            className="shad-input rounded-md border p-3"
          />
          <input
            type="password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Password"
            className="shad-input rounded-md border p-3"
          />
          {error && <p className="shad-error text-14-regular">{error}</p>}
          <button
            type="submit"
            disabled={loading}
            className="shad-primary-btn w-full rounded-md p-3"
          >
            {loading ? "Signing in..." : "Sign in"}
          </button>
        </form>
        <p className="text-center text-xs text-dark-600">Delegated staff? <Link href="/admin/staff-login" className="font-semibold text-green-400 hover:text-green-300">Use staff sign in</Link></p>
      </AlertDialogContent>
    </AlertDialog>
  );
};
