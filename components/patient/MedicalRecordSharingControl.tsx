"use client";

import { useState } from "react";

import { useActionFeedback } from "@/components/feedback/DashboardFeedbackProvider";

import { updateMedicalRecordSharing } from "@/lib/actions/clinical.actions";

type SharingStatus = "private" | "shared" | "revoked";

export function MedicalRecordSharingControl({
  recordId,
  sharingStatus,
  sharedWithDoctorId,
  sharedWithDoctorName,
  primaryDoctorId,
  primaryDoctorName,
  sharingReady,
}: {
  recordId: string;
  sharingStatus?: string | null;
  sharedWithDoctorId?: string | null;
  sharedWithDoctorName?: string | null;
  primaryDoctorId?: string | null;
  primaryDoctorName?: string | null;
  sharingReady: boolean;
}) {
  const initialStatus: SharingStatus =
    sharingStatus === "shared" || sharingStatus === "revoked"
      ? sharingStatus
      : "private";
  const sourceKey = [
    sharingStatus || "",
    sharedWithDoctorId || "",
    sharedWithDoctorName || "",
  ].join("|");
  const [localOverride, setLocalOverride] = useState<{
    sourceKey: string;
    status: SharingStatus;
    doctorId: string;
    doctorName: string;
  } | null>(null);
  const activeOverride =
    localOverride?.sourceKey === sourceKey ? localOverride : null;
  const status = activeOverride?.status ?? initialStatus;
  const currentSharedDoctorId =
    activeOverride?.doctorId ?? sharedWithDoctorId ?? "";
  const currentSharedDoctorName =
    activeOverride?.doctorName ?? sharedWithDoctorName ?? "";
  const { notify } = useActionFeedback();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const sharedWithCurrentDoctor =
    status === "shared" &&
    Boolean(primaryDoctorId) &&
    currentSharedDoctorId === primaryDoctorId;

  const updateSharing = async () => {
    const share = status !== "shared";
    setBusy(true);
    setError("");
    setMessage("");

    try {
      const result = await updateMedicalRecordSharing(recordId, share);

      if (!result.success) {
        setError(result.error);
        return;
      }

      setLocalOverride({
        sourceKey,
        status: result.sharingStatus as SharingStatus,
        doctorId: result.sharedWithDoctorId || "",
        doctorName: result.sharedWithDoctorName || currentSharedDoctorName,
      });
      setMessage(result.message);
      notify({ variant: result.warning ? "warning" : "success", title: share ? "Document shared" : "Access revoked", message: result.warning || result.message });
      if (result.warning) setError(result.warning);
    } catch {
      setError("Document access could not be changed. Please try again.");
      notify({ variant: "error", title: "Document access not changed", message: "Please try again." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-3 rounded-lg border border-dark-500 bg-dark-300 p-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wide text-dark-600">
            Document access
          </p>
          <p className="mt-1 text-sm text-white">
            {status === "shared"
              ? sharedWithCurrentDoctor
                ? "Shared with your primary physician."
                : "Shared with a previously selected physician."
              : status === "revoked"
                ? "Previously shared; access has been revoked."
                : "Private by default. Your primary physician cannot access this file unless you share it."}
          </p>
          {status !== "private" && (
            <p className="mt-1 text-xs text-dark-600">
              {status === "shared" ? "Currently shared with: " : "Previously shared with: "}
              {currentSharedDoctorName || "Doctor profile unavailable"}
            </p>
          )}
          {status === "shared" && primaryDoctorName && (
            <p className="mt-1 text-xs text-dark-600">
              Current primary physician: {primaryDoctorName}
              {!sharedWithCurrentDoctor && " · This existing share remains with the previous physician until you revoke it. It is not automatically transferred."}
            </p>
          )}
          {status === "private" && !primaryDoctorId && (
            <p className="mt-1 text-xs text-amber-300">
              Choose an active primary physician in your profile before sharing.
            </p>
          )}
          {!sharingReady && (
            <p role="status" className="mt-2 text-xs leading-5 text-amber-200">
              Patient-controlled sharing is not enabled yet. This document remains private until the clinic completes the reviewed sharing setup.
            </p>
          )}
        </div>

        {status === "shared" ? (
          <button
            type="button"
            onClick={updateSharing}
            disabled={busy || !sharingReady}
            className="shrink-0 rounded-lg border border-red-800 px-3 py-2 text-xs font-semibold text-red-200 hover:border-red-600 disabled:opacity-50"
          >
            {busy ? "Updating..." : "Revoke access"}
          </button>
        ) : (
          <button
            type="button"
            onClick={updateSharing}
            disabled={busy || !primaryDoctorId || !sharingReady}
            className="shrink-0 rounded-lg border border-green-700 px-3 py-2 text-xs font-semibold text-green-300 hover:border-green-500 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busy ? "Updating..." : "Share with primary physician"}
          </button>
        )}
      </div>

      <p className="mt-3 text-xs leading-5 text-dark-600">
        Revoking access blocks future views and downloads through CarePulse. It cannot recall copies that were already downloaded, printed or saved outside the portal.
      </p>
      {error && <p role="alert" className="mt-2 text-xs text-red-400">{error}</p>}
      {message && <p role="status" className="mt-2 text-xs text-green-400">{message}</p>}
    </div>
  );
}
