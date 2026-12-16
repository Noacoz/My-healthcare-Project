import Link from "next/link";

import { AdminNavigation } from "@/components/admin/AdminNavigation";
import { AdminServiceManager } from "@/components/admin/AdminServiceManager";
import { LogoutButton } from "@/components/LogoutButton";
import { PasskeyModal } from "@/components/PasskeyModal";
import { getAdminServiceCatalog } from "@/lib/actions/catalog.actions";
import { requireAdmin } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function AdminServicesPage() {
  try {
    await requireAdmin();
  } catch {
    return <PasskeyModal />;
  }

  let catalog;

  try {
    catalog = await getAdminServiceCatalog();
  } catch {
    catalog = null;
  }

  return (
    <main className="min-h-screen bg-dark-300 text-white">
      <header className="border-b border-dark-400 bg-dark-200 px-5 py-4 md:px-10">
        <div className="mx-auto flex max-w-7xl flex-col justify-between gap-4 lg:flex-row lg:items-center">
          <Link href="/admin" className="text-xl font-bold tracking-tight">
            Care<span className="text-green-500">Pulse</span>
            <span className="ml-3 text-sm font-normal text-dark-700">Administration</span>
          </Link>
          <div className="flex flex-wrap items-center gap-4">
            <AdminNavigation />
            <LogoutButton />
          </div>
        </div>
      </header>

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
