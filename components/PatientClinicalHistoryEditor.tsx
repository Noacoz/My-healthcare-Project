"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { useActionFeedback } from "@/components/feedback/DashboardFeedbackProvider";
import { updatePatientClinicalHistory } from "@/lib/actions/patient.actions";

type ClinicalHistory = {
  allergies: string;
  currentMedication: string;
  pastMedicalHistory: string;
  familyMedicalHistory: string;
};

export function PatientClinicalHistoryEditor({
  history,
}: {
  history: Partial<ClinicalHistory> | null;
}) {
  const router = useRouter();
  const { notify } = useActionFeedback();
  const initialHistory: ClinicalHistory = {
    allergies: history?.allergies || "",
    currentMedication: history?.currentMedication || "",
    pastMedicalHistory: history?.pastMedicalHistory || "",
    familyMedicalHistory: history?.familyMedicalHistory || "",
  };
  const [values, setValues] = useState<ClinicalHistory>(initialHistory);
  const [editing, setEditing] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [warning, setWarning] = useState("");

  const updateField = (field: keyof ClinicalHistory, value: string) => {
    setValues((current) => ({ ...current, [field]: value }));
  };

  const cancel = () => {
    setValues(initialHistory);
    setEditing(false);
    setError("");
    setMessage("");
    setWarning("");
  };

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPending(true);
    setError("");
    setMessage("");
    setWarning("");

    try {
      const result = await updatePatientClinicalHistory(values);

      if (!result.success) {
        setError(result.error);
        return;
      }

      setMessage(result.message);
      notify({ variant: result.warning ? "warning" : "success", title: "Health information saved", message: result.warning || result.message });
      setWarning(result.warning || "");
      setEditing(false);
      router.refresh();
    } catch {
      setError("Your health information could not be saved. Please try again.");
      notify({ variant: "error", title: "Health information not saved", message: "Please try again." });
    } finally {
      setPending(false);
    }
  };

  const fields: Array<{
    key: keyof ClinicalHistory;
    label: string;
    hint: string;
    maxLength: number;
    rows: number;
  }> = [
    {
      key: "allergies",
      label: "Allergies and reactions",
      hint: "List the substance and reaction. Write “No known allergies” only when that is confirmed. Leave blank if unknown or not recorded.",
      maxLength: 4000,
      rows: 3,
    },
    {
      key: "currentMedication",
      label: "Current medication",
      hint: "Include prescribed medicines, over-the-counter medicines and supplements, with strength or frequency when known.",
      maxLength: 4000,
      rows: 3,
    },
    {
      key: "pastMedicalHistory",
      label: "Past medical history",
      hint: "Conditions, previous operations, significant admissions or ongoing care. Include approximate dates where useful.",
      maxLength: 8000,
      rows: 4,
    },
    {
      key: "familyMedicalHistory",
      label: "Family medical history",
      hint: "Relevant conditions in close family members, and the relationship where known.",
      maxLength: 8000,
      rows: 3,
    },
  ];

  return (
    <section
      id="health-history"
      className="rounded-2xl border border-dark-400 bg-dark-200 p-5 md:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold">My health information</h2>
          <p className="mt-1 text-sm leading-5 text-dark-700">
            Keep your care team informed when allergies, medicines or medical history change.
          </p>
        </div>
        {!editing && (
          <button
            type="button"
            onClick={() => {
              setValues(initialHistory);
              setError("");
              setMessage("");
              setEditing(true);
            }}
            className="rounded-lg border border-dark-500 px-3 py-2 text-xs font-semibold text-green-300 transition hover:border-green-500"
          >
            Update health information
          </button>
        )}
      </div>

      {!editing ? (
        <div className="mt-5 space-y-4">
          <article className="rounded-xl border border-red-900/70 bg-red-950/20 p-4">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-red-200">
              Allergies and reactions
            </h3>
            <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-white">
              {values.allergies.trim() || "Not recorded. This does not mean you have no allergies."}
            </p>
          </article>

          <div className="grid gap-3 md:grid-cols-2">
            {fields.slice(1).map((field) => (
              <article
                key={field.key}
                className="rounded-xl border border-dark-400 bg-dark-300 p-4"
              >
                <h3 className="text-xs font-semibold uppercase tracking-wide text-dark-600">
                  {field.label}
                </h3>
                <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-white">
                  {values[field.key].trim() || "Not recorded"}
                </p>
              </article>
            ))}
          </div>

          <p className="text-xs leading-5 text-dark-600">
            These details are self-reported and help your clinician prepare for care. They do not replace a clinical assessment. Empty information is treated as unknown, not as a negative finding.
          </p>
        </div>
      ) : (
        <form onSubmit={submit} className="mt-5 space-y-4 border-t border-dark-400 pt-5">
          {fields.map((field) => (
            <label key={field.key} className="block space-y-2 text-sm text-dark-700">
              <span className="font-medium text-white">{field.label}</span>
              <textarea
                value={values[field.key]}
                onChange={(event) => updateField(field.key, event.target.value)}
                maxLength={field.maxLength}
                rows={field.rows}
                className="shad-textArea w-full rounded-lg border p-3"
                aria-describedby={field.key + "-help"}
              />
              <span id={field.key + "-help"} className="block text-xs leading-5 text-dark-600">
                {field.hint}
              </span>
              <span className="block text-right text-xs text-dark-600">
                {values[field.key].length}/{field.maxLength}
              </span>
            </label>
          ))}

          <p className="rounded-lg border border-amber-900/70 bg-amber-950/20 p-3 text-xs leading-5 text-amber-100/80">
            Only enter information you know. Do not stop or change prescribed medication based on this form. Contact your care team when a medicine or allergy entry needs clinical confirmation.
          </p>

          {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
          {message && <p role="status" className="text-sm text-green-400">{message}</p>}
          {warning && <p role="status" className="text-sm text-amber-300">{warning}</p>}

          <div className="flex flex-wrap gap-2">
            <button
              type="submit"
              disabled={pending}
              className="rounded-lg bg-green-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
            >
              {pending ? "Saving..." : "Save health information"}
            </button>
            <button
              type="button"
              onClick={cancel}
              disabled={pending}
              className="rounded-lg border border-dark-500 px-4 py-2 text-sm font-semibold text-dark-700 disabled:opacity-50"
            >
              Cancel
            </button>
          </div>
        </form>
      )}
      {!editing && message && (
        <p role="status" className="mt-4 text-sm text-green-400">{message}</p>
      )}
      {!editing && warning && (
        <p role="status" className="mt-2 text-sm text-amber-300">{warning}</p>
      )}
    </section>
  );
}
