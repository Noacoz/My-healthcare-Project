"use client";

import { useState } from "react";

import { LabResultReviewControl } from "@/components/doctor/LabResultReviewControl";
import { PrescriptionReconciliationControl } from "@/components/doctor/PrescriptionReconciliationControl";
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
  vitalsReady: boolean;
  vitalReadings: Array<{
    $id: string;
    recordedAt: string;
    systolicMmHg?: number;
    diastolicMmHg?: number;
    heartRateBpm?: number;
    respiratoryRatePerMinute?: number;
    oxygenSaturationPercent?: number;
    temperatureTenthsC?: number;
    weightGrams?: number;
    heightMillimetres?: number;
    notes: string;
  }>;
  consultations: Array<{
    $id: string;
    diagnosis: string;
    clinicalNotes: string;
    assessment: string;
    treatmentPlan: string;
    followUpInstructions: string;
    status: string;
    signedAt: string;
  }>;
  recentPrescriptions: Array<{
    $id: string;
    medicationName: string;
    strength: string;
    dosage: string;
    route: string;
    frequency: string;
    duration: string;
    instructions: string;
    status: string;
    prescribedAt: string;
    statusChangedAt: string;
    statusChangeReason: string;
  }>;
  prescriptionReconciliationReady: boolean;
  sharedDocuments: Array<{
    $id: string;
    title: string;
    description: string;
    category: string;
    createdAt: string;
  }>;
  labOrdersReady: boolean;
  labOrders: Array<{
    $id: string;
    testName: string;
    testCode: string;
    priority: string;
    status: string;
    clinicalQuestion: string;
    instructions: string;
    orderedAt: string;
    collectedAt: string;
    processingAt: string;
    resultSummary: string;
    resultDetails: string;
    resultUrgency: string;
    resultEnteredAt: string;
    reviewedAt: string;
    cancellationReason: string;
  }>;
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

      const context = result.patient;
      const vitalReadings: PatientContext["vitalReadings"] = Array.isArray(
        context.vitalReadings
      )
        ? context.vitalReadings.map((reading) => ({
            $id: String(reading.$id || ""),
            recordedAt: String(reading.recordedAt || ""),
            ...(typeof reading.systolicMmHg === "number"
              ? { systolicMmHg: reading.systolicMmHg }
              : {}),
            ...(typeof reading.diastolicMmHg === "number"
              ? { diastolicMmHg: reading.diastolicMmHg }
              : {}),
            ...(typeof reading.heartRateBpm === "number"
              ? { heartRateBpm: reading.heartRateBpm }
              : {}),
            ...(typeof reading.respiratoryRatePerMinute === "number"
              ? { respiratoryRatePerMinute: reading.respiratoryRatePerMinute }
              : {}),
            ...(typeof reading.oxygenSaturationPercent === "number"
              ? { oxygenSaturationPercent: reading.oxygenSaturationPercent }
              : {}),
            ...(typeof reading.temperatureTenthsC === "number"
              ? { temperatureTenthsC: reading.temperatureTenthsC }
              : {}),
            ...(typeof reading.weightGrams === "number"
              ? { weightGrams: reading.weightGrams }
              : {}),
            ...(typeof reading.heightMillimetres === "number"
              ? { heightMillimetres: reading.heightMillimetres }
              : {}),
            notes: String(reading.notes || ""),
          }))
        : [];
      const labOrders: PatientContext["labOrders"] = Array.isArray(result.labOrders)
        ? result.labOrders.map((order) => ({
            $id: String(order.$id || ""),
            testName: String(order.testName || ""),
            testCode: String(order.testCode || ""),
            priority: String(order.priority || "routine"),
            status: String(order.status || ""),
            clinicalQuestion: String(order.clinicalQuestion || ""),
            instructions: String(order.instructions || ""),
            orderedAt: String(order.orderedAt || ""),
            collectedAt: String(order.collectedAt || ""),
            processingAt: String(order.processingAt || ""),
            resultSummary: String(order.resultSummary || ""),
            resultDetails: String(order.resultDetails || ""),
            resultUrgency: String(order.resultUrgency || "routine"),
            resultEnteredAt: String(order.resultEnteredAt || ""),
            reviewedAt: String(order.reviewedAt || ""),
            cancellationReason: String(order.cancellationReason || ""),
          }))
        : [];

      setPatient({
        ...context,
        vitalReadings,
        consultations: Array.isArray(result.consultations)
          ? result.consultations
          : [],
        recentPrescriptions: Array.isArray(result.recentPrescriptions)
          ? result.recentPrescriptions
          : [],
        prescriptionReconciliationReady:
          context.prescriptionReconciliationReady === true,
        sharedDocuments: Array.isArray(result.sharedDocuments)
          ? result.sharedDocuments
          : [],
        labOrdersReady: result.labOrdersReady === true,
        labOrders,
      });
    } catch {
      setError("Patient clinical context could not be retrieved.");
    } finally {
      setLoading(false);
    }
  };

  const clinicalValue = (value: string) =>
    value.trim() ? value : "Not recorded in the patient profile.";

  const dateLabel = (value: string) => {
    const date = new Date(value);
    return Number.isFinite(date.getTime())
      ? date.toLocaleDateString()
      : "Date not available";
  };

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

              <section className="space-y-3">
                <div>
                  <h4 className="text-sm font-semibold">Vital signs and observations</h4>
                  <p className="mt-1 text-xs text-dark-600">
                    Structured measurements recorded for this appointment.
                  </p>
                </div>
                {!patient.vitalsReady ? (
                  <p role="status" className="rounded-lg border border-amber-900/70 bg-amber-950/20 p-3 text-sm text-amber-100/80">
                    Structured observations are not configured yet. Ask the clinic administrator to complete the reviewed clinical migration.
                  </p>
                ) : patient.vitalReadings.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-dark-500 p-3 text-sm text-dark-700">
                    No vital signs have been recorded for this appointment.
                  </p>
                ) : (
                  <div className="grid gap-3 md:grid-cols-2">
                    {patient.vitalReadings.map((reading) => (
                      <article key={reading.$id} className="rounded-lg border border-dark-500 bg-dark-300 p-3">
                        <p className="text-xs text-dark-600">{dateLabel(reading.recordedAt)}</p>
                        <div className="mt-3 grid grid-cols-2 gap-3 text-sm">
                          {reading.systolicMmHg !== undefined && reading.diastolicMmHg !== undefined && (
                            <div>
                              <p className="text-xs text-dark-600">Blood pressure</p>
                              <p className="font-semibold">{reading.systolicMmHg}/{reading.diastolicMmHg} mmHg</p>
                            </div>
                          )}
                          {reading.heartRateBpm !== undefined && (
                            <div>
                              <p className="text-xs text-dark-600">Heart rate</p>
                              <p className="font-semibold">{reading.heartRateBpm} bpm</p>
                            </div>
                          )}
                          {reading.respiratoryRatePerMinute !== undefined && (
                            <div>
                              <p className="text-xs text-dark-600">Respiratory rate</p>
                              <p className="font-semibold">{reading.respiratoryRatePerMinute}/min</p>
                            </div>
                          )}
                          {reading.oxygenSaturationPercent !== undefined && (
                            <div>
                              <p className="text-xs text-dark-600">Oxygen saturation</p>
                              <p className="font-semibold">{reading.oxygenSaturationPercent}%</p>
                            </div>
                          )}
                          {reading.temperatureTenthsC !== undefined && (
                            <div>
                              <p className="text-xs text-dark-600">Temperature</p>
                              <p className="font-semibold">{(reading.temperatureTenthsC / 10).toFixed(1)} °C</p>
                            </div>
                          )}
                          {reading.weightGrams !== undefined && (
                            <div>
                              <p className="text-xs text-dark-600">Weight</p>
                              <p className="font-semibold">{(reading.weightGrams / 1000).toFixed(1)} kg</p>
                            </div>
                          )}
                          {reading.heightMillimetres !== undefined && (
                            <div>
                              <p className="text-xs text-dark-600">Height</p>
                              <p className="font-semibold">{(reading.heightMillimetres / 10).toFixed(1)} cm</p>
                            </div>
                          )}
                        </div>
                        {reading.notes && (
                          <p className="mt-3 whitespace-pre-wrap text-xs leading-5 text-dark-700">{reading.notes}</p>
                        )}
                      </article>
                    ))}
                  </div>
                )}
                <p className="text-xs leading-5 text-dark-600">
                  Measurements are observations, not automated diagnoses or clinical interpretations. Review them in context and explain results to the patient.
                </p>
              </section>

              <div className="grid gap-4 xl:grid-cols-2">
                <section className="space-y-3">
                  <div>
                    <h4 className="text-sm font-semibold">Recent consultations</h4>
                    <p className="mt-1 text-xs text-dark-600">Latest signed notes in this patient&apos;s record.</p>
                  </div>
                  {patient.consultations.length === 0 ? (
                    <p className="rounded-lg border border-dashed border-dark-500 p-3 text-sm text-dark-700">
                      No previous signed consultation notes are recorded.
                    </p>
                  ) : (
                    patient.consultations.map((note) => (
                      <details key={note.$id} className="rounded-lg border border-dark-500 bg-dark-300 p-3">
                        <summary className="cursor-pointer text-sm font-semibold">
                          {note.diagnosis || "Consultation note"}
                          <span className="ml-2 text-xs font-normal text-dark-600">
                            {dateLabel(note.signedAt)}
                          </span>
                        </summary>
                        <div className="mt-3 space-y-3 text-sm leading-5">
                          {note.clinicalNotes && (
                            <div>
                              <p className="text-xs font-semibold uppercase tracking-wide text-dark-600">Clinical notes</p>
                              <p className="mt-1 whitespace-pre-wrap">{note.clinicalNotes}</p>
                            </div>
                          )}
                          {note.assessment && (
                            <div>
                              <p className="text-xs font-semibold uppercase tracking-wide text-dark-600">Assessment</p>
                              <p className="mt-1 whitespace-pre-wrap">{note.assessment}</p>
                            </div>
                          )}
                          {note.treatmentPlan && (
                            <div>
                              <p className="text-xs font-semibold uppercase tracking-wide text-dark-600">Treatment plan</p>
                              <p className="mt-1 whitespace-pre-wrap">{note.treatmentPlan}</p>
                            </div>
                          )}
                          {note.followUpInstructions && (
                            <div>
                              <p className="text-xs font-semibold uppercase tracking-wide text-dark-600">Follow-up</p>
                              <p className="mt-1 whitespace-pre-wrap">{note.followUpInstructions}</p>
                            </div>
                          )}
                        </div>
                      </details>
                    ))
                  )}
                </section>

                <section className="space-y-3">
                  <div>
                    <h4 className="text-sm font-semibold">Medication history</h4>
                    <p className="mt-1 text-xs text-dark-600">
                      Recent prescriptions across care visits, including active and reconciled medicines. Confirm what the patient is actually taking.
                    </p>
                  </div>
                  {patient.recentPrescriptions.length === 0 ? (
                    <p className="rounded-lg border border-dashed border-dark-500 p-3 text-sm text-dark-700">
                      No prescription records are available.
                    </p>
                  ) : (
                    patient.recentPrescriptions.map((prescription) => (
                      <article key={prescription.$id} className="rounded-lg border border-dark-500 bg-dark-300 p-3">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <h5 className="text-sm font-semibold">{prescription.medicationName}</h5>
                          <span className="text-xs capitalize text-dark-600">
                            {prescription.status} · {dateLabel(prescription.prescribedAt)}
                          </span>
                        </div>
                        <p className="mt-2 text-sm text-white">
                          {[prescription.strength, prescription.dosage, prescription.route, prescription.frequency, prescription.duration]
                            .filter(Boolean)
                            .join(" · ")}
                        </p>
                        {prescription.instructions && (
                          <p className="mt-2 whitespace-pre-wrap text-xs leading-5 text-dark-700">
                            {prescription.instructions}
                          </p>
                        )}
                        {prescription.statusChangeReason && (
                          <p className="mt-2 whitespace-pre-wrap text-xs leading-5 text-dark-600">
                            Status note: {prescription.statusChangeReason}
                            {prescription.statusChangedAt
                              ? " · " + dateLabel(prescription.statusChangedAt)
                              : ""}
                          </p>
                        )}
                        {prescription.status === "active" && (
                          <PrescriptionReconciliationControl
                            prescriptionId={prescription.$id}
                            initialStatus={prescription.status}
                            reconciliationReady={patient.prescriptionReconciliationReady}
                          />
                        )}
                      </article>
                    ))
                  )}
                </section>
              </div>

              <section className="space-y-3">
                <div>
                  <h4 className="text-sm font-semibold">Laboratory orders and results</h4>
                  <p className="mt-1 text-xs text-dark-600">
                    Tests ordered for this encounter. Result details remain within the care team until you review and release them.
                  </p>
                </div>
                {!patient.labOrdersReady ? (
                  <p role="status" className="rounded-lg border border-amber-900/70 bg-amber-950/20 p-3 text-sm text-amber-100/80">
                    Laboratory orders are not configured yet. Ask the clinic administrator to complete the reviewed clinical migration.
                  </p>
                ) : patient.labOrders.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-dark-500 p-3 text-sm text-dark-700">
                    No laboratory tests have been ordered for this appointment.
                  </p>
                ) : (
                  <div className="grid gap-3 md:grid-cols-2">
                    {patient.labOrders.map((order) => (
                      <article key={order.$id} className="rounded-lg border border-dark-500 bg-dark-300 p-3">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <h5 className="text-sm font-semibold">{order.testName}</h5>
                            {order.testCode && <p className="mt-1 text-xs text-dark-600">Code: {order.testCode}</p>}
                          </div>
                          <span className="rounded-full border border-dark-500 px-2 py-1 text-xs capitalize text-dark-600">
                            {order.status.replaceAll("_", " ")}
                          </span>
                        </div>
                        <div className="mt-2 flex flex-wrap gap-2 text-xs text-dark-600">
                          <span>Priority: {order.priority}</span>
                          <span>Ordered: {dateLabel(order.orderedAt)}</span>
                        </div>
                        {order.clinicalQuestion && (
                          <p className="mt-2 text-xs leading-5 text-dark-700">
                            Clinical question: {order.clinicalQuestion}
                          </p>
                        )}
                        {order.instructions && (
                          <p className="mt-2 text-xs leading-5 text-dark-700">
                            Preparation: {order.instructions}
                          </p>
                        )}
                        {order.status === "result_ready" || order.status === "reviewed" ? (
                          <div className="mt-3 space-y-2 border-t border-dark-500 pt-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <p className="text-xs font-semibold uppercase tracking-wide text-dark-600">Laboratory report</p>
                              {order.resultUrgency === "urgent" && (
                                <span className="rounded-full border border-amber-700 bg-amber-950/30 px-2 py-1 text-xs font-semibold text-amber-200">
                                  Laboratory marked urgent
                                </span>
                              )}
                            </div>
                            <p className="text-sm font-semibold">{order.resultSummary || "Result summary unavailable"}</p>
                            <p className="whitespace-pre-wrap text-xs leading-5 text-dark-700">{order.resultDetails}</p>
                            <p className="text-xs text-dark-600">
                              Entered: {dateLabel(order.resultEnteredAt)}
                              {order.status === "reviewed" && order.reviewedAt
                                ? " · Reviewed: " + dateLabel(order.reviewedAt)
                                : ""}
                            </p>
                            {order.status === "result_ready" && (
                              <LabResultReviewControl labOrderId={order.$id} />
                            )}
                          </div>
                        ) : order.status === "cancelled" ? (
                          <p className="mt-3 text-xs text-dark-600">
                            Cancelled: {order.cancellationReason || "Contact clinic staff for details."}
                          </p>
                        ) : (
                          <p className="mt-3 text-xs text-dark-600">
                            {order.status === "requested"
                              ? "Awaiting sample collection."
                              : order.status === "collected"
                                ? "Sample collected; awaiting processing."
                                : "Laboratory is processing the sample."}
                          </p>
                        )}
                      </article>
                    ))}
                  </div>
                )}
              </section>

              <section className="space-y-3">
                <div>
                  <h4 className="text-sm font-semibold">Documents shared with you</h4>
                  <p className="mt-1 text-xs text-dark-600">
                    Only documents this patient has explicitly shared with your doctor profile are listed here.
                  </p>
                </div>
                {patient.sharedDocuments.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-dark-500 p-3 text-sm text-dark-700">
                    The patient has not shared any documents with you. Private documents remain unavailable.
                  </p>
                ) : (
                  <div className="grid gap-3 md:grid-cols-2">
                    {patient.sharedDocuments.map((document) => (
                      <article key={document.$id} className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-dark-500 bg-dark-300 p-3">
                        <div className="min-w-0">
                          <h5 className="text-sm font-semibold">{document.title}</h5>
                          <p className="mt-1 text-xs capitalize text-dark-600">
                            {document.category.replaceAll("_", " ")} · {dateLabel(document.createdAt)}
                          </p>
                          {document.description && (
                            <p className="mt-2 text-xs leading-5 text-dark-700">{document.description}</p>
                          )}
                        </div>
                        <a
                          href={"/api/medical-records/" + encodeURIComponent(document.$id) + "/download"}
                          className="shrink-0 rounded-lg border border-dark-500 px-3 py-2 text-xs font-semibold text-green-300 hover:border-green-500"
                        >
                          Download
                        </a>
                      </article>
                    ))}
                  </div>
                )}
              </section>

              <p className="rounded-lg border border-amber-900/70 bg-amber-950/20 p-3 text-xs leading-5 text-amber-100/80">
                Patient-entered history and medication details may be incomplete or out of date. Confirm them with the patient before relying on them for clinical decisions. Missing information means not recorded, not a negative clinical finding.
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
