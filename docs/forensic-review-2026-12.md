# CarePulse Forensic Review — 2026-12

**Review date:** 2026-12-19  
**Repository:** `Noacoz/My-Healthcare-Project`  
**Baseline:** `2a1380781d90a2e66fafec4fb2068e4d2c607801`  
**Reviewed main:** `205223cf1987b15f654b185bc68552172d2c361f`  
**Scope:** Main-branch history, all 64 files changed since baseline, scheduling/authentication/clinical-record paths, Appwrite configuration, CI evidence and security controls.

This document contains no patient information, credentials, API keys or secret values.

## 1. Executive summary

- Main is seven commits ahead of the baseline and zero commits behind it.
- Seven requested PRs are present: #13, #15, #16, #17, #18, #19 and #21.
- The latest main CI run passed.
- No production schema changes, deployments, environment changes, key rotations, data deletions, force-pushes or merges were performed during this review.
- Current production lock state (supplied by the owner): `CAREPULSE_SCHEDULE_LOCK_SECRET` is unset and `appointment_schedule_locks` is absent.
- Scheduling mutations fail closed in that state. Read-only availability can still display slots, and several mutation paths return generic rather than configuration-specific messages.
- Stage 2 must not begin while the Critical/High findings and scan/backup gates below remain open.

## 2. Main history audit

### 2.1 Commits in main order

All seven main commits have author **Noah Mutharimi** (GitHub account `Noacoz`) and committer **GitHub**.

| Order | PR | Commit | Commit date (UTC) |
|---:|---:|---|---|
| 1 | #13 | `f4b4309f2373f16fa5c45f1d353a69bb70f8b5b6` | 2026-12-19 12:40:26 |
| 2 | #15 | `5029385f9568c3493282f435ede7e484be2d45c7` | 2026-12-19 12:40:31 |
| 3 | #21 | `3ff88ee43f7d1e40f4675fb0abce5468dd7e5255` | 2026-12-19 12:42:50 |
| 4 | #18 | `878fba6ddf5400b2c68383cc7f772cf8341f53fc` | 2026-12-19 12:45:41 |
| 5 | #16 | `b5069081042b68324db8bd3f58cb30399f41ff51` | 2026-12-19 12:48:48 |
| 6 | #17 | `1d4b42c588f0c3ba853e5626d4dd61f12364983c` | 2026-12-19 12:53:21 |
| 7 | #19 | `205223cf1987b15f654b185bc68552172d2c361f` | 2026-12-19 12:54:20 |

GitHub compare reports **7 commits ahead, 0 behind, 64 changed files**.

### 2.2 CI evidence

The PR-head CI runs were queried by their exact PR head SHA. The corresponding main push runs were also checked by exact merge commit SHA.

| PR | PR head SHA (short) | PR-head run | Main push run | Result |
|---|---|---:|---:|---|
| #13 | `da24765` | 50170156172 | 50488543447 | PASS |
| #15 | `a8d78d5` | 50394260552 | 50488553286 | PASS |
| #21 | `b1e5f2a` | 50488285986 | 50488775308 | PASS |
| #18 | `abc705a` | 50488865253 | 50489046399 | PASS |
| #16 | `8c617b9` | 50489201445 | 50489337839 | PASS |
| #17 | `f5f685c` | 50489479921 | 50489760296 | PASS |
| #19 | `53a3dd4` | 50489669142 | 50489848975 | PASS |

PR #21 also passed its dedicated authentication UI workflow: run `50488285920`.

The seven integrations are squash-style commits. PR timelines contained commit and merged events; no `head_ref_force_pushed` event was found. This is not a complete repository-wide audit-log guarantee. Comparison of the current combined tree and PR-specific changes found no evidence that the requested PR files were dropped.

### 2.3 Latest main CI

Latest main commit: `205223cf1987b15f654b185bc68552172d2c361f`  
Run: `50489848975`  
Result: **SUCCESS**

