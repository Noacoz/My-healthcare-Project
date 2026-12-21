# Schema change register

## Appointment change requests — test-only plan, not provisioned

The application contains an opt-in administrator-reviewed patient appointment-change workflow. Its proposed storage is a new private TablesDB table named `appointment_requests`.

**Current repository state**
- `APPOINTMENT_REQUESTS_ENABLED` defaults to false.
- The table is not declared in `appwrite.config.json`.
- No existing Appwrite table, column, enum, index or row is modified by the feature.
- The feature's patient action fails closed if the flag is enabled but the new table is unavailable.
- The notification resource type remains the existing `appointment` value. No `appointment_change_request` enum expansion is required.

**Test-project migration**

`scripts/provision-appointment-requests-test-project.mjs` creates only the new private table and its 15 required/optional columns and four indexes. It is dry-run by default and does not read credentials or contact Appwrite unless `--apply` is supplied.

Apply requires the dedicated `APPWRITE_TEST_*` variables, HTTPS, a project ID different from the production project ID, and `CAREPULSE_ALLOW_APPOINTMENT_REQUESTS_SCHEMA_CHANGE=true`. It refuses to alter an existing table with incorrect privacy, column or index definitions. It never updates the existing notifications enum.

**Production:** not authorized and not provisioned. Do not set the production feature flag or run this migration against production without separate owner approval, a confirmed backup/export, successful test-project provisioning and full end-to-end acceptance.
