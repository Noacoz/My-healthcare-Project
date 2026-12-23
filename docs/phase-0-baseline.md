# Phase 0 — Baseline, dashboard inventory and safe test environment

**Program:** CarePulse intelligence dashboards, hospital customization and production readiness  
**Phase:** 0 — baseline and test environment  
**Baseline commit:** dd5ab6a87f16808342b77dc6fcb31f8ec1c5e853  
**Baseline date:** 22 December 2026  
**Scope:** Read-only inspection and documentation. No production Appwrite, Vercel, data, secret, or permission mutation was performed.

## 0.1 — Verified repository and deployment baseline

| Item | Verified result | Evidence |
|---|---|---|
| Repository | Noacoz/My-Healthcare-Project; repository id 890343059; default branch main; public; not archived | GitHub repository metadata |
| Main HEAD | dd5ab6a87f16808342b77dc6fcb31f8ec1c5e853 | GitHub branch and commit API |
| Last merged PR | PR #59, “Fix duplicated patient dashboard headers and notification inboxes” | PR #59 |
| Last merged commit | dd5ab6a87f16808342b77dc6fcb31f8ec1c5e853 | Current main HEAD |
| Open PRs | 0 | GitHub open-PR query, limit 100 |
| CarePulse quality checks | Run #710; run id 51022322646; completed/success | GitHub Actions workflow run and job output |
| Security Scans | Run #155; run id 51022322568; completed/success | GitHub Actions workflow run and job output |
| Quality job | Job id 157525197569; success. Node 22, locked install, dependency audit, migration syntax, Cloudflare source/config and bundle dry-run, scheduling/timezone/reminder tests, ESLint, TypeScript and Next build all completed successfully | Workflow run 51022322646 job output |
| Gitleaks | Job id 157525197187; success | Workflow run 51022322568 job output |
| CodeQL | Job id 157525197723; success | Workflow run 51022322568 job output |
| Production deployment | dpl_2Ug4oRDAGzdjSLf1NfAQ4bNBQVtr; READY; target production; commit dd5ab6a87f16808342b77dc6fcb31f8ec1c5e853 | Vercel deployment detail |
| Production alias | my-healthcare-project-five.vercel.app | Vercel deployment alias response |
| Runtime error aggregate | No runtime errors in the selected last-one-hour window | Vercel runtime error aggregate |
| Detailed runtime logs | No error/fatal log entries returned for the last 30 minutes, scoped to deployment dpl_2Ug4oRDAGzdjSLf1NfAQ4bNBQVtr | Vercel runtime logs query |
| Longer detailed log query | The one-hour query failed because Hobby-plan runtime-log retention rejected the requested window. This is a blocked query, not a claim that the entire hour contains no logs | Vercel runtime-log API error |
| Branch protection | main is reported as protected=false; protection.enabled=false; required status checks enforcement is off; no required contexts/checks | GitHub main-branch metadata |
| Repository rulesets | Empty list; no rulesets found | GitHub rulesets API |

**Governance recommendation for the owner:** create a repository ruleset targeting main. Require pull requests; require the checks corresponding to the CarePulse quality job (verify), Gitleaks — full repository history, and CodeQL — JavaScript and TypeScript; block force pushes and branch deletion. The current branch metadata says protection is disabled. The integration could read branch metadata but the dedicated branch-protection endpoint returned HTTP 403, so no setting was changed. The owner must apply and verify the ruleset in GitHub Settings → Rules → Rulesets.

**Local validation limitation:** a shallow clone was attempted from this execution environment but failed before checkout with “Could not resolve host: github.com”. Therefore local G1 commands were not run here. This limitation is not represented as a local test pass. The GitHub-hosted exact-main CI runs above are independently verified.

## 0.2 — Dashboard, analytics and operations inventory

The following classifications are based on the current main source opened for this review. DONE means the capability exists in the inspected source; PARTIAL means a related foundation exists but does not satisfy the complete proposed widget; TODO means no implementation was found in the inspected current-main paths.

