import Image from "next/image";
import Link from "next/link";

import { AuthFrame } from "@/components/auth/AuthFrame";
import { PatientForm } from "@/components/forms/PatientForm";
import { PasskeyModal } from "@/components/PasskeyModal";

const Home = async ({ searchParams }: SearchParamProps) => {
  const resolvedSearchParams = await searchParams;
  const isAdmin = resolvedSearchParams?.admin === "true";
  const authUiV2 = process.env.NEXT_PUBLIC_AUTH_UI_V2 === "true";

  if (authUiV2) {
    return <AuthFrame mode={isAdmin ? "admin" : "patient"}>{isAdmin ? <PasskeyModal variant="night-ward" /> : <PatientForm variant="night-ward" />}</AuthFrame>;
  }

  return (
    <div className="flex h-screen max-h-screen">
      {isAdmin && <PasskeyModal />}
      <section className="remove-scrollbar container my-auto">
        <div className="sub-container max-w-[496px]">
          <Image src="/assets/icons/logo-full.svg" height={1000} width={1000} alt="CarePulse" className="mb-12 h-10 w-fit" />
          <PatientForm />
          <div className="mt-20 flex flex-wrap items-center justify-between gap-4 text-14-regular">
            <p className="text-dark-600">© {new Date().getFullYear()} CarePulse</p>
            <div className="flex items-center gap-5">
              <Link href="/doctor/login" className="text-green-500 hover:text-green-400">Doctor</Link>
              <Link href="/?admin=true" className="text-green-500 hover:text-green-400">Admin</Link>
            </div>
          </div>
        </div>
      </section>
      <Image src="/assets/images/onboarding-img.png" height={1000} width={1000} alt="Patient receiving care" className="side-img max-w-[50%]" />
    </div>
  );
};

export default Home;