TypeScript, ESLint, production dependency audit, tests and production build completed successfully.

## 3. Critical and High findings

### CRITICAL-01 — Cross-patient clinical reason disclosure

**File:** `lib/actions/waitlist.actions.ts`, `respondToWaitlistOffer()`, around line 452.

When a waitlist patient accepts a released slot, the new appointment is populated using `currentSlotAppointment.reason`. That is the reason from the cancelled appointment and may belong to a different patient.

**Impact:** Potential disclosure of another patient's clinical reason to the waitlist patient and their clinician.

The current production lock configuration prevents the protected acceptance path from completing. The code must nevertheless be fixed before the lock table/secret is enabled.

**Required fix:** Use the accepting patient's own `entry.reason`, with a generic static fallback. Add a regression test proving that the cancelled appointment's reason never enters the new appointment.

### HIGH-01 — OTP verification can create unbounded attempt rows

**File:** `lib/actions/patient-auth.actions.ts`, `verifyPatientOtp()` and `reservePatientOtpVerificationAttempt()`.

The public verification action reserves an Appwrite attempt row from the caller-supplied token ID before attempting Appwrite session creation. It does not apply an IP verification limit before this write. Distinct fabricated IDs can therefore create distinct rows. Cleanup retains these rows until they are at least 24 hours old.

**Impact:** Unauthenticated storage and transaction exhaustion.

**Required fix:** Add a transactional IP-based verification limit before reservation; fail closed if the trusted client IP is unavailable; validate Appwrite-compatible token ID length; add repeated-invalid-ID and concurrent-attempt regression tests. Preserve the existing per-token lockout.

### HIGH-02 — Timezone changes can split the scheduling mutex namespace

**Files:** `lib/actions/scheduling-rules.actions.ts`, `lib/clinic-scheduling-rules.ts`, `lib/appointment-schedule-lock-logic.ts`.

Lock identifiers use clinic-local dates. `saveClinicSchedulingRules()` can change the timezone without acquiring a mutex shared with booking mutations. A booking using the old timezone and another using the new timezone near midnight can derive different clinic-day lock IDs. Their availability reads can race before either appointment commits.

**Impact:** Potential concurrent double-booking during a timezone configuration change.

**Required fix:** Serialize timezone/rules changes against booking mutations with a shared configuration mutex or a controlled maintenance/migration procedure. Add a regression test racing a timezone change against bookings at the old/new clinic-day boundary.

### HIGH-03 — Production provisioning script exceeds the authorized scope

**File:** `scripts/provision-operations-suite.mjs`.

The script has no dry-run or explicit apply guard. It provisions notifications, doctor availability, waitlist, schedule locks, reminders and clinic rules; adds notification and appointment-status enum values; creates indexes; can delete a legacy reminder index; creates default scheduling rules; and seeds department rows.

The owner authorized only additive creation of `appointment_schedule_locks`, after backup confirmation. Running this script unchanged would exceed that authorization.

**Required fix:** Add a narrowly scoped schedule-lock-only mode with a genuine dry-run/plan output and explicit apply guard. It must verify the target table's row security and empty table permissions, and must not modify other tables, enums, indexes or rows.

## 4. Medium findings and follow-up work

