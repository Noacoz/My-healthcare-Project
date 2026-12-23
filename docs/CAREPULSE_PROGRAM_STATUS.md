# CarePulse program status

**Current phase:** Phase 1 — Tenant configuration foundation
**Last updated:** 23 December 2026
**Owner test-environment decision:** proceed without staging
**Last merged PR:** #60 — Phase 0 baseline documentation
**Merge commit / main head:** d55b60cee25fedb6681bad19015706b729823e80

## Latest merge evidence
- PR #60 exact head: b3436a632f7d8aaa7878b9ace6595ab1f3019ea8 (documentation only; two files).
- CarePulse quality run #728 / 51352931081 — SUCCESS; verify job 158652983111.
- Security Scans run #173 / 51352931122 — SUCCESS; Gitleaks job 158652981529 and CodeQL job 158652982119.
- Production deployment dpl_8zjwGfyMrjyrFP86v9r9dmDJxCFw — READY for merge commit d55b60cee25fedb6681bad19015706b729823e80.
- Post-merge Vercel runtime error aggregate (last hour): no runtime errors returned.
- No production schema/data/permissions, Vercel settings, environment variables or secrets were changed by this work.

## PR queue
- PR #61 — opened by Noacoz; eslint.config.mjs excludes .appwrite-fix-backup/** and .appwrite-fix-audit/** from lint. Exact-head quality run #713 / 51042798467 and Security Scans run #158 / 51042798480 passed. Not merged: this lint-only code change is outside the authorised Phase 1–3 deliverables.
- PR #62 — opened by Noacoz; app/global-error.tsx replaces the Pages Router next/error component with a standalone App Router fallback while retaining Sentry capture. Exact-head quality run #718 / 51056218098 and Security Scans run #163 / 51056218084 passed. Not merged: changes runtime error UI and is outside the authorised Phase 1–3 deliverables.
- PR #60 is merged; #61 and #62 remain open.

## Owner questions — evidence-backed answers
- CAREPULSE_SCHEDULE_LOCK_SECRET: Vercel environment-variable record ID Ac8p4Aw67B758N0Y attributes creation and last update to Vercel account noacoz (user ID yrmOp49BXZRlJwEXcPsUDBL3). The secret value was not read. This identifies account attribution, not the person or tool that generated the random value.
- Vercel variables changed by this assistant during this work: none. The environment listing was read-only.
- OTP transaction TTL fix: commit c9ac1ec734960ba0abe19ea77f61ff89ce434bfb is an ancestor of main merge commit d55b60cee25fedb6681bad19015706b729823e80 (28 commits ahead, zero behind). It changes OTP rate-limit and verification transactions to the shared supported 120-second TTL (Appwrite minimum is 60 seconds). The current production deployment above runs the descendant main commit, so the fix is included in production.
- CAREPULSE_EXTERNAL_AI_ENABLED: absent from the current Vercel project environment-variable listing; hiddenProductionEnvCount was 0. This confirms the connected Vercel project listing only, not unrelated external secret stores.
- Ask CarePulse AI: the UI/API accept fixed topic intents, not free-text prompts or chat history. Status explanations and platform help are answered locally. Appointment-metrics intent returns a disabled response (503) unless CAREPULSE_EXTERNAL_AI_ENABLED and every independent approval flag are true; no Groq request is made when that gate is off. A production GROQ_API_KEY exists, but it does not bypass the approval gate.

## Phase gates and blocked work
- Phase 0: complete under the owner's exact-head GitHub Actions G1 decision. Inventory and no-staging decision are recorded. Branch protection remains reported disabled; no branch rules were changed.
- Phase 1: in progress. tenant_settings is limited to schema/migration code and tests. Production provisioning is BLOCKED because no backup/export exists. Empty tenant config must preserve the exact default snapshot. TENANT_CONFIG_ENABLED remains off unless explicitly set.
- Phase 2: not started; follow Phase 1.
- Phase 3: code and fixture/unit tests may proceed after Phase 2. Every authenticated patient/doctor acceptance item is BLOCKED — staging unavailable.
- Phases 4–9: NOT STARTED by owner instruction.
- No staging project will be created. Never use production Appwrite for Preview or synthetic acceptance.
- No PHI may leave the system. No production schema changes except the specifically allowed tenant_settings table, which remains unprovisioned pending backup/export.
- Branch protection remains disabled (main.protected=false, rulesets API returned []). This is a governance risk, not silently represented as enabled.

## Unattended merge protocol
For every permitted PR: exact-head quality, Gitleaks and CodeQL must succeed; the change must be default-off and preserve existing behaviour; empty tenant config must pass its snapshot test. Merge one PR at a time. After merge, verify the exact production deployment is READY and query runtime errors. If deployment fails or runtime errors appear, stop and document rollback to the last known-good deployment. No Vercel settings, secrets, key rotation or production data/schema actions are permitted.

**Next step:** complete Phase 1 tenant schema/migration contract and snapshot tests; do not provision production.
