"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { updateDoctorProfessionalProfile } from "@/lib/actions/admin.actions";

type DoctorIdentity = {
  $id: string;
  name: string;
  specialty: string;
  department?: string;
  licenseNumber?: string;
};

export function AdminDoctorProfileEditor({ doctor }: { doctor: DoctorIdentity }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(doctor.name);
  const [specialty, setSpecialty] = useState(doctor.specialty);
  const [department, setDepartment] = useState(doctor.department || "");
  const [licenseNumber, setLicenseNumber] = useState(doctor.licenseNumber || "");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [warning, setWarning] = useState("");

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPending(true);
    setError("");
    setMessage("");
    setWarning("");

    try {
      const result = await updateDoctorProfessionalProfile(doctor.$id, {
        name,
        specialty,
        department,
        licenseNumber,
      });

      if (!result.success) {
        setError(result.error);
        return;
      }

      setMessage(result.message);
      setWarning(result.warning || "");
      router.refresh();
    } catch {
      setError("The doctor profile could not be corrected. Refresh and try again.");
    } finally {
      setPending(false);
    }
  };

  return (
    <section className="space-y-2">
      <button
        type="button"
        onClick={() => {
          setOpen(value => !value);
          setError("");
          setMessage("");
          setWarning("");
        }}
        aria-expanded={open}
        className="rounded-lg border border-dark-500 px-3 py-2 text-xs font-semibold text-green-300 transition hover:bg-dark-300"
      >
        {open ? "Close identity editor" : "Edit professional identity"}
      </button>

      {open && (
        <form onSubmit={submit} aria-busy={pending} className="grid gap-3 rounded-xl border border-dark-500 bg-dark-300 p-4">
          <label className="space-y-1 text-xs text-dark-700">
            <span>Professional name</span>
            <input required minLength={2} maxLength={100} value={name} onChange={event => setName(event.target.value)} className="shad-input w-full rounded-lg border p-2 text-sm" />
          </label>
          <label className="space-y-1 text-xs text-dark-700">
            <span>Specialty</span>
            <input required minLength={2} maxLength={100} value={specialty} onChange={event => setSpecialty(event.target.value)} className="shad-input w-full rounded-lg border p-2 text-sm" />
          </label>
          <label className="space-y-1 text-xs text-dark-700">
            <span>Department</span>
            <input maxLength={100} value={department} onChange={event => setDepartment(event.target.value)} className="shad-input w-full rounded-lg border p-2 text-sm" />
          </label>
          <label className="space-y-1 text-xs text-dark-700">
            <span>Professional licence number</span>
            <input maxLength={100} value={licenseNumber} onChange={event => setLicenseNumber(event.target.value)} className="shad-input w-full rounded-lg border p-2 text-sm" />
          </label>
          {error && <p role="alert" className="text-xs text-red-400">{error}</p>}
          {message && <p role="status" className="text-xs text-green-400">{message}</p>}
          {warning && <p role="status" className="text-xs text-amber-300">{warning}</p>}
          <button
            type="submit"
            disabled={pending}
            className="rounded-lg bg-green-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-green-500 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {pending ? "Saving..." : "Save verified details"}
          </button>
        </form>
      )}
    </section>
  );
}
