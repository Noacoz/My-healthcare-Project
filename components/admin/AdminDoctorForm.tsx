"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { useActionFeedback } from "@/components/feedback/DashboardFeedbackProvider";
import { linkExistingDoctorAccount } from "@/lib/actions/admin.actions";

export function AdminDoctorForm() {
  const router = useRouter();
  const { notify } = useActionFeedback();
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [specialty, setSpecialty] = useState("");
  const [department, setDepartment] = useState("");
  const [licenseNumber, setLicenseNumber] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPending(true);
    setMessage("");
    setError("");

    try {
      const result = await linkExistingDoctorAccount({
        email,
        name,
        specialty,
        department,
        licenseNumber,
      });

      if (!result.success) {
        setError(result.error);
        notify({ variant: "error", title: "Doctor account not linked", message: result.error });
        return;
      }

      setMessage(result.message);
      notify({ variant: "success", title: "Doctor account linked", message: "The verified account has been linked to a clinical profile." });
      setEmail("");
      setName("");
      setSpecialty("");
      setDepartment("");
      setLicenseNumber("");
      router.refresh();
    } catch {
      setError("The doctor profile could not be created.");
      notify({ variant: "error", title: "Doctor account not linked", message: "Please verify the account and try again." });
    } finally {
      setPending(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-4 rounded-2xl border border-dark-400 bg-dark-200 p-5 md:p-6">
      <div>
        <h2 className="text-lg font-semibold">Link an existing Appwrite account</h2>
        <p className="mt-1 text-sm leading-6 text-dark-700">
          The account must already exist, must not be an administrator or patient, and must be verified by your organisation before linking.
        </p>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <label className="space-y-2 text-sm text-dark-700">
          <span>Account email</span>
          <input
            type="email"
            required
            maxLength={255}
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            className="shad-input w-full rounded-lg border p-3"
            placeholder="doctor@clinic.com"
          />
        </label>

        <label className="space-y-2 text-sm text-dark-700">
          <span>Doctor name</span>
          <input
            required
            minLength={2}
            maxLength={100}
            value={name}
            onChange={(event) => setName(event.target.value)}
            className="shad-input w-full rounded-lg border p-3"
            placeholder="Dr. Jane Doe"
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
          />
        </label>

        <label className="space-y-2 text-sm text-dark-700">
          <span>Department (optional)</span>
          <input
            maxLength={100}
            value={department}
            onChange={(event) => setDepartment(event.target.value)}
            className="shad-input w-full rounded-lg border p-3"
            placeholder="Outpatient"
          />
        </label>

        <label className="space-y-2 text-sm text-dark-700 md:col-span-2">
          <span>Professional licence number (optional)</span>
          <input
            maxLength={100}
            value={licenseNumber}
            onChange={(event) => setLicenseNumber(event.target.value)}
            className="shad-input w-full rounded-lg border p-3"
            placeholder="Enter verified licence number"
          />
        </label>
      </div>

      {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
      {message && <p role="status" className="text-sm text-green-400">{message}</p>}

      <button
        type="submit"
        disabled={pending}
        className="rounded-xl bg-green-600 px-5 py-3 text-sm font-semibold text-white transition hover:bg-green-500 disabled:opacity-50"
      >
        {pending ? "Linking account..." : "Link doctor account"}
      </button>
    </form>
  );
}
