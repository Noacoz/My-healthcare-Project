export type DoctorRecordAppointmentContext = {
  doctorId: string;
  patientUserId: string;
  status: string;
  started: boolean;
};

export type DoctorMedicalRecordAccessInput = {
  doctorId: string;
  patientUserId: string;
  recordPatientMatches: boolean;
  uploadedByRole?: string | null;
  recordDoctorId?: string | null;
  sharingStatus?: string | null;
  sharedWithDoctorId?: string | null;
  appointment?: DoctorRecordAppointmentContext | null;
};

/**
 * Determines whether a doctor can download one protected medical record.
 *
 * Patient-authored records require an explicit, current share to this doctor.
 * An appointment ID alone never grants access to a patient-authored upload.
 * Clinician-authored records are available only to the authoring doctor for
 * the same patient's assigned, started appointment.
 *
 * Records created before uploadedByRole was populated are treated as
 * clinician-authored only when they have a doctorId that exactly matches
 * the authenticated doctor.
 */
export function canDoctorAccessMedicalRecord(
  input: DoctorMedicalRecordAccessInput,
): boolean {
  if (!input.doctorId || !input.recordPatientMatches) return false;

  const explicitlyShared =
    input.sharingStatus === "shared" &&
    input.sharedWithDoctorId === input.doctorId;

  if (explicitlyShared) return true;

  const clinicianAuthored =
    input.uploadedByRole === "doctor" ||
    (!input.uploadedByRole && Boolean(input.recordDoctorId));

  if (!clinicianAuthored || input.recordDoctorId !== input.doctorId) {
    return false;
  }

  const appointment = input.appointment;
  if (!appointment) return false;

  return (
    appointment.doctorId === input.doctorId &&
    Boolean(input.patientUserId) &&
    appointment.patientUserId === input.patientUserId &&
    ["scheduled", "completed"].includes(appointment.status) &&
    appointment.started === true
  );
}


export type MedicalRecordSharingDecision =
  | { allowed: true; noOp: boolean; status: "private" | "shared" | "revoked" }
  | { allowed: false; reason: string };

export function decideMedicalRecordSharingTransition(input: {
  currentStatus?: string | null;
  currentSharedDoctorId?: string | null;
  targetDoctorId?: string | null;
  share: boolean;
}): MedicalRecordSharingDecision {
  const status = input.currentStatus || "private";
  const currentDoctorId = input.currentSharedDoctorId || "";
  const targetDoctorId = input.targetDoctorId || "";

  if (!["private", "shared", "revoked"].includes(status)) {
    return {
      allowed: false,
      reason: "The document sharing state needs administrator review before it can be changed.",
    };
  }

  if (!input.share) {
    if (status !== "shared") {
      return {
        allowed: true,
        noOp: true,
        status: status === "revoked" ? "revoked" : "private",
      };
    }

    return { allowed: true, noOp: false, status: "revoked" };
  }

  if (!targetDoctorId) {
    return {
      allowed: false,
      reason: "Choose an active primary physician in your profile before sharing this document.",
    };
  }

  if (status === "shared") {
    if (!currentDoctorId) {
      return {
        allowed: false,
        reason: "This document has an incomplete existing share. Revoke access and contact the clinic before sharing again.",
      };
    }

    if (currentDoctorId !== targetDoctorId) {
      return {
        allowed: false,
        reason: "Revoke the existing physician's access before sharing this document with a different primary physician.",
      };
    }

    return { allowed: true, noOp: true, status: "shared" };
  }

  return { allowed: true, noOp: false, status: "shared" };
}
