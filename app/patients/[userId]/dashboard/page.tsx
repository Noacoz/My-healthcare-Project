import Link from "next/link";
import { redirect } from "next/navigation";

import { LogoutButton } from "@/components/LogoutButton";
import { PatientAppointmentControls } from "@/components/PatientAppointmentControls";
import { StatusBadge } from "@/components/StatusBadge";
import { getPatientPortalData } from "@/lib/actions/portal.actions";
import { requirePatient } from "@/lib/auth";
import { formatDateTime } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function PatientDashboard({
  params: { userId },
}: SearchParamProps) {
  const account = await requirePatient().catch(() => redirect("/"));

  if (account.$id !== userId) redirect("/");

  const data = await getPatientPortalData();

  if (!data.patient) {
    redirect("/patients/" + account.$id + "/register");
  }

  const appointments = data.appointments as Array<{
    $id: string;
    schedule: string | Date;
    status: Status;
    primaryPhysician: string;
    reason: string;
    cancellationReason?: string;
  }>;

  const upcomingCount = appointments.filter((appointment) => {
    return (
      new Date(String(appointment.schedule)).getTime() >= Date.now() &&
      appointment.status !== "cancelled"
    );
  }).length;

  const activeCount = appointments.filter((appointment) => {
    return appointment.status === "pending" || appointment.status === "scheduled";
  }).length;

  return (
    <main className="min-h-screen bg-dark-300 text-white">
      <header className="sticky top-0 z-20 border-b border-dark-400 bg-dark-300/95 px-5 py-4 backdrop-blur md:px-10">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4">
          <Link href="/" className="text-xl font-bold tracking-tight">
            Care<span className="text-green-500">Pulse</span>
          </Link>
          <nav className="hidden items-center gap-6 text-sm text-dark-700 md:flex">
            <a href="#overview" className="hover:text-white">Overview</a>
            <a href="#appointments" className="hover:text-white">Appointments</a>
            <a href="#profile" className="hover:text-white">My profile</a>
          </nav>
          <LogoutButton />
        </div>
      </header>

      <div className="mx-auto max-w-7xl space-y-8 px-5 py-8 md:px-10 md:py-10">
        <section id="overview" className="flex flex-col justify-between gap-5 md:flex-row md:items-end">
          <div>
            <p className="mb-2 text-sm font-medium uppercase tracking-[0.18em] text-green-400">
              Patient portal
            </p>
            <h1 className="text-3xl font-bold tracking-tight md:text-4xl">
              Welcome back, {data.account.name || "there"}
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-dark-700">
              Keep track of your care, appointments and personal details in one place.
            </p>
          </div>
          <Link
            href={"/patients/" + account.$id + "/new-appointment"}
            className="inline-flex items-center justify-center rounded-xl bg-green-600 px-5 py-3 text-sm font-semibold text-white transition hover:bg-green-500"
          >
            Book an appointment
          </Link>
        </section>

        {!data.ready && (
          <section
            role="status"
            className="rounded-2xl border border-amber-900/70 bg-amber-950/30 p-5"
          >
            <h2 className="font-semibold text-amber-200">
              Appointment data setup required
            </h2>
            <p className="mt-2 text-sm leading-6 text-amber-100/80">
              {data.reason}
            </p>
          </section>
        )}

        <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          <article className="rounded-2xl border border-dark-400 bg-dark-200 p-5">
            <p className="text-sm text-dark-700">All appointments</p>
            <p className="mt-3 text-3xl font-bold tabular-nums">{data.totalAppointments}</p>
            <p className="mt-2 text-xs text-dark-700">Requests and confirmed visits</p>
          </article>
          <article className="rounded-2xl border border-dark-400 bg-dark-200 p-5">
            <p className="text-sm text-dark-700">Upcoming appointments</p>
            <p className="mt-3 text-3xl font-bold tabular-nums">{upcomingCount}</p>
            <p className="mt-2 text-xs text-dark-700">Future visits not cancelled</p>
          </article>
          <article className="rounded-2xl border border-dark-400 bg-dark-200 p-5">
            <p className="text-sm text-dark-700">Awaiting or confirmed</p>
            <p className="mt-3 text-3xl font-bold tabular-nums">{activeCount}</p>
            <p className="mt-2 text-xs text-dark-700">Pending and scheduled requests</p>
          </article>
        </section>

        <section className="grid gap-6 xl:grid-cols-[minmax(0,1.6fr)_minmax(280px,0.8fr)]">
          <div id="appointments" className="rounded-2xl border border-dark-400 bg-dark-200 p-5 md:p-6">
            <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-xl font-semibold">Your appointments</h2>
                <p className="mt-1 text-sm text-dark-700">Your latest appointment activity.</p>
              </div>
              <Link
                href={"/patients/" + account.$id + "/new-appointment"}
                className="text-sm font-semibold text-green-400 hover:text-green-300"
              >
                Request a visit
              </Link>
            </div>

            {!data.ready ? (
              <div className="rounded-xl border border-dashed border-dark-500 px-5 py-10 text-center">
                <h3 className="font-semibold">Appointment list unavailable</h3>
                <p className="mt-2 text-sm text-dark-700">
                  Your profile is available, but appointment listing cannot be confirmed until the required index is ready.
                </p>
              </div>
            ) : appointments.length === 0 ? (
              <div className="rounded-xl border border-dashed border-dark-500 px-5 py-10 text-center">
                <h3 className="font-semibold">No appointments yet</h3>
                <p className="mt-2 text-sm text-dark-700">
                  Book your first visit and it will appear here.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {appointments.map((appointment) => {
                  const editable =
                    (appointment.status === "pending" || appointment.status === "scheduled") &&
                    new Date(String(appointment.schedule)).getTime() > Date.now();

                  return (
                    <article key={appointment.$id} className="rounded-xl border border-dark-400 bg-dark-300 p-4">
                      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
                        <div className="space-y-2">
                          <div className="flex flex-wrap items-center gap-3">
                            <h3 className="font-semibold">Dr. {appointment.primaryPhysician}</h3>
                            <StatusBadge status={appointment.status} />
                          </div>
                          <p className="text-sm text-dark-700">{formatDateTime(appointment.schedule).dateTime}</p>
                          <p className="text-sm leading-6 text-white">{appointment.reason}</p>
                          {appointment.cancellationReason && (
                            <p className="text-sm text-red-300">
                              Cancellation reason: {appointment.cancellationReason}
                            </p>
                          )}
                        </div>
                      </div>
                      {editable && <PatientAppointmentControls appointmentId={appointment.$id} />}
                    </article>
                  );
                })}
              </div>
            )}
          </div>

          <aside className="space-y-6">
            <section id="profile" className="rounded-2xl border border-dark-400 bg-dark-200 p-5 md:p-6">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-xl font-semibold">My profile</h2>
                <span className="rounded-full bg-green-950 px-3 py-1 text-xs font-medium text-green-300">
                  Registered
                </span>
              </div>
              <dl className="mt-5 space-y-4 text-sm">
                <div>
                  <dt className="text-dark-700">Full name</dt>
                  <dd className="mt-1 font-medium">{data.patient.name}</dd>
                </div>
                <div>
                  <dt className="text-dark-700">Email address</dt>
                  <dd className="mt-1 break-all font-medium">{data.patient.email}</dd>
                </div>
                <div>
                  <dt className="text-dark-700">Phone number</dt>
                  <dd className="mt-1 font-medium">{data.patient.phone}</dd>
                </div>
                <div>
                  <dt className="text-dark-700">Primary physician</dt>
                  <dd className="mt-1 font-medium">{data.patient.primaryPhysician}</dd>
                </div>
              </dl>
            </section>

            <section className="rounded-2xl border border-dark-400 bg-dark-200 p-5 md:p-6">
              <h2 className="text-lg font-semibold">Need help?</h2>
              <p className="mt-2 text-sm leading-6 text-dark-700">
                Contact your care team for questions about your appointments or registration details.
              </p>
              <p className="mt-4 text-xs leading-5 text-dark-600">
                Medical records, prescriptions and secure messaging will appear here once the corresponding protected Appwrite tables are installed.
              </p>
            </section>
          </aside>
        </section>
      </div>
    </main>
  );
}
