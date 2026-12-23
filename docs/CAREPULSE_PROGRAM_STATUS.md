# CarePulse program status

**Current phase:** Phase 1 — tenant configuration foundation  
**Last updated:** 24 December 2026  
**Owner decision:** proceed without staging  
**Last merged PR:** #68 — configured terminology and support details  
**Main commit:** df0bdc31d9d7bd50809ce76e540dac0e611c34a0

## Latest merge — PR #68
- Exact head 115c96bacbc1c075d05f9612466a0c8a18b9849d; quality #751 / 51439233275 SUCCESS (job 158951947973); Security #196 / 51439233280 SUCCESS (CodeQL 158951947766, Gitleaks 158951948452); Auth UI #76 / 51439233333 SUCCESS (job 158951949035).
- Merge commit df0bdc31d9d7bd50809ce76e540dac0e611c34a0; production deployment dpl_2DQ3KQh6mmZecEKCZh5tEv4hwNXb READY.
- Post-READY runtime errors: none in 1-hour query; deployment error/fatal logs: none in 15-minute query.
- Signed-out smoke test: **not run, owner-side check**. Rollback target immediately before #68: dpl_9GQEFmmYp5xxCu9HxUBRqNdzuEnV, commit 474bc93cc0ca835d57e1467bf111c18a8f8bc7eb.
- No Appwrite schema/data/permissions, Vercel settings/environment variables or secrets changed.

## Prior Phase 1 merges
- PR #67: exact head d1a384b8a50aa2436d085ecb09f706ced47abff8; quality #749 / 51437717512, security #194 / 51437717582, Auth UI #75 / 51437717578 all SUCCESS. Merge 474bc93cc0ca835d57e1467bf111c18a8f8bc7eb; deployment dpl_9GQEFmmYp5xxCu9HxUBRqNdzuEnV READY; runtime clean. Rollback target: dpl_D9oVNdH4KFVq2B5kwjSS3kAH7WgL, commit 98566d7bbe58a76d2fabc2e28fef4524bd34e6f0.
- PR #66: exact head 7984e003b36aad4179e9df0f0c06671e7c8de05e; quality #747 / 51436078987, security #192 / 51436079130, Auth UI #74 / 51436079002 all SUCCESS. Merge 98566d7bbe58a76d2fabc2e28fef4524bd34e6f0; deployment dpl_D9oVNdH4KFVq2B5kwjSS3kAH7WgL READY; runtime clean. Rollback target: dpl_BMNXVjEfN9ZeEm6SYMecrRZfAdJL, commit 3d4a16a15dad3a4a59361d740a04bae2eee682ff.
- PR #65: exact head 77b611b5b0380dad98eba5096cb7dea5792ca68e; quality #745 / 51360463970, security #190 / 51360464167, Auth UI #73 / 51360464013 all SUCCESS. Merge 3d4a16a15dad3a4a59361d740a04bae2eee682ff; deployment dpl_BMNXVjEfN9ZeEm6SYMecrRZfAdJL READY; runtime clean. Rollback target: dpl_EBh7PSvNXRTJiBTXrM7rqGsbZ94E, commit 25be485ec5637df49c2ccc5263739f09cca6a3d7.
- PR #65 flag: TENANT_CONFIG_ENABLED, default **false**. Empty-config proof: scripts/test-tenant-config.mjs, assertion “empty tenant fallback snapshot must remain stable”. PR #65 confirmed **no Appwrite schema change**.
- PR #64 merge 25be485ec5637df49c2ccc5263739f09cca6a3d7; deployment dpl_EBh7PSvNXRTJiBTXrM7rqGsbZ94E READY; rollback target dpl_9CnwKr6XntSK8jXR8afMHhjQcK6Z, commit 08014203547268e82cdaee1858eadbf4ce29e8a2.

## Owner questions
- CAREPULSE_SCHEDULE_LOCK_SECRET: Vercel record Ac8p4Aw67B758N0Y attributes creation/update to account actor noacoz (user ID yrmOp49BXZRlJwEXcPsUDBL3). It does not identify the human or mechanism that generated the value; the value was not read or disclosed.
- Vercel variables changed by this assistant: **none**. NEXT_PUBLIC_AUTH_UI_V2=true predates this work and was not changed.
- OTP fix c9ac1ec734960ba0abe19ea77f61ff89ce434bfb is in current production; rate-limit and verification transactions use **120 seconds**, not 60 seconds.
- CAREPULSE_EXTERNAL_AI_ENABLED is absent from the connected Vercel project listing. GROQ_API_KEY exists but cannot bypass approval/privacy gates. With external AI off, Ask CarePulse AI gives fixed-topic local guidance, sends no free-text/chat-history prompt to an LLM, and appointment metrics remain disabled.
- PR #61 (open, not merged): ESLint ignores for .appwrite-fix-backup/** and .appwrite-fix-audit/** archives; quality #713 / 51042798467 and security #158 / 51042798480 passed. PR #62 (open, not merged): standalone App Router global-error fallback preserving Sentry capture; quality #718 / 51056218098 and security #163 / 51056218084 passed. Both remain outside authorised scope.

## Phase gates and accepted items
- Phase 0 complete under owner G1 exact-head GitHub Actions decision; branch protection remains disabled.
- Phase 1 remains in progress pending tenant-aware auth copy and locale-sensitive date display (PR #69).
- NEXT_PUBLIC_ENDPOINT and NEXT_PUBLIC_BUCKET_ID are accepted non-secret identifiers under the per-hospital build model; not blockers and must not be migrated.
- Production tenant_settings provisioning is **BLOCKED** until an owner-approved backup/export exists. No production schema/data/permissions changes.
- Authenticated patient/doctor acceptance is **BLOCKED** because the owner chose proceed without staging. No staging project will be created.
- Clinic timezone/scheduling defaults remain from clinic_scheduling_rules. Module visibility/dashboard layouts are Phase 2 widget-registry inputs. Department seed list remains onboarding starter data. Legal ID and gender choices remain platform defaults pending owner-approved jurisdiction/clinical policy. Legacy doctor demo constants are retained until imports can be verified; do not remove speculatively.
- No PHI leaves the system; no external LLM use; no Vercel env/settings/key/permission changes.

**Next:** finish Phase 1 locale/brand consumers and gates, then Phase 2 widget registry and admin aggregates.
