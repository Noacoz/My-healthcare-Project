import Link from "next/link";

const links = [
  { href: "/admin", label: "Overview" },
  { href: "/admin/appointments", label: "Appointments" },
  { href: "/admin/patients", label: "Patients" },
  { href: "/admin/doctors", label: "Doctors" },
  { href: "/admin/services", label: "Departments & Services" },
  { href: "/admin/reports", label: "Reports" },
];

export function AdminNavigation() {
  const visibleLinks = process.env.TENANT_CONFIG_ENABLED === "true"
    ? [...links, { href: "/admin/settings", label: "Tenant settings" }]
    : links;

  return (
    <nav aria-label="Administration" className="flex flex-wrap items-center gap-2">
      {visibleLinks.map((link) => (
        <Link
          key={link.href}
          href={link.href}
          className="rounded-lg border border-dark-500 px-3 py-2 text-sm font-medium text-dark-700 transition hover:border-green-500 hover:text-white"
        >
          {link.label}
        </Link>
      ))}
    </nav>
  );
}
