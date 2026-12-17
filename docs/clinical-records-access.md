# CarePulse clinical-records access and patient sharing

## Structured vital signs and observations

The clinical workflow migration provisions a protected `patient_vitals` table.
Observations are clinician-authored, tied to the patient, active doctor and
specific appointment, and are readable by the patient through their own portal.

Stored values use canonical integer units to avoid floating-point conversion drift:

- Blood pressure: systolic/diastolic in mmHg; both are required together and
  diastolic must be lower than systolic.
- Heart rate: beats per minute.
- Respiratory rate: breaths per minute.
- Oxygen saturation: percent (0–100); zero is a valid numeric value and is not
  treated as an omitted field.
- Temperature: tenths of a degree Celsius (for example, 36.8 °C is stored as 368).
- Weight: grams (for example, 68.5 kg is stored as 68,500 g).
- Height: millimetres (for example, 172.0 cm is stored as 1,720 mm).
- Optional observation notes: plain text, maximum 2,000 characters.

The server validates ranges, requires at least one measurement, enforces the
blood-pressure pair, and derives patient/doctor/encounter identifiers from the
authenticated assigned appointment. A client cannot submit a different patient
or doctor ID. Only the active doctor assigned to a started scheduled/completed
appointment may record observations. Pending, cancelled, future or differently
assigned appointments are rejected.

Patients see their own readings read-only, newest first, with measurement units
shown. Doctors see readings for the specific encounter they are assigned to.
Unknown observations are omitted, not rendered as zero. If the optional table or
columns are not provisioned, the rest of the patient clinical portal continues
working and the observation panels explain that the feature is unavailable.

CarePulse does not calculate BMI, flag abnormal results, recommend treatment or
make a diagnosis from these observations. Clinicians must interpret measurements
in the patient's clinical context and explain them to the patient.


## Scope

This document describes the clinical-records and patient-portal changes in the
`feat/carepulse-clinical-records-portal` workstream. It is an implementation
contract for review and testing, not a statement that production Appwrite
migrations or a deployment have occurred.

## Patient-entered health history

Patients can update only their own self-reported:

- allergies and reactions;
- current medicines, including over-the-counter medicines and supplements;
- past medical history;
- family medical history.

The action derives the account ID from the authenticated patient session, requires
exactly one patient row for that account, validates field sizes, and writes an
audit event. The submitted data does not overwrite clinician-authored consultation
notes, diagnoses or prescriptions.

A blank field means **not recorded or unknown**. It must not be interpreted as
"No known allergies" or "no medication". Patients are instructed to enter an
explicit statement only when it is accurate. They are also warned not to stop or
change a medicine based on the form.

## Doctor clinical context

A doctor must have an active doctor profile and must be assigned to the requested
appointment. The appointment must be `scheduled` or `completed`; pending,
cancelled, no-show and appointments assigned to another doctor do not grant access
to this clinical context.

For an eligible appointment, the doctor view returns:
- self-reported patient health history;
- up to five recent signed/amended consultations;
- up to ten active prescriptions;
- only medical documents whose current sharing state is `shared` and whose
  `sharedWithDoctorId` exactly matches the signed-in doctor's active profile.

Missing or empty history remains explicitly unknown, not a negative finding.
Patient-entered medication data is not a substitute for reconciliation with the
patient or a clinician's current prescription review.

## Medical-document upload and sharing

Patient uploads are private by default. Merely attaching a document to a patient
profile or supplying an appointment ID does not grant a doctor download access.

A patient can explicitly share one document with the active primary physician
linked to their own patient profile. The server:
1. authenticates the patient session;
2. resolves the patient's own profile;
3. resolves the primary doctor ID from the database, never from browser input;
4. verifies that the doctor profile is active;
5. records `sharingStatus=shared`, `sharedWithDoctorId` and `sharedAt`;
6. writes an audit event.

The patient can revoke a share. Revocation changes the sharing state to
`revoked` and records `revokedAt`. A later share is an explicit new operation;
`sharedAt` records the later grant and `revokedAt` retains the last revocation
timestamp. Revocation blocks future CarePulse views/downloads, but cannot recall
copies already downloaded, printed or saved outside the portal.

When a patient's primary physician changes, an old share is not automatically
transferred. The patient can see the clinician currently holding the share, revoke
the old share and separately share the file with the new primary physician. The
new physician receives a notification when access is granted.

Legacy records without sharing metadata are treated as private for explicit-share
listing and download authorization.