| ID | File / location | Finding and recommended action |
|---|---|---|
| M-01 | `lib/server/waitlist.ts:398` | Raw exception message is logged outside PR #19 redaction coverage. Log only safe error code/type. |
| M-02 | `lib/actions/clinical.actions.ts:3335` | Medical-record download ignores the audit-event result and can return the file when audit creation fails. Fail closed or provide an explicitly approved auditable fallback. |
| M-03 | `lib/auth.ts:86–94`; `lib/actions/auth.actions.ts` | Admin/doctor role checks do not consistently reject mixed patient labels, unlike `requireAdminWorkspace`. Align role checks and login conflict checks. |
| M-04 | `lib/actions/clinical.actions.ts:449` | Doctor appointment outcome uses a direct row update; a concurrent cancellation can be overwritten. Use snapshot-guarded state transition. |
| M-05 | `appwrite.config.json` notifications resourceType | Config enum omits `lab_order`, while provisioning adds it and application code uses it. Reconcile schema source and migration. |
| M-06 | `lib/actions/patient.actions.ts` | Exported `createUser()` has no runtime schema or authorization guard and has no in-repository caller. Remove or retire it; do not leave a latent account-creation action. |
| M-07 | `lib/sentry-scrub.ts` | Top-level `culprit` remains after scrubbing. Verify it cannot contain patient-specific route/URL data or remove it. |
| M-08 | `app/api/medical-records/[recordId]/download/route.ts`; patient routes | Record and patient identifiers occur in protected URL paths. Treat them as linkable identifiers in access-log and telemetry policy. |
| M-09 | `lib/actions/availability.actions.ts` | Availability lookup can still show slots while lock configuration is absent; booking then fails. Return a clear temporary-unavailability state. |
| M-10 | Scheduling mutation actions | Missing-lock failures are generally surfaced as generic errors rather than a clear clinic-scheduling-unavailable message. Add safe error mapping. |
| M-11 | `app/api/ai/assistant/route.ts` | If external AI is enabled, the public endpoint has no application-level request throttle or technical PHI detection. Keep the flag off until approved controls and vendor review are complete. |
| M-12 | `lib/actions/doctor-profile.actions.ts` | An active doctor can update license/specialty details without renewed administrator review. Consider review-required changes. |
| M-13 | `lib/actions/auth.actions.ts` | Admin/staff/doctor cookie expiry follows Appwrite session expiry; unlike patient OTP, there is no application-level shorter cap. Review intended session lifetime. |
| M-14 | `scripts/provision-operations-suite.mjs` | Its opening “schema-only” statement is incomplete: it seeds clinic rules and departments and can delete a legacy index. Correct documentation with the scoped migration. |
| M-15 | `.github/workflows/auth-ui-v2.yml` | Playwright and Lighthouse are installed without pinned versions in CI. Pin test-tool versions for reproducibility. |

No confirmed IDOR, mass-assignment, or query-injection exploit was found in the reviewed patient, doctor, appointment, waitlist and clinical-record actions. Appwrite queries use structured query builders; action writes generally use validated fields rather than spreading client objects into database rows.

## 5. Scheduling behavior with current production configuration

Based on the production state supplied by the owner:

- `CAREPULSE_SCHEDULE_LOCK_SECRET` is unset.
- `appointment_schedule_locks` is absent.

**Booking mutations fail closed** because the shared lock wrapper requires the dedicated secret and lock table. The reviewed patient booking, administrator scheduling, doctor acceptance, patient acceptance, availability mutations, waitlist join and waitlist acceptance paths do not silently bypass the lock.

Cancellations and non-booking proposal/request metadata can still be saved. Those do not reserve a new slot. Subsequent waitlist allocation fails closed.

Read-only availability may still display slots, and some mutation paths return generic errors. This is a usability gap, not a confirmed fail-open booking path.

The waitlist reason disclosure described in CRITICAL-01 must be fixed before enabling waitlist acceptance.

## 6. Authentication UI #21

- Feature flag: `NEXT_PUBLIC_AUTH_UI_V2`, code default off.
- Affected surfaces when enabled: `/`, `/?admin=true`, `/doctor/login`, `/admin/staff-login`, and `/patients/[userId]/register`.
- No server-action, cookie implementation, or validation module was changed by PR #21.
- Server-side authentication action error strings were not changed; client-side UI copy is new.
- Lighthouse accessibility: 100 for admin, doctor, patient and staff.
- Lighthouse performance: admin 96, doctor 98, patient 92, staff 96.
- The automated UI tests do not replace manual assistive-technology testing or a complete OTP/registration/upload acceptance test.
- Production Vercel flag state was checked read-only: `NEXT_PUBLIC_AUTH_UI_V2` is absent, and the live login surfaces render the legacy UI. The V2 flag is therefore off in Production.

