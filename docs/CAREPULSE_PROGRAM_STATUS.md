# CarePulse program status

**Current phase:** Phase 0 — Baseline and test environment  
**Last updated:** 22 December 2026  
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
| Local G1 test/build run | BLOCKED in this execution environment: git clone failed because github.com DNS resolution failed. No local run is claimed |
| Phase 0.2 dashboard inventory | Documented in docs/phase-0-baseline.md |
| Phase 0.3 hard-coded values inventory | Documented in docs/phase-0-baseline.md |
| Phase 0.4 staging plan | Documented in docs/phase-0-baseline.md |
| Staging project availability | BLOCKED: connected Appwrite context exposed only production project 6b1b9adc000adb91ce55; no separate staging project was returned |
| Production schema changes | None; Phase 0 production schema allowance is none |
| Production/Vercel env changes | None |
| Secrets/keys/data mutations | None |

## Current blockers

1. Owner action: apply GitHub branch ruleset for main requiring pull requests, CarePulse quality check, Gitleaks, CodeQL, and blocking force pushes/deletion.
2. Owner action: create the isolated Appwrite staging project, database, private bucket, and staging-scoped API key; then configure Vercel Preview to use only staging resources after Phase 1 migrates endpoint/bucket variables to server-only names.
3. Local G1 could not be run from this execution environment because github.com DNS resolution failed. Run the exact repository checks from the owner’s Windows checkout on the documentation PR head before merge.
4. Phase 0 owner decision pending: reply “staging ready” or “proceed without staging”.

## Phase tracking

- Phase 0: baseline and inventory documented in PR #60; final closure waits for exact-head CI and local G1 review plus owner staging decision.
- Phases 1–10: not started. Do not infer completion from the existing application foundations. Continue from the next phase only after the Phase 0 gate/report is reviewed.
- Authenticated phases that require staging must stay blocked if staging is not created.

## PR update log

| PR | Change | Merge commit | Status record update |
|---|---|---|---|
| #59 | Duplicate patient dashboard shells removed | dd5ab6a87f16808342b77dc6fcb31f8ec1c5e853 | Baseline last-merged reference |

This status file must be updated on the PR branch before each PR is considered ready for merge and after every merged PR. Do not include vulnerability details in this record.
