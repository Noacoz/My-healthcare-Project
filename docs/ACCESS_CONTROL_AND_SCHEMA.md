# CarePulse access model and current data boundary

This document records the current application behavior and the explicit boundary between code deployment and live Appwrite schema changes.

## Existing Appwrite resources (preserve these IDs)

The existing production project remains the source of truth:

- Endpoint: \`https://fra.cloud.appwrite.io/v1\`
- Database: \`carepulse\`
- Existing tables: \`patients\`, \`appointments\`, and \`otp_attempts\`
- Existing storage bucket: \`patient-documents\`

The application continues to use the existing TablesDB resources. No project, database, table, bucket, row, or patient record is created, deleted, or migrated by the application build.

## Authentication roles

### Patient

- Uses the existing email one-time-password flow.
- Receives an HTTP-only \`cp-patient-session\` cookie.
- An account with the \`admin\` or \`doctor\` label is rejected by the patient OTP flow and by the patient server-side guard.
- Patient data actions derive the user ID from the Appwrite session. They do not trust a user ID supplied by a browser form.

### Administrator

- Uses email/password sign-in.
- The Appwrite account must have the \`admin\` label.
- Receives an HTTP-only \`cp-session\` cookie.
- A session created for an account without the required label is revoked rather than left active.

### Doctor

- Uses the separate \`/doctor/login\` page and email/password sign-in.
- The Appwrite account must have the \`doctor\` label and must not have the \`admin\` label.
- Receives an HTTP-only \`cp-doctor-session\` cookie.
- Doctor appointment access requires a protected row in the doctor registry whose immutable \`userId\` equals the authenticated Appwrite account ID.
- Assigned appointments are queried by the doctor registry row ID in the appointment \`doctorId\` column. A display name is never used as an authorization key.

Doctor label assignment and doctor profile provisioning are administrative steps. Do not grant the label or create a profile for an unverified person. The production application does not yet provide a complete doctor invitation/staff provisioning UI.

## Current portal capabilities

- Patient portal: own profile summary, own appointment list, appointment rescheduling and cancellation while the appointment is still in the future and pending/scheduled.
- Doctor portal: appointment schedule only after the doctor profile and appointment doctor-ID migration are installed. Until then, it displays a setup-required state.
- Admin portal: existing appointment management and status counts remain in place.

Clinical notes, encounter completion, prescriptions, medical-record uploads, doctor availability management, staff provisioning, and patient messaging are not represented as working features yet. They require dedicated protected tables and reviewed write workflows. They must not be simulated with browser state or written into unrelated patient/appointment fields.

## Doctor registry schema migration (prepared, not executed)

The idempotent script \`scripts/provision-doctor-registry.mjs\` prepares the next step:

- Creates the configured doctor registry table if absent, with row security enabled and no client permissions.
- Adds an optional \`doctorId\` column to the existing \`appointments\` table if absent.
- Adds indexes for patient appointment lookup, doctor schedule lookup, doctor account mapping, and admin appointment status counts.
- Does not create doctor accounts, assign doctor labels, insert doctor profiles, or rewrite existing appointments.

Run it only after reviewing the live project and making a restorable Appwrite backup:

\`\`\`powershell
npm run appwrite:provision-doctors
\`\`\`

The script reads the existing \`.env.local\`; never paste or print the API key. It does not output the secret. After the structure is ready, an administrator must create doctor registry rows with verified Appwrite user IDs. Existing appointments are not auto-assigned because name-based backfilling could assign a patient's records to the wrong clinician.

## Important existing-schema security condition

The current live TablesDB snapshot showed the three existing tables with row security disabled and no explicit table permissions. Server actions therefore use the privileged API key and must enforce role and ownership checks on every read and write. The API key must remain server-only and must never be exposed through a \`NEXT_PUBLIC_\` variable.

Before enabling clinical records or prescriptions, provision dedicated tables, use immutable doctor and patient IDs, review table/row permissions, and add audit trails. The application deployment does not perform those live schema changes.

## Verification

The GitHub Actions workflow runs lint, TypeScript checking, and a Next.js build using non-secret placeholder Appwrite values. It does not connect to or modify production Appwrite data. A passing build is static/build verification, not proof that OTP delivery, sessions, Appwrite queries, or real user workflows have been exercised.
