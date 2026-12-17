# CarePulse appointment and availability concurrency controls

## Same-record state transitions

Patient, doctor, administrator and waitlist state changes use
`updateRowIfSnapshotCurrent`. The helper starts a short Appwrite TablesDB
transaction, re-reads the row, compares the current `$updatedAt` value to the
snapshot used by the action, stages the update and commits. A stale snapshot
or transaction conflict is returned as `APPOINTMENT_STATE_CONFLICT`; the
caller must refresh rather than overwrite a newer state.

The same-record guard covers:
- patient appointment time-change requests and cancellations;
- doctor appointment acceptance, time proposals, patient proposal responses,
  request declines and booking declines;
- administrator scheduling, cancellations and terminal outcomes;
- waitlist offer acceptance, decline, expiry and withdrawal.

## Cross-record booking and availability mutexes

The private `appointment_schedule_locks` table supplies deterministic
provider-day and patient-day mutex rows. Every lock row contains only:
- `resourceType`: `doctor`, `patient` or `waitlist`;
- `resourceId`: the internal provider/patient ID or keyed waitlist-membership digest;
- `clinicDate`: the relevant clinic-local date (or the fixed `membership` key for waitlist joins);
- `revision`: an incrementing integer used to make each transaction write
  the shared mutex row.

The row ID is `sl-` plus 132 bits of HMAC-SHA256 output keyed by the dedicated
`CAREPULSE_SCHEDULE_LOCK_SECRET`. The raw identifier is not included in the
row ID. The secret must be at least 32 characters, remain stable for the life
of the lock table, and be independently generated for production and preview.
Do not use the Appwrite API key as the HMAC secret. Changing the lock secret
without a coordinated lock-table migration would create a second namespace
and would break mutual exclusion across versions.

The table is configured with row security enabled, no table-level permissions
and no indexes. The idempotent operations migration provisions it. The lock
helper uses a 30-second Appwrite transaction and acquires all deterministic
lock IDs in sorted order. Booking or availability writes are staged in the
same transaction as the lock revision updates. A competing writer receives
HTTP 409 and is returned as `APPOINTMENT_SCHEDULE_CONFLICT`; the UI asks the
actor to refresh instead of blindly retrying.

The lock builder:
- uses the clinic's configured timezone when deriving clinic-local dates;
- locks every clinic date touched by the half-open occupied interval, including
  intervals that cross midnight;
- includes the clinic provider buffer on both sides of provider occupancy;
- locks the old and new provider/patient dates when an existing appointment
  moves;
- supports provider-only locks for availability-window operations that do not
  involve a patient account.

Patient booking, administrator scheduling, doctor acceptance, patient
acceptance of a doctor-proposed time, waitlist acceptance, waitlist offer
allocation and waitlist joining use the same mutex namespace. The current
patient booking action requires a verified, linked doctor before creating an
appointment; no doctorless intake path is claimed as active functionality.

Doctor availability create, cancel and time-off block operations also take the
provider-day mutex. Their overlap/active-appointment checks run while the
mutex is held, and the create/update is committed in that same transaction.
Cancellation and blocking also inspect live waitlist offers; an unexpired
offer occupies the provider's offered interval, extended by the clinic buffer.
Missing or malformed offer timing fails closed, and the doctor must wait for
the offer to be declined, accepted or expire before removing that availability.
This prevents a booking or waitlist hold and a conflicting time-off edit from
each passing against stale availability state.

## Waitlist offers are temporary holds

A live, unexpired `offered` row is treated as occupied provider and patient
time. It also consumes the provider's configured daily appointment capacity.
Expired offers stop holding a slot according to the stored expiry timestamp.
The accepting patient excludes only their own offer and deterministic booking
row during final availability validation.

Waitlist offer allocation acquires the provider-day and candidate-patient-day
mutex, re-reads the cancelled appointment inside the transaction, checks for
another unexpired offer for that released appointment, validates the
candidate's availability, and claims the waitlist row within the same
transaction. This prevents two allocation workers from offering one released
appointment to different patients. Acceptance creates (or verifies) the
deterministic appointment row and marks the waitlist row accepted in the same
transaction. A retry can verify and return the already accepted booking.

## Verification

The regression suite covers:
- successful, stale and competing same-row transactions;
- new lock-row creation races and revision updates to existing lock rows;
- deterministic HMAC row IDs and clinic-day scoping;
- clinic-midnight and DST boundaries;
- provider buffers and provider-only 12-hour availability locks;
- waitlist active-offer holds, daily-capacity accounting and acceptance
  exclusion;
- source assertions that patient, doctor, administrator, waitlist and
  availability write paths use the shared mutex.

The tests use transaction doubles and source assertions. They do not replace
live Appwrite concurrency tests using separate synthetic patient and doctor
accounts. The transaction's 30-second lifetime also means the live test must
include representative data volume and query latency.

## Remaining risks and deployment gates

### Duplicate active waitlist joins

The waitlist resource type also supports a global membership mutex. Its
resource key is a keyed HMAC of the patient account ID and doctor profile ID;
the row ID is another HMAC-derived 36-character key. It uses the same private
lock table and transaction path as appointment-day locks, with the synthetic
clinicDate value `membership`. A join rechecks active `waiting`/`offered`
rows while holding the mutex and creates the new entry in the same
transaction. A concurrent join for another preferred date uses the same key
and loses the mutex commit. Unit tests cover deterministic same-pair keys and
distinct keys for other patient/doctor pairs.
### Live Appwrite concurrency acceptance

The transaction-double tests validate deterministic lock-key and commit-conflict
control flow, not real Appwrite serialization under network latency or separate
sessions. Before production enablement, the live test must cover patient/admin/
doctor booking, availability cancellation and blocks during active waitlist
offers, simultaneous waitlist joins for the same patient/doctor, competing
offer workers, expiry and idempotent acceptance. Use synthetic identities only.

### Notification and audit delivery

Notifications and audit events are issued after the booking transaction
commits. If a process stops between commit and those calls, the appointment
state remains correct but an event may be missing. Reliable retries and
exactly-once effects require a transactional outbox and idempotent consumers.

### Coarse day-level contention

A doctor or patient can have two non-overlapping bookings on the same clinic
day, but concurrent writes to that day's mutex row still serialize. Under
simultaneous load, one may receive a temporary conflict and need to refresh.
This intentionally favours preventing double-booking over maximum concurrency.
Do not replace day locks with interval buckets without preserving provider
buffers, appointment duration, timezone boundaries, old/new schedule moves
and waitlist holds.

### Required before production enablement

1. Generate and securely configure a stable random
   `CAREPULSE_SCHEDULE_LOCK_SECRET` (at least 32 characters) in each
   environment. Keep production and preview secrets independent.
2. Apply the operations schema migration in each environment and verify the
   `appointment_schedule_locks` table is enabled, row-secured and has no
   table-level permissions.
3. Execute controlled Appwrite concurrency acceptance tests with separate
   synthetic patient/doctor accounts for patient booking, admin scheduling,
   doctor acceptance/reschedule, availability edits and competing waitlist
   workers.
4. Verify the same-slot conflict, daily-cap, expired-offer, idempotent retry
   and expected refresh-message paths.

The lock helper fails closed when the database or stable secret is missing.
This PR changes source configuration and the idempotent migration only; the
production Appwrite schema, patient/appointment/waitlist rows, Vercel
environment variables and deployments have not been changed.
