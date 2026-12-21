# CarePulse assistant: privacy and egress controls

## Current operating state

External AI processing remains **disabled**. The route fails closed unless all six production environment flags below are explicitly set to the string `true`. Do not set these flags as part of ordinary deployment or testing.

The built-in appointment-status and platform-help responses are deterministic application text and do not call an external model.

## Request boundary

The assistant endpoint accepts exactly one JSON property:

```json
{ "intent": "appointment_metrics" }
```

The only accepted intent values are:

- `appointment_metrics`
- `appointment_statuses`
- `platform_help`

The server rejects unknown properties, arbitrary text, message history, and additional payload fields. The client contains no text-entry control and sends only the selected intent. Chat display history stays in the browser and is never submitted to the route.

The static status and platform-help intents are answered by application code. They do not invoke Groq. The widget exposes only these two locally answered topics while external AI processing is disabled. The provider-backed appointment-metrics intent remains available only as a gated server capability and is not offered as a clickable topic until the independent approvals and a separately reviewed UI release are complete.

## External data minimisation

Only the `appointment_metrics` intent can call Groq, and only for an authenticated administrator or active doctor.

The server queries Appwrite aggregate totals. It does not select or send appointment rows, patient identifiers, names, contact information, appointment schedules, diagnoses, prescriptions, medical-record content, or clinical notes.

Counts below five are suppressed as `null` before the provider request. If any status count is suppressed, or if the enumerated status counts do not account for the full total, the overall total is also suppressed so hidden or unclassified counts cannot be recovered by subtraction. The system prompt tells the model not to infer suppressed values, individual circumstances, health status, clinical outcomes, or performance judgements. The provider request contains a fixed instruction; it never includes user-supplied text or chat history.

Patients and visitors receive a local explanation that AI workload summaries are restricted to administrators and clinicians. Their records and appointment totals are not sent to Groq by this assistant.

## Independent activation gates

The route requires all of the following production variables to equal `true`:

| Variable | Evidence required before setting it |
|---|---|
| `CAREPULSE_EXTERNAL_AI_ENABLED` | Separate owner approval to enable external model calls after the other gates have been satisfied. |
| `CAREPULSE_AI_ZDR_VERIFIED` | Verify Zero Data Retention is enabled in the correct Groq organization and for the inference feature used by CarePulse. |
| `CAREPULSE_AI_DPA_APPROVED` | Review and execute the applicable data-processing agreement and confirm its scope covers this use. |
| `CAREPULSE_AI_PRIVACY_REVIEW_APPROVED` | Approve the user-facing notice, lawful basis, transparency, retention and data-subject handling for the limited aggregate metrics use. |
| `CAREPULSE_AI_CROSS_BORDER_REVIEW_APPROVED` | Complete and document the transfer assessment and required safeguards for processing by a provider whose data location may be outside Kenya. |
| `CAREPULSE_AI_RATE_LIMIT_VERIFIED` | Verify that the project has an active route-specific WAF rate-limit rule and that the limit is effective before enabling any provider calls. |

All six gates are independent. Having a Groq API key or enabling the model in Vercel does not satisfy them. Only the rate-limit verification flag is currently true, backed by the active Firewall rule above. The master external-AI flag and the ZDR, DPA, privacy and cross-border approval flags remain unset. The code change itself does not add or modify Vercel environment variables.

Groq's current data documentation says inference requests are not retained by default, but it may temporarily retain inputs and outputs for reliability or abuse investigations for up to 30 days. It describes Zero Data Retention as an opt-out from that storage. Groq also documents US-based GCP data storage. Re-check the provider's current terms and console settings before approval:

- https://console.groq.com/docs/your-data
- https://console.groq.com/docs/security-onboarding

The Office of the Data Protection Commissioner publishes guidance on cross-border transfers and sensitive personal data. The current transfer review must be completed by the controller's responsible privacy/legal function; a software feature flag is not legal approval:

- https://www.odpc.go.ke/

This implementation deliberately excludes patient/clinical information from the provider boundary. Do not extend it to free-text questions, patient-level data, medical records, clinical notes, diagnoses, prescriptions, or other health information without a separate security, privacy, legal and provider-contract review. A BAA/healthcare-specific agreement must not be assumed to exist.

## Abuse protection

The route caps its JSON body at 1 KiB, requires JSON, and rejects non-allowlisted payloads. The active Vercel Firewall configuration also contains a route-specific fixed-window rule:

- Match: `POST /api/ai/assistant`
- Key: source IP (`ip`)
- Limit: 30 requests per 60 seconds
- Action: rate-limit response
- Firewall rule: `rule_care_pulse_ai_endpoint_rate_limit_0Zy9Ka`

The active configuration was read back after creation and reported `active: true`, `valid: true`, and no validation errors. `CAREPULSE_AI_RATE_LIMIT_VERIFIED=true` is set in Production to record this verified control. This does not enable external model processing; the master switch and all four privacy/processor approval gates remain unset.

Vercel documents that WAF rate-limit counters are tracked per region, so traffic from multiple regions can exceed the configured per-region threshold. Treat a WAF limit as an edge abuse-control layer, not a globally exact account quota. Current documentation and plan limits:

- https://vercel.com/docs/vercel-firewall/vercel-waf/rate-limiting

## Verification

The unit test `scripts/test-ai-egress-gate.mjs` verifies:

- strict one-property intent parsing and rejection of free-text/chat-history payloads;
- static responses do not require external AI;
- the external AI gate requires every independent approval flag;
- only administrator/doctor roles qualify for provider-backed aggregate reporting;
- the route checks approval before querying metrics or contacting Groq;
- the UI has no free-text field and sends only a fixed intent;
- the production Groq request uses a fixed user instruction and bounded output.

The master feature flag and the ZDR, DPA, privacy and cross-border approval flags remain unset in Vercel. The rate-limit verification flag is true only because the active WAF rule has been read back and validated. External model processing remains disabled.
