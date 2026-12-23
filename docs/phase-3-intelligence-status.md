# Phase 3 — Doctor and patient intelligence (fixture-only status)

## Scope boundary

This phase-3 work separates synthetic widget development from live clinical data access. The pure helpers in `lib/clinical-intelligence.mjs` and the preview route use synthetic inputs only and do not query Appwrite. A separate server-action hardening change reuses the existing `audit_logs` writer before existing clinical reads and fails closed if the audit write does not return literal `true`. It adds no new clinical data query or schema field. All fixture tests use fabricated identifiers and values.

No production feature flag or Vercel environment variable was added or changed. No Appwrite schema, data, permissions, indexes, secrets, or settings were changed. No external AI or LLM is used.

## Existing capability inventory

| Requirement | Current state | Evidence / limitation |
|---|---|---|
| Doctor day at a glance | PARTIAL | `app/doctor/page.tsx` shows today's appointment counts and `components/doctor/DoctorWorkloadPanel.tsx` shows a seven-day workload estimate. Gaps, short buffers and overlaps are not summarized. |
| Doctor pre-visit summary | PARTIAL | `components/doctor/AssignedPatientClinicalContext.tsx` loads assigned-appointment context. `getAssignedPatientClinicalContext` checks the active doctor and appointment assignment/status, filters explicit shared documents, and writes `clinical.patient_context_viewed`. The UI includes self-reported history, signed notes, prescriptions, vitals and lab orders. |
| Results inbox | PARTIAL | `components/doctor/DoctorLabReviewPanel.tsx` lists `result_ready` orders. It does not currently sort urgent results first or expose an overdue-review count. |
| Prescription reconciliation alerts | PARTIAL | Existing per-appointment reconciliation controls are present. There is no aggregate alert summary. The fixture helper only identifies active prescriptions for the same doctor after the encounter has started; it never changes prescription status. |
| Follow-ups due | BLOCKED BY DATA MODEL | Consultations have free-text `followUpInstructions`, but no structured follow-up due date. Do not infer a due date from prose. |
| Doctor workload / unsigned-note backlog | PARTIAL | A seven-day visit/capacity view exists. The current consultation schema permits only `signed` and `amended`; there is no supported unsigned-note workflow. |
| Patient next-step card | PARTIAL | `app/patients/[userId]/dashboard/page.tsx` already has a deterministic `DashboardActionCenter` for appointments, lab results, health information, waitlist and prescriptions. |
| Smart slot suggestions | PARTIAL | The booking flow displays available slots. Preference-ranked suggestions are not connected to persisted patient preferences; the fixture helper accepts optional preference inputs only. |
| Appointment timeline | DONE | `components/patient/PatientAppointmentTimeline.tsx` provides chronological appointment filtering and details. |
| Service preparation checklist | BLOCKED BY DATA MODEL | The current `services` table has no preparation-checklist fields. Fixture normalization accepts static text only; it does not execute hospital-supplied code. |
| Released results with reference ranges and explanations | PARTIAL | Patient reads expose results only after clinician review. The current `lab_orders` schema has no reference-range or clinician-approved explanation fields. The fixture projection requires reviewed status, reviewer identity and timestamp, and accepts static approved text only. |
| Medication list / refill-due notices | PARTIAL | Active prescriptions are displayed. The current `prescriptions` schema has no refill-due date; the fixture helper requires an explicit due date and never guesses from duration or quantity. |
| Waitlist status | DONE | Existing patient waitlist panel and activity refresh are present. |
| Calendar file | TODO | No current calendar export is present. The fixture helper creates a minimal ICS event with time and optional location only; it excludes appointment reason and clinical detail. |

## Access and audit safety

- `getAssignedPatientClinicalContext` validates the assigned doctor and confirmed appointment, writes `clinical.patient_context_viewed`, and only then reads the patient profile/history. If the audit writer fails, the action returns no patient context.
- `getPatientClinicalData` writes `clinical.patient_records_viewed` before reading the patient's own records. If the audit writer fails, no records are returned.
- `getDoctorSharedMedicalRecords` writes `medical_record.shared_inbox_viewed` before querying explicitly shared documents, including when the inbox is empty. If the audit writer fails, no documents are returned.
- `getDoctorClinicalData` writes `clinical.doctor_dashboard_viewed` before querying the doctor's clinical dashboard data. If the audit writer fails, the action returns empty collections.
- `canReleaseClinicalRead` accepts only the literal boolean `true`; truthy values, `false`, `null`, and missing values all deny release. `scripts/test-clinical-audit-gate.mjs` verifies the gate and the audit-before-read ordering without contacting Appwrite.

## Fixture logic added

- Doctor day-at-a-glance calculations for availability gaps, buffer shortfalls and overlapping appointments. Outputs contain operational times/counts only, not patient identifiers or names.
- Urgency-first lab review ordering and an explicit configurable operational overdue threshold (default 24 hours). This is an operational queue signal, not clinical interpretation.
- Prescription reconciliation alert candidates for the same doctor and a started/completed encounter; no automatic status transition.
- Unsigned-note counting for explicit `draft` / `unsigned` fixture statuses only.
- Deterministic patient next-step selection and optional preference-based slot ranking. Slot availability must still be revalidated by the booking path.
- Static preparation checklist normalization, clinician-reviewed result projection, explicit refill-date alerts, and a minimal time/place-only calendar event.
- The new test is included in `npm run test:unit` as `scripts/test-clinical-intelligence.mjs`.

## Phase gate / verification boundary

- G1: owner-approved exact-head GitHub Actions are the accepted verification route while the owner is away. No local Windows output is claimed.
- G2: exact-head quality, Gitleaks and CodeQL runs must pass before merge.
- G3: after merge, production deployment must be READY and runtime error queries clean. Current production baseline before the audit-gate PR: commit `4f71fc6a7478c94e15003c242e423f95f6d1b42f`, deployment `dpl_GNBC7wk8Kb2b9ftRk9PDJwvYNfGG` (READY).
- G4: fixture correctness is tested. The dedicated CI workflow captures six screenshots (375, 768 and 1440 px in light and dark themes), checks horizontal overflow, checks that fixture identifiers do not leak, and runs axe for WCAG 2.1 A/AA serious/critical violations on the synthetic preview. These are fixture-preview results, not evidence from the live dashboards. Authenticated authorization tests and Playwright acceptance with synthetic patient/doctor accounts require staging and are **BLOCKED / NOT RUN** because staging is not authorized or available.
- G5: no production Appwrite or external-service access is introduced by this fixture-only module.
- G6: this document records the inventory, scope and remaining acceptance blockers. Phase 3 is **not complete** until the required synthetic-account authorization, Playwright and accessibility evidence can be run.

## Explicitly not done

- No new clinical data reads or schema migrations were added. Existing clinical reads now require a successful audit write before data retrieval; no indexes or table permissions were changed.
- No real patient/doctor accounts or PHI were used in tests.
- No patient/doctor live dashboard integration of the new helpers is enabled by this PR.
- No follow-up dates, refill dates, preparation checklists, result reference ranges or clinical explanations are fabricated or inferred.
- No authenticated patient/doctor acceptance or live-dashboard visual accessibility test is claimed. Fixture preview screenshots and axe results are produced by `.github/workflows/clinical-intelligence-ui.yml` and retained as a CI artifact.

## Next step

Run the fixture suite and exact-head quality, Gitleaks and CodeQL checks. Keep staging-dependent acceptance marked blocked; do not enable a production clinical-intelligence feature flag or add schema fields without separate owner authorization.
