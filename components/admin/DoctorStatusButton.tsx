"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { setDoctorAccountActive } from "@/lib/actions/admin.actions";

export function DoctorStatusButton({
  doctorId,
  isActive,
}: {
  doctorId: string;
  isActive: boolean;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  const update = async () => {
    setPending(true);
    setError("");

    try {
      const result = await setDoctorAccountActive(doctorId, !isActive);

      if (!result.success) {
        setError(result.error);
        return;
      }

      router.refresh();
    } catch {
      setError("Doctor access could not be updated.");
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="space-y-1">
      <button
        type="button"
        onClick={update}
        disabled={pending}
        className={
          isActive
            ? "rounded-lg border border-red-900 px-3 py-2 text-xs font-semibold text-red-300 transition hover:bg-red-950 disabled:opacity-50"
            : "rounded-lg border border-green-800 px-3 py-2 text-xs font-semibold text-green-300 transition hover:bg-green-950 disabled:opacity-50"
        }
      >
        {pending ? "Updating..." : isActive ? "Deactivate" : "Activate"}
      </button>
      {error && <p role="alert" className="max-w-40 text-xs text-red-400">{error}</p>}
    </div>
  );
}
