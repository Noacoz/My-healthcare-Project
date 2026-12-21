import "server-only";

import * as sdk from "node-appwrite";

export const {
  NEXT_PUBLIC_ENDPOINT: ENDPOINT,
  PROJECT_ID,
  API_KEY,
  CAREPULSE_SCHEDULE_LOCK_SECRET: APPOINTMENT_SCHEDULE_LOCK_SECRET,
  DATABASE_ID,
  PATIENT_COLLECTION_ID,
  DOCTOR_COLLECTION_ID,
  APPOINTMENT_COLLECTION_ID,
  NEXT_PUBLIC_BUCKET_ID: BUCKET_ID,
} = process.env;

export const CONSULTATION_COLLECTION_ID =
  process.env.CONSULTATION_COLLECTION_ID || "consultations";
export const PRESCRIPTION_COLLECTION_ID =
  process.env.PRESCRIPTION_COLLECTION_ID || "prescriptions";
export const MEDICAL_RECORD_COLLECTION_ID =
  process.env.MEDICAL_RECORD_COLLECTION_ID || "medical_records";
export const NOTIFICATION_COLLECTION_ID = "notifications";
export const AUDIT_LOG_COLLECTION_ID = "audit_logs";
export const AVAILABILITY_COLLECTION_ID = "doctor_availability";
export const DEPARTMENT_COLLECTION_ID = "departments";
export const SERVICE_COLLECTION_ID = "services";
export const APPOINTMENT_REQUESTS_TABLE = "appointment_requests";

const client = new sdk.Client();

// Keep module imports safe during builds that do not receive production-only
// Appwrite credentials. Any actual Appwrite request still requires all three.
if (ENDPOINT && PROJECT_ID && API_KEY) {
  client.setEndpoint(ENDPOINT).setProject(PROJECT_ID).setKey(API_KEY);
}

export const databases = new sdk.Databases(client);
export const tablesDB = new sdk.TablesDB(client);
export const users = new sdk.Users(client);
export const messaging = new sdk.Messaging(client);
export const storage = new sdk.Storage(client);
