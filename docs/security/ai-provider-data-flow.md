# External AI assistant data-flow safeguard

## Current policy

External AI forwarding is disabled by default in the CarePulse application.

The API route requires the server-side environment variable
`CAREPULSE_EXTERNAL_AI_ENABLED` to equal the exact string `true` before
it parses a message payload or makes any request to Groq. An absent, false,
or differently-cased value leaves the assistant unavailable. Browser input
cannot override this check.

No Vercel environment variable has been created or changed by this change.
The feature must remain disabled until the clinic has approved all of the
following:

- a documented lawful basis and data-processing agreement for the chosen
  provider and processing region;
- patient-facing disclosure and explicit consent where required;
- a documented list of permitted data types and prohibited clinical/identity
  fields;
- a technical policy that prevents patient identifiers and clinical data from
  being transmitted, rather than relying on a model prompt;
- provider retention, training-use, deletion, subprocessors and incident terms;
- security review, risk assessment and clinical governance approval.

## Data flow before approval

The route previously forwarded free-form chat messages to Groq. A system prompt
prohibited PHI, but a prompt is not a data-loss-prevention control. Patients or
staff could enter clinical or identifying information directly into the chat.

The new server-side gate returns HTTP 503 before reading request messages or
calling the external provider unless explicit server-side opt-in is configured.
Do not set that opt-in in production as part of routine deployment.

## Verification

`npm run test:unit` includes `scripts/test-ai-egress-gate.mjs`, which asserts
that the opt-in gate precedes the provider fetch. This is a source-level
regression test; it does not substitute for provider contract review or
production environment verification.
