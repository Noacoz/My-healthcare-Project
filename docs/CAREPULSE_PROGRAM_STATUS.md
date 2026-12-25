# CarePulse program status

**Current phase:** Phase 5 — provider contracts (code-only, no-op defaults, fixture-only)  
**Last updated:** 25 December 2026  
**Owner decision:** proceed without staging; fixture-only work may proceed; no production schema/data/permissions/secrets/environment changes  
**Current main commit after PR #82:** 6babe4c3c1cea807b0974f6cc13333d0deb27484  
**Current production deployment:** `dpl_7csMx8etfUD79G688MAHQjWBSjyX` — READY  
**Current rollback reference:** `dpl_7csMx8etfUD79G688MAHQjWBSjyX`, commit `6babe4c3c1cea807b0974f6cc13333d0deb27484` (READY; Vercel reports `isRollbackCandidate: true`)

## Current verified snapshot — 25 December 2026

### PR #81 — merged before Phase 4
- Exact merged PR head: `76779256c0316b614acb98f5c8aac58405976198`.
- CarePulse quality #797 / `51671568977` — SUCCESS; Security Scans #242 / `51671568940` — SUCCESS.
- Merge commit: `d3522f6ca93b911557013b6455e7ed4a88583d85` (documentation-only status/rollback update).