### Administrator intelligence

| Proposed capability | Status | Current evidence and gap |
|---|---|---|
| Capacity and utilization: booked vs available hours per doctor and department | PARTIAL | components/admin/ClinicWorkloadPanel.tsx calculates active appointment counts and booked minutes by doctor for the next seven clinic days. It does not calculate published/available hours or a true utilization ratio, and it has no department-level available-capacity aggregation. Used by app/admin/appointments/page.tsx. |
| Lead time and wait time: request to visit | TODO | No request-to-booking or booking-to-visit aggregate widget was found in the inspected dashboard/analytics implementation. |
| Cancellation and no-show by weekday, hour and service | PARTIAL | Status counts and monthly trend charts exist in app/admin/page.tsx and app/admin/reports/page.tsx. lib/dashboard-analytics.ts contains a weekdayAppointmentDataByRange helper, but the inspected admin screens do not wire it into a weekday chart. Hour-of-day and service-specific outcome breakdowns were not found. |
| Waitlist performance: offers, acceptances, fill rate | PARTIAL | The waitlist workflow, offer/acceptance lifecycle and role-specific queue surfaces exist in lib/actions/waitlist.actions.ts and admin/doctor/patient routes. No aggregate offers/acceptances/fill-rate analytics widget was found. |
| Service and department mix | PARTIAL | Active services by department chart and active catalogue counts exist via departmentServiceChartData and admin reports. The chart is a current catalogue snapshot, limited to eight departments; it is not a historical service-mix trend. |
| Operations alerts: reminder failures, scheduler health, lock errors | PARTIAL | Recent audit activity and availability/waitlist activity alerts exist in components/admin/AdminOperationsActivity.tsx and components/admin/AdminActivityNotifier.tsx. No consolidated reminder failure, cron heartbeat, scheduler health, or lock-error dashboard was found. |
| Security panel: failed OTP spikes, unusual record downloads, role changes, off-hours access | PARTIAL | IAM role assignment/revocation and audit trail readers exist. A dedicated security aggregate panel with OTP spike, unusual-download and off-hours detection was not found. |
| Data quality: empty departments, doctors without availability, orphaned rows | TODO | No consolidated data-quality detector/panel was found in the inspected main dashboard and action modules. |

### Doctor intelligence

| Proposed capability | Status | Current evidence and gap |
|---|---|---|
| Day at a glance: gaps, short buffers and conflicts | PARTIAL | app/doctor/page.tsx shows today's appointment counters; DoctorAvailabilityManager and calendar/availability flows exist. DoctorWorkloadPanel shows booked volume/minutes for seven clinic days. No systematic gap, short-buffer or conflict-analysis panel was found. |
| Pre-visit context from existing records, without an LLM | PARTIAL | components/doctor/AssignedPatientClinicalContext.tsx loads assigned-patient allergies, medication, history, vitals, consultations, prescriptions, shared documents and lab orders on demand. It is a detailed expandable context panel, not yet a compact pre-visit briefing assembled with last-visit/open-result summaries. |
| Results inbox sorted by urgency with overdue-review count | PARTIAL | components/doctor/DoctorLabReviewPanel.tsx lists result_ready rows and displays routine/urgent priority plus result-entered time. The queue is not ordered by urgency and no overdue-review threshold/count was found. |
| Prescription reconciliation alerts | PARTIAL | Prescription completion/discontinuation control exists in components/doctor/PrescriptionReconciliationControl.tsx and is reachable through assigned-patient context. A central dashboard alert queue for medication reconciliation was not found. |
| Follow-ups due | TODO | Follow-up instructions are part of consultation context, but no structured due-date/follow-up queue or reminder widget was found. |
| Workload: visits per day and unsigned-note backlog | PARTIAL | Seven-day duration/count workload exists. An unsigned consultation backlog metric was not found in the doctor overview. |

### Patient intelligence

