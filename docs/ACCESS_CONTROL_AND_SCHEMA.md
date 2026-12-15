# CarePulse access model and schema operations

The existing Appwrite Cloud project, database, patient table, appointments table, OTP-attempts table and patient-documents bucket remain the system of record. Deployment does not create, delete or mutate Appwrite resources.

## Authentication and role boundaries

- Patients use the existing email OTP flow and the HTTP-only cp-patient-session cookie. Accounts labelled admin or doctor are rejected by the patient guard.
- Administrators use email/password sign-in and must have the Appwrite admin label. They receive the cp-session cookie.
- Doctors use /doctor/login and must have the doctor label plus an active row in the doctor registry linked to the same immutable Appwrite user ID. They receive cp-doctor-session.
- Logout revokes and clears all three role cookies.
- Server actions use the privileged Appwrite client. Every clinical read/write therefore checks role, patient ownership, and/or assignment on the server. Do not expose the API key to browser code.

The existing tables were inspected with row security disabled and no table permissions. This application keeps direct browser access out of those tables. New clinical tables are provisioned with row security enabled and no table-level client permissions.

## Current application capabilities

Patient portal:
- Own registration profile and appointment list.
- Reschedule and cancel own future pending/scheduled appointments.
- View own signed consultation history, prescription metadata and medical-document metadata.
- Upload PDF/JPG/PNG documents to the existing private, encrypted, antivirus-enabled patient-documents bucket.
- Download a document only after a server-side ownership check.

Doctor portal:
- Separate Appwrite doctor-role sign-in.
- Appointment schedule based on doctor registry ID, not a display name.
- Signed consultation notes, patient-visible consultation history, prescriptions and medical-record uploads for appointments assigned to the authenticated doctor.
- Upload a document for a patient only through an appointment assigned to that doctor.

Administrator portal:
- Appointment operations and status counts.
- Patient contact directory with no full medical history or ID document fields.
- Link an existing email-verified Appwrite account to a doctor profile; activate/deactivate that doctor's role.
- Limited operational report, clearly marked where counts are based on a sample.

## Schema prerequisites

The doctor registry migration is scripts/provision-doctor-registry.mjs. It prepares the protected doctor registry, the optional patients.primaryDoctorId and appointments.doctorId fields, and the doctor/appointment lookup indexes. It does not create doctor accounts or backfill existing appointments.

The clinical workflow migration is scripts/provision-clinical-workflows.mjs. It prepares:
- consultations for immutable, signed clinical notes and addenda;
- prescriptions for medication, dosage, frequency, duration, quantity, refills and status;
- medical_records for document metadata linked to files in the existing bucket;
- lookup indexes for patient ownership, doctor assignment and appointment history;
- additive completed and no_show values in the existing appointment status enum.

Both migrations are explicit manual commands. Before running either against production, verify the target project/database, make and verify a restorable backup, and review the generated schema plan. The application build and Vercel deployment never execute these scripts.

PowerShell commands from the repository root:
- npm run appwrite:provision-doctors
- npm run appwrite:provision-clinical

The scripts read the existing .env.local values, do not print the API key, and do not create patient, doctor, appointment, consultation or prescription rows. The doctor registry must be provisioned before the clinical migration. Doctor profiles and appointment doctorId assignments are administrative data-entry/backfill tasks and are never guessed from names.

## Clinical-data handling

Consultation notes, prescriptions and medical-record metadata are stored in separate protected tables. No clinical information is placed in browser local storage. File downloads are proxied through a server route that checks patient ownership, verified doctor assignment, or administrator role before using the server SDK to retrieve the file. Records are not exposed as public storage URLs.

Only PDF, JPEG and PNG uploads up to 10 MB are accepted; file signatures are checked in addition to the declared MIME type. Uploads roll back the stored file if the metadata row cannot be created.

## Verification boundary

GitHub Actions runs migration syntax checks, ESLint, TypeScript and a production build using placeholder Appwrite values. These checks do not connect to production Appwrite or prove live OTP delivery and user journeys. Do not describe the application as clinically production-ready until the Appwrite migrations, role provisioning, access tests with synthetic accounts, backup/restore checks and real workflow tests have been completed.