## 7. Security scans and dependency review

### Completed evidence

- Production dependency audit: latest main CI passed `npm audit --omit=dev --audit-level=high`.
- No production dependency was added or removed between baseline and reviewed main; package changes are script-level.
- Lockfile remains the installation source for resolved dependency versions.
- Reviewed `NEXT_PUBLIC_` declarations are the Appwrite endpoint, bucket identifier and authentication UI flag. No secret was found among those reviewed declarations.
- No committed `.env` file was found in the repository tree listing.
- Test fixtures reviewed are synthetic; no actual patient records were identified.
- No TODO/FIXME/HACK markers were found in the 64 changed files.

### Follow-up scans — completed

- Full-history Gitleaks scan: **PASS**, run `50500004629` on main commit `b157c772b2855281f0d541b0025513fe5c52bbd9`. The workflow checks out full Git history (`fetch-depth: 0`).
- CodeQL JavaScript/TypeScript security-extended analysis: **PASS**, run `50500004629`.
- Main quality checks after the scan workflow merge: **PASS**, run `50500004624`.
- Read-only Vercel environment inventory was inspected without decrypting values. It contains 11 variables. The only `NEXT_PUBLIC_` variables are `NEXT_PUBLIC_BUCKET_ID` and `NEXT_PUBLIC_ENDPOINT`, both classified as public configuration (not secrets). No `NEXT_PUBLIC_*` secret variable was present, and Vercel reported no environment security issues.
- `CAREPULSE_SCHEDULE_LOCK_SECRET`, `APPOINTMENT_REQUESTS_ENABLED` and `NEXT_PUBLIC_AUTH_UI_V2` are absent from the current Vercel environment inventory. The lock secret absence is consistent with the owner's stated production state; the feature flags remain off by default.
- The full-history scan supersedes the initial review's outstanding Gitleaks/CodeQL gate. No secret values were decrypted or copied into this report.

### Remaining limitations — do not treat as passed

- The production Appwrite schema was not independently queried or modified. The owner-supplied state says the schedule lock table is absent.
- The scoped provisioner's production dry-run has not been executed because the execution environment does not have `APPWRITE_MIGRATION_API_KEY`. Do not share its value in chat. The owner can run the dry-run from PR #29's branch using the local `.env.local`.
- No production backup/export has yet been confirmed.

## 8. CSP, uploads, downloads and cron

- CSP uses nonce-based script execution, no production `unsafe-inline` script allowance, and explicit Appwrite/Sentry origins. Style attributes retain `unsafe-inline`; this appears tied to UI needs. Live Appwrite/asset behavior still requires production smoke testing.
- Patient identification-document uploads enforce an allowlist, 10 MB limit and file-signature checks. The Appwrite bucket is configured with file security and no public permissions.
- Clinical-record uploads enforce file type/signature and size checks; downloads sanitize filenames, use attachment disposition, no-store and nosniff headers.
- Identification-document downloads fail closed if their audit event cannot be recorded.
- Clinical-record downloads currently do not enforce the same audit-failure behavior.
- Cron authorization fails closed when the secret is missing and compares equal-length bearer secrets with `timingSafeEqual`. GET is denied with 405. Cloudflare dispatch uses HTTPS, manual redirect handling and does not log response bodies.

## 9. Appwrite schema authorization boundary

- `appwrite.config.json` contains `appointment_schedule_locks` with row security enabled and empty table permissions.
- The production table is absent according to the owner.
- `appointment_requests` is absent from the reviewed schema.
- `appointment_change_request` is absent from the notification enum.
- No production creation or enum modification was performed.
- The owner has not authorized production creation of `appointment_requests` or the `appointment_change_request` enum element.

