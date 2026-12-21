"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { useActionFeedback } from "@/components/feedback/DashboardFeedbackProvider";
import {
  createMyDoctorProfile,
  updateMyDoctorProfile,
} from "@/lib/actions/doctor-profile.actions";

type DoctorProfile = {
  $id: string;
  name: string;
  email: string;
  phone?: string;
  specialty: string;
  department?: string;
  licenseNumber?: string;
  isActive: boolean;
};

export function DoctorProfileForm({
  profile,
}: {
  profile: DoctorProfile | null;
}) {
  const router = useRouter();
  const { notify } = useActionFeedback();
  const [name, setName] = useState(profile?.name || "");
  const [phone, setPhone] = useState(profile?.phone || "");
  const [specialty, setSpecialty] = useState(profile?.specialty || "");
  const [department, setDepartment] = useState(profile?.department || "");
  const [licenseNumber, setLicenseNumber] = useState(profile?.licenseNumber || "");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPending(true);
    setError("");
    setMessage("");

    const values = { name, phone, specialty, department, licenseNumber };

    try {
      const result = profile
        ? await updateMyDoctorProfile({ phone })
        : await createMyDoctorProfile(values);

      if (!result.success) {
        setError(result.error);
        notify({ variant: "error", title: "Doctor profile not saved", message: result.error });
        return;
      }

      setMessage(result.message);
      notify({ variant: "success", title: profile ? "Contact details saved" : "Profile submitted for review", message: result.message });
      router.refresh();
    } catch {
      setError("Your doctor profile could not be saved. Please try again.");
      notify({ variant: "error", title: "Doctor profile not saved", message: "Please try again." });
    } finally {
      setPending(false);
    }
  };

  return (
    <section className="space-y-6 rounded-2xl border border-dark-400 bg-dark-200 p-5 md:p-7">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold">Professional profile</h2>
          <p className="mt-1 text-sm leading-6 text-dark-700">
            Keep your clinical identity and contact details up to date.
          </p>
        </div>
        {profile && (
          <span className={
            profile.isActive
              ? "rounded-full bg-green-950 px-3 py-1 text-xs font-semibold text-green-300"
              : "rounded-full bg-amber-950 px-3 py-1 text-xs font-semibold text-amber-200"
          }>
            {profile.isActive ? "Active profile" : "Pending administrator approval"}
          </span>
        )}
      </div>

      {profile && (
        <div className="rounded-xl border border-dark-500 bg-dark-300 p-4">
          <p className="text-sm leading-6 text-dark-700">
            Professional name, specialty, department and licence number are controlled by clinic administrator review. This form can update your contact phone only; contact the clinic administrator to request a professional identity or credential correction.
          </p>
        </div>
      )}

      {profile && (
        <div className="rounded-xl border border-dark-500 bg-dark-300 p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-dark-600">Verified account email</p>
          <p className="mt-1 break-all text-sm text-white">{profile.email}</p>
          {!profile.isActive && (
            <p className="mt-3 text-sm leading-6 text-amber-100/80">
              Your profile is saved but clinical access remains disabled until an administrator reviews and activates it. You cannot activate your own profile.
            </p>
          )}
        </div>
      )}

      <form onSubmit={submit} className="grid gap-4 md:grid-cols-2">
        <label className="space-y-2 text-sm text-dark-700">
          <span>Full professional name</span>
          <input
            required
            minLength={2}
            maxLength={100}
            value={name}
            onChange={(event) => setName(event.target.value)}
            className="shad-input w-full rounded-lg border p-3"
            placeholder="Dr. Jane Doe"
            readOnly={Boolean(profile)}
            />
        </label>

        <label className="space-y-2 text-sm text-dark-700">
          <span>Phone number</span>
          <input
            type="tel"
            maxLength={20}
            value={phone}
            onChange={(event) => setPhone(event.target.value)}
            className="shad-input w-full rounded-lg border p-3"
            placeholder="+254..."
          />
        </label>

        <label className="space-y-2 text-sm text-dark-700">
          <span>Specialty</span>
          <input
            required
            minLength={2}
            maxLength={100}
            value={specialty}
            onChange={(event) => setSpecialty(event.target.value)}
            className="shad-input w-full rounded-lg border p-3"
            placeholder="Family medicine"
            readOnly={Boolean(profile)}
            />
        </label>

        <label className="space-y-2 text-sm text-dark-700">
          <span>Department</span>
          <input
            maxLength={100}
            value={department}
            onChange={(event) => setDepartment(event.target.value)}
            className="shad-input w-full rounded-lg border p-3"
            placeholder="Outpatient"
            readOnly={Boolean(profile)}
            />
        </label>

        <label className="space-y-2 text-sm text-dark-700 md:col-span-2">
          <span>Professional licence number</span>
          <input
            maxLength={100}
            value={licenseNumber}
            onChange={(event) => setLicenseNumber(event.target.value)}
            className="shad-input w-full rounded-lg border p-3"
            placeholder="Enter your verified licence number"
            readOnly={Boolean(profile)}
            />
          <span className="block text-xs text-dark-600">
            Enter accurate professional details. The clinic must verify credentials before activation.
          </span>
        </label>

        {error && <p role="alert" className="text-sm text-red-400 md:col-span-2">{error}</p>}
        {message && <p role="status" className="text-sm text-green-400 md:col-span-2">{message}</p>}

        <div className="md:col-span-2">
          <button
            type="submit"
            disabled={pending}
            className="rounded-xl bg-green-600 px-5 py-3 text-sm font-semibold text-white transition hover:bg-green-500 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {pending ? "Saving profile..." : profile ? "Save contact details" : "Submit profile for review"}
          </button>
        </div>
      </form>
    </section>
  );
}
