"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { useActionFeedback } from "@/components/feedback/DashboardFeedbackProvider";
import { updatePatientProfileDetails } from "@/lib/actions/patient.actions";

type DoctorOption = {
  name: string;
  image: string;
  specialty?: string;
  department?: string;
};

type PatientProfile = {
  name: string;
  email: string;
  phone: string;
  address: string;
  occupation: string;
  emergencyContactName: string;
  emergencyContactNumber: string;
  primaryPhysician: string;
};

export function PatientProfileEditor({
  patient,
  doctors,
  doctorDirectoryReady,
}: {
  patient: PatientProfile;
  doctors: DoctorOption[];
  doctorDirectoryReady: boolean;
}) {
  const router = useRouter();
  const { notify } = useActionFeedback();
  const [editing, setEditing] = useState(false);
  const [address, setAddress] = useState(patient.address || "");
  const [occupation, setOccupation] = useState(patient.occupation || "");
  const [emergencyContactName, setEmergencyContactName] = useState(
    patient.emergencyContactName || ""
  );
  const [emergencyContactNumber, setEmergencyContactNumber] = useState(
    patient.emergencyContactNumber || ""
  );
  const [primaryPhysician, setPrimaryPhysician] = useState(
    patient.primaryPhysician || ""
  );
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const beginEditing = () => {
    setAddress(patient.address || "");
    setOccupation(patient.occupation || "");
    setEmergencyContactName(patient.emergencyContactName || "");
    setEmergencyContactNumber(patient.emergencyContactNumber || "");
    setPrimaryPhysician(patient.primaryPhysician || "");
    setError("");
    setMessage("");
    setEditing(true);
  };

  const cancelEditing = () => {
    setEditing(false);
    setError("");
    setAddress(patient.address || "");
    setOccupation(patient.occupation || "");
    setEmergencyContactName(patient.emergencyContactName || "");
    setEmergencyContactNumber(patient.emergencyContactNumber || "");
    setPrimaryPhysician(patient.primaryPhysician || "");
  };

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPending(true);
    setError("");
    setMessage("");

    try {
      const result = await updatePatientProfileDetails({
        address,
        occupation,
        emergencyContactName,
        emergencyContactNumber,
        primaryPhysician,
      });

      if (!result.success) {
        setError(result.error);
        notify({ variant: "error", title: "Profile not updated", message: result.error });
        return;
      }

      setMessage("Your profile details have been updated.");
      notify({ variant: "success", title: "Profile updated", message: "Your patient profile details have been saved." });
      setEditing(false);
      router.refresh();
    } catch {
      setError("Your profile could not be updated. Please try again.");
      notify({ variant: "error", title: "Profile not updated", message: "Please try again." });
    } finally {
      setPending(false);
    }
  };

  const physicianOptionExists = doctors.some(
    (doctor) => doctor.name === primaryPhysician
  );

  return (
    <section id="profile" className="rounded-2xl border border-dark-400 bg-dark-200 p-5 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold">My profile</h2>
          <p className="mt-1 text-xs text-dark-600">
            Your identity details remain linked to your verified sign-in account.
          </p>
        </div>
        {!editing && (
          <button
            type="button"
            onClick={beginEditing}
            className="rounded-lg border border-dark-500 px-3 py-2 text-xs font-semibold text-green-300 transition hover:border-green-500"
          >
            Edit profile
          </button>
        )}
      </div>

      <dl className="mt-5 grid gap-4 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-dark-700">Full name</dt>
          <dd className="mt-1 font-medium">{patient.name}</dd>
        </div>
        <div>
          <dt className="text-dark-700">Email address</dt>
          <dd className="mt-1 break-all font-medium">{patient.email}</dd>
        </div>
        <div>
          <dt className="text-dark-700">Phone number</dt>
          <dd className="mt-1 font-medium">{patient.phone}</dd>
        </div>
        {!editing && (
          <>
            <div>
              <dt className="text-dark-700">Primary physician</dt>
              <dd className="mt-1 font-medium">{patient.primaryPhysician}</dd>
            </div>
            <div>
              <dt className="text-dark-700">Address</dt>
              <dd className="mt-1 whitespace-pre-wrap font-medium">
                {patient.address || "Not recorded"}
              </dd>
            </div>
            <div>
              <dt className="text-dark-700">Occupation</dt>
              <dd className="mt-1 font-medium">{patient.occupation || "Not recorded"}</dd>
            </div>
            <div>
              <dt className="text-dark-700">Emergency contact</dt>
              <dd className="mt-1 font-medium">
                {patient.emergencyContactName || "Not recorded"}
                {patient.emergencyContactNumber
                  ? " · " + patient.emergencyContactNumber
                  : ""}
              </dd>
            </div>
          </>
        )}
      </dl>

      {editing && (
        <form onSubmit={submit} className="mt-6 space-y-4 border-t border-dark-400 pt-5">
          <label className="block space-y-2 text-sm text-dark-700">
            <span>Home address</span>
            <textarea
              required
              minLength={5}
              maxLength={500}
              rows={3}
              value={address}
              onChange={(event) => setAddress(event.target.value)}
              className="shad-textArea w-full rounded-lg border p-3"
            />
          </label>

          <label className="block space-y-2 text-sm text-dark-700">
            <span>Occupation</span>
            <input
              maxLength={100}
              value={occupation}
              onChange={(event) => setOccupation(event.target.value)}
              className="shad-input w-full rounded-lg border p-3"
            />
          </label>

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block space-y-2 text-sm text-dark-700">
              <span>Emergency contact name</span>
              <input
                required
                minLength={2}
                maxLength={50}
                value={emergencyContactName}
                onChange={(event) => setEmergencyContactName(event.target.value)}
                className="shad-input w-full rounded-lg border p-3"
              />
            </label>

            <label className="block space-y-2 text-sm text-dark-700">
              <span>Emergency contact number</span>
              <input
                type="tel"
                required
                minLength={11}
                maxLength={16}
                pattern="\+\d{10,15}"
                value={emergencyContactNumber}
                onChange={(event) => setEmergencyContactNumber(event.target.value)}
                className="shad-input w-full rounded-lg border p-3"
                placeholder="+254..."
              />
            </label>
          </div>

          <label className="block space-y-2 text-sm text-dark-700">
            <span>Primary physician</span>
            <select
              required
              value={primaryPhysician}
              onChange={(event) => setPrimaryPhysician(event.target.value)}
              disabled={!doctorDirectoryReady || doctors.length === 0}
              className="shad-input w-full rounded-lg border p-3 disabled:opacity-60"
            >
              {!physicianOptionExists && primaryPhysician && (
                <option value={primaryPhysician}>{primaryPhysician} (current)</option>
              )}
              {doctors.map((doctor) => (
                <option key={doctor.name} value={doctor.name}>
                  {doctor.name}
                  {doctor.specialty ? " · " + doctor.specialty : ""}
                </option>
              ))}
            </select>
            {!doctorDirectoryReady && (
              <p className="text-xs leading-5 text-amber-300">
                The doctor directory is not available, so your current physician cannot be changed right now.
              </p>
            )}
            {doctorDirectoryReady && doctors.length === 0 && (
              <p className="text-xs leading-5 text-amber-300">
                There are no active doctors available for reassignment.
              </p>
            )}
          </label>

          <p className="text-xs leading-5 text-dark-600">
            Your verified name, email, phone number, medical consent choices and identification documents cannot be changed from this form.
          </p>

          {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
          {message && <p role="status" className="text-sm text-green-400">{message}</p>}

          <div className="flex flex-wrap gap-2">
            <button
              type="submit"
              disabled={pending}
              className="rounded-lg bg-green-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
            >
              {pending ? "Saving..." : "Save profile"}
            </button>
            <button
              type="button"
              onClick={cancelEditing}
              disabled={pending}
              className="rounded-lg border border-dark-500 px-4 py-2 text-sm font-medium text-dark-700 disabled:opacity-50"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {!editing && message && (
        <p role="status" className="mt-4 text-sm text-green-400">{message}</p>
      )}
    </section>
  );
}
