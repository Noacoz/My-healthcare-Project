# Administrator-reviewed appointment change requests

## Intended behavior

When the server-only `APPOINTMENT_REQUESTS_ENABLED` flag is exactly `true`, patient cancellation and rescheduling submissions create a separate pending row in `appointment_requests`. They do not update the underlying appointment. The patient portal tells the patient that the original booking remains unchanged until an administrator reviews the request.

When the flag is absent or false, the existing patient appointment flow remains unchanged. When the flag is true but the private request table is unavailable, request creation fails; there is no fallback to directly mutating an appointment.

## Authorization and notification

- Patient submission requires the authenticated patient session and checks appointment ownership and editable/future status.
- Administrator listing and decisions require `appointments:manage` inside each server action.
- A workspace-wide request notifier polls through that same permission-checked action. It is mounted only for administrators with `appointments:manage` and only while the feature flag is enabled. It does not require `audit:read`.
- The audit event and patient confirmation notification use the existing `appointment` resource type. No new notification enum element is introduced.
- The administrator review panel shows the request reason, original time, optional requested time and appointment reference. The list is currently limited to the latest 100 pending requests.

## Concurrency and transaction boundary

Approval acquires `withAppointmentScheduleLocks` for the patient and doctor clinic-day resources. Rescheduling reserves both the previous and requested clinic-day lock sets. Within that same Appwrite transaction the action:

1. Re-reads the pending request and appointment.
2. Verifies patient ownership, appointment state, original schedule and the recorded `$updatedAt` snapshot.
3. Revalidates doctor and patient availability while the shared scheduling locks are held.
4. Updates the appointment and request state with snapshot-checked transactional writes.

A conflicting booking/approval fails with a safe conflict response; it must not overwrite another transaction. Cancellation approval also reserves the existing doctor/patient clinic-day locks before it changes the appointment. Rejection changes only the request row and leaves the appointment unchanged. Waitlist matching after an approved cancellation is invoked only after the approval transaction commits.

The deterministic unit regression test stages two concurrent reservations for the same schedule-lock row and confirms that only one transaction can commit.

## Schema and environment isolation

The workflow is disabled by default. No `appointment_requests` table is added to `appwrite.config.json`, no existing production table or enum is modified, and the migration is not executed by CI or deployment.

`scripts/provision-appointment-requests-test-project.mjs` is dry-run by default. Apply requires:
- `--apply`
- `APPWRITE_TEST_ENDPOINT` using HTTPS
- `APPWRITE_TEST_PROJECT_ID` that is different from the repository's production project ID
- `APPWRITE_TEST_DATABASE_ID`
- `APPWRITE_TEST_MIGRATION_API_KEY`
- `CAREPULSE_ALLOW_APPOINTMENT_REQUESTS_SCHEMA_CHANGE=true`

The migration creates only a new private table with row security enabled and empty table permissions, then verifies the 15 expected columns and four indexes. Existing columns with mismatched types, required flags or enum values cause it to stop rather than modify them. It does not update the `notifications` enum or any other table.

**Production gate:** do not provision this table, enable the feature flag in Production, or treat the workflow as operational until an isolated test Appwrite project is available and the owner separately authorizes production schema work.

## Known limitations

- The administrator panel currently loads at most 100 pending requests; pagination should be added before a clinic expects larger request volumes.
- Notifications are post-write best-effort effects. The request row and appointment transaction are authoritative; the action returns a warning if an audit/notification side effect fails.
- No end-to-end appointment-request acceptance test has been run against a separate Appwrite test project yet. Static/unit tests do not replace that integration acceptance.
