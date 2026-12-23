# CarePulse program status

**Current phase:** Phase 0 — Baseline and test environment  
**Last updated:** 23 December 2026 — Phase 0.1 remote re-verification  
**Status record policy:** Update this file after every PR. Do not include vulnerability details or patient information.

## Repository position

- Repository: Noacoz/My-Healthcare-Project (id 890343059)
- Main HEAD at Phase 0 baseline: dd5ab6a87f16808342b77dc6fcb31f8ec1c5e853
- Last merged PR: #59 — Fix duplicated patient dashboard headers and notification inboxes
- Last merged commit: dd5ab6a87f16808342b77dc6fcb31f8ec1c5e853
- Open PRs at baseline: 0 (historical baseline fact; current remote query on 23 December 2026 found PRs #60, #61 and #62 still open and unmerged)
- Production Vercel deployment: dpl_2Ug4oRDAGzdjSLf1NfAQ4bNBQVtr (READY; exact main HEAD)
- Production alias: my-healthcare-project-five.vercel.app

## Gate evidence

| Gate / evidence | Current state |
|---|---|
| Phase 0.1 main/open PR baseline | Verified: main HEAD dd5ab6a87f16808342b77dc6fcb31f8ec1c5e853; zero open PRs |
| Exact-main CarePulse quality CI | PASS: run #710, id 51022322646 |
| Exact-main Security Scans | PASS: run #155, id 51022322568; Gitleaks and CodeQL jobs successful |
| Exact-main Vercel production deploy | PASS: dpl_2Ug4oRDAGzdjSLf1NfAQ4bNBQVtr READY |
| Runtime error aggregate | No runtime errors in the selected one-hour window |
| Detailed runtime errors/fatal logs | No entries in the last 30 minutes for deployment dpl_2Ug4oRDAGzdjSLf1NfAQ4bNBQVtr; one-hour detailed log query was rejected by Hobby retention and is not claimed as a pass |
| Branch protection / rulesets | BLOCKER / PARTIALLY UNVERIFIED: repository rulesets API returned `[]`; direct branch-protection read returned HTTP 403 `Resource not accessible by integration`, so the current protected flag and required-check settings could not be independently re-read in this session. The baseline record previously reported `main.protected=false`. |
| Local G1 test/build run | PARTIAL: on a new detached Windows worktree `C:\health app\CarePulse-PR62-G1`, owner confirmed Node `v22.24.0`, exact PR #62 commit `5590a969618604d08b0812019bf052dfbe38e808`, canonical worktree path and clean isolation. `npm ci` completed with 0 vulnerabilities; the unit-test suite passed (including 8/8 scheduler Worker tests and AI privacy assertions); ESLint passed with 0 errors and 2 React Compiler compatibility warnings (`AppointmentForm.tsx`, `DataTable.tsx`); `npx tsc --noEmit` passed. The previously supplied terminal transcript ended immediately after `=== NORMAL PRODUCTION BUILD ===`. The owner subsequently reported that the Windows production build completed, but the build output and exit code are not available in this session. Record this as owner-reported, not independently verified; local G1 build evidence remains incomplete here and Phase 0 is still open |
| Phase 0.2 dashboard inventory | Documented in docs/phase-0-baseline.md |
| Phase 0.3 hard-coded values inventory | Documented in docs/phase-0-baseline.md |
| Phase 0.4 isolated-test contingency | Documented in docs/phase-0-baseline.md; owner chose proceed without staging, so contingency is not active |
| Staging decision | OWNER DECISION: proceed without staging. Appwrite project 6b1b9adc000adb91ce55 remains the existing production project; do not use it for Preview acceptance or create staging unless separately requested |
| Production schema changes | None; Phase 0 production schema allowance is none |
| Production/Vercel env changes | None |
| Secrets/keys/data mutations | None |

## Current PRs

- PR #60: https://github.com/Noacoz/My-Healthcare-Project/pull/60 — Phase 0 baseline and inventory documentation. Latest head `9c55c47d3800f9069cedf3ba8d445e1333fbaaeb`; CarePulse quality run #727 / `51352505602` and Security Scans run #172 / `51352505607` completed successfully on this exact head. Verify job `158651492434` passed locked install, dependency audit, migration/worker checks, unit tests, ESLint, TypeScript and Next.js production build. Gitleaks job `158651493323` and CodeQL job `158651492827` passed. Open and unmerged.
- PR #61: https://github.com/Noacoz/My-Healthcare-Project/pull/61 — exclude local Appwrite recovery/audit archives from ESLint. Head: `599bb4af7106ff46e541d3cd80f396817e0d8c17`. CarePulse quality run #713 / `51042798467` passed; verify job `157594941472` passed locked install, audit, migration/worker checks, unit tests, ESLint, TypeScript and production build. Security Scans run #158 / `51042798480` passed; Gitleaks `157594938754`, CodeQL `157594939404` passed. Open and unmerged.
- PR #62: https://github.com/Noacoz/My-Healthcare-Project/pull/62 — replace the Pages Router error component with a standalone App Router global error fallback while preserving Sentry capture. Head: `5590a969618604d08b0812019bf052dfbe38e808`. Quality run #718 / `51056218098` passed; verify job `157640608429`. Security Scans run #163 / `51056218084` passed; Gitleaks `157640608459`, CodeQL `157640609138` passed. Local clean-worktree validation on this exact head passed `npm ci`, unit tests, ESLint (0 errors/2 warnings) and TypeScript. Windows build output is still outstanding. Open and unmerged.
- Do not merge either PR until owner local G1 rerun is reviewed and the owner applies/validates main branch ruleset.

## Current blockers

1. Branch governance remains unresolved: the rulesets read returned `[]`; the branch-protection endpoint returned 403 to this integration. The owner should verify the main ruleset in GitHub Settings → Rules → Rulesets and ensure PR review/check requirements plus force-push/deletion restrictions.
2. Owner decision recorded: proceed without staging. Keep all authenticated acceptance requiring isolated synthetic identities blocked; do not point Preview at production Appwrite project 6b1b9adc000adb91ce55.
3. Local Windows G1 build: owner reports the production build completed, but the build output/final exit code is not present in the evidence available here. Treat as owner-reported only; no PC action is being requested while the owner is away from the PC.
4. Owner action: apply and verify the main branch ruleset described above.

## Phase tracking

- Phase 0: inventory and baseline work are documented in PR #60; PR #61 contains the lint-scope correction; PR #62 contains the App Router global error fallback correction. G2 is verified on PR #60's previous head `2e559737b994dd7cb19cb0d8642f4c78f8da4a6b` (quality `51064400759`, security `51064400770`), PR #61 head `599bb4af7106ff46e541d3cd80f396817e0d8c17` (quality `51042798467`, security `51042798480`), and PR #62 head `5590a969618604d08b0812019bf052dfbe38e808` (quality `51056218098`, security `51056218084`). The latest PR #60 documentation commit `9c55c47d3800f9069cedf3ba8d445e1333fbaaeb` has exact-head CarePulse quality run #727 / `51352505602` (verify job `158651492434`) and Security Scans run #172 / `51352505607` (Gitleaks `158651493323`, CodeQL `158651492827`), all completed successfully. Phase 0 remains open: branch governance could not be re-read due integration HTTP 403, no repository rulesets were returned, and local Windows build completion is owner-reported without captured output.
- Owner decision: proceed without staging. No staging project will be created. Phases 3, 5 and 7 authenticated acceptance, plus Phase 6 clinical/IAM staging acceptance, remain blocked until an isolated test environment is separately authorised and available.
- Phases 1–10: not yet accepted as complete. Continue only with tasks safe without staging; no Preview deployment or production environment mutation.

## PR update log

| PR | Change | Merge commit | Status record update |
|---|---|---|---|
| #60 | Phase 0 baseline, dashboard inventory, hard-coded values inventory and isolated-test contingency (documentation only) | Not merged | Current head `9c55c47d3800f9069cedf3ba8d445e1333fbaaeb`; exact-head quality run #727 / `51352505602` and Security Scans #172 / `51352505607` passed, including verify job `158651492434`, Gitleaks `158651493323` and CodeQL `158651492827`. Owner-reported Windows build completion and branch governance limitation recorded; no production changes |
| #61 | Explicitly exclude local Appwrite recovery/audit archives from ESLint; no archive deletion | Not merged | Exact-head quality/security passed; local lint/TypeScript passed; initial local build later diagnosed in PR #62 |
| #62 | Use a standalone App Router global error fallback, removing the Pages Router `next/error` component | Not merged | Exact-head quality/security passed; Windows clean-worktree install, tests, lint and TypeScript passed; build outcome not yet supplied |

This status file must be updated on the PR branch before each PR is considered ready for merge and after every merged PR. Do not include vulnerability details in this record.
