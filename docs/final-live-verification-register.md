# CarePulse final API-key and live-verification register

**Purpose:** Record implementation, schema and live-environment acceptance evidence. Keep unchecked items open until verified against safe synthetic accounts or provider state.

## 1. Appwrite schema migration

- [x] Run the clinical provisioning script under Node.js 22 with `APPWRITE_MIGRATION_API_KEY` loaded only in the PowerShell process. The migration completed successfully.
- [x] Verify `notifications.type` contains `lab_order_created`, `lab_result_ready`, `lab_order_cancelled`, and `lab_result_available`; Appwrite reports the enum column as `type: string`, `format: enum`, `status: available`.
- [x] Verify `notifications.resourceType` contains `lab_order`; the enum column is available.
- [x] Run the operations provisioning script under Node.js 22 with the same process-scoped migration key. The migration completed successfully.
- [x] Verify operations tables, columns and indexes. The reminder unique index, appointment indexes, doctor-availability indexes and waitlist indexes were available. The migration seeded the department catalogue.
- [x] Verify the department table's `slug_unique` index is available and all 114 curated department rows are present, have distinct slugs and are active.
- [x] Re-read schema metadata and the department catalogue only. No patient clinical rows were queried as part of migration verification.

Required migration-key scopes:
- `tables.read`, `tables.write`
- `columns.read`, `columns.write`
- `indexes.read`, `indexes.write`
- `rows.read`, `rows.write`
- `buckets.read`

The scripts used `APPWRITE_MIGRATION_API_KEY`, not the normal runtime `API_KEY`. The key was not written to the repository, `.env.local`, or Vercel. Revoke this migration key when no further schema changes are required.

The migration shell also needs `NEXT_PUBLIC_ENDPOINT`, `PROJECT_ID`, and `DATABASE_ID`. The clinical migration additionally needs `PATIENT_COLLECTION_ID`, `DOCTOR_COLLECTION_ID`, `APPOINTMENT_COLLECTION_ID`, and `NEXT_PUBLIC_BUCKET_ID`. The operations migration additionally needs `APPOINTMENT_COLLECTION_ID`, `DOCTOR_COLLECTION_ID`, and `DEPARTMENT_COLLECTION_ID`. These are identifiers/endpoints, not secrets; do not paste API keys into chat.

## 2. Appwrite IAM and staff identity

- [ ] Verify the deployed runtime `API_KEY` has `users.read` and `users.write` scopes for staff-role assignment and revocation.
- [ ] Verify the runtime key can write the required audit event rows.
- [ ] Use synthetic, email-verified staff accounts to test assignment, sign-in, route filtering, server-action permission denial and role revocation.
- [ ] Test at least receptionist, scheduler, operations manager, laboratory technician, auditor and medical-records manager roles.
- [ ] Confirm protected patient, doctor, administrator and platform-owner accounts cannot be converted into delegated staff accounts.
- [ ] Confirm role changes preserve unrelated Appwrite labels and are recorded in the audit trail.
- [ ] Verify that a revoked staff session no longer reaches protected routes/actions.

Do not test with real patient accounts or expose patient data. Role assignment UI and server actions are implemented, but no real account labels have been changed during code implementation.

## 3. Appwrite clinical access acceptance

- [x] Verify row-level security and empty table-level permissions. The live audit covered all 17 project tables, including all five clinical tables.
- [ ] Verify patient-private documents, explicit sharing, revocation and wrong-doctor denial using synthetic records.
- [ ] Verify a laboratory technician can process an order but cannot sign a doctor's review.
- [ ] Verify only the ordering doctor can review/release a laboratory result and the patient sees it only after review metadata is committed.
- [ ] Verify consultation signing, prescription reconciliation, vital-sign validation and audit warnings.
- [ ] Verify private bucket file access, download authorization and storage cleanup behaviour.

## 4. Vercel preview environment and provider keys

