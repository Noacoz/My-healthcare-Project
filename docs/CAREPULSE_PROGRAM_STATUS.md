# CarePulse program status

**Current phase:** Phase 1 — Tenant configuration foundation
**Last updated:** 23 December 2026
**Owner test-environment decision:** proceed without staging
**Last merged PR:** #63 — tenant configuration schema and migration contract
**Main commit:** 08014203547268e82cdaee1858eadbf4ce29e8a2

## Latest merge evidence
- PR #63 exact head: e44a23efe1cda0fb4e57902939e0d540c57f4d9e.
- CarePulse quality run #733 / 51356154991 — SUCCESS; verify job 158664129793 (unit tests, ESLint, TypeScript and production build).
- Security Scans run #178 / 51356155026 — SUCCESS; Gitleaks job 158664130997 and CodeQL job 158664130338.
- Production deployment dpl_9CnwKr6XntSK8jXR8afMHhjQcK6Z — READY for commit 08014203547268e82cdaee1858eadbf4ce29e8a2.
- Post-merge runtime-error query (last hour): no runtime errors returned.
- PR #63 added schema, default snapshot, and migration guard only. No table was provisioned; no production data, permissions, Vercel settings, variables or secrets changed.

## PR queue
- PR #61 — opened by Noacoz; eslint.config.mjs excludes .appwrite-fix-backup/** and .appwrite-fix-audit/** from lint. Exact-head quality run #713 / 51042798467 and Security Scans run #158 / 51042798480 passed. Not merged: outside authorised Phase 1–3 deliverables.
- PR #62 — opened by Noacoz; app/global-error.tsx replaces the Pages Router next/error component with a standalone App Router fallback while retaining Sentry capture. Exact-head quality run #718 / 51056218098 and Security Scans run #163 / 51056218084 passed. Not merged: runtime error UI change is outside authorised Phase 1–3 deliverables.
- PR #63 merged; PR #64 Phase 1 server-side settings storage and authorization is in progress. #61 and #62 remain open.

## Owner questions — verified account and deployment evidence
- CAREPULSE_SCHEDULE_LOCK_SECRET record ID Ac8p4Aw67B758N0Y attributes creation and last update to Vercel account noacoz (user ID yrmOp49BXZRlJwEXcPsUDBL3). The value was not read; the audit record identifies the account, not the person/tool that generated the random value.
- Vercel variables changed by this assistant during this work: none. Environment inspection was read-only.
- OTP transaction TTL fix commit c9ac1ec734960ba0abe19ea77f61ff89ce434bfb is an ancestor of production commit 08014203547268e82cdaee1858eadbf4ce29e8a2. It sets the OTP rate-limit and verification transactions to the supported 120-second TTL (Appwrite minimum 60 seconds). The current production deployment includes it.
- CAREPULSE_EXTERNAL_AI_ENABLED is absent from the connected Vercel project's environment listing; hiddenProductionEnvCount was 0. This does not inspect unrelated secret stores.
- Ask CarePulse AI accepts fixed topic intents, not free-text prompts or chat history. Platform help/status explanations are local. Appointment-metrics intent returns a disabled response (503) unless the external-AI flag and independent approval gates are all true; when off, no Groq request is made. A production GROQ_API_KEY exists but cannot bypass those gates.

## Phase gates and blocked work
- Phase 0: complete under the owner's exact-head GitHub Actions G1 decision. Inventory and no-staging decision are recorded. Branch protection remains reported disabled; no branch rules were changed.
- Phase 1: in progress. PR #63 added strict config schema, WCAG AA validation, exact empty-config snapshot, default-off feature flag and private tenant_settings migration contract. PR #64 adds permission-gated versioned storage and transactional audit. Production tenant_settings provisioning is BLOCKED because no backup/export exists.
- Phase 2: not started; begin only after Phase 1 gates pass.
- Phase 3: code and fixture/unit tests may proceed after Phase 2. Every authenticated patient/doctor acceptance item is BLOCKED — staging unavailable.
- Phases 4–9: NOT STARTED by owner instruction.
- No staging project will be created. Never use production Appwrite for Preview or synthetic acceptance. No PHI may leave the system.
- Production tenant_settings provisioning remains blocked; migration and tests only. TENANT_CONFIG_ENABLED remains off unless explicitly set. No Vercel settings, variables or keys may be changed.

## Unattended merge protocol
For every permitted PR: exact-head quality, Gitleaks and CodeQL must succeed; changes must be default-off and preserve existing behaviour; empty tenant config must pass its snapshot test. Merge one PR at a time. After each merge verify the exact production deployment is READY and query runtime errors. If deployment fails or runtime errors appear, stop and document rollback to the last known-good deployment.

**Next step:** complete Phase 1 hard-coded value migration behind TENANT_CONFIG_ENABLED; keep production schema unprovisioned.
