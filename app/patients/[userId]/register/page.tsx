import Image from "next/image";
import { redirect } from "next/navigation";

import RegisterForm from "@/components/forms/RegisterForm";
import { getPatient } from "@/lib/actions/patient.actions";
import { requirePatient } from "@/lib/auth";

const Register = async ({ params: { userId } }: SearchParamProps) => {
  const user = await requirePatient().catch(() => redirect("/"));

  if (user.$id !== userId) redirect("/");

  const patient = await getPatient();

  if (patient) redirect("/patients/" + user.$id + "/dashboard");

  return (
    <div className="flex h-screen max-h-screen">
      <section className="remove-scrollbar container">
        <div className="sub-container max-w-[860px] flex-1 flex-col py-10">
          <Image
            src="/assets/icons/logo-full.svg"
            height={1000}
            width={1000}
            alt="CarePulse"
            className="mb-12 h-10 w-fit"
          />

          <RegisterForm
            user={{
              $id: user.$id,
              name: user.name,
              email: user.email,
              phone: user.phone,
            }}
          />

          <p className="copyright py-12">© {new Date().getFullYear()} CarePulse</p>
        </div>
      </section>

      <Image
        src="/assets/images/register-img.png"
        height={1000}
        width={1000}
        alt="Patient registration"
        className="side-img max-w-[390px]"
      />
    </div>
  );
};

export default Register;
