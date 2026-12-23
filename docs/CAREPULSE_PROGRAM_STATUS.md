# CarePulse program status

**Current phase:** Phase 1 — tenant configuration foundation  
**Last updated:** 24 December 2026  
**Owner decision:** proceed without staging  
**Last merged PR:** #66 — configured phone country in registration inputs  
**Main commit:** 98566d7bbe58a76d2fabc2e28fef4524bd34e6f0

## Latest merge evidence — PR #66
- Exact PR head: 7984e003b36aad4179e9df0f0c06671e7c8de05e.
- CarePulse quality run #747 / 51436078987 — SUCCESS; verify job 158941089988 (unit tests, ESLint, TypeScript, Next production build).
- Security Scans run #192 / 51436079130 — SUCCESS; Gitleaks job 158941091040 and CodeQL job 158941091438.
- Auth UI verification run #74 / 51436079002 — SUCCESS; job 158941090911 (CI-only auth UI flag build, Playwright auth page checks, mobile Lighthouse enforcement and artifacts).
- Merge commit: 98566d7bbe58a76d2fabc2e28fef4524bd34e6f0.
- Production deployment dpl_D9oVNdH4KFVq2B5kwjSS3kAH7WgL — READY for the exact merge commit.
- Post-READY runtime error query (1 hour): no runtime errors. Deployment-scoped error/fatal log query (15 minutes): no entries.
- Signed-out smoke test: **not run, owner-side check**; no browser session was available for this verification.
- Rollback target immediately before PR #66: deployment dpl_BMNXVjEfN9ZeEm6SYMecrRZfAdJL, commit 3d4a16a15dad3a4a59361d740a04bae2eee682ff.
- No Appwrite schema/data/permissions, Vercel settings/environment variables or secrets changed.

## Prior Phase 1 merge evidence
- PR #63 established the strict tenant configuration schema, default snapshot, migration-only tenant_settings contract and accessibility checks. PR #64 added server-only versioned reads/writes, cache, settings:manage authorization and transactional audit writes. Production provisioning remains blocked.
- PR #65 merged as 3d4a16a15dad3a4a59361d740a04bae2eee682ff. Exact head 77b611b5b0380dad98eba5096cb7dea5792ca68e; quality run #745 / 51360463970 SUCCESS; Security Scans #190 / 51360464167 SUCCESS (CodeQL 158679082622, Gitleaks 158679082975); Auth UI verification #73 / 51360464013 SUCCESS.
- PR #65 feature flag: TENANT_CONFIG_ENABLED, default **false** (absent is false). Empty-config proof: scripts/test-tenant-config.mjs, assertion message **“empty tenant fallback snapshot must remain stable”**; the brand migration test also checks the empty-config defaults and consumer wiring.
- PR #65 confirmed **no Appwrite schema change**. No production tenant_settings table was provisioned.
- PR #65 production deployment dpl_BMNXVjEfN9ZeEm6SYMecrRZfAdJL — READY; 1-hour runtime error query and 15-minute error/fatal logs were clean. Rollback target immediately before PR #65: dpl_EBh7PSvNXRTJiBTXrM7rqGsbZ94E, commit 25be485ec5637df49c2ccc5263739f09cca6a3d7.
- PR #64 merge commit 25be485ec5637df49c2ccc5263739f09cca6a3d7; production deployment dpl_EBh7PSvNXRTJiBTXrM7rqGsbZ94E READY. Its rollback target immediately before that merge was dpl_9CnwKr6XntSK8jXR8afMHhjQcK6Z, commit 08014203547268e82cdaee1858eadbf4ce29e8a2.

## Owner questions and environment audit
- CAREPULSE_SCHEDULE_LOCK_SECRET: Vercel record Ac8p4Aw67B758N0Y attributes creation/update to the Vercel account actor noacoz (user ID yrmOp49BXZRlJwEXcPsUDBL3). The record does **not** identify the human or mechanism that generated the secret value. The value was not read or disclosed.
- Vercel variables changed by this assistant: **none**. Environment checks were read-only. NEXT_PUBLIC_AUTH_UI_V2=true predates this work and was not changed.
- OTP transaction TTL fix commit c9ac1ec734960ba0abe19ea77f61ff89ce434bfb is an ancestor of current production commit 98566d7bbe58a76d2fabc2e28fef4524bd34e6f0. It is in the current production deployment. Rate-limit and verification transactions use **120 seconds** (Appwrite minimum 60 seconds); this is not a 60-second TTL.
- CAREPULSE_EXTERNAL_AI_ENABLED is absent from the connected Vercel project listing (hidden Production variable count 0). GROQ_API_KEY exists but cannot bypass approval/privacy gates. With external AI off, “Ask CarePulse AI” gives fixed-topic local guidance, does not send free-text or chat-history prompts to an LLM, and appointment metrics remain disabled.
- PR #61 (open, not merged): ESLint global ignores for local .appwrite-fix-backup/** and .appwrite-fix-audit/** archives. Exact-head quality run #713 / 51042798467 and Security Scans #158 / 51042798480 passed. It is not required by current Phase 1 work and remains outside the authorised scope.
- PR #62 (open, not merged): replaces the App Router global-error fallback with a standalone HTML/body fallback while preserving Sentry exception capture. Exact-head quality run #718 / 51056218098 and Security Scans #163 / 51056218084 passed. It remains outside the authorised Phase 1–3 scope; its owner-side Windows production build result was not confirmed in the recorded terminal excerpt.

## Phase gates, accepted items and blockers
- Phase 0: complete under the owner's exact-head GitHub Actions G1 decision. Main branch protection remains disabled; no rulesets were changed.
- Phase 1: in progress. PRs #63–#66 establish the strict config contract, gated storage/audit foundation, brand/language runtime defaults and configured registration phone country. PR #67 is preparing gated brand-color runtime consumption.
- NEXT_PUBLIC_ENDPOINT and NEXT_PUBLIC_BUCKET_ID are accepted non-secret identifiers for the per-hospital build model. They are **not Phase 1 blockers** and must not be migrated as part of this work.
- Production tenant_settings provisioning remains **BLOCKED** until an owner-approved backup/export exists. Only migrations and tests are allowed meanwhile; no production schema/data/permissions changes.
- Authenticated patient/doctor acceptance remains **BLOCKED** because the owner chose proceed without staging. No staging project will be created.
- Phase 2 has not started. Phase 3 widget code and fixture/unit tests may start after Phase 2; authenticated patient/doctor acceptance remains blocked. Phases 4–9 remain not started under owner instruction.
- No PHI may leave the system. No external LLM use or activation is authorised. No Vercel environment/settings/key/permission changes are authorised.

**Next step:** complete the remaining Phase 1 tenant-config consumers and exact-head gates; then begin Phase 2 intelligence widget registry and admin aggregates.