## 10. Required order before Stage 2

1. Fix CRITICAL-01 in its own PR with regression test.
2. Fix HIGH-01 in its own PR with regression tests.
3. Fix HIGH-02 in its own PR with timezone/configuration concurrency tests.
4. Fix HIGH-03 in its own PR; provide a scoped dry-run/apply script that touches only the authorized lock table.
5. Run all gates for each PR and merge only after successful evidence.
6. Complete full-history Gitleaks (or equivalent) and security-focused static analysis; record results.
7. Obtain owner confirmation that a production backup/export exists.
8. Run the scoped lock-table provisioner in dry-run mode and report the exact plan. Do not apply without the required backup confirmation.
9. Owner sets `CAREPULSE_SCHEDULE_LOCK_SECRET` in Vercel Production as an independent random value of at least 32 bytes (not the Appwrite API key), then confirms completion. Do not request or record its value in chat.
10. Only then consider #14 and #20, one merge at a time, preserving locks, rate limiting and redaction.
11. Do not create `appointment_requests` or add `appointment_change_request` in production until the owner explicitly authorizes both.
12. After each merge, wait for its production deployment to become READY and perform the signed-out production smoke test before continuing.

## 11. Actions explicitly not performed

No merge, deployment, manual production deployment, Vercel environment change, API key scope change, key rotation, admin password change, data deletion, production schema change, or force-push was performed during this review.


## 12. Post-review remediation and production verification

### 12.1 Remediation PRs

| PR | Finding | Status | Main commit / evidence |
|---|---|---|---|
| #23 | CRITICAL-01 waitlist reason disclosure | Merged; CI and production smoke passed | `f3f736f5b2ba65117640e9f1806bde199d9dbff5`; main CI `50498479577` |
| #27 | HIGH-01 OTP verification IP abuse | Merged; CI and production smoke passed | `8fd828527445665d064fe84fec2b23f10f1044b8`; main CI `50499123314` |
| #28 | HIGH-02 timezone lock namespace race | Merged; CI and production smoke passed | `c6550f026041a01daadaef912e5014e141fccb55`; main CI `50499522502` |
| #29 | HIGH-03 unsafe broad provisioning | Open; PR CI passed; awaiting owner production prerequisites | `fix/scoped-schedule-lock-provisioner-after-main`; PR CI `50499487757` |
| #30 | Full-history Gitleaks and CodeQL gates | Merged; both security scans and main CI passed | `b157c772b2855281f0d541b0025513fe5c52bbd9`; scan run `50500004629` |

PRs #24, #25 and #26 were closed as superseded after their changes were reapplied on current main. No force-push was used.

### 12.2 Latest production deployment and smoke test

Latest reviewed main after PR #30: `b157c772b2855281f0d541b0025513fe5c52bbd9`.

- Vercel deployment: `dpl_81bnU1enbdi3EMMWH43trpdxUWtc` — **READY**.
- Main CI: `50500004624` — **SUCCESS**.
- Gitleaks full-history scan: `50500004629` — **SUCCESS**.
- CodeQL JavaScript/TypeScript: `50500004629` — **SUCCESS**.
- Signed-out production checks: home page loaded; `/admin` and synthetic `/patients/**` routes revealed no patient data; staff/doctor routes showed login surfaces only.
- CSP included Appwrite HTTPS and WSS origins. CSS, JavaScript and logo assets returned HTTP 200.
- No Vercel environment variable or project setting was changed.

### 12.3 Current production blockers

- Vercel Production does not currently contain `CAREPULSE_SCHEDULE_LOCK_SECRET`.
- The owner has not confirmed a production backup/export.
- The owner has not supplied a secure execution context containing `APPWRITE_MIGRATION_API_KEY`; its value must never be sent in chat.
- PR #29 is ready for review and has passed CI, but remains unmerged pending the owner's backup and lock-secret sequence. Its dry-run plan is limited to the single `appointment_schedule_locks` table and its four columns.
- Do not merge #14, #20 or any scheduling-dependent PR until the owner confirms the production lock table and secret readiness.


