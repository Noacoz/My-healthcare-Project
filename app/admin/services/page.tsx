
import { AdminServiceManager } from "@/components/admin/AdminServiceManager";
import { PasskeyModal } from "@/components/PasskeyModal";
import { getAdminServiceCatalog } from "@/lib/actions/catalog.actions";
import { requireAdminPermission } from "@/lib/auth";
import { getCarePulseRolePermissions } from "@/lib/iam";

export const dynamic = "force-dynamic";

export default async function AdminServicesPage() {
  const account = await requireAdminPermission("departments:read").catch(() => null);
  if (!account) return <PasskeyModal />;
  const canManageDepartments = getCarePulseRolePermissions(account.labels).has("departments:manage");

  let catalog;

  try {
    catalog = await getAdminServiceCatalog();
  } catch {
    catalog = null;
  }

  return (
    <main className="min-h-screen bg-dark-300 text-white">
      <div className="mx-auto max-w-7xl space-y-8 px-5 py-8 md:p-10">
        <section>
          <p className="text-sm font-medium uppercase tracking-[0.18em] text-green-400">Administration</p>
          <h1 className="mt-2 text-3xl font-bold">Departments and services</h1>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-dark-700">
            Configure clinic departments and the services patients can request when booking appointments.
          </p>
        </section>

        {catalog ? (
          <AdminServiceManager
            departments={catalog.departments as unknown as Array<{
              $id: string;
              name: string;
              slug: string;
              description?: string;
              isActive: boolean;
            }>}
            canManage={canManageDepartments}
            services={catalog.services as unknown as Array<{
              $id: string;
              departmentId: string;
              name: string;
              description?: string;
              durationMinutes: number;
              isActive: boolean;
            }>}
          />
        ) : (
          <section role="status" className="rounded-2xl border border-amber-900/70 bg-amber-950/30 p-5">
            <h2 className="font-semibold text-amber-200">Service catalogue not provisioned</h2>
            <p className="mt-2 text-sm leading-6 text-amber-100/80">
              The department and service tables are added by the manual Appwrite operations migration. Complete a backup and schema review before running the provisioning script.
            </p>
          </section>
        )}
      </div>
    </main>
  );
}
