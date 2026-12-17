# Patient OTP rate limiting and expiry cleanup

## Request limits

- Maximum 3 OTP requests per normalized email address in a 15-minute window.
- Maximum 10 OTP requests per trusted client IP in a 15-minute window.
- The public action validates its arguments with a strict Zod schema.
- The client IP comes only from Vercel's platform-provided `x-real-ip` header and must parse as IPv4 or IPv6. Missing/untrusted IP context fails closed.
- Email and IP identifiers are stored only as HMAC-SHA256-derived row IDs, keyed with the server-side Appwrite API key. The rate-limit rows contain only a counter and window-expiry timestamp.
- Rate-limit state reuses the existing private `otp_attempts` table and its `failures` / `lockedUntil` columns. No production schema change is needed.
- Each per-identifier update is transactional. Conflicts and storage errors fail closed; a client cannot bypass the limit by issuing concurrent requests.
- Verification attempts are reserved transactionally before Appwrite session creation. The fifth attempt may still succeed; if it fails, the row is locked for 15 minutes. A sixth concurrent or later attempt is denied.
- A transaction conflict, corrupt counter or storage error fails closed. A successful Appwrite authentication clears the reservation row before a session cookie is issued.
- Email/IP HMAC row IDs use 120 bits of digest output while staying within Appwrite's 36-character row-ID limit.

## Expiry cleanup

`scripts/cleanup-expired-otp-attempts.mjs` is a dry-run by default. It identifies rows whose `$updatedAt` is older than 24 hours and reports only a count.

Deletion requires both:
- command-line argument `--apply`;
- one-time process environment guard `CAREPULSE_ALLOW_OTP_ATTEMPT_CLEANUP=true`.

Each execution is capped at 500 rows. The script is not part of CI and has not been executed against production. Do not run it until the owner explicitly approves deleting expired OTP-attempt rows. It does not print row IDs or personal data.

## Production data status

No production Appwrite schema change, row read, row creation, update, or deletion was performed by this implementation. API key scopes and Vercel environment variables were not changed.
