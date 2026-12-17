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