### Phase 4 — complete; merged and deployed flag-off
- PR #82 exact final head: `913597b9fbad23d58cdf2617b990e767a1dd234c`; merge commit: `6babe4c3c1cea807b0974f6cc13333d0deb27484`.
- Exact-head quality #820 / `51674692526`, Security #265 / `51674692562`, tenant fixture #22 / `51674692547`, clinical fixture #16 / `51674692540`, Auth UI #87 / `51674692535` — all SUCCESS.
- Production deployment `dpl_7csMx8etfUD79G688MAHQjWBSjyX` is READY for the merge commit. Main push quality run `51731428199` and Security Scans run `51731427995` — SUCCESS. Post-READY 24-hour runtime error query: no runtime errors.
- New Vercel rollback candidate: `dpl_7csMx8etfUD79G688MAHQjWBSjyX`, source `6babe4c3c1cea807b0974f6cc13333d0deb27484`; previous candidate `dpl_2rEiW2q4nRBZGcmAgPHng6V9vE97` remains READY as prior deployment.
- PR #82: [flag-gated tenant settings workbench](https://github.com/Noacoz/My-healthcare-Project/pull/82), branch `feat/phase-4-tenant-settings-workbench`. Final exact head: `913597b9fbad23d58cdf2617b990e767a1dd234c`; merged as `6babe4c3c1cea807b0974f6cc13333d0deb27484`.
- PR #82 adds a `settings:manage`-protected `/admin/settings` route, hidden unless `TENANT_CONFIG_ENABLED` is exactly `true`; the fixture route `/ci-fixtures/tenant-settings` is hidden unless `CAREPULSE_TENANT_SETTINGS_FIXTURE_ENABLED` is exactly `true`. Both flags remain unset/off in production.
- Workbench scope: editable draft, local preview, publish via the existing versioned tenant-settings service, server-resolved previous-snapshot rollback as a new version, and persisted audit history from the existing `audit_logs` table. Audit reads require both `settings:manage` and `audit:read`; successful publish/rollback writes use the existing server-side audit transaction. Fixture mode simulates all mutations locally and never accesses Appwrite or patient data.
- Added unit guard checks, dedicated Playwright + axe UI workflow, six viewport/theme combinations (375/768/1440 × light/dark), interaction coverage for preview/publish/rollback/audit, overflow/accessibility checks, and default-build HTTP 404 checks for both routes.
- Exact-head CarePulse quality #819 / `51673990430`, Security Scans #264 / `51673990416`, tenant settings fixture UI #21 / `51673990600`, clinical fixture UI #15 / `51673990428`, and Auth UI v2 #86 / `51673990437` all completed **SUCCESS** on head `7d286e43a1bd073963456013ab74a7202703a75d`.
- Tenant settings fixture evidence (six screenshots, responsive checks and axe results): [GitHub Actions artifact](https://github.com/Noacoz/My-healthcare-Project/actions/runs/51673990600/artifacts/17804516898).
- The default production build without either tenant flag returns HTTP 404 for both `/admin/settings` and `/ci-fixtures/tenant-settings`. The flag-enabled synthetic fixture build passes preview, publish, rollback, audit, responsive and accessibility checks.
- Read-only Vercel environment inventory confirms `TENANT_CONFIG_ENABLED` and `CAREPULSE_TENANT_SETTINGS_FIXTURE_ENABLED` are absent from Production. No Appwrite schema/data/permissions/indexes, migration, Vercel setting/environment variable, secret, deployment, or staging resource is changed. No live tenant settings write has been exercised.
- Phase 4 code-only implementation and fixture verification are **COMPLETE**, merged and deployed with both flags off. Authenticated acceptance remains **BLOCKED / NOT RUN**.

### Phase 5 — code-only provider contracts; fixture verification complete
- PR #83: [no-op provider contracts and safe templates](https://github.com/Noacoz/My-healthcare-Project/pull/83), branch `feat/phase-5-provider-interfaces`. Verified implementation head before this status-record update: `1639d940df0b537ad16c39a80d8e06e1a1faadb3`.
- Added typed `SmsProvider`, `EmailProvider`, and `PaymentProvider` interfaces with explicit no-op defaults. No provider makes network calls, persists messages, creates charges, or trusts webhooks.
- Added per-template allow-lists for appointment reminder, contact verification and payment receipt. Unknown keys fail closed. The variable schema excludes patient identifiers and all clinical/PHI fields.
- Contact-verification design accepts only an opaque contact reference and precomputed challenge digest; defines 5-minute expiry, 60-second resend cooldown and five-attempt cap. It does not accept/store raw destinations, automatically send messages, or audit destination values.
- Exact-head CarePulse quality run `51732428262`, Security Scans `51732428273`, provider contract fixtures `51732428270`, and tenant settings regression UI `51732428293` all completed **SUCCESS** on `1639d940df0b537ad16c39a80d8e06e1a1faadb3`. Provider fixtures include TypeScript check, full unit suite, no-op behavior, template rejection and contact-verification design assertions. Tenant regression includes responsive/accessibility checks and default-off 404 verification.
- SMS, email and payment remain disabled. No provider credentials, SDK integration, queue, webhook integration, payment processing, contact persistence, Appwrite mutation, Vercel environment change or production deployment was made for Phase 5.
- Phase 5 authenticated contact verification, delivery, payment and all other authenticated acceptance remain **BLOCKED — isolated staging required; NOT RUN**. No staging project is created. PR #83 is code-only and awaits review; do not merge or deploy as part of this phase.

### Authenticated acceptance register — every item BLOCKED
The owner chose proceed without staging. The following authenticated acceptance items are explicitly **BLOCKED — isolated staging required; NOT RUN**. Do not replace these with unauthenticated fixture tests, do not test against production, and do not create staging:
- Patient registration, login/session renewal, profile create/read/update, and patient-only route/API authorization.
- Doctor registration/profile create/read/update, doctor approval, and doctor-only route/API authorization.
- Patient ownership checks and doctor-to-patient assignment checks, including cross-tenant/cross-patient denial and record/document access.
- Appointment authenticated booking, slot contention/double-book race, approval, reschedule/propose-new-time, cancellation, completion, waitlist offer/acceptance, and timezone-change rejection.
- IAM role assignment/revocation, permission-boundary denial for receptionist/operations/doctor/patient roles, and privileged administrator access.
- Tenant settings authenticated `settings:manage` allow/deny checks, persisted publish, persisted rollback, version-conflict behavior, and durable audit verification.
- Authenticated clinical record, prescription, laboratory result, and dashboard access; audit-write failure denial and no-data-leak checks.
- Authenticated browser end-to-end smoke, session expiry/CSRF behavior, keyboard/screen-reader flows, and role-specific responsive accessibility acceptance.

The above items remain blocked even if fixture UI workflows pass. Phase 4 code-only progress does not constitute authenticated or production acceptance.

### Phase 2 — complete
- PR #75 exact merged head: `13a988b60c4550690a03c0e2f7f0b1e23f86d56a`; merge commit: `9f98d1d1bee4e63f832fe4896facdd5335169648`.
- CarePulse quality run #773 / `51452219243` — SUCCESS.
- Security Scans run #218 / `51452219253` — SUCCESS.
- `CAREPULSE_ADMIN_INTELLIGENCE_ENABLED` is default-off: only the exact string `true` enables it. No Vercel environment variable was added or changed by this work.
- No Appwrite schema, data, permissions, indexes, secrets or production settings changed.

### Phase 3 — fixture-only implementation verified; live acceptance blocked
- PR #78 exact head: `6330c6958c09915ef3b7127a8b184bd084b6799a`; merge commit: `397d9ffe7169dc05c33135c046a71fdf60b5030a`. Quality #779 / `51454792859` and Security #224 / `51454792881` — SUCCESS. Pure synthetic helper logic only; no feature flag introduced; no Appwrite schema touched.
- PR #79 exact head: `7b2ab509f93735a4ae725a4a9401d38ed81c29c4`; merge commit: `4f71fc6a7478c94e15003c242e423f95f6d1b42f`. Quality #793 / `51460073897`, fixture UI #13 / `51460074553`, Security #238 / `51460074240` — SUCCESS. `CAREPULSE_FIXTURE_PREVIEW_ENABLED` is disabled when absent; the preview route returns 404 unless it is exactly `true`. The flag is supplied only to the dedicated CI job, not configured in Vercel. No Appwrite schema touched.
- PR #80 exact head: `6f7771dbc8aeab5e04c2161795704a446239aa94`; merge commit: `9d4f0d9595a64c05aa8e1884e6675319e4c9ce1a`. Quality #795 / `51461382818` and Security #240 / `51461382817` — SUCCESS. Existing clinical reads fail closed unless their existing audit write succeeds; uses existing `audit_logs` only, with no schema changes.
- Current-main quality run #796 and Security run #241 were verified SUCCESS in the current production snapshot.
- The fixture UI workflow verifies synthetic-only rendering at 375, 768 and 1440 px in light/dark themes, horizontal overflow, fixture identifier leakage and serious/critical axe findings. The default production build is separately built without the fixture flag and must return HTTP 404 for the fixture route.
- No live patient/doctor dashboard integration is enabled by these PRs. No real patient/doctor accounts or PHI are used by the fixture tests. No external AI/LLM is used.

### Production baseline and rollback reference
- Current production deployment: `dpl_7csMx8etfUD79G688MAHQjWBSjyX`, URL `my-healthcare-project-69wx7jyvm-noacozs-projects.vercel.app`; production alias `my-healthcare-project-five.vercel.app`.
- Deployment state: READY; source commit: `6babe4c3c1cea807b0974f6cc13333d0deb27484` (PR #82 merge); production target.
- Vercel deployment listing reports `isRollbackCandidate: true` for `dpl_7csMx8etfUD79G688MAHQjWBSjyX`. This is the current platform-designated rollback candidate.
- Post-READY runtime error aggregation over the latest 24-hour window: no runtime errors found.
- Previous production deployment `dpl_2rEiW2q4nRBZGcmAgPHng6V9vE97` at `d3522f6ca93b911557013b6455e7ed4a88583d85` remains READY as the prior production deployment.
- No manual deployment was created.

### Phase 3 stop conditions and remaining blockers (historical; superseded by the Phase 4 code-only authorization)
- Fixture-only helper, preview, responsive, privacy, accessibility and audit-gate CI evidence is implemented and green.
- Authenticated patient ownership / doctor assignment authorization tests, authenticated Playwright acceptance and live-dashboard accessibility evidence remain **BLOCKED / NOT RUN** because the owner chose proceed without staging. Do not create staging.
- Do not connect the fixture helpers to live dashboards, query real clinical records for preview, add clinical schema fields, or provision Appwrite resources under this fixture-only authorization.
- No production feature flag is to be enabled. No Vercel environment variable, setting, secret, deployment, Appwrite schema/data/permission or index change is authorized by this Phase 3 fixture scope.
- Phase 3 was not accepted for live authenticated use because staging-dependent authorization and acceptance evidence remained blocked. Its fixture-only implementation is complete. The owner subsequently authorized Phase 4 code-only work; that authorization does not unblock Phase 3 or any authenticated acceptance.
- Main branch protection remains disabled; no branch protection or ruleset changes have been made.

---

## Historical records

## Latest merge evidence — PR #71
- Exact PR head: 0adce1d6e8fb55908b0815fbac97a1d15ffd6727.
- CarePulse quality run #760 / 51443007332 — SUCCESS; verify job 158964964953.
- Security Scans run #205 / 51443007274 — SUCCESS; CodeQL job 158964962707 and Gitleaks job 158964963428.
- Auth UI verification run #82 / 51443007348 — SUCCESS; job 158964964509 (type-check, lint, CI-only flag-enabled build, Playwright auth checks, mobile Lighthouse reports and enforcement).
- Merge commit: 81129705a226dc0d1469aebe79851936c38a5c01.
- Production deployment dpl_8V2fc8RuEPtwkjBg5NQRJbwiyxAx — **READY** for the exact merge commit.
- Post-READY runtime error query (1 hour): no runtime errors. Deployment-scoped error/fatal log query (15 minutes): no entries.
- Signed-out smoke test: **not run, owner-side check**; no browser session was available.
- Rollback target immediately before PR #71: deployment dpl_DqmqogJJhHtWCyna6P51oHBUcQNR, commit 5e98ad3be2b51d3167f2e9c13987fe5169a91397.
- No Appwrite schema/data/permissions, Vercel settings/environment variables or secrets changed.

## Latest merge evidence — PR #69
- Exact PR head: 2d67992d41f44691f80b9de418328338b36cd2b4.
- CarePulse quality run #755 / 51441694964 — SUCCESS; verify job 158960399039.
- Security Scans run #200 / 51441694887 — SUCCESS; CodeQL job 158960399244 and Gitleaks job 158960398673.
- Auth UI verification run #78 / 51441695009 — SUCCESS; job 158960399518 (type-check, lint, CI-only flag-enabled build, Playwright auth checks, mobile Lighthouse reports and enforcement).
- Merge commit: 5e98ad3be2b51d3167f2e9c13987fe5169a91397.
- Production deployment dpl_DqmqogJJhHtWCyna6P51oHBUcQNR — **READY** for the exact merge commit.
- Post-READY runtime error query (1 hour): no runtime errors. Deployment-scoped error/fatal log query (15 minutes): no entries.
- Signed-out smoke test: **not run, owner-side check**; no browser session was available.
- Rollback target immediately before PR #69: deployment dpl_BPwQBPAGgMbYUyZ7QTQE5NDC64wB, commit 1e572e9330da23303671601e47f54d039862a0f1.
- No Appwrite schema/data/permissions, Vercel settings/environment variables or secrets changed.

## Latest merge evidence — PR #68
- Exact PR head: 115c96bacbc1c075d05f9612466a0c8a18b9849d.
- CarePulse quality run #750 / 51439233275 — SUCCESS; verify job 158951947973.
- Security Scans run #195 / 51439233280 — SUCCESS; CodeQL job 158951947766 and Gitleaks job 158951948452.
- Auth UI verification run #76 / 51439233333 — SUCCESS; job 158951949035 (type-check, lint, CI-only flag-enabled build, Playwright auth page checks, mobile Lighthouse reports and enforcement).
- Merge commit: df0bdc31d9d7bd50809ce76e540dac0e611c34a0.
- Production deployment dpl_2DQ3KQh6mmZecEKCZh5tEv4hwNXb — **READY** for the exact merge commit.
- Post-READY runtime error query (1 hour): no runtime errors. Deployment-scoped error/fatal log query (15 minutes): no entries.
- Signed-out smoke test: **not run, owner-side check**; no browser session was available.
- Rollback target immediately before PR #68: deployment dpl_9GQEFmmYp5xxCu9HxUBRqNdzuEnV, commit 474bc93cc0ca835d57e1467bf111c18a8f8bc7eb.
- No Appwrite schema/data/permissions, Vercel settings/environment variables or secrets changed.

## Latest merge evidence — PR #67
- Exact PR head: d1a384b8a50aa2436d085ecb09f706ced47abff8.
- CarePulse quality run #749 / 51437717512 — SUCCESS; verify job 158946768105 (unit tests, ESLint, TypeScript and Next production build).
- Security Scans run #194 / 51437717582 — SUCCESS; CodeQL job 158946768439 and Gitleaks job 158946768995.
- Auth UI verification run #75 / 51437717578 — SUCCESS; job 158946768660 (type-check, lint, CI-only flag-enabled build, Playwright auth checks, four mobile Lighthouse reports and enforcement).
- Merge commit: 474bc93cc0ca835d57e1467bf111c18a8f8bc7eb.
- Production deployment dpl_9GQEFmmYp5xxCu9HxUBRqNdzuEnV — READY for the exact merge commit.
- Post-READY runtime error query (1 hour): no runtime errors. Deployment-scoped error/fatal log query (15 minutes): no entries.
- Signed-out smoke test: **not run, owner-side check**; no browser session was available for this verification.
- Rollback target immediately before PR #67: deployment dpl_D9oVNdH4KFVq2B5kwjSS3kAH7WgL, commit 98566d7bbe58a76d2fabc2e28fef4524bd34e6f0.
- No Appwrite schema/data/permissions, Vercel settings/environment variables or secrets changed.

## Earlier Phase 1 merge evidence
- PR #66 exact head 7984e003b36aad4179e9df0f0c06671e7c8de05e; quality #747 / 51436078987, security #192 / 51436079130, Auth UI #74 / 51436079002 — all SUCCESS. Merge commit 98566d7bbe58a76d2fabc2e28fef4524bd34e6f0; production deployment dpl_D9oVNdH4KFVq2B5kwjSS3kAH7WgL READY; runtime errors and error/fatal logs clean. Rollback target immediately before #66: dpl_BMNXVjEfN9ZeEm6SYMecrRZfAdJL, commit 3d4a16a15dad3a4a59361d740a04bae2eee682ff. Signed-out smoke test not run, owner-side check.
- PR #65 exact head 77b611b5b0380dad98eba5096cb7dea5792ca68e; quality #745 / 51360463970, security #190 / 51360464167 (CodeQL 158679082622, Gitleaks 158679082975), Auth UI #73 / 51360464013 — all SUCCESS. Merge commit 3d4a16a15dad3a4a59361d740a04bae2eee682ff; production deployment dpl_BMNXVjEfN9ZeEm6SYMecrRZfAdJL READY; runtime queries clean. Rollback target immediately before #65: dpl_EBh7PSvNXRTJiBTXrM7rqGsbZ94E, commit 25be485ec5637df49c2ccc5263739f09cca6a3d7.
- PR #65 feature flag: TENANT_CONFIG_ENABLED, default **false** (absent is false). Empty-config proof: scripts/test-tenant-config.mjs, assertion **“empty tenant fallback snapshot must remain stable”**. PR #65 confirmed **no Appwrite schema change** and did not provision tenant_settings.
- PR #64 merge commit 25be485ec5637df49c2ccc5263739f09cca6a3d7; production deployment dpl_EBh7PSvNXRTJiBTXrM7rqGsbZ94E READY. Rollback target immediately before #64: dpl_9CnwKr6XntSK8jXR8afMHhjQcK6Z, commit 08014203547268e82cdaee1858eadbf4ce29e8a2.

## Owner questions and environment audit
- CAREPULSE_SCHEDULE_LOCK_SECRET: Vercel record Ac8p4Aw67B758N0Y attributes creation/update to the Vercel account actor noacoz (user ID yrmOp49BXZRlJwEXcPsUDBL3). The record does **not** identify the human or mechanism that generated the secret value. The value was not read or disclosed.
- Vercel variables changed by this assistant: **none**. Environment checks were read-only. NEXT_PUBLIC_AUTH_UI_V2=true predates this work and was not changed.
- OTP transaction TTL fix commit c9ac1ec734960ba0abe19ea77f61ff89ce434bfb is an ancestor of current production commit 81129705a226dc0d1469aebe79851936c38a5c01 and is in current production. Rate-limit and verification transactions use **120 seconds**, not 60 seconds.
- CAREPULSE_EXTERNAL_AI_ENABLED is absent from the connected Vercel project listing (hidden Production variable count 0). GROQ_API_KEY exists but cannot bypass approval/privacy gates. With external AI off, “Ask CarePulse AI” gives fixed-topic local guidance, does not send free-text or chat-history prompts to an LLM, and appointment metrics remain disabled.
- PR #61 (open, not merged): ESLint global ignores for local .appwrite-fix-backup/** and .appwrite-fix-audit/** archives. Exact-head quality #713 / 51042798467 and Security Scans #158 / 51042798480 passed; outside current authorised scope.
- PR #62 (open, not merged): standalone App Router global-error fallback preserving Sentry capture. Exact-head quality #718 / 51056218098 and Security Scans #163 / 51056218084 passed; outside current authorised Phase 1–3 scope.

## Phase gates, accepted items and blockers
- Phase 0: complete under the owner's exact-head GitHub Actions G1 decision. Main branch protection remains disabled; no rulesets were changed.
- Phase 1: **complete at the code/configuration level**. PRs #63–#71 establish strict schema/defaults, gated private storage and audit, tenant identity/brand/support/legal/locale/phone/terminology/registration configuration, server-side settings authorization/audit and regression coverage. The feature remains default-off.
- Phase 1 retained items are explicit: clinic_scheduling_rules remains the sole source of clinic scheduling/timezone defaults; the department catalogue remains an onboarding starter pack; gender remains the application-controlled Male/Female/Other enum; legacy doctor demo constants/assets remain retained until a complete import-graph review proves they can be removed; worker URL/cron remain deployment infrastructure.
- NEXT_PUBLIC_ENDPOINT and NEXT_PUBLIC_BUCKET_ID are accepted non-secret identifiers for the per-hospital build model. They are **not Phase 1 blockers** and must not be migrated.
- Production tenant_settings provisioning remains **BLOCKED** until an owner-approved backup/export exists. No production schema/data/permissions changes.
- Authenticated patient/doctor acceptance remains **BLOCKED** because the owner chose proceed without staging. No staging project will be created.
- Module visibility and dashboard layout configuration are reserved for the Phase 2 widget registry; clinic_scheduling_rules remains the authoritative appointment timezone source. No duplicate scheduling-default record will be introduced.
- Phase 2 is in progress: PR #75 builds a default-off, permission-aware admin widget registry, deterministic server-side aggregates, bounded server pagination and small-cell suppression using fixture tests. CAREPULSE_ADMIN_INTELLIGENCE_ENABLED defaults false; no Vercel environment variable was set.
- Phase 3 patient/doctor widget code and fixture/unit tests started only after Phase 2. Authenticated patient/doctor acceptance remains blocked because no staging project is authorised. Phase 4 code-only work is now complete on PR #82; Phases 5–9 remain not started.
- PR #70 was closed unmerged because PR #69 already covered auth-brand substitution; no PR #70 changes reached main or Production.
- No PHI may leave the system. No external LLM use or activation is authorised. No Vercel environment/settings/key/permission changes are authorised.

**Next step:** Complete Phase 5 code-only provider contracts and fixture verification. Do not activate SMS/email/payment providers or enable flags. Keep every authenticated acceptance item BLOCKED without staging; do not provision staging or change Appwrite production resources.
