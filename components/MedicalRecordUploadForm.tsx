"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { useActionFeedback } from "@/components/feedback/DashboardFeedbackProvider";
import { uploadMedicalRecord } from "@/lib/actions/clinical.actions";

export function MedicalRecordUploadForm({
  appointmentId,
  allowPatientSharing = false,
}: {
  appointmentId?: string;
  allowPatientSharing?: boolean;
}) {
  const router = useRouter();
  const { notify } = useActionFeedback();
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPending(true);
    setMessage("");
    setError("");
    const formElement = event.currentTarget;

    try {
      const formData = new FormData(formElement);

      if (appointmentId) {
        formData.set("appointmentId", appointmentId);
      }

      const result = await uploadMedicalRecord(formData);

      if (!result.success) {
        setError(result.error);
        notify({ variant: "error", title: "Document not uploaded", message: result.error });
        return;
      }

      setMessage(result.message || "Medical record uploaded successfully.");
      notify({ variant: result.warning ? "warning" : "success", title: "Medical document uploaded", message: result.warning || "Your document is now available in your records." });
      if (result.warning) setError(result.warning);
      formElement.reset();
      router.refresh();
    } catch {
      setError("The document could not be uploaded. Please try again.");
      notify({ variant: "error", title: "Document not uploaded", message: "Please try again." });
    } finally {
      setPending(false);
    }
  };

  return (
    <form
      onSubmit={submit}
      className="space-y-4 rounded-xl border border-dark-400 bg-dark-300 p-4"
    >
      <h3 className="font-semibold">Upload a medical document</h3>

      <label className="block space-y-2 text-sm text-dark-700">
        <span>Document title</span>
        <input
          name="title"
          required
          minLength={2}
          maxLength={150}
          className="shad-input w-full rounded-lg border p-3"
          placeholder="e.g. Blood test report"
        />
      </label>

      <label className="block space-y-2 text-sm text-dark-700">
        <span>Document type</span>
        <select
          name="category"
          required
          defaultValue="other"
          className="shad-input w-full rounded-lg border p-3"
        >
          <option value="lab_result">Lab result</option>
          <option value="imaging">Imaging</option>
          <option value="discharge_summary">Discharge summary</option>
          <option value="referral">Referral</option>
          <option value="other">Other</option>
        </select>
      </label>

      <label className="block space-y-2 text-sm text-dark-700">
        <span>Description (optional)</span>
        <textarea
          name="description"
          maxLength={2000}
          rows={2}
          className="shad-textArea w-full rounded-lg border p-3"
          placeholder="Add a short description."
        />
      </label>

      {allowPatientSharing && (
        <label className="flex items-start gap-3 rounded-lg border border-dark-500 bg-dark-400 p-3 text-sm text-dark-700">
          <input
            name="shareWithPrimaryDoctor"
            type="checkbox"
            className="mt-1 size-4 accent-green-600"
          />
          <span>
            <span className="block font-semibold text-white">Share with my primary physician</span>
            <span className="mt-1 block text-xs leading-5 text-dark-600">
              This is optional and off by default. Your selected active primary physician can access this document while sharing remains enabled. You can revoke access from your records list at any time.
            </span>
          </span>
        </label>
      )}

      <label className="block space-y-2 text-sm text-dark-700">
        <span>File (PDF, JPG or PNG; maximum 10 MB)</span>
        <input
          name="file"
          type="file"
          required
          accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
          className="block w-full text-sm text-dark-700 file:mr-3 file:rounded-lg file:border-0 file:bg-dark-400 file:px-4 file:py-2 file:text-sm file:font-semibold file:text-white"
        />
      </label>

      {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
      {message && <p role="status" className="text-sm text-green-400">{message}</p>}

      <button
        type="submit"
        disabled={pending}
        className="rounded-lg bg-green-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
      >
        {pending ? "Uploading..." : "Upload document"}
      </button>
    </form>
  );
}
