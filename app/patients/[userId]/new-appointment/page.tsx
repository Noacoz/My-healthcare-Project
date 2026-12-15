import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";

import { AppointmentForm } from "@/components/forms/AppointmentForm";
import { getAvailableDoctors } from "@/lib/actions/doctor-directory.actions";
import { getActiveServiceCatalog } from "@/lib/actions/catalog.actions";
import { getPatient } from "@/lib/actions/patient.actions";
import { requirePatient } from "@/lib/auth";

const Appointment = async ({ params: { userId } }: SearchParamProps) => {
  const user = await requirePatient().catch(() => redirect("/"));

  if (user.$id !== userId) redirect("/");

  const patient = await getPatient();

  if (!patient) redirect("/patients/" + user.$id + "/register");

  const [doctorDirectory, serviceCatalog] = await Promise.all([
    getAvailableDoctors(),
    getActiveServiceCatalog(),
  ]);

  return (
    <div className="flex h-screen max-h-screen">
      <section className="remove-scrollbar container my-auto">
        <div className="sub-container max-w-[860px] flex-1 justify-between">
          <Image
            src="/assets/icons/logo-full.svg"
            height={1000}
            width={1000}
            alt="CarePulse"
            className="mb-8 h-10 w-fit"
          />

          <Link
            href={"/patients/" + user.$id + "/dashboard"}
            className="mb-8 inline-flex text-sm font-medium text-green-500 hover:text-green-400"
          >
            ← Back to patient dashboard
          </Link>

          {doctorDirectory.ready && doctorDirectory.doctors.length > 0 ? (
            <AppointmentForm
              userId={user.$id}
              type="create"
              doctors={doctorDirectory.doctors}
              services={serviceCatalog.services as Array<{
                id: string;
                name: string;
                description?: string;
                durationMinutes: number;
                departmentName?: string;
              }>}
            />
          ) : (
            <p role="status" className="mb-6 rounded-lg border border-amber-900/70 bg-amber-950/30 p-4 text-sm leading-6 text-amber-100/80">
              {doctorDirectory.reason || "No active doctors are currently accepting bookings."}
            </p>
          )}

          <p className="copyright mt-10 py-12">© {new Date().getFullYear()} CarePulse</p>
        </div>
      </section>

      <Image
        src="/assets/images/appointment-img.png"
        height={1500}
        width={1500}
        alt="Appointment"
        className="side-img max-w-[390px] bg-bottom"
      />
    </div>
  );
};

export default Appointment;
