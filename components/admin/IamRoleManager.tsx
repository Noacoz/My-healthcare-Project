"use client";

import { useState } from "react";

import { useActionFeedback } from "@/components/feedback/DashboardFeedbackProvider";

import { assignCarePulseStaffRole, revokeCarePulseStaffRole } from "@/lib/actions/iam.actions";
import { CAREPULSE_ROLES } from "@/lib/iam";

const assignableRoles = CAREPULSE_ROLES.filter((role) => role.assignable);

export function IamRoleManager({ canManage }: { canManage: boolean }) {
  const { notify } = useActionFeedback();
  const [email, setEmail] = useState("");
  const [roleId, setRoleId] = useState(assignableRoles[0]?.id || "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function assign(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setError(""); setMessage("");
    try {
      const result = await assignCarePulseStaffRole({ email, roleId });
      if (!result.success) { setError(result.error); notify({ variant: "error", title: "Role not assigned", message: result.error }); return; }
      setMessage(result.message);
      notify({ variant: "success", title: "Staff role assigned", message: result.message });
    } catch {
      setError("Role assignment could not be completed.");
      notify({ variant: "error", title: "Role not assigned", message: "Please verify the account and try again." });
    } finally {
      setBusy(false);
    }
  }

  async function revoke() {
    setBusy(true); setError(""); setMessage("");
    try {
      const result = await revokeCarePulseStaffRole(email);
      if (!result.success) { setError(result.error); notify({ variant: "error", title: "Role not revoked", message: result.error }); return; }
      setMessage(result.message);
      notify({ variant: "success", title: "Delegated role revoked", message: result.message });
    } catch {
      setError("Role revocation could not be completed.");
      notify({ variant: "error", title: "Role not revoked", message: "Please verify the account and try again." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-4 rounded-2xl border border-dark-400 bg-dark-200 p-5 md:p-6">
      <div>
        <h2 className="text-lg font-semibold">Assign staff access</h2>
        <p className="mt-1 text-sm leading-6 text-dark-700">
          Assign a role only to an existing, email-verified Appwrite account. The account must not already be a patient, doctor or protected administrator. One delegated CarePulse staff role is retained at a time.
        </p>
      </div>
      {!canManage ? (
        <p role="status" className="rounded-xl border border-amber-900/70 bg-amber-950/20 p-4 text-sm text-amber-100/80">
          Your role can review the IAM catalogue but cannot assign or revoke account roles.
        </p>
      ) : (
        <form onSubmit={assign} className="grid gap-3 md:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_auto]">
          <label className="grid gap-1 text-xs text-dark-600">
            Existing account email
            <input type="email" required maxLength={255} value={email} onChange={(event) => setEmail(event.target.value)} className="shad-input rounded-lg border p-3 text-sm" placeholder="staff@clinic.example" />
          </label>
          <label className="grid gap-1 text-xs text-dark-600">
            Staff role
            <select value={roleId} onChange={(event) => setRoleId(event.target.value)} className="shad-input rounded-lg border p-3 text-sm">
              {assignableRoles.map((role) => <option key={role.id} value={role.id}>{role.label}</option>)}
            </select>
          </label>
          <button type="submit" disabled={busy || !email.trim()} className="self-end rounded-lg bg-green-600 px-4 py-3 text-sm font-semibold text-white disabled:opacity-40">{busy ? "Saving…" : "Assign role"}</button>
          <div className="md:col-span-3 flex flex-wrap items-center gap-3">
            <button type="button" onClick={revoke} disabled={busy || !email.trim()} className="rounded-lg border border-red-900/70 px-4 py-2 text-xs font-semibold text-red-300 disabled:opacity-40">Revoke delegated role</button>
            <span className="text-xs text-dark-600">Revocation removes CarePulse delegated-role labels only; unrelated Appwrite labels are preserved.</span>
          </div>
        </form>
      )}
      {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
      {message && <p role="status" className="text-sm text-green-300">{message}</p>}
    </section>
  );
}
