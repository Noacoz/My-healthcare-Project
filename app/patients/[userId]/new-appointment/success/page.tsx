import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";

import { Button } from "@/components/ui/button";
import { Doctors } from "@/constants";
import { getAppointment } from "@/lib/actions/appointment.actions";
import { getClinicSchedulingRules } from "@/lib/clinic-scheduling-rules";
import { formatDateTime } from "@/lib/utils";

const RequestSuccess = async ({
  searchParams,
  params,
}: SearchParamProps) => {
  const [{ userId }, resolvedSearchParams] = await Promise.all([
    params,
    searchParams,
  ]);
  const rawAppointmentId = resolvedSearchParams?.appointmentId;
  const appointmentId =
    typeof rawAppointmentId === "string" ? rawAppointmentId : "";

  if (!appointmentId) {
    redirect("/patients/" + encodeURIComponent(userId) + "/new-appointment");
  }

  const appointment = await getAppointment(appointmentId);

  if (!appointment || appointment.userId !== userId) {
    redirect("/");
  }

  const schedulingRules = await getClinicSchedulingRules();
  const doctor = Doctors.find(
    (item) => item.name === appointment.primaryPhysician
  );

  return (
    <div className="flex h-screen max-h-screen px-[5%]">
      <div className="success-img">
        <Link href="/">
          <Image
            src="/assets/icons/logo-full.svg"
            height={1000}
            width={1000}
            alt="CarePulse"
            className="h-10 w-fit"
          />
        </Link>

        <section className="flex flex-col items-center">
          <Image
            src="/assets/gifs/success.gif"
            height={300}
            width={280}
            alt="Success"
          />
          <h2 className="header mb-6 max-w-[600px] text-center">
            Your <span className="text-green-500">appointment request</span> has
            been successfully submitted!
          </h2>
          <p>We&apos;ll be in touch shortly to confirm.</p>
        </section>

        <section className="request-details">
          <p>Requested appointment details:</p>

          {doctor && (
            <div className="flex items-center gap-3">
              <Image
                src={doctor.image}
                alt={doctor.name}
                width={100}
                height={100}
                className="size-6"
              />
              <p className="whitespace-nowrap">Dr. {doctor.name}</p>
            </div>
          )}

          <div className="flex gap-2">
            <Image
              src="/assets/icons/calendar.svg"
              height={24}
              width={24}
              alt="Calendar"
            />
            <p>{formatDateTime(appointment.schedule, schedulingRules.timezone).dateTime}</p>
          </div>
        </section>

        <div className="flex flex-wrap items-center justify-center gap-3">
          <Button variant="outline" className="shad-primary-btn" asChild>
            <Link href={"/patients/" + encodeURIComponent(userId) + "/dashboard"}>
              Go to dashboard
            </Link>
          </Button>
          <Button variant="outline" className="shad-gray-btn" asChild>
            <Link href={"/patients/" + encodeURIComponent(userId) + "/new-appointment"}>
              Request another appointment
            </Link>
          </Button>
        </div>

        <p className="copyright">© {new Date().getFullYear()} CarePulse</p>
      </div>
    </div>
  );
};

export default RequestSuccess;
