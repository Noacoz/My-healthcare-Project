"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";

import { logout } from "@/lib/actions/auth.actions";

export const LogoutButton = () => {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  return (
    <button
      type="button"
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          await logout();
          router.push("/");
          router.refresh();
        })
      }
      className="text-14-medium rounded-md border border-dark-500 px-4 py-2 text-dark-700 hover:text-white disabled:opacity-50"
    >
      {pending ? "Signing out..." : "Sign out"}
    </button>
  );
};