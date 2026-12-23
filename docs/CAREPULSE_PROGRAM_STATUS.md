# CarePulse program status

**Current phase:** Phase 2 — admin intelligence widget registry  
**Last updated:** 24 December 2026  
**Owner decision:** proceed without staging  
**Last merged PR:** #71 — configurable registration identification options  
**Main commit:** 81129705a226dc0d1469aebe79851936c38a5c01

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
- Phase 2 is in progress: PR #72 builds a default-off, permission-aware admin widget registry, deterministic server-side aggregates, bounded server pagination and small-cell suppression using fixture tests. CAREPULSE_ADMIN_INTELLIGENCE_ENABLED defaults false; no Vercel environment variable was set.
- Phase 3 patient/doctor widget code and fixture/unit tests may start only after Phase 2. Authenticated patient/doctor acceptance remains blocked because no staging project is authorised. Phases 4–9 remain not started under owner instruction.
- PR #70 was closed unmerged because PR #69 already covered auth-brand substitution; no PR #70 changes reached main or Production.
- No PHI may leave the system. No external LLM use or activation is authorised. No Vercel environment/settings/key/permission changes are authorised.

**Next step:** complete Phase 2 exact-head quality/security gates and fixture verification, then stop and report as instructed.
