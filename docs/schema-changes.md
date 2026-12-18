# Schema changes

## Appointment change requests (planned; not provisioned)

A new private table named `appointment_requests` is defined by
`scripts/provision-appointment-requests.mjs` and mirrored in
`appwrite.config.json`.

The table uses `$permissions: []` and `rowSecurity: true`. It contains only
request references, appointment snapshot metadata, the patient's stated
reason, status and administrator decision metadata. It does not duplicate
patient profile, contact, diagnosis or clinical-record fields.

The migration script is dry-run by default. It requires both `--apply` and
`CAREPULSE_ALLOW_APPOINTMENT_REQUESTS_SCHEMA_CHANGE=true` before creating
the new table, its columns and indexes. Columns explicitly declare
`required: true` or `required: false`; the script waits for all columns and
indexes to become available and fails on schema mismatches.

**Production status:** not executed. A production backup/export has not been
confirmed, so no Appwrite schema write has been performed. All 17 existing
tables, columns and rows are preserved.
