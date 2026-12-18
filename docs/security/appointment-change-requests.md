# Patient appointment change requests

Patient cancellation and rescheduling are requests, not direct appointment mutations.

## Patient side

- The patient session is required inside the server action.
- The request input is Zod-validated and strict.
- The appointment is re-read and its `userId` must match the authenticated account.
- Only pending or scheduled future appointments can receive a request.
- Reschedule requests store a proposed UTC timestamp and a reason.
- A unique `pendingKey` equal to the appointment row ID prevents more than one active request for that appointment.
- Creating a request never updates the appointment row, cancellation reason or schedule.
- Patient-facing responses explicitly state the existing appointment remains unchanged until approval.

## Admin side

- Listing and review require `appointments:manage` inside each server action.
- Only pending requests with the matching active `pendingKey` can be reviewed.
- Approval uses an Appwrite transaction to re-read the request and appointment, verify patient ownership, original status, schedule and `$updatedAt` snapshot, then update both rows atomically.
- Reschedule approval rechecks the doctor assignment and doctor/patient availability immediately before the transaction.
- Rejection closes the request only; it does not modify the appointment.
- A late or concurrent appointment update makes approval fail with a conflict rather than overwriting the new state.
- Audit and notification side effects occur after the transaction. A saved decision is not rolled back if one of those side effects fails; the action returns a warning when audit persistence reports failure.
- Approved cancellation invokes the existing waitlist matching flow after commit.

## Activation and provisioning

- `APPOINTMENT_REQUESTS_ENABLED` is server-only and defaults to false.
- When the flag is false or the table is missing, patient request actions fail closed. They never fall back to direct appointment updates.
- Provision the private `appointment_requests` table only after a confirmed backup/export.
- The `appointment_requests` migration is dry-run by default and requires `--apply` plus `CAREPULSE_ALLOW_APPOINTMENT_REQUESTS_SCHEMA_CHANGE=true`.
- Patient request notifications use the `appointment_change_request` resource type. Appwrite currently stores `notifications.resourceType` as a required enum. The dedicated `scripts/provision-notification-resource-type.mjs` migration is strictly additive, requires `APPWRITE_TEST_*` variables, refuses the project ID configured by this repository, and requires `--apply` plus `CAREPULSE_ALLOW_NOTIFICATION_RESOURCE_TYPE_SCHEMA_CHANGE=true`.
- Run the notification enum migration only against a separate test Appwrite project first. No test project is currently connected, so do not run this migration against production; request owner approval and test-project access before any schema mutation.
- This repository change does not execute either migration or modify production data.

## Known limitations

- The admin list is capped at 100 pending rows and does not yet include pagination.
- Availability can still race with a separate appointment booking for a different appointment row. The existing scheduling conflict checks are repeated at approval; global slot serialization/unique slot reservation is a separate future improvement.
- Notification writes are best-effort post-commit; the request and appointment state remain authoritative.
