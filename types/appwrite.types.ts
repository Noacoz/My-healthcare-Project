import { Models } from "node-appwrite";

export interface Patient extends Models.Document {
  userId: string;
  name: string;
  email: string;
  phone: string;
  birthDate: Date;
  gender: Gender;
  address: string;
  occupation: string;
  emergencyContactName: string;
  emergencyContactNumber: string;
  primaryPhysician: string;
  primaryDoctorId?: string;
  insuranceProvider: string;
  insurancePolicyNumber: string;
  allergies?: string;
  currentMedication?: string;
  familyMedicalHistory?: string;
  pastMedicalHistory?: string;
  identificationType?: string;
  identificationNumber?: string;
  identificationDocumentId?: string;
  privacyConsent: boolean;
  treatmentConsent: boolean;
  disclosureConsent: boolean;
}

export interface Appointment extends Models.Row {
  patient?: {
    $id: string;
    name: string;
  } | string | null;
  schedule: Date | string;
  status: Status;
  primaryPhysician: string;
  doctorId?: string;
  serviceId?: string;
  durationMinutes?: number;
  reason: string;
  note?: string;
  userId: string;
  cancellationReason?: string | null;
}