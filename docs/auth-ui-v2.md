# CarePulse Night Ward auth UI v2

**Status:** Draft implementation, default-off feature flag.
**Design selection:** Night Ward with an animated pulse signal.

The owner-selected visual reference is represented by a cyan waveform inside a quiet outlined panel. The signal travels across a static pulse track using CSS only and becomes static when reduced motion is requested.
**Branch:** `feature/auth-ui-v2`.

## Included

- New Night Ward shell with dark blue-green canvas, cyan accent, original inline SVG pulse signal and restrained glass patient card.
- CSS-only pulse animation, disabled for `prefers-reduced-motion`.
- System theme detection with a local light/dark switch.
- English and Swahili copy dictionary.
- Patient sign-in segmented six-digit code entry, numeric input, one-time-code autocomplete, auto-advance and paste support. Existing name, email and phone fields remain because these are required by the current form schema and OTP request action.
- Registration wizard steps: About you, Contact, Medical, ID document, Consents and Review; existing Zod schema, FileUploader and register action are reused.
- Distinct doctor, staff and administrator sign-in variants with show/hide password and Caps Lock hints.
- Existing assistant hidden on the auth routes only when the feature flag is enabled.
- Existing markup remains available when the flag is unset or not exactly `true`.

## Authentication and privacy boundaries

No server actions, cookies, sessions, authorization rules, validation schemas, OTP expiry, account lookup or lockout/rate-limit logic were changed. Registration state remains in component memory; nothing is written to localStorage, sessionStorage or new URL parameters. No stock people photography, new runtime domains, third-party trackers, analytics, session replay or chat widget are added to the redesigned auth surfaces. The existing Next font build pipeline is retained. No Vercel environment changes, Appwrite schema/data changes, migrations, merges or deployments are included.

## Acceptance gaps requiring staging

- The current OTP action does not return a resend retry duration. A fabricated client countdown would alter effective rate-limit behavior, so the current resend action remains available under the existing server policy and no arbitrary timer is added.
- Locked/expired response states and the OTP paste interaction against the real server action need a synthetic Appwrite staging session.
- Registration wizard validation, back-navigation and document acceptance need an authenticated synthetic patient session. These are queued for staging acceptance.
- Mobile Lighthouse workflow enforces performance >=90 and accessibility 100 for patient, doctor, staff and administrator sign-in routes. Actual scores must be taken from the CI artifact; no scores are claimed before the workflow finishes.

## Verification

The dedicated GitHub workflow builds with `NEXT_PUBLIC_AUTH_UI_V2=true` inside CI only, runs TypeScript and ESLint, starts the production build, captures screenshots for all four sign-in surfaces at 375px/768px/1440px in light and dark modes, checks keyboard focus, landmarks, system themes, reduced motion and password reveal, and uploads mobile Lighthouse reports.