| Proposed capability | Status | Current evidence and gap |
|---|---|---|
| Next-step card | DONE | components/dashboard/DashboardActionCenter.tsx is used by the patient dashboard for appointments, laboratory results, waitlist, prescriptions, records and profile actions. |
| Smart slot suggestions | TODO | Availability browsing and booking are present, but no recommendation engine for soonest/preferred doctor/time or same-doctor continuity was found. |
| Appointment timeline | DONE | components/patient/PatientAppointmentTimeline.tsx supports all/upcoming/past/needs_action filters and formats in the supplied clinic timezone. |
| Per-service preparation checklist | TODO | No hospital-configurable service preparation checklist was found. |
| Doctor-released results with reference ranges and static clinician-approved explanation | PARTIAL | Patient lab tracking hides full details until doctor release/review and displays urgency. Structured reference ranges and a static interpretation/explanation catalogue were not found in the inspected patient view. |
| Medication list and refill-due notices | PARTIAL | Patient prescription list displays medication and refills metadata. No due-date calculation or refill-due notification was found. |
| Waitlist status | DONE | Patient and doctor waitlist panels and activity refreshes exist in waitlist actions and portal components. |
| Calendar file containing time/place only | TODO | No calendar-file export was found in the inspected patient routes/components. |

### Shared analytics, notifications and IAM foundation

- Shared layout and action centres: components/dashboard/DashboardShell.tsx and DashboardActionCenter.tsx provide role-specific navigation and action cards. Admin links are filtered by permission.
- Analytics: components/dashboard/DashboardAnalytics.tsx uses Chart.js for status doughnut, monthly trend lines and department/service horizontal bars. lib/actions/analytics.actions.ts applies server role guards and scopes doctor queries by active doctor profile and patient queries by signed-in patient. Analytics queries cap at 5,000 rows and expose a truncated flag.
- Notification inbox: lib/actions/notification.actions.ts derives the signed-in actor from role guards, filters rows to recipientUserId, checks ownership before marking a row read, and limits list reads. components/notifications/NotificationCenter.tsx refreshes every 45 seconds while visible and on focus/visibility return. This is an existing capability, not new Phase 0 work.
- Audit-derived activity: admin activity polling and recent audit timeline exist. They are distinct from persistent notification rows and do not constitute a technical scheduler-health dashboard.
- IAM: lib/iam.ts defines typed permissions and role templates; components/admin/IamRoleManager.tsx and lib/actions/iam.actions.ts implement existing-account delegated staff assignment/revocation with role guards, protected account exclusions and audit events. Role definitions/permission matrices remain code-defined; the hospital administrator does not configure a custom role matrix through tenant settings.
- Clinic rules: lib/clinic-scheduling-rules.ts reads the existing clinic_scheduling_rules row with safe code defaults; components/admin/SchedulingRulesForm.tsx allows authorized administrators to set current scheduling and reminder/waitlist policy. Phase 1 should reuse this table and not create a duplicate scheduling-default record.

## 0.3 — Hard-coded hospital-specific and localization values

This is a source inventory, not a claim that every legacy constant is currently rendered. The current production app still contains the following values that need to be classified and migrated or explicitly retained as platform defaults in Phase 1.

| Value area | Current hard-coded values | Source / treatment |
|---|---|---|
| Product identity and brand copy | “CarePulse”, CarePulse workspace/security copy, auth hero/card/portal copy, footer and metadata description | app/layout.tsx, components/dashboard/DashboardShell.tsx, components/auth/AuthFrame.tsx, lib/auth-ui-copy.ts. Tenant identity, support/legal copy and logo reference should become validated tenant data; platform name may remain a fallback. |
| Brand palette / theme | Dashboard CSS variables include primary #24ae7c, primary-soft #0d2a1f, ink #e8e9e9, muted #abb8c4, line #363a3d, canvas #131619, surface #1a1d21. Tailwind contains fixed green/blue/red/dark scales; charts have separate status/chart colors. | app/globals.css, tailwind.config.ts, components/dashboard/DashboardAnalytics.tsx, lib/dashboard-analytics.ts. Phase 1 should expose tenant brand variables with enforced contrast; clinical status semantics must remain system-controlled, not arbitrary hospital code. |
| Language and locale | Auth copy supports en and sw; auth language initial state is en. Several date functions/locales use en-US, while an audit time display uses en-KE. Legacy date picker defaults to MM/dd/yyyy. | lib/auth-ui-copy.ts, components/auth/AuthFrame.tsx, lib/utils.ts, components/CustomFormField.tsx, components/admin/AdminOperationsActivity.tsx. Move UI locale/date formatting policy to validated tenant locale and use consistent formatter helpers. |
| Phone country | Phone input defaults to Kenya (KE); Night Ward placeholders show +254 examples. Legacy patient phone placeholder still uses US-style (555) 123-4567. | components/CustomFormField.tsx, components/forms/PatientForm.tsx, components/forms/RegisterForm.tsx, lib/e164-phone.ts. Country/calling code should be tenant-configured; legacy US placeholder should be removed or replaced in a later small PR. |
| Clinic timezone and scheduling defaults | Africa/Nairobi; minimum notice 0 minutes; max advance 365 days; slot interval 5 minutes; buffer 0; max daily appointments 0 (unlimited); cancellation notice 0 hours; reminders on; 24-hour and 2-hour reminders on; waitlist on; offer expiry 120 minutes. | lib/clinic-scheduling-rules.ts and scripts/provision-operations-suite.mjs. These are currently existing clinic_scheduling_rules defaults/seed values; Phase 1 must continue using that table and must not duplicate them in tenant_settings. |
| Reminder cadence / worker | 24-hour and 2-hour reminder offsets; Cloudflare worker dispatches every 15 minutes; worker base URL is my-healthcare-project-five.vercel.app. | Reminder rule/worker code and scheduler/cloudflare/wrangler.jsonc. Keep cadence configurable through existing clinic rules where supported; worker destination/cron is deployment infrastructure, not per-user-facing brand config. |
| Department seed catalogue | 114 seeded department names (see below) are currently a hard-coded starter catalogue; services themselves are stored in the existing service catalogue. | scripts/provision-operations-suite.mjs. Phase 1 should keep seed data as an onboarding starter pack, not require all hospitals to use every department. |
| Legacy doctor demo identities and avatar assets | John Green, Leila Cameron, David Livingston, Evan Peter, Jane Powell, Alex Ramirez, Jasmine Lee, Alyana Cruz, Hardik Sharma; corresponding dr-*.png assets. | constants/index.ts and public/assets/images. The active doctor directory is read from Appwrite, not from this constants list; its current directory mapper applies a generic dr-green.png image to each registered doctor. Remove or isolate legacy demo list only after verifying no remaining imports in a dedicated PR. |
| Identification type options | Birth Certificate; Driver's License; Medical Insurance Card/Policy; Military ID Card; National Identity Card; Passport; Resident Alien Card (Green Card); Social Security Card; State ID Card; Student ID Card; Voter ID Card. | constants/index.ts. Some are jurisdiction-specific. Make the permitted list hospital/jurisdiction configurable and validate against a schema; never infer accepted legal documents. |
| Other form defaults | Gender choices Male/Female/Other; default gender Male; initial date-of-birth value uses current Date. | constants/index.ts. Keep data collection minimum and allow tenant-approved options only where legally and clinically appropriate. |

The 114 department starter names currently hard-coded in scripts/provision-operations-suite.mjs are:

1. Allied Health Services; 2. Anaesthesiology; 3. Audiology; 4. Burns and Wound Care; 5. Cardiology; 6. Cardiothoracic Surgery; 7. Clinical Chemistry; 8. Critical Care and Intensive Care; 9. Dental and Oral Health; 10. Dermatology; 11. Diabetes and Endocrinology; 12. Emergency Medicine; 13. Family Planning and Reproductive Health; 14. Gastroenterology; 15. General Practice and Family Medicine; 16. General Surgery; 17. Genetics and Genomic Medicine; 18. Geriatrics; 19. Haematology; 20. Hepatology; 21. HIV and STI Services; 22. Infectious Diseases; 23. Interventional Radiology; 24. Maternal and Child Health; 25. Medical Microbiology; 26. Medical Records and Health Information; 27. Mental Health Services; 28. Midwifery; 29. Neonatology; 30. Nephrology; 31. Neurology; 32. Neurosurgery; 33. Nuclear Medicine; 34. Nutrition and Dietetics; 35. Obstetrics and Gynaecology; 36. Occupational Health; 37. Occupational Therapy; 38. Oncology; 39. Ophthalmology; 40. Optometry; 41. Oral and Maxillofacial Surgery; 42. Orthopaedics; 43. Paediatric Surgery; 44. Paediatrics; 45. Palliative and Hospice Care; 46. Pathology; 47. Pharmacy; 48. Physiotherapy; 49. Plastic and Reconstructive Surgery; 50. Psychiatry; 51. Psychology and Counselling; 52. Public Health and Preventive Medicine; 53. Pulmonology and Respiratory Medicine; 54. Radiation Oncology; 55. Radiology and Medical Imaging; 56. Rehabilitation Medicine; 57. Reproductive Medicine and Fertility; 58. Rheumatology; 59. Sleep Medicine; 60. Social Work and Patient Support; 61. Speech and Language Therapy; 62. Sports and Exercise Medicine; 63. Transfusion Medicine; 64. Trauma and Acute Care Surgery; 65. Travel Medicine; 66. Urology; 67. Vascular Surgery; 68. Vaccination and Immunisation; 69. Acute Medicine; 70. Adolescent Medicine; 71. Bariatric Surgery; 72. Breast Surgery; 73. Cardiac Electrophysiology; 74. Child and Adolescent Psychiatry; 75. Clinical Genetics; 76. Colorectal Surgery; 77. Community Health; 78. Day Surgery; 79. Dental Public Health; 80. Endodontics; 81. Endoscopy; 82. Endocrine Surgery; 83. Family Medicine; 84. Forensic Medicine; 85. Gynaecologic Oncology; 86. Hand Surgery; 87. Headache Medicine; 88. Home Healthcare; 89. Hospice Medicine; 90. Hospital Medicine; 91. Hepatobiliary and Pancreatic Surgery; 92. Inpatient Medicine; 93. Interventional Cardiology; 94. Maternal Fetal Medicine; 95. Neurodevelopmental Medicine; 96. Neurophysiology; 97. Neuropsychology; 98. Paediatric Cardiology; 99. Paediatric Dentistry; 100. Paediatric Neurology; 101. Paediatric Respiratory Medicine; 102. Periodontology; 103. Perinatal Medicine; 104. Prosthodontics; 105. Psychosexual Medicine; 106. School Health; 107. Spinal Surgery; 108. Transplant Surgery; 109. Upper Gastrointestinal Surgery; 110. Urgent Care; 111. Wound and Ostomy Care; 112. Women's Health; 113. Community Nursing; 114. Pain Medicine.

### Appwrite and Vercel environment baseline

- The Appwrite connection returned one reachable active project: project id 6b1b9adc000adb91ce55, region fra; its database is carepulse. No separate staging project appeared in the connected project context.
- Read-only TableDB inventory showed 18 production tables. The required scheduling mutex table appointment_schedule_locks is present and row-secured. appointment_requests is absent from production by design. No production Appwrite resource was changed during Phase 0.
- Vercel project id prj_0EgERC7zJE7siBSgYjvJPeMvbYGe, team id team_ZW0URKlBbyLFVEG5FUxQlgyN.
- Environment-variable metadata was read without decrypting values. Current Preview targets include CRON_SECRET, GROQ_API_KEY, CARE_PULSE_CROSS_ROLE_EMAIL and DOCTOR_COLLECTION_ID. These are not safe to share with a Preview that is meant to use an isolated Appwrite project.
- NEXT_PUBLIC_AUTH_UI_V2 is currently true in Production; the program owner explicitly says not to change it. This Phase 0 made no environment-variable changes.
- The current source reads endpoint and bucket id through NEXT_PUBLIC_ENDPOINT and NEXT_PUBLIC_BUCKET_ID in lib/appwrite.config.ts. The endpoint and bucket identifiers are non-secret values in the per-hospital build model and are accepted as-is; they are not a Phase 1 migration blocker. Keep API credentials server-only and do not pass patient database records or credentials to client components.

