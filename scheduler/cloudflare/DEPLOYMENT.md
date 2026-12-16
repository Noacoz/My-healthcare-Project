# Cloudflare reminder scheduler deployment

The Worker is configured to invoke the existing CarePulse reminder endpoint every 15 minutes. The production base URL is stored as a non-secret Wrangler variable in wrangler.jsonc; the public workers.dev URL is disabled. The current reminder endpoint creates in-app notifications only; SMS delivery remains `not_requested` and is not part of this scheduler.

## Required secret

CAREPULSE_CRON_SECRET must be set to the exact existing Vercel production CRON_SECRET. Do not generate a replacement or rotate the Vercel value as part of this deployment.

From the repository root, configure the secret interactively so it is not written into shell history:

    npx wrangler secret put CAREPULSE_CRON_SECRET --config scheduler/cloudflare/wrangler.jsonc

Paste the existing Vercel secret only into Wrangler's hidden prompt. Do not put it in wrangler.jsonc, source control, command-line arguments, or logs.

## Deploy

After confirming the secret was accepted:

    npx wrangler deploy --config scheduler/cloudflare/wrangler.jsonc

The deployment applies the */15 * * * * Cron Trigger from the config. No manual POST to the production reminder endpoint is required.

## Post-deployment verification

Verify that the Worker deployment is active and that its Cron Trigger is listed in Cloudflare. Then inspect the Worker logs for a scheduled invocation reporting a successful HTTP response. A failed invocation is rethrown by the Worker so it appears as a failed Cron Event.

Do not consider the scheduler fully activated until a genuine scheduled invocation succeeds. This verifies the configured secret, Vercel route authentication, Appwrite row permissions, and the end-to-end dispatch path together.
