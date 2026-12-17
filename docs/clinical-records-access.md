# CarePulse clinical-records access and patient sharing

## Laboratory orders, processing and result release

Laboratory orders use a protected `lab_orders` table linked to the patient row,
the original doctor profile, the source appointment and the ordering doctor user.
The doctor can create an order only through the existing appointment context
guard: the active doctor must own the started encounter. The server derives the
patient and doctor identifiers; browser input cannot select a different patient,
doctor or appointment owner. Each form submission uses a UUID as the Appwrite row
ID and retains it in the browser session until success. Retrying the same request
returns the existing order only when patient, doctor, appointment and all submitted
test fields match; reusing the key for different clinical content is rejected.
This prevents duplicate test orders after a network timeout or page refresh in the
same browser session.

The lifecycle is deliberately linear:

`requested → collected → processing → result_ready → reviewed`

An order may be cancelled only while `requested` or `collected`, with a
3–500-character reason. Cancellation is not permitted after processing begins.
The workflow rejects skipped steps, backwards moves, duplicate final transitions,
blank result summaries and missing report details. Concurrent status updates use
an Appwrite TablesDB transaction; a conflicting update receives a refresh message
rather than silently overwriting another action.

### Role responsibilities

- **Ordering doctor:** creates the order for the started encounter and is the
  only doctor permitted to review the result and release it to the patient.
- **Clinic administrator/staff:** uses the protected laboratory queue to mark
  samples collected, move collected samples into processing, enter the verified
  laboratory report, record routine/urgent workflow priority, and cancel eligible
  orders with a reason. The existing application has no separate laboratory
  technician role, so this workflow is currently restricted to authenticated
  administrators; a dedicated lab-staff role must be designed before assigning
  these actions to other accounts.
- **Patient:** sees the test request and progress in their own portal. The patient
  sees the report summary/details only after the ordering doctor records
  `status=reviewed`, `reviewedAt` and `reviewedByUserId`.

### Result confidentiality and notifications

Result details remain in the clinic/doctor context while the order is
`result_ready`. The original doctor receives a review notification, with a
separate message when the laboratory workflow has flagged urgency. The urgency
flag is operational metadata and is not a diagnosis or independent clinical
interpretation.

The doctor sees the report and must explicitly confirm review and release. Only
after the transaction commits does CarePulse notify the patient that their report
is available. Patient data retrieval independently enforces the reviewed status
and reviewer metadata before it returns the result details; hiding a section in
the UI is not the security boundary.

If the post-commit audit or notification side effect fails, the status change is
not misreported as rolled back. The action returns success with an administrator
warning and logs the affected order reference. A retry or manual review is needed
for the failed side effect.

### Laboratory schema

The reviewed migration adds:
- `patientId`, `doctorId`, `appointmentId`, `orderedByUserId`;
- `testName`, optional `testCode`, `priority`, `status`;
- `clinicalQuestion`, `instructions`;
- `orderedAt`, `collectedAt`, `processingAt`;
- `resultSummary`, `resultDetails`, `resultUrgency`;
- `resultEnteredByUserId`, `resultEnteredAt`;
- `reviewedByUserId`, `reviewedAt`;
- `cancellationReason`.

Indexes support patient chronology, doctor/appointment lookup, status queue and
appointment lookup. The table is provisioned with row-level security enabled and
no public table-level permissions. The action layer additionally checks the
table and column readiness before use. If the table is absent or incomplete,
existing clinical records remain available and the lab panels show a setup state.

No Appwrite migration is automatically run by the application. Apply the
provisioning script in a non-production environment first, validate the schema
and permissions, then plan production migration with backup/rollback controls.


## Prescription reconciliation and medication history

The doctor encounter view presents up to 20 recent prescriptions for the patient,
including active, completed and discontinued records. Clinicians are reminded to
confirm what the patient is actually taking; a prescription record alone does not
prove that a medicine was dispensed, started, taken as directed or completed.

Only the active original prescribing doctor can move a prescription from
`active` to either `completed` or `discontinued`. The server resolves the
prescription's source appointment and patient from Appwrite, checks that:
- the signed-in doctor profile is active;
- the prescription's doctor ID matches that doctor profile;
- the prescription patient ID matches the patient tied to the source appointment;
- the appointment is assigned to that doctor and its scheduled time has started.

The appointment may subsequently have been marked completed, cancelled or no-show;
the original prescriber can still reconcile a prescription that was validly issued
for the started encounter. The server does not permit a different doctor, another
patient, a future encounter or a prescription without a verifiable source encounter.

A non-empty reason between 3 and 500 characters is required. The only allowed
final statuses are `completed` and `discontinued`. Final records cannot be
reactivated or changed from one final status to another through this action.
The status change time, actor user ID and reason are stored separately from the
original prescription instructions. This preserves the original prescription and
makes the later reconciliation visible in the patient's portal.

The change uses an Appwrite TablesDB transaction. A competing update that changes
the prescription row before commit must fail with a conflict; the clinician is
asked to refresh rather than silently overwrite another action. Audit logging is
performed after commit. If the status saves but the audit event fails, the action
reports that the status has changed and administrator review is required; it does
not falsely report that the prescription remained active.

The patient portal displays the current prescription status and, when present,
the status-change date and reason. No medication is automatically renewed,
re-prescribed, or adjusted by reconciliation. The feature does not confirm
dispensing or adherence.

The optional reconciliation columns are:
- `statusChangedAt` — nullable datetime;
- `statusChangedByUserId` — nullable varchar;
- `statusChangeReason` — nullable text.