## 0.4 — Isolated staging contingency plan and owner decision

**Owner decision (22 December 2026): proceed without staging.** The Appwrite project `6b1b9adc000adb91ce55` is the existing production project, not an isolated staging project. Appwrite context returned zero project environments. This project must not be repurposed for Preview or synthetic acceptance. The steps below are retained only as a contingency plan if the owner later authorizes staging; they are not an instruction to create it now.

### Owner steps: create the separate Appwrite staging project

1. In Appwrite Console, create a new project such as “CarePulse Staging” inside the existing owner organisation. Use region fra to match the current production project. Do not clone production patient rows, appointment rows, clinical records, files, user accounts or secrets.
2. Create a separate TablesDB database (for example, carepulse-staging) and a separate private storage bucket for synthetic test documents. Use row security on every application table and no table-wide client permissions, matching the existing security posture.
3. Create only synthetic accounts and records: one platform/admin test account, one active doctor account linked to a synthetic doctor row, one patient account, and one receptionist account. Use clearly synthetic names/emails and no real patient identifiers or health information.
4. Create a staging-scoped Appwrite server API key. Grant only the API scopes needed for the workflows actually enabled in Preview. The current app’s role assignment/runtime paths require user reads and writes; table operations require table/row reads and writes; explicit schema provisioning additionally needs columns/index read/write; private file acceptance needs bucket/file read/write/delete. Do not reuse or copy the production API key or a production migration key. Keep the staging key in the password manager and the Preview-only secret store; never put it in chat, a source file, an issue or a PR.
5. Provision the staging schema from the reviewed, version-controlled migration scripts only after checking the target project and database IDs. Do not run scripts against production as part of staging setup. Keep appointment_requests and any extra notification enum value in staging only until Phase 6 passes and the owner separately authorizes production schema work.

### Vercel Preview isolation

The owner later accepted NEXT_PUBLIC_ENDPOINT and NEXT_PUBLIC_BUCKET_ID as non-secret identifiers under the per-hospital build model. No source-variable migration is required for Phase 1; any future Preview isolation must still use a separate Appwrite project and server-only credentials.

After that Phase 1 code is merged, configure Vercel Project Settings → Environment Variables with Preview-only staging values:

- APPWRITE_ENDPOINT: the staging Appwrite HTTPS endpoint.
- PROJECT_ID: staging project id.
- API_KEY: staging-only server key.
- DATABASE_ID: staging database id.
- PATIENT_COLLECTION_ID, DOCTOR_COLLECTION_ID and APPOINTMENT_COLLECTION_ID: staging table IDs.
- APPWRITE_BUCKET_ID: staging private bucket id.
- CAREPULSE_SCHEDULE_LOCK_SECRET: a new, independent, stable random secret of at least 32 characters, unique to staging and never copied from Production.
- Any additional server-side IDs required by the reviewed migration/configuration for the staging tables.

Remove the Preview target from the current production-bound values CRON_SECRET, GROQ_API_KEY, CARE_PULSE_CROSS_ROLE_EMAIL and DOCTOR_COLLECTION_ID. The DOCTOR_COLLECTION_ID Preview target must be replaced with the staging table ID after Phase 1 server configuration work. Do not set a Preview cron secret or deploy a Preview scheduler; the production Cloudflare Worker must remain pointed at the production alias. Do not configure or enable external AI for this phase; the AI assistant’s external forwarding remains disabled.

