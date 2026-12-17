# Appointment concurrency controls

## Same-record transitions

Patient, doctor and administrator appointment mutations now use
`updateRowIfSnapshotCurrent`. The helper:

1. starts a short Appwrite TablesDB transaction;
2. re-reads the target row inside that transaction;
3. compares its `$updatedAt` value with the version observed before the
   action's validation work;
4. stages the update and reads the staged row;
5. commits before returning success.

A stale snapshot is rejected. An Appwrite transaction conflict (HTTP 409) is
normalized to `APPOINTMENT_STATE_CONFLICT`. The UI asks the actor to refresh
and review the new state. Notifications, audit events, waitlist actions and
revalidation happen only after the state update helper has committed.

This is applied to:
- patient time-change requests and cancellations;
- doctor acceptance, time proposals, patient proposal responses, request
  declines and booking declines;
- administrator scheduling, cancellations and appointment outcomes;
- waitlist offer acceptance, decline, expiry and withdrawal.

The unit tests use a transaction double to exercise a successful commit, a
stale version detected at read time, and a conflicting writer detected at
commit time. This validates application control flow; it is not a live
Appwrite concurrency test.

## Known race classes not solved by a same-row transaction

### Different appointments competing for the same provider/patient time

Availability checks scan other appointments before the selected appointment
row is updated or created. Two requests on different appointment rows can
both observe an open interval and both pass the checks. The current
`doctorId_schedule_idx`, `userId_schedule_idx` and status indexes are regular
lookup indexes, not a uniqueness constraint on intervals.

This requires a reservation/lock model shared by every booking path. A future
schema design must lock both the doctor's and patient's occupied time ranges,
include configured provider buffers, use short expiries for abandoned holds,
and release locks safely after the appointment change commits. It must cover
patient booking, administrative scheduling, doctor rescheduling and waitlist
acceptance. Do not claim that this PR prevents all double bookings.

### Multiple waitlist offer workers for one released appointment

The candidate claim is transactional for one waitlist row, which prevents the
same candidate from being claimed twice. It does not by itself prevent two
workers from claiming two different candidates for the same cancelled
appointment. The existing `offeredAppointmentId_status_idx` is not unique.
A dedicated deterministic offer/slot reservation is needed before the
candidate can be marked offered.

### Duplicate active waitlist joins

Joining currently checks active requests and then creates a row. Two concurrent
joins for the same patient and doctor can race because the current indexes are
not unique conditional indexes. This needs an atomic active-membership key or
a deterministic lock.

### Side-effect delivery after a successful state commit

Notifications and audit events are issued after the appointment transaction
commits. If the process stops after commit but before those calls complete,
the appointment state is correct but one or more notifications/audit events
may be missing. Exactly-once/retryable delivery needs a transactional outbox
and idempotent consumers.

## Data and deployment safety

This change modifies application code and tests only. It does not alter
Appwrite schema, patient records, appointments, waitlist rows, environment
variables, or production deployments. No live concurrency test was performed.