Doctor-authored encounter documents remain downloadable by the authoring doctor
only when the document is linked to an appointment assigned to that doctor and the
appointment is scheduled/completed and has started. Patient-authored documents
require an explicit current share, even when an appointment ID is present. A
legacy document with no `uploadedByRole` is treated as clinician-authored only
when its recorded `doctorId` matches the requesting doctor and the appointment
checks pass.

## Schema prerequisite

The reviewed clinical workflow provisioning script adds optional columns to
`medical_records`:

- `sharedWithDoctorId` — nullable varchar;
- `sharingStatus` — nullable enum: `private`, `shared`, `revoked`;
- `sharedAt` — nullable datetime;
- `revokedAt` — nullable datetime.

The migration also adds `sharedWithDoctorId_status_idx` for the doctor's explicit
share inbox. The inbox is available independently of an appointment assignment,
but returns only documents currently shared with the authenticated active doctor.

No migration is run automatically by the application. Patient-private uploads
continue to work when these optional columns are not yet installed. An attempted
share or revoke returns a clear schema-not-ready response until the reviewed
migration has been applied and all columns are available.

## Failure and abuse cases addressed

- Missing/expired patient or doctor session: deny the action with a safe response.
- Duplicate or missing patient profile: refuse to update patient history.
- Doctor pending/inactive profile: deny clinical context and sharing target.
- Appointment belongs to a different doctor or patient: deny the clinical context.
- Patient submits a forged doctor ID: ignored; the primary physician is resolved
  server-side from the patient's profile.
- Patient tries to access another patient's record: return unavailable.
- Patient uploads a malformed, oversized or mismatched file: reject before
  persisting it.
- Patient has no active primary physician: allow a private upload, but do not
  allow sharing.
- Sharing schema is not provisioned: private uploads remain available, sharing
  operations fail closed with an explanatory message.
- Patient revokes sharing: the doctor no longer appears in the explicit-share
  list and the download check rejects that share.
- Primary physician changes: existing shares remain bound to the old doctor;
  access is not silently transferred.
- Legacy records have no sharing state: treat as private.
- Download by an unauthorised user: return the same not-found response used for
  unavailable records, avoiding record-existence disclosure.
- Audit events record access/sharing operations without embedding the medical
  content in the event summary.

## Audit actions

- `patient.clinical_history_updated`
- `clinical.patient_context_viewed`
- `patient.vitals_recorded`
- `medical_record.uploaded`
- `medical_record.shared_with_primary_doctor`
- `medical_record.sharing_revoked`
- `medical_record.downloaded`
- `medical_record.shared_inbox_viewed`

## Acceptance tests still required

Use synthetic patient and doctor accounts in a non-production environment:

1. Patient A updates history; Patient B cannot read or modify it.
2. Blank allergies remain labelled not recorded.
3. Pending/cancelled/no-show or another doctor's appointment does not expose
   clinical context.
4. Assigned doctor sees only the allowed clinical context.
5. Private patient-uploaded document is absent from doctor context and fails
   doctor download, even if it carries an appointment ID.
6. Explicit share to active primary doctor appears in that doctor's shared inbox
   even without a current appointment and permits download.
7. Another active doctor cannot list or download that shared file.
8. Revocation immediately removes it from the authorized view and blocks future
   downloads; the patient is told that prior external copies cannot be recalled.
9. Changing primary doctor does not transfer an existing share.
10. Doctor-authored document access is limited to its authoring doctor and started,
    assigned encounter.
11. Private patient uploads still work before the optional sharing columns exist;
    share/revoke fail closed with a schema-not-ready message.
12. File validation, cleanup after row-write failure, audit events, doctor
    notifications and concurrent share/revoke attempts are checked.
13. A legacy clinician-authored record with a matching `doctorId` remains available
    to its authoring doctor; a legacy patient upload without a current share stays
    private.
14. The doctor inbox filters out revoked shares, inactive doctor profiles and
    records whose patient row can no longer be resolved.
15. A doctor can record one or multiple vital values only for the assigned,
    started encounter; a different doctor, pending appointment, future appointment
    or patient-submitted doctor ID is rejected.
16. Missing vital fields remain absent, blood pressure requires a valid pair,
    diastolic must be lower than systolic, out-of-range values are rejected, and
    zero oxygen saturation is not mistaken for an empty field.
17. The patient sees only their own readings in read-only form; the doctor sees
    only readings for the assigned encounter. No clinical score or diagnosis is
    generated from the readings.
18. If the optional vital table/columns are unavailable, clinical notes and
    medical records remain readable and vital panels fail gracefully.

Do not use real patient data as a substitute for staging acceptance. Do not run
this schema provisioning script against production without a separately reviewed
migration window and backup/rollback plan.
