import { IamRoleManager } from "@/components/admin/IamRoleManager";
import { PasskeyModal } from "@/components/PasskeyModal";
import { requireAdminPermission } from "@/lib/auth";
import { CAREPULSE_ROLES, getCarePulseRolePermissions } from "@/lib/iam";

export const dynamic = "force-dynamic";

const permissionLabels: Record<string, string> = {
  "dashboard:admin:read": "Admin workspace",
  "patients:read": "View patient directory",
  "patients:manage": "Manage patient profiles",
  "doctors:read": "View doctor directory",
  "doctors:manage": "Manage doctor accounts",
  "appointments:read": "View appointments",
  "appointments:manage": "Manage appointments",
  "scheduling:manage": "Manage schedules",
  "departments:read": "View departments",
  "departments:manage": "Manage departments",
  "clinical:read": "View authorized clinical context",
  "clinical:manage": "Record clinical observations",
  "lab:read": "View laboratory workflow",
  "lab:manage": "Process laboratory orders",
  "prescriptions:read": "View prescriptions",
  "prescriptions:manage": "Reconcile prescriptions",
  "records:read": "View authorized medical records",
  "records:manage": "Manage medical records",
  "reports:read": "View operational reports",
  "audit:read": "View audit trail",
  "iam:read": "View role catalogue",
  "iam:manage": "Assign and revoke roles",
  "billing:read": "View billing",
  "billing:manage": "Manage billing",
  "support:manage": "Manage support requests",
};

export default async function AdminIamPage() {
  const account = await requireAdminPermission("iam:read").catch(() => null);
  if (!account) return <PasskeyModal />;

  const groups = ["platform", "operations", "clinical", "specialist"] as const;
  const permissions = Array.from(new Set(CAREPULSE_ROLES.flatMap((role) => role.permissions))).sort();

  return (
    <main className="mx-auto w-full max-w-7xl space-y-8 px-5 py-8 md:p-10">
      <header className="space-y-2">
        <p className="text-sm font-medium uppercase tracking-[0.18em] text-green-400">Security and governance</p>
        <h1 className="text-3xl font-bold tracking-tight">Identity and access management</h1>
        <p className="max-w-3xl text-sm leading-6 text-dark-700">
          CarePulse role definitions follow least privilege. Clinical access remains subject to patient ownership, doctor assignment, explicit document sharing and audit checks; a role alone never grants access to every patient record.
        </p>
      </header>

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <article className="rounded-2xl border border-dark-400 bg-dark-200 p-5"><p className="text-sm text-dark-700">Defined roles</p><p className="mt-2 text-3xl font-bold tabular-nums">{CAREPULSE_ROLES.length}</p></article>
        <article className="rounded-2xl border border-dark-400 bg-dark-200 p-5"><p className="text-sm text-dark-700">Permission scopes</p><p className="mt-2 text-3xl font-bold tabular-nums">{permissions.length}</p></article>
        <article className="rounded-2xl border border-dark-400 bg-dark-200 p-5"><p className="text-sm text-dark-700">Assignable role templates</p><p className="mt-2 text-3xl font-bold tabular-nums">{CAREPULSE_ROLES.filter((role) => role.assignable).length}</p></article>
        <article className="rounded-2xl border border-dark-400 bg-dark-200 p-5"><p className="text-sm text-dark-700">Legacy compatibility</p><p className="mt-2 text-lg font-bold text-green-300">Preserved</p><p className="mt-1 text-xs text-dark-600">Existing admin, doctor and patient labels remain valid.</p></article>
      </section>

      <IamRoleManager canManage={getCarePulseRolePermissions(account.labels).has("iam:manage")} />

      <section className="space-y-4">
        <div><h2 className="text-xl font-semibold">Role catalogue</h2><p className="mt-1 text-sm text-dark-700">Role templates and their intended operational boundaries.</p></div>
        {groups.map((group) => (
          <div key={group} className="space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-[0.16em] text-green-300">{group.replaceAll("_", " ")}</h3>
            <div className="grid gap-3 lg:grid-cols-2">
              {CAREPULSE_ROLES.filter((role) => role.category === group).map((role) => (
                <article key={role.id} className="rounded-2xl border border-dark-400 bg-dark-200 p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="font-semibold">{role.label}</h4>
                    <span className={role.assignable ? "rounded-full bg-blue-950 px-2.5 py-1 text-xs text-blue-200" : "rounded-full bg-dark-400 px-2.5 py-1 text-xs text-dark-600"}>{role.assignable ? "Assignable" : ["admin", "super_admin", "doctor", "patient"].includes(role.id) ? "Protected identity" : "Reserved until module is ready"}</span>
                  </div>
                  <p className="mt-2 text-sm leading-6 text-dark-700">{role.description}</p>
                  <div className="mt-4 flex flex-wrap gap-2">
                    {role.permissions.map((permission) => <span key={permission} className="rounded-lg border border-dark-500 px-2.5 py-1 text-[11px] text-dark-600">{permissionLabels[permission] || permission}</span>)}
                    {role.permissions.length === 0 && <span className="text-xs text-dark-600">Uses its dedicated portal authorization model.</span>}
                  </div>
                </article>
              ))}
            </div>
          </div>
        ))}
      </section>

      <section className="overflow-hidden rounded-2xl border border-dark-400 bg-dark-200">
        <div className="border-b border-dark-400 p-5"><h2 className="font-semibold">Permission matrix</h2><p className="mt-1 text-xs text-dark-600">A check indicates that the role definition includes the permission. A check is not a substitute for record-level authorization.</p></div>
        <div className="overflow-x-auto">
          <table className="min-w-[900px] w-full border-collapse text-left text-xs">
            <thead><tr className="border-b border-dark-400"><th className="sticky left-0 bg-dark-200 p-3">Role</th>{permissions.map((permission) => <th key={permission} className="max-w-24 p-3 text-center font-medium text-dark-600">{permissionLabels[permission] || permission}</th>)}</tr></thead>
            <tbody>{CAREPULSE_ROLES.map((role) => <tr key={role.id} className="border-b border-dark-400 last:border-0"><th className="sticky left-0 bg-dark-200 p-3 font-semibold">{role.label}</th>{permissions.map((permission) => <td key={permission} className="p-3 text-center">{role.permissions.includes(permission) ? <span aria-label="Allowed" className="font-bold text-green-300">✓</span> : <span aria-label="Not granted" className="text-dark-500">—</span>}</td>)}</tr>)}</tbody>
          </table>
        </div>
      </section>

      <section role="note" className="rounded-2xl border border-amber-900/70 bg-amber-950/20 p-5">
        <h2 className="font-semibold text-amber-200">Identity-provider activation is a final live-check item</h2>
        <p className="mt-2 text-sm leading-6 text-amber-100/80">
          Role assignment and revocation are implemented through the audited Appwrite user-label workflow and are available to accounts with iam:manage. Before using this in production, verify the runtime API key has users.read and users.write scopes, then test assignment, sign-in, permission denial and revocation with synthetic staff accounts. No user labels have been changed during this code implementation.
        </p>
      </section>
    </main>
  );
}