If these columns are not provisioned, the doctor sees an unavailable-state message
and the server fails closed without changing the prescription.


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
- up to twenty recent prescriptions, including active, completed and discontinued
  records, with reconciliation controls available only for active prescriptions;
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
timestamp. Sharing and revocation read the current patient/doctor/record state and
write the access change in one Appwrite transaction. A competing update must
conflict and be retried from a refreshed record rather than silently overwrite
another share decision. Revocation blocks future CarePulse views/downloads, but
cannot recall copies already downloaded, printed or saved outside the portal.

When a patient's primary physician changes, an old share is not automatically
transferred. The patient can see the clinician currently holding the share, revoke
the old share and separately share the file with the new primary physician. The
new physician receives a notification when access is granted.

Legacy records without sharing metadata are treated as private for explicit-share
listing and download authorization.

Patient upload compensation verifies whether the database row exists
before deleting a storage object after a failed write. If Appwrite cannot confirm
the row outcome, the private storage object is retained rather than risk leaving
a committed medical-record row pointing to a missing file. Audit and notification
failures after a successful upload or share do not reverse the committed clinical
change; the action reports an administrator-review warning.

Doctor-authored encounter documents remain downloadable by the authoring doctor
only when the document is linked to an appointment assigned to that doctor and the
appointment is scheduled/completed and has started. Patient-authored documents
require an explicit current share, even when an appointment ID is present. A
legacy document with no `uploadedByRole` is treated as clinician-authored only
when its recorded `doctorId` matches the requesting doctor and the appointment
checks pass.

## Live Appwrite schema rollout status

On 17 December 2026, the connected CarePulse TablesDB received additive schema
provisioning for the clinical workflows: `consultations`, `prescriptions`,
`medical_records`, `patient_vitals` and `lab_orders`. Each new table has row
security enabled and no table-level permissions. The required clinical indexes
were created and verified available. The existing `appointments.serviceId`
column was also added to support the service registry link.

The live `notifications.type` and `notifications.resourceType` enums still
need the laboratory values listed in the provisioning script. Do not weaken
those required columns or assign an artificial default to bypass this step.
Complete the enum expansion by running `scripts/provision-clinical-workflows.mjs`
with a short-lived `APPWRITE_MIGRATION_API_KEY` that has the required
`tables.read/write`, `columns.read/write`, `indexes.read/write`,
`buckets.read`, `rows.read` and `rows.write` scopes, then verify the stored enum elements. The migration
scripts intentionally do not use the normal runtime `API_KEY`.

No patient or appointment rows were read or modified during this schema rollout.
The checked-in `appwrite.config.json` now represents the live TablesDB schema,
including the newly provisioned tables and indexes. Schema readiness does not
replace synthetic-account access testing or production workflow acceptance.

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

Run schema provisioning with a dedicated, short-lived Appwrite migration key that has
`tables.read`, `tables.write`, `columns.read`, `columns.write`,
`indexes.read`, `indexes.write`, `rows.read`, `rows.write` and `buckets.read` scopes.
Do not add schema-management scopes to the normal runtime key or store a migration
key in Vercel production environment variables. Revoke the migration key after
the approved migration is verified.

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
- `prescription.completed`
- `prescription.discontinued`
- `lab.order_created`
- `lab.order_progress_updated`
- `lab.order_cancelled`
- `lab.result_entered`
- `lab.result_reviewed`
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
19. Only the original active prescribing doctor can reconcile a started encounter's
    prescription for its original patient; another doctor, another patient,
    future appointment, missing source encounter or inactive doctor is denied.
20. The prescription can transition only from active to completed or discontinued.
    A reason between 3 and 500 characters is mandatory; final states cannot be
    reactivated or switched by this action.
21. Competing reconciliation attempts use an Appwrite transaction; one successful
    commit wins and a conflicting attempt receives a refresh/retry message.
22. The patient sees the final status, change date and reason. A reconciliation
    never changes the original dose/instructions, renews the medicine or asserts
    that it was dispensed or taken.
23. If reconciliation columns are unavailable, the UI explains the setup state
    and the server does not modify the prescription.
24. Only the active doctor assigned to a started appointment can order a test;
    forged patient/doctor/appointment references are ignored or rejected.
25. Only an administrator can access the laboratory queue and change collection,
    processing, result-entry and eligible cancellation states.
26. The laboratory lifecycle cannot skip, reverse or repeat transitions; a
    cancellation reason and complete report are mandatory where applicable.
27. A doctor other than the original ordering doctor cannot review a result.
28. The patient cannot retrieve result summary/details while status is
    `result_ready`, even by bypassing the UI; details become available only when
    review status, reviewer ID and review timestamp are all present.
29. The urgency marker is shown as a laboratory workflow flag, not an automated
    clinical interpretation. The patient receives a notification only after
    successful doctor review; the ordering doctor is notified when a report is
    ready.
30. Concurrent status transitions conflict safely and do not overwrite newer
    state. Audit/notification failures after a committed update produce a
    warning without claiming the committed update failed.
31. With more than 100 active orders, the clinic queue explicitly indicates that
    the displayed first page is incomplete rather than claiming the entire queue
    has been shown.
32. Repeating the same lab order submission with the same UUID returns the original
    order only when all patient, doctor, encounter and test fields match; reusing
    the key for different clinical content is rejected.

Do not use real patient data as a substitute for staging acceptance. Do not run
this schema provisioning script against production without a separately reviewed
migration window and backup/rollback plan.
