"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { MedicalRecordUploadForm } from "@/components/MedicalRecordUploadForm";
import {
  createClinicalNote,
  createPrescription,
} from "@/lib/actions/clinical.actions";

export function DoctorEncounterForms({
  appointmentId,
}: {
  appointmentId: string;
}) {
  const router = useRouter();
  const [notePending, setNotePending] = useState(false);
  const [prescriptionPending, setPrescriptionPending] = useState(false);
  const [noteMessage, setNoteMessage] = useState("");
  const [prescriptionMessage, setPrescriptionMessage] = useState("");
  const [error, setError] = useState("");

  const submitNote = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setNotePending(true);
    setError("");
    setNoteMessage("");
    const formElement = event.currentTarget;

    try {
      const form = new FormData(formElement);
      const result = await createClinicalNote({
        appointmentId,
        diagnosis: String(form.get("diagnosis") || ""),
        clinicalNotes: String(form.get("clinicalNotes") || ""),
        assessment: String(form.get("assessment") || ""),
        treatmentPlan: String(form.get("treatmentPlan") || ""),
        followUpInstructions: String(form.get("followUpInstructions") || ""),
      });

      if (!result.success) {
        setError(result.error);
        return;
      }

      setNoteMessage("Signed clinical note saved.");
      formElement.reset();
      router.refresh();
    } catch {
      setError("The clinical note could not be saved.");
    } finally {
      setNotePending(false);
    }
  };

  const submitPrescription = async (
    event: React.FormEvent<HTMLFormElement>
  ) => {
    event.preventDefault();
    setPrescriptionPending(true);
    setError("");
    setPrescriptionMessage("");
    const formElement = event.currentTarget;

    try {
      const form = new FormData(formElement);
      const result = await createPrescription({
        appointmentId,
        medicationName: String(form.get("medicationName") || ""),
        strength: String(form.get("strength") || ""),
        dosage: String(form.get("dosage") || ""),
        route: String(form.get("route") || ""),
        frequency: String(form.get("frequency") || ""),
        duration: String(form.get("duration") || ""),
        quantity: String(form.get("quantity") || ""),
        refills: Number(form.get("refills") || 0),
        instructions: String(form.get("instructions") || ""),
      });

      if (!result.success) {
        setError(result.error);
        return;
      }

      setPrescriptionMessage("Prescription saved.");
      formElement.reset();
      router.refresh();
    } catch {
      setError("The prescription could not be saved.");
    } finally {
      setPrescriptionPending(false);
    }
  };

  return (
    <div className="mt-4 space-y-3">
      <details className="rounded-xl border border-dark-500 bg-dark-400 p-4">
        <summary className="cursor-pointer font-semibold">
          Record consultation
        </summary>
        <form onSubmit={submitNote} className="mt-4 space-y-3">
          <label className="block space-y-2 text-sm text-dark-700">
            <span>Diagnosis / impression</span>
            <textarea
              name="diagnosis"
              maxLength={500}
              rows={2}
              className="shad-textArea w-full rounded-lg border p-3"
              placeholder="Clinical diagnosis or working impression"
            />
          </label>

          <label className="block space-y-2 text-sm text-dark-700">
            <span>Clinical notes</span>
            <textarea
              name="clinicalNotes"
              required
              minLength={5}
              maxLength={20000}
              rows={5}
              className="shad-textArea w-full rounded-lg border p-3"
              placeholder="Document the encounter, relevant findings and discussion."
            />
          </label>

          <label className="block space-y-2 text-sm text-dark-700">
            <span>Assessment (optional)</span>
            <textarea
              name="assessment"
              maxLength={10000}
              rows={3}
              className="shad-textArea w-full rounded-lg border p-3"
            />
          </label>

          <label className="block space-y-2 text-sm text-dark-700">
            <span>Treatment plan (optional)</span>
            <textarea
              name="treatmentPlan"
              maxLength={10000}
              rows={3}
              className="shad-textArea w-full rounded-lg border p-3"
            />
          </label>

          <label className="block space-y-2 text-sm text-dark-700">
            <span>Follow-up instructions (optional)</span>
            <textarea
              name="followUpInstructions"
              maxLength={2000}
              rows={2}
              className="shad-textArea w-full rounded-lg border p-3"
            />
          </label>

          {noteMessage && <p role="status" className="text-sm text-green-400">{noteMessage}</p>}
          <button
            type="submit"
            disabled={notePending}
            className="rounded-lg bg-green-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
          >
            {notePending ? "Saving..." : "Sign and save note"}
          </button>
        </form>
      </details>

      <details className="rounded-xl border border-dark-500 bg-dark-400 p-4">
        <summary className="cursor-pointer font-semibold">
          Create prescription
        </summary>
        <form onSubmit={submitPrescription} className="mt-4 space-y-3">
          <label className="block space-y-2 text-sm text-dark-700">
            <span>Medication name</span>
            <input
              name="medicationName"
              required
              minLength={2}
              maxLength={150}
              className="shad-input w-full rounded-lg border p-3"
            />
          </label>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block space-y-2 text-sm text-dark-700">
              <span>Strength</span>
              <input name="strength" maxLength={80} className="shad-input w-full rounded-lg border p-3" />
            </label>
            <label className="block space-y-2 text-sm text-dark-700">
              <span>Dosage</span>
              <input name="dosage" required maxLength={100} className="shad-input w-full rounded-lg border p-3" placeholder="e.g. 1 tablet" />
            </label>
            <label className="block space-y-2 text-sm text-dark-700">
              <span>Route</span>
              <input name="route" required maxLength={60} className="shad-input w-full rounded-lg border p-3" placeholder="e.g. Oral" />
            </label>
            <label className="block space-y-2 text-sm text-dark-700">
              <span>Frequency</span>
              <input name="frequency" required maxLength={100} className="shad-input w-full rounded-lg border p-3" placeholder="e.g. Twice daily" />
            </label>
            <label className="block space-y-2 text-sm text-dark-700">
              <span>Duration</span>
              <input name="duration" required maxLength={100} className="shad-input w-full rounded-lg border p-3" placeholder="e.g. 5 days" />
            </label>
            <label className="block space-y-2 text-sm text-dark-700">
              <span>Quantity</span>
              <input name="quantity" required maxLength={40} className="shad-input w-full rounded-lg border p-3" placeholder="e.g. 10 tablets" />
            </label>
            <label className="block space-y-2 text-sm text-dark-700">
              <span>Refills</span>
              <input name="refills" type="number" required min={0} max={10} defaultValue={0} className="shad-input w-full rounded-lg border p-3" />
            </label>
          </div>

          <label className="block space-y-2 text-sm text-dark-700">
            <span>Patient instructions (optional)</span>
            <textarea name="instructions" maxLength={5000} rows={3} className="shad-textArea w-full rounded-lg border p-3" />
          </label>

          {prescriptionMessage && <p role="status" className="text-sm text-green-400">{prescriptionMessage}</p>}
          <button
            type="submit"
            disabled={prescriptionPending}
            className="rounded-lg bg-green-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
          >
            {prescriptionPending ? "Saving..." : "Save prescription"}
          </button>
        </form>
      </details>

      <details className="rounded-xl border border-dark-500 bg-dark-400 p-4">
        <summary className="cursor-pointer font-semibold">
          Add a medical document
        </summary>
        <div className="mt-4">
          <MedicalRecordUploadForm appointmentId={appointmentId} />
        </div>
      </details>

      {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
    </div>
  );
}