- [ ] Verify `GROQ_API_KEY` is present only in environments that need the AI feature; confirm quota, timeout and provider failure behaviour without logging the key or sending identifiable patient data.
- [ ] Configure `SENTRY_AUTH_TOKEN` if release source-map upload is required. The production deployment completed without it; Sentry reported that no release or source maps were uploaded.
- [ ] Configure Preview against a separate, non-production Appwrite project/database. The Vercel audit shows `NEXT_PUBLIC_ENDPOINT`, `PROJECT_ID`, `API_KEY`, `DATABASE_ID`, `PATIENT_COLLECTION_ID`, `APPOINTMENT_COLLECTION_ID`, and `NEXT_PUBLIC_BUCKET_ID` are Production-only; `DOCTOR_COLLECTION_ID` is shared with Preview. Do not copy production Appwrite credentials or point Preview at production patient data.
- [ ] Verify Preview points to the intended Appwrite project/database and does not accidentally write production patient data.
- [ ] Test the PR preview login, Appwrite access, chart queries and all three portals.
- [ ] Check Sentry source-map upload configuration if release source maps are required.
- [x] Deploy the merged main commit `9f3707e29b4b2b309764aa514edfd58e395d5d3e` to Vercel Production. Deployment `dpl_83Mij7BktDeQcj4f1yZizBzSwBMK` reached `READY` and Vercel confirmed it as the current production deployment.

## 5. Cloudflare appointment reminder scheduler

- [ ] Verify the deployed Worker `carepulse-appointment-reminder-scheduler`.
- [ ] Set `CAREPULSE_BASE_URL` to the intended Vercel alias.
- [ ] Set `CAREPULSE_CRON_SECRET` to exactly match the Vercel `CRON_SECRET` without printing either secret.
- [ ] Verify the 15-minute cron trigger is active.
- [ ] Invoke the worker and confirm the Vercel cron endpoint is not blocked by deployment protection/SSO.
- [ ] Verify an actual synthetic reminder run and idempotency/duplicate protection.
- [ ] Close GitHub issue #9 only after successful live execution.

## 6. External messaging and optional integrations

- [ ] SMS delivery is currently disabled in application code. Before enabling it, verify Twilio credentials, sender identity, destination-country requirements, consent and delivery callbacks.
- [ ] Verify any external AI/provider key used by optional features without exposing it in logs or chat.
- [ ] Keep optional integrations disabled until their credentials and failure paths are verified.

## 7. Live UI and analytics acceptance

- [ ] Verify dashboard chart totals against Appwrite counts and confirm the 100-row trend sample is clearly labelled as a sample, not a full historical aggregate.
- [ ] Test zero-data, one-record, large-value, invalid-value and unknown-status chart states.
- [ ] Verify the bundled 418-zone IANA catalogue, clinic selector and world clocks work across regions.
- [ ] Verify DST transitions and confirm appointment timestamps remain stored in UTC.
- [ ] Verify the department catalogue displays all seeded departments and that patient booking only offers services that are actually configured and active.

## 8. Production deployment and smoke checks

- [x] Merge PR #12 into `main` at `9f3707e29b4b2b309764aa514edfd58e395d5d3e`.
- [x] Deploy the merge commit to Vercel Production. Deployment `dpl_83Mij7BktDeQcj4f1yZizBzSwBMK` is `READY`.
- [x] Verify the production homepage, doctor sign-in, staff sign-in, admin IAM and admin laboratory routes return HTTP 200.
- [x] Verify unauthenticated requests to `/admin/iam` and `/admin/laboratory` receive the sign-in/passkey gate and no patient clinical content is returned.
- [x] Inspect production runtime error/fatal aggregates for the 15-minute window after smoke testing; no error groups were returned.
- [ ] Confirm the intended audience access policy. Vercel project settings report SSO protection enabled for production deployment URLs and all previews; the smoke-test fetch used the authenticated deployment inspection path.

## Current implementation boundaries

- Clinical and operations migrations are complete. Live schema metadata confirms the required notification enums, protected tables, operations columns/indexes, scheduling defaults, and 114 active departments.
- PR #12 is merged and the production deployment for the merge commit is ready. This does not replace role-based synthetic acceptance tests.
- Vercel Preview remains incomplete. The Cloudflare scheduler has passed source/bundle validation only; its deployed Worker, cron trigger and live synthetic reminder execution remain unverified.
- Schema migrations did not read or modify patient or appointment rows.
