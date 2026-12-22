# CarePulse program status

**Current phase:** Phase 0 — Baseline and test environment  
**Last updated:** 22 December 2026 — Windows prerender investigation and PR #62 CI verification  
**Status record policy:** Update this file after every PR. Do not include vulnerability details or patient information.

## Repository position

- Repository: Noacoz/My-Healthcare-Project (id 890343059)
- Main HEAD at Phase 0 baseline: dd5ab6a87f16808342b77dc6fcb31f8ec1c5e853
- Last merged PR: #59 — Fix duplicated patient dashboard headers and notification inboxes
- Last merged commit: dd5ab6a87f16808342b77dc6fcb31f8ec1c5e853
- Open PRs at baseline: 0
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
| Branch protection | BLOCKER: main is unprotected; no required checks; repository rulesets API returned an empty list. Owner must create a ruleset |
| Local G1 test/build run | PARTIAL: owner Windows run passed unit tests, ESLint (after PR #61 fix) and TypeScript on PR #61 head `599bb4af7106ff46e541d3cd80f396817e0d8c17`. `npm run build` failed prerendering `/` with `TypeError: Cannot read properties of null (reading 'use')`; Webpack warned of Sentry/OpenTelemetry module paths differing by case. PR #62 removes the Pages Router `next/error` component from the App Router global error fallback. PR #62 exact-head Linux quality and security workflows passed, but the clean Windows rebuild is still required to validate the fix and rule out stale `.next` output/path-case contamination. G1 remains open |
| Phase 0.2 dashboard inventory | Documented in docs/phase-0-baseline.md |
| Phase 0.3 hard-coded values inventory | Documented in docs/phase-0-baseline.md |
| Phase 0.4 isolated-test contingency | Documented in docs/phase-0-baseline.md; owner chose proceed without staging, so contingency is not active |
| Staging decision | OWNER DECISION: proceed without staging. Appwrite project 6b1b9adc000adb91ce55 remains the existing production project; do not use it for Preview acceptance or create staging unless separately requested |
| Production schema changes | None; Phase 0 production schema allowance is none |
| Production/Vercel env changes | None |
| Secrets/keys/data mutations | None |

## Current PRs

- PR #60: https://github.com/Noacoz/My-Healthcare-Project/pull/60 — Phase 0 baseline and inventory documentation. Original tested head `50153d965808b8cc0852c06c319e5a7d1d5018ca` passed quality run #712 / `51032946069` and Security Scans run #157 / `51032946030` (Gitleaks `157561366811`; CodeQL `157561367262`). Subsequent no-staging documentation head `7967f86c84556e65570824a403a53ad1e0e0370` ran quality #715 / `51043511379` and Security Scans #160 / `51043511407`; Gitleaks `157597361927` and CodeQL `157597362552` passed, while the quality job was observed in progress through build at the last check. A final wording correction was committed as `178a4a293200f7a8988d5bd60873cb06b6bdc25a`; latest head verification is pending and must be read from GitHub Actions, not inferred from the preceding run. Open and unmerged.
- PR #61: https://github.com/Noacoz/My-Healthcare-Project/pull/61 — exclude local Appwrite recovery/audit archives from ESLint. Head: `599bb4af7106ff46e541d3cd80f396817e0d8c17`. CarePulse quality run #713 / `51042798467` passed; verify job `157594941472` passed locked install, audit, migration/worker checks, unit tests, ESLint, TypeScript and production build. Security Scans run #158 / `51042798480` passed; Gitleaks `157594938754`, CodeQL `157594939404` passed. Open and unmerged.
- PR #62: https://github.com/Noacoz/My-Healthcare-Project/pull/62 — replace the Pages Router error component with a standalone App Router global error fallback while preserving Sentry capture. Head: `5590a969618604d08b0812019bf052dfbe38e808`. Quality run #718 / `51056218098` passed; verify job `157640608429`. Security Scans run #163 / `51056218084` passed; Gitleaks job `157640608459`, CodeQL job `157640609138`. Open and unmerged.
- Do not merge either PR until owner local G1 rerun is reviewed and the owner applies/validates main branch ruleset.

## Current blockers

1. Owner action: apply GitHub branch ruleset for main requiring pull requests, CarePulse quality check, Gitleaks, CodeQL, and blocking force pushes/deletion.
2. Owner decision recorded: proceed without staging. Keep all authenticated acceptance requiring isolated synthetic identities blocked; do not point Preview at production Appwrite project 6b1b9adc000adb91ce55.
3. Owner action: rerun the Windows production build in a fresh Git worktree at a new path on PR #62 head `5590a969618604d08b0812019bf052dfbe38e808`; verify Node 22.x, exact commit, canonical worktree path and full build output. The previous local build failure is not waived by Linux CI success.
4. Owner action: apply and verify the main branch ruleset described above.

## Phase tracking

- Phase 0: inventory and baseline work are documented in PR #60; PR #61 contains the lint-scope correction; PR #62 contains the App Router global error fallback correction. G2 passed on PR #61 head, PR #62 head, and the latest PR #60 documentation head `51a51f9ea051aed7c2b7978149ff112eb1dcedca` (quality run `51056332055`, Security Scans run `51056332000`). Phase 0 remains open pending a clean Windows G1 rebuild and owner branch-ruleset action.
- Owner decision: proceed without staging. No staging project will be created. Phases 3, 5 and 7 authenticated acceptance, plus Phase 6 clinical/IAM staging acceptance, remain blocked until an isolated test environment is separately authorised and available.
- Phases 1–10: not yet accepted as complete. Continue only with tasks safe without staging; no Preview deployment or production environment mutation.

## PR update log

| PR | Change | Merge commit | Status record update |
|---|---|---|---|
| #60 | Phase 0 baseline, dashboard inventory, hard-coded values inventory and isolated-test contingency (documentation only) | Not merged | Owner no-staging decision, current blockers and local G1 evidence recorded; latest-head CI verification pending |
| #61 | Explicitly exclude local Appwrite recovery/audit archives from ESLint; no archive deletion | Not merged | Exact-head quality/security passed; local lint and TypeScript passed; local Next build failed during `/` prerender |
| #62 | Use a standalone App Router global error fallback, removing the Pages Router `next/error` component | Not merged | Exact-head quality and security workflows passed; clean Windows rebuild pending |

This status file must be updated on the PR branch before each PR is considered ready for merge and after every merged PR. Do not include vulnerability details in this record.
