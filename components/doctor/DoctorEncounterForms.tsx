"use client";

import { useRouter } from "next/navigation";
import { useActionFeedback } from "@/components/feedback/DashboardFeedbackProvider";
import { useState } from "react";

import { MedicalRecordUploadForm } from "@/components/MedicalRecordUploadForm";
import {
  createClinicalNote,
  createLabOrder,
  createPrescription,
  recordPatientVitalSigns,
} from "@/lib/actions/clinical.actions";

export function DoctorEncounterForms({
  appointmentId,
}: {
  appointmentId: string;
}) {
  const router = useRouter();
  const { notify } = useActionFeedback();
  const [notePending, setNotePending] = useState(false);
  const [prescriptionPending, setPrescriptionPending] = useState(false);
  const [noteMessage, setNoteMessage] = useState("");
  const [prescriptionMessage, setPrescriptionMessage] = useState("");
  const [vitalPending, setVitalPending] = useState(false);
  const [vitalMessage, setVitalMessage] = useState("");
  const [labPending, setLabPending] = useState(false);
  const [labMessage, setLabMessage] = useState("");
  const [labRequestId, setLabRequestId] = useState("");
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
      notify({ variant: result.warning ? "warning" : "success", title: "Clinical note saved", message: result.warning || "The signed note is now part of this encounter." });
      if (result.warning) setError(result.warning);
      formElement.reset();
      router.refresh();
    } catch {
      setError("The clinical note could not be saved.");
      notify({ variant: "error", title: "Clinical note not saved", message: "Please review the entry and try again." });
    } finally {
      setNotePending(false);
    }
  };

  const submitVitalSigns = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setVitalPending(true);
    setError("");
    setVitalMessage("");
    const formElement = event.currentTarget;

    const optionalNumber = (form: FormData, name: string) => {
      const raw = String(form.get(name) || "").trim();
      if (!raw) return undefined;
      const value = Number(raw);
      return Number.isFinite(value) ? value : undefined;
    };

    try {
      const form = new FormData(formElement);
      const temperatureC = optionalNumber(form, "temperatureC");
      const weightKg = optionalNumber(form, "weightKg");
      const heightCm = optionalNumber(form, "heightCm");

      const result = await recordPatientVitalSigns({
        appointmentId,
        systolicMmHg: optionalNumber(form, "systolicMmHg"),
        diastolicMmHg: optionalNumber(form, "diastolicMmHg"),
        heartRateBpm: optionalNumber(form, "heartRateBpm"),
        respiratoryRatePerMinute: optionalNumber(form, "respiratoryRatePerMinute"),
        oxygenSaturationPercent: optionalNumber(form, "oxygenSaturationPercent"),
        temperatureTenthsC: temperatureC === undefined ? undefined : Math.round(temperatureC * 10),
        weightGrams: weightKg === undefined ? undefined : Math.round(weightKg * 1000),
        heightMillimetres: heightCm === undefined ? undefined : Math.round(heightCm * 10),
        notes: String(form.get("notes") || ""),
      });

      if (!result.success) {
        setError(result.error);
        return;
      }

      setVitalMessage(result.message);
      notify({ variant: result.warning ? "warning" : "success", title: "Vital signs saved", message: result.warning || "The recorded observations are now attached to this encounter." });
      if (result.warning) setError(result.warning);
      formElement.reset();
      router.refresh();
    } catch {
      setError("Vital signs could not be saved. Please try again.");
      notify({ variant: "error", title: "Vital signs not saved", message: "Please try again after checking the measurements." });
    } finally {
      setVitalPending(false);
    }
  };

  const submitLabOrder = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setLabPending(true);
    setError("");
    setLabMessage("");
    const formElement = event.currentTarget;

    try {
      const form = new FormData(formElement);
      const storageKey = "carepulse:lab-order:" + appointmentId;
      let requestId = labRequestId;

      if (!requestId) {
        try {
          requestId = window.sessionStorage.getItem(storageKey) || "";
        } catch {
          requestId = "";
        }
      }

      if (!requestId) {
        requestId = globalThis.crypto.randomUUID();
      }

      setLabRequestId(requestId);
      try {
        window.sessionStorage.setItem(storageKey, requestId);
      } catch {
        // The in-memory key still protects retries in this mounted form.
      }

      const result = await createLabOrder({
        requestId,
        appointmentId,
        testName: String(form.get("testName") || ""),
        testCode: String(form.get("testCode") || ""),
        priority: String(form.get("priority") || "routine"),
        clinicalQuestion: String(form.get("clinicalQuestion") || ""),
        instructions: String(form.get("instructions") || ""),
      });

      if (!result.success) {
        setError(result.error);
        return;
      }

      setLabMessage(result.message);
      notify({ variant: result.warning ? "warning" : "success", title: "Laboratory order created", message: result.warning || result.message });
      if (result.warning) setError(result.warning);
      setLabRequestId("");
      try {
        window.sessionStorage.removeItem(storageKey);
      } catch {
        // A stale session key is harmless after the order is saved.
      }
      formElement.reset();
      router.refresh();
    } catch {
      setError("The laboratory order could not be created. Please try again.");
      notify({ variant: "error", title: "Laboratory order not created", message: "Please review the request and try again." });
    } finally {
      setLabPending(false);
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
      notify({ variant: result.warning ? "warning" : "success", title: "Prescription saved", message: result.warning || "The prescription has been recorded for this encounter." });
      if (result.warning) setError(result.warning);
      formElement.reset();
      router.refresh();
    } catch {
      setError("The prescription could not be saved.");
      notify({ variant: "error", title: "Prescription not saved", message: "Please review the prescription details and try again." });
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
          Record vital signs and observations
        </summary>
        <form onSubmit={submitVitalSigns} className="mt-4 space-y-4">
          <p className="text-xs leading-5 text-dark-600">
            Enter measurements documented during this encounter. Leave unknown fields blank. Blood pressure requires both values. The system stores observations and does not interpret or diagnose them.
          </p>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <label className="block space-y-2 text-sm text-dark-700">
              <span>Systolic blood pressure (mmHg)</span>
              <input name="systolicMmHg" type="number" min={40} max={300} step={1} className="shad-input w-full rounded-lg border p-3" placeholder="e.g. 120" />
            </label>
            <label className="block space-y-2 text-sm text-dark-700">
              <span>Diastolic blood pressure (mmHg)</span>
              <input name="diastolicMmHg" type="number" min={20} max={200} step={1} className="shad-input w-full rounded-lg border p-3" placeholder="e.g. 80" />
            </label>
            <label className="block space-y-2 text-sm text-dark-700">
              <span>Heart rate (bpm)</span>
              <input name="heartRateBpm" type="number" min={20} max={250} step={1} className="shad-input w-full rounded-lg border p-3" placeholder="e.g. 72" />
            </label>
            <label className="block space-y-2 text-sm text-dark-700">
              <span>Respiratory rate (per minute)</span>
              <input name="respiratoryRatePerMinute" type="number" min={4} max={80} step={1} className="shad-input w-full rounded-lg border p-3" placeholder="e.g. 16" />
            </label>
            <label className="block space-y-2 text-sm text-dark-700">
              <span>Oxygen saturation (%)</span>
              <input name="oxygenSaturationPercent" type="number" min={0} max={100} step={1} className="shad-input w-full rounded-lg border p-3" placeholder="e.g. 98" />
            </label>
            <label className="block space-y-2 text-sm text-dark-700">
              <span>Temperature (°C)</span>
              <input name="temperatureC" type="number" min={20} max={50} step={0.1} className="shad-input w-full rounded-lg border p-3" placeholder="e.g. 36.8" />
            </label>
            <label className="block space-y-2 text-sm text-dark-700">
              <span>Weight (kg)</span>
              <input name="weightKg" type="number" min={0.1} max={500} step={0.1} className="shad-input w-full rounded-lg border p-3" placeholder="e.g. 68.5" />
            </label>
            <label className="block space-y-2 text-sm text-dark-700">
              <span>Height (cm)</span>
              <input name="heightCm" type="number" min={10} max={250} step={0.1} className="shad-input w-full rounded-lg border p-3" placeholder="e.g. 172.0" />
            </label>
          </div>

          <label className="block space-y-2 text-sm text-dark-700">
            <span>Observation notes (optional)</span>
            <textarea name="notes" maxLength={2000} rows={3} className="shad-textArea w-full rounded-lg border p-3" placeholder="Optional context about the measurement method or conditions." />
          </label>

          {vitalMessage && <p role="status" className="text-sm text-green-400">{vitalMessage}</p>}
          <button
            type="submit"
            disabled={vitalPending}
            className="rounded-lg bg-green-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
          >
            {vitalPending ? "Saving..." : "Save observations"}
          </button>
        </form>
      </details>

      <details className="rounded-xl border border-dark-500 bg-dark-400 p-4">
        <summary className="cursor-pointer font-semibold">
          Order a laboratory test
        </summary>
        <form onSubmit={submitLabOrder} className="mt-4 space-y-3">
          <p className="text-xs leading-5 text-dark-600">
            Orders are linked to this patient and encounter. Only the ordering doctor can review the resulting report. Patient visibility is held until that review is recorded.
          </p>

          <label className="block space-y-2 text-sm text-dark-700">
            <span>Test or investigation name</span>
            <input
              name="testName"
              required
              minLength={2}
              maxLength={160}
              className="shad-input w-full rounded-lg border p-3"
              placeholder="e.g. Full blood count"
            />
          </label>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block space-y-2 text-sm text-dark-700">
              <span>Laboratory test code (optional)</span>
              <input
                name="testCode"
                maxLength={64}
                className="shad-input w-full rounded-lg border p-3"
                placeholder="Clinic/laboratory code"
              />
            </label>
            <label className="block space-y-2 text-sm text-dark-700">
              <span>Priority</span>
              <select
                name="priority"
                defaultValue="routine"
                className="shad-input w-full rounded-lg border p-3"
              >
                <option value="routine">Routine</option>
                <option value="urgent">Urgent</option>
              </select>
            </label>
          </div>

          <label className="block space-y-2 text-sm text-dark-700">
            <span>Clinical question (optional)</span>
            <textarea
              name="clinicalQuestion"
              maxLength={2000}
              rows={3}
              className="shad-textArea w-full rounded-lg border p-3"
              placeholder="What should the investigation help the care team assess?"
            />
          </label>

          <label className="block space-y-2 text-sm text-dark-700">
            <span>Collection or preparation instructions (optional)</span>
            <textarea
              name="instructions"
              maxLength={2000}
              rows={2}
              className="shad-textArea w-full rounded-lg border p-3"
              placeholder="Only enter instructions confirmed by the clinic."
            />
          </label>

          {labMessage && <p role="status" className="text-sm text-green-400">{labMessage}</p>}
          <button
            type="submit"
            disabled={labPending}
            className="rounded-lg bg-green-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
          >
            {labPending ? "Creating order..." : "Create laboratory order"}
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
