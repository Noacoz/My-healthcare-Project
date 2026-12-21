> **Historical archive — not the active UI specification.** This concept brief predates the Night Ward implementation now present on `main`. It is retained for design-history traceability only.

# CarePulse authentication UI — Phase A concepts

**Status:** Concepts and isolated prototypes only. Owner approval is required before Phase B.
**Throwaway branch:** prototype/auth-ui-concepts
**Prototype:** Static HTML/CSS/SVG with local-only interactions. It makes no API, authentication, cookie, storage, analytics or third-party requests.

## Recommendation and ranking

| Direction | Accessibility | Loading speed | Brand fit |
|---|---:|---:|---:|
| **1. Clinical Calm** | **1** | **1** | **1** |
| **2. Guided Journey** | 2 | 2 | 2 |
| **3. Night Ward** | 3 | 3 | 3 |

The ranking is comparative, not a claim that the other concepts fail accessibility. The following specified colour pairs all exceed WCAG AA's 4.5:1 normal-text threshold. These are palette-pair calculations, not a complete WCAG audit of a finished product.

## 1. Clinical Calm

**Intent and layout.** A calm, spacious patient experience that feels distinctly clinical without looking like a generic hospital template. A compact CarePulse header and subtle pulse-wave illustration sit beside the sign-in card on desktop. At tablet/mobile widths the composition becomes a single column, with the form immediately after a brief reassurance statement. Reuse the card and spacing for registration, but keep the wizard's information density separate.

**Palette**

| Token | Light | Dark |
|---|---|---|
| Page | #F4F8F7 | #10201F |
| Surface | #FFFFFF | #192D2B |
| Main text | #163B39 | #F2F8F6 |
| Muted text | #49635F | #B7C7C3 |
| Accent | #0B6E69 | #67D8C8 |
| Button label | #FFFFFF | #082C29 |
| Soft accent | #DDEEE9 | #274C46 |
| Border | #D6E4DF | #38534F |

**Calculated contrast** (main/muted/accent against page; button label against button): light 11.41:1 / 6.07:1 / 5.69:1 / 6.09:1; dark 15.65:1 / 9.59:1 / 9.80:1 / 8.72:1.

**Type:** Manrope headings + Source Sans 3 body and form text. Phase B fonts must be licensed local WOFF2 loaded with next/font/local. The prototype uses system fonts and fetches no fonts.

**Motion:** One low-amplitude heartbeat trace. Feedback transitions are capped at 160–180ms. Suppress all decorative animation and transitions under prefers-reduced-motion. No parallax, flash or scroll-triggered movement.

**Why ranked first:** The best combination of clear task hierarchy, recognizable CarePulse pulse identity, low visual complexity, strong contrast and fast rendering.

## 2. Night Ward

**Intent and layout.** A refined low-light interface, dark-first but with a light companion. Use a deep blue-green canvas, a restrained static radial glow and one glass-like sign-in surface. Keep the form dominant; glow belongs behind the content, not around every control. The light theme uses opaque surfaces. The implementation must have an opaque fallback and must not depend on translucency for text contrast.

**Palette**

| Token | Light companion | Dark |
|---|---|---|
| Page | #F3F6FA | #0D1524 |
| Surface | #FFFFFF | rgba(24,37,57,0.82) |
| Main text | #12253A | #F5F7FA |
| Muted text | #526176 | #B9C5D5 |
| Accent | #125F68 | #69D9DE |
| Button label | #FFFFFF | #082E34 |
| Soft accent | #E0EDF0 | #1D354B |
| Border | #D9E2EB | rgba(184,205,224,0.23) |

**Calculated contrast** (main/muted/accent against page; button label against button): light 14.34:1 / 5.82:1 / 6.77:1 / 7.34:1; dark 17.02:1 / 10.44:1 / 10.94:1 / 8.67:1.

**Type:** Inter headings + IBM Plex Sans body and labels. Self-host local WOFF2 via next/font/local; no font CDN.

