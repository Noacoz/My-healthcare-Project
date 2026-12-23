# CarePulse program status

**Current phase:** Phase 1 — tenant configuration foundation
**Last updated:** 23 December 2026
**Owner decision:** proceed without staging
**Last merged PR:** #64 — permission-gated versioned tenant settings storage
**Main commit:** 25be485ec5637df49c2ccc5263739f09cca6a3d7

## Latest merge evidence
- PR #64 exact head: ff992e0fef57f866d6fddc79173246a8f5c15576.
- Quality run #740 / 51358565880 — SUCCESS; verify job 158672500954 (tests, ESLint, TypeScript, Next build).
- Security run #185 / 51358565851 — SUCCESS; Gitleaks job 158672501081 and CodeQL job 158672500628.
- Production deployment dpl_EBh7PSvNXRTJiBTXrM7rqGsbZ94E — READY for commit 25be485ec5637df49c2ccc5263739f09cca6a3d7.
- Post-READY runtime errors: none in the selected 1-hour window. Error/fatal runtime logs: none in the selected 15-minute window.
- PR #64 added server-only settings reads/writes, cache, settings:manage authorization and transactional central audit writes. Feature remains off; no tenant_settings table or production data/schema/permissions changed.
- Sentry build warnings: no Sentry auth token, so release/source-map upload was skipped; deployment still reached READY.

## PR queue
- PR #61 — opened by Noacoz; ESLint ignores local Appwrite recovery/audit archives. Exact-head quality run #713 / 51042798467 and Security Scans #158 / 51042798480 passed. Not merged: outside the authorised Phase 1–3 scope.
- PR #62 — opened by Noacoz; replaces the App Router global-error fallback while preserving Sentry capture. Exact-head quality run #718 / 51056218098 and Security Scans #163 / 51056218084 passed. Not merged: active runtime error UI change is outside the authorised Phase 1–3 scope.
- PR #60 merged documentation-only as d55b60cee25fedb6681bad19015706b729823e80. PRs #61 and #62 remain open.

## Owner questions and environment audit
- CAREPULSE_SCHEDULE_LOCK_SECRET record Ac8p4Aw67B758N0Y attributes creation and update to Vercel account noacoz (user ID yrmOp49BXZRlJwEXcPsUDBL3); the record does not identify the human or mechanism that generated its value. The value was not read.
- Vercel variables changed by this assistant: none. Environment checks were read-only.
- Current Production environment inventory has NEXT_PUBLIC_AUTH_UI_V2=true; it predates this work and was not changed by this assistant.
- CAREPULSE_EXTERNAL_AI_ENABLED is absent from the connected Vercel project listing (hiddenProductionEnvCount 0). GROQ_API_KEY exists, but cannot bypass the independent external-AI approval/privacy gates. Fixed-topic guidance is local; no free-text/chat-history prompt is sent; appointment metrics return disabled when external AI is off.
- OTP transaction TTL fix commit c9ac1ec734960ba0abe19ea77f61ff89ce434bfb is an ancestor of production commit 25be485ec5637df49c2ccc5263739f09cca6a3d7 and is included in the current production deployment. Rate-limit and verification transactions use 120 seconds (Appwrite minimum 60 seconds).

## Phase gates and blockers
- Phase 0: complete under the owner's exact-head GitHub Actions G1 decision. Main branch protection remains disabled; no rules changed.
- Phase 1: in progress. PR #63 established strict schema, WCAG AA checks, default snapshot and migration-only private tenant_settings contract. PR #64 added permission-gated versioned storage and transactional audit. PR #65 is migrating brand/locale defaults into runtime consumers behind TENANT_CONFIG_ENABLED.
- Production tenant_settings provisioning: BLOCKED until a backup/export exists. Only migrations and tests are allowed meanwhile.
- Phase 2: not started; begins after Phase 1 gates pass.
- Phase 3: widgets and fixture/unit tests are allowed after Phase 2. All authenticated patient/doctor acceptance is BLOCKED because staging is unavailable.
- Phases 4–9: NOT STARTED by owner instruction. No staging project will be created. No PHI may leave the system.
- Production schema, Vercel settings/variables, keys and permissions remain unchanged. TENANT_CONFIG_ENABLED is not set and defaults off.
- Rollback if a future deployment fails or errors appear: promote the last known-good deployment. For PR #64 the READY deployment is dpl_EBh7PSvNXRTJiBTXrM7rqGsbZ94E; previous known-good is dpl_9CnwKr6XntSK8jXR8afMHhjQcK6Z.

**Next step:** complete Phase 1 brand/locale integration with defaults unchanged; then continue remaining hard-coded value migrations.