Keep NEXT_PUBLIC_AUTH_UI_V2 unchanged. The current owner-approved Production value is true and must not be altered during Phase 0.

### Synthetic Preview acceptance

1. Open a PR branch and allow Vercel to create a Preview deployment. Verify deployment source commit, project, and Preview URL before signing in.
2. Sign in as the four synthetic roles only: admin, doctor, patient and receptionist. Verify role landing, navigation permission filtering, direct-route denial and server-action denial for non-authorized roles.
3. Execute Playwright journeys against Preview: dashboard rendering, charts empty/normal/truncated states, staff role assignment/revocation, notification recipient isolation, patient document sharing/revocation and clinical review workflows. Use synthetic data exclusively.
4. For change requests, set APPOINTMENT_REQUESTS_ENABLED only in Preview after the private appointment_requests table and required notification enum are provisioned in staging. Confirm it remains disabled/absent in Production.
5. Capture Playwright reports and screenshots outside the public repository. Remove synthetic rows/files/accounts at the end using the approved staging cleanup procedure and record proof of zero leftover test rows.
6. Under the current owner decision to proceed without staging, keep phases requiring authenticated isolated-test acceptance blocked. Reopen this staging contingency only if the owner later authorizes a separate isolated project and Preview environment.

### Phase 0 gate and owner decision

The owner has selected **“proceed without staging”** on 22 December 2026. No staging Appwrite project or environment is to be created as part of this decision. The only connected Appwrite project remains production project `6b1b9adc000adb91ce55`; do not point Vercel Preview at it.

The owner Windows G1 output showed the unit-test suite passing, including eight scheduler tests and the AI privacy assertions. The initial ESLint failure came from scanning local archived backup files; PR #61 explicitly excludes `.appwrite-fix-backup/**` and `.appwrite-fix-audit/**`. On PR #61 head `599bb4af7106ff46e541d3cd80f396817e0d8c17`, the owner’s local run proceeded through ESLint and TypeScript, then failed during production prerender of `/` with `TypeError: Cannot read properties of null (reading 'use')`. The same log reported Sentry/OpenTelemetry Webpack module identifiers differing only by Windows path casing (`My-healthcare-Project` versus `My-Healthcare-Project`). Exact-head Linux CI for PR #61 passed ESLint, TypeScript and Next production build, so the remaining failure appears environment-specific but is not waived. PR #62 removes the Pages Router `next/error` component from `app/global-error.tsx` and provides a standalone App Router fallback while preserving Sentry capture. Its exact-head CarePulse quality run #718 / `51056218098` passed (verify job `157640608429`), and Security Scans run #163 / `51056218084` passed (Gitleaks `157640608459`, CodeQL `157640609138`). The owner subsequently created a fresh detached worktree at `C:\\health app\\CarePulse-PR62-G1` on exact PR #62 head `5590a969618604d08b0812019bf052dfbe38e808` using Node `v22.24.0`. `npm ci` completed with zero vulnerabilities, the full unit suite passed (including 8/8 scheduler Worker tests and AI privacy assertions), ESLint passed with zero errors/two React Compiler warnings, and `npx tsc --noEmit` passed. The submitted terminal output then stopped at the `=== NORMAL PRODUCTION BUILD ===` heading, without the build log or final exit code. A Windows production build pass is therefore not yet verified.

PR #60 exact-head quality/security workflows passed on head `50153d965808b8cc0852c06c319e5a7d1d5018ca` (quality run `51032946069`, Security Scans run `51032946030`). PR #61 exact-head quality/security workflows passed on head `599bb4af7106ff46e541d3cd80f396817e0d8c17` (quality run `51042798467`, Security Scans run `51042798480`).

No production schema is authorized in Phase 0. Without staging, Phase 3, Phase 5 and Phase 7 authenticated acceptance must remain blocked; Phase 6 staging clinical/IAM acceptance also cannot be marked complete. Continue with work that is read-only, documentation-only, or otherwise safe without staging. Do not send real patient data to Preview, external services, or synthetic tests.
