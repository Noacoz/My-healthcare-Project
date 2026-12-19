import Image from "next/image";
import { redirect } from "next/navigation";

import { AuthFrame } from "@/components/auth/AuthFrame";
import RegisterForm from "@/components/forms/RegisterForm";
import { getAvailableDoctors } from "@/lib/actions/doctor-directory.actions";
import { getPatient } from "@/lib/actions/patient.actions";
import { requirePatient } from "@/lib/auth";

const Register = async ({ params }: SearchParamProps) => {
  const { userId } = await params;
  const user = await requirePatient().catch(() => redirect("/"));
  if (user.$id !== userId) redirect("/");
  const patient = await getPatient();
  if (patient) redirect("/patients/" + user.$id + "/dashboard");

  const doctorDirectory = await getAvailableDoctors();
  const registrationForm = doctorDirectory.ready && doctorDirectory.doctors.length > 0 ? (
    <RegisterForm
      user={{ $id: user.$id, name: user.name, email: user.email, phone: user.phone }}
      doctors={doctorDirectory.doctors}
      variant={process.env.NEXT_PUBLIC_AUTH_UI_V2 === "true" ? "night-ward" : "legacy"}
    />
  ) : (
    <p role="status" className="mb-6 rounded-lg border border-amber-900/70 bg-amber-950/30 p-4 text-sm leading-6 text-amber-100/80">
      {doctorDirectory.reason || "No active doctors are available for registration yet. Please contact the clinic."}
    </p>
  );

  if (process.env.NEXT_PUBLIC_AUTH_UI_V2 === "true") {
    return <AuthFrame mode="registration" wide>{registrationForm}</AuthFrame>;
  }

  return (
    <div className="flex h-screen max-h-screen">
      <section className="remove-scrollbar container">
        <div className="sub-container max-w-[860px] flex-1 flex-col py-10">
          <Image src="/assets/icons/logo-full.svg" height={1000} width={1000} alt="CarePulse" className="mb-12 h-10 w-fit" />
          {registrationForm}
          <p className="copyright py-12">© {new Date().getFullYear()} CarePulse</p>
        </div>
      </section>
      <Image src="/assets/images/register-img.png" height={1000} width={1000} alt="Patient registration" className="side-img max-w-[390px]" />
    </div>
  );
};

export default Register;
