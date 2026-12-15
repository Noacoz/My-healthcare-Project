"use client";

import { useState } from "react";

import { getAssignedPatientClinicalContext } from "@/lib/actions/clinical.actions";

type PatientContext = {
  name: string;
  age: number | null;
  gender: string;
  primaryPhysician: string;
  allergies: string;
  currentMedication: string;
  pastMedicalHistory: string;
  familyMedicalHistory: string;
};

export function AssignedPatientClinicalContext({
  appointmentId,
}: {
  appointmentId: string;
}) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [patient, setPatient] = useState<PatientContext | null>(null);
  const [error, setError] = useState("");

  const toggle = async () => {
    if (open) {
      setOpen(false);
      return;
    }

    setOpen(true);

    if (patient || loading) return;

    setLoading(true);
    setError("");

    try {
      const result = await getAssignedPatientClinicalContext(appointmentId);

      if (!result.ready || !result.patient) {
        setError(result.reason || "Patient clinical context is unavailable.");
        return;
      }

      setPatient(result.patient as PatientContext);
    } catch {
      setError("Patient clinical context could not be retrieved.");
    } finally {
      setLoading(false);
    }
  };

  const clinicalValue = (value: string) =>
    value.trim() ? value : "Not recorded in the patient profile.";

  return (
    <section className="rounded-xl border border-dark-500 bg-dark-400">
      <button
        type="button"
        aria-expanded={open}
        onClick={toggle}
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left"
      >
        <span>
          <span className="block text-sm font-semibold">Patient clinical context</span>
          <span className="mt-1 block text-xs text-dark-600">
            Allergies, medications and recorded medical history
          </span>
        </span>
        <span className="shrink-0 text-xs font-semibold text-green-300">
          {loading ? "Loading..." : open ? "Hide details" : "Review"}
        </span>
      </button>

      {open && (
        <div className="space-y-4 border-t border-dark-500 p-4">
          {loading ? (
            <p role="status" className="text-sm text-dark-700">
              Loading patient context...
            </p>
          ) : error ? (
            <p role="alert" className="text-sm leading-5 text-amber-200">
              {error}
            </p>
          ) : patient ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-semibold">{patient.name}</h3>
                  <p className="mt-1 text-xs text-dark-600">
                    {patient.age === null ? "Age not recorded" : patient.age + " years"}
                    {patient.gender ? " · " + patient.gender : ""}
                  </p>
                </div>
                {patient.primaryPhysician && (
                  <p className="text-xs text-dark-600">
                    Primary physician: {patient.primaryPhysician}
                  </p>
                )}
              </div>

              <div className="grid gap-3 md:grid-cols-2">
                <article className="rounded-lg border border-red-900/70 bg-red-950/20 p-3">
                  <h4 className="text-xs font-semibold uppercase tracking-wide text-red-200">
                    Allergies
                  </h4>
                  <p className="mt-2 whitespace-pre-wrap text-sm leading-5 text-white">
                    {clinicalValue(patient.allergies)}
                  </p>
                </article>

                <article className="rounded-lg border border-dark-500 bg-dark-300 p-3">
                  <h4 className="text-xs font-semibold uppercase tracking-wide text-dark-600">
                    Current medication
                  </h4>
                  <p className="mt-2 whitespace-pre-wrap text-sm leading-5 text-white">
                    {clinicalValue(patient.currentMedication)}
                  </p>
                </article>

                <article className="rounded-lg border border-dark-500 bg-dark-300 p-3">
                  <h4 className="text-xs font-semibold uppercase tracking-wide text-dark-600">
                    Past medical history
                  </h4>
                  <p className="mt-2 whitespace-pre-wrap text-sm leading-5 text-white">
                    {clinicalValue(patient.pastMedicalHistory)}
                  </p>
                </article>

                <article className="rounded-lg border border-dark-500 bg-dark-300 p-3">
                  <h4 className="text-xs font-semibold uppercase tracking-wide text-dark-600">
                    Family medical history
                  </h4>
                  <p className="mt-2 whitespace-pre-wrap text-sm leading-5 text-white">
                    {clinicalValue(patient.familyMedicalHistory)}
                  </p>
                </article>
              </div>

              <p className="text-xs leading-5 text-dark-600">
                This summary is loaded from the assigned patient record. Missing information is shown as not recorded; it should not be treated as a negative clinical finding.
              </p>
            </>
          ) : (
            <p role="status" className="text-sm text-dark-700">
              No patient context is available.
            </p>
          )}
        </div>
      )}
    </section>
  );
}