**Motion:** Static background glow, 160ms control feedback, and a short pulse-line animation. Remove motion under reduced-motion. Avoid animated blur, floating surfaces and gradients.

**Why ranked third:** It is high-contrast and refined, but extra surface treatment and dark-first styling increase visual complexity and require additional display/browser validation.

## 3. Guided Journey

**Intent and layout.** A stepper-first experience that makes registration feel explicit and finishable. On desktop, a persistent progress rail sits left of the active task card. On mobile, it becomes a compact horizontal progress indicator and the current step fills the screen. Patient sign-in treats email and code as separate stages; registration extends this to About you, Contact, Medical, ID document, Consents and a review step. Back-navigation stays predictable.

**Palette**

| Token | Light | Dark |
|---|---|---|
| Page | #F9F7F1 | #121C2B |
| Surface | #FFFFFF | #1B293B |
| Main text | #212C3D | #F3F6FA |
| Muted text | #506075 | #BAC5D2 |
| Accent | #345A82 | #8BB7EA |
| Button label | #FFFFFF | #081A31 |
| Soft accent | #E7EDF5 | #2C4058 |
| Border | #E5E0D4 | #3B4B60 |

**Calculated contrast** (main/muted/accent against page; button label against button): light 13.14:1 / 5.99:1 / 6.69:1 / 7.17:1; dark 15.79:1 / 9.79:1 / 8.20:1 / 8.37:1.

**Type:** DM Sans headings + Source Sans 3 body and form text. Self-host local WOFF2 via next/font/local.

**Motion:** A 160ms progress fill and short fade; no card-wide movement or unexpected focus shifts. Reduced motion removes animation and changes state immediately. The pulse motif is limited to the brand mark or a small header detail.

**Why ranked second:** It is the clearest structure for the registration wizard; its persistent rail adds a little more interface complexity than Clinical Calm for a simple sign-in page.

## Phase B constraints (not implemented)

- Keep patient and staff entry visually distinct. Doctor/admin/staff sign-in should be a quieter utility variant.
- Do not change server actions, authentication logic, cookies, session behaviour, Zod validation rules, generic error semantics, or lockout/rate limiting. Never reveal whether an email exists.
- Six-digit code entry: segmented inputs, auto-advance, paste support, autocomplete=one-time-code and inputmode=numeric. Preserve resend and locked/expired wording from the current server.
- Registration steps: About you, Contact, Medical, ID document, Consents, then Review. Use existing Zod schemas. Keep draft data in memory only; no PHI in localStorage, sessionStorage, URLs, analytics or error reports.
- Use an 8px spacing grid, minimum 44px touch targets, explicit labels, aria-describedby for errors, aria-live for async feedback, visible focus rings and logical tab order.
- English/Swahili strings belong in a shared i18n dictionary, not component-local hard-coded copy.
- Use original CSS/SVG illustration only. No stock people photography, copied assets, external scripts, trackers, session replay or chat widgets. Keep CSP nonce compatibility from PR #17.
- Keep UI feedback under 200ms and respect prefers-reduced-motion. Follow system theme by default; provide explicit light/dark selection.
- Self-host chosen WOFF2 fonts with next/font/local. Do not add heavy dependencies or new runtime domains.
- NEXT_PUBLIC_AUTH_UI_V2 stays default-off. Existing auth pages remain available until the owner approves the switch.

## Prototype evidence and limits

The local companion review archive contains the standalone prototype source, Playwright harness, results and 18 actual screenshots: three concepts × light/dark × 375px, 768px and 1440px. Smoke checks passed for rendering, email-to-code progression, six-digit paste, back-navigation, keyboard theme switching and reduced-motion emulation. It has no auth integration. Lighthouse scores were not measured: these are static concepts, not integrated Next.js auth routes. Phase B must report Lighthouse results against the finished pages and target mobile performance 90+ and accessibility 100.

**Owner decision:** Please select Clinical Calm, Night Ward or Guided Journey. Do not implement Phase B until a direction is approved. Recommended starting point: Clinical Calm, optionally using Guided Journey's progress rail only for the registration wizard.