## 13. Final integration review of outstanding PRs #14 and #20

Review performed against current main `b7673d17af9aa58ec6dde755d5263f6c0b9b1650` on 2026-12-19. Both PRs still target main but their merge bases remain `2a1380781d90a2e66fafec4fb2068e4d2c607801`; neither is mergeable as currently presented.

### PR #14 — timezone display and auth UI

**Do not merge the current head** (`cbdd310af559a73ffc22aa787efba184e3093d18`).

- The PR's `lib/actions/patient-auth.actions.ts` is older than current main and its `verifyPatientOtp` path lacks the trusted-IP lookup and verification-IP rate-limit consumption now present after PR #27. Merging it would regress OTP abuse protection.
- Its `scripts/test-scheduling-logic.mjs` is an older 70 KB version and lacks the current main Sentry event/span redaction assertions added with PR #19.
- Its `scripts/provision-operations-suite.mjs` lacks the explicit `--full-operations-suite --apply --backup-confirmed` guard added in PR #29.
- Its `package.json` restores the old broad operations provision command instead of the scoped schedule-lock dry-run command added in PR #29.
- The PR includes auth UI V2, but its runtime switch is `NEXT_PUBLIC_AUTH_UI_V2 === "true"`; the read-only Production Vercel inventory showed that variable absent. Signed-out production pages therefore continue to render the legacy login UI.
- Required action: reconstruct/rebase the timezone-only changes on current main, preserving all security fixes, provisioning safeguards and the current tests. No merge has occurred.

### PR #20 — appointment change requests

**Do not merge the current head** (`f6b26e7b26d852e5f9dbab588685e6dbf5a31427`).

- HIGH race: `lib/actions/appointment-request.actions.ts` checks doctor/patient availability before creating the transaction and does not call `withAppointmentScheduleLocks`. A concurrent booking can reserve the same slot after the check and before the approval transaction commits. Approval must acquire the shared schedule mutex and revalidate/modify the appointment and request within that transaction.
- New-request notification is incomplete: `updatePatientAppointment` sends a notification to the requesting patient only; it does not notify clinic administrators.
- The enum migration appends the new value to the currently fetched list and checks that the requested values remain present, but it should also verify the exact final element list and preserve the full column metadata. Keep its production-project refusal guard.
- The feature flag defaults off and patient changes fail closed while disabled or unconfigured; preserve both properties. Production schema changes remain unauthorized.
- The branch also has stale `package.json` and `scripts/provision-operations-suite.mjs` content that predates PR #29's provisioning safeguards. Preserve current main versions.
- Required action: integrate the shared mutex, admin notification, exact enum-list verification and race tests; rebase/reconstruct on current main; pass all current-main gates. No merge has occurred.

Review comments were posted to both PRs (PR #14 review ID `6426139707`; PR #20 review ID `6426139830`). They are comments rather than formal REQUEST_CHANGES reviews because the repository owner cannot request changes on their own pull requests.

### 13.1 Current hard stop before scheduling-related merges

The read-only Production Vercel environment inventory did not contain `CAREPULSE_SCHEDULE_LOCK_SECRET`. The production schedule-lock table has not been created, and no backup/export has been confirmed. Do not merge #14 or #20 or any other scheduling-dependent change until:
1. The owner confirms a production backup/export exists.
2. The owner sets `CAREPULSE_SCHEDULE_LOCK_SECRET` in Vercel **Production** to an independently generated random secret of at least 32 bytes (not the Appwrite API key).
3. The owner confirms that the Production environment change has been saved and a new deployment will use it.

No Vercel environment variable was changed by this review. No production Appwrite schema was changed.
