 
## Appointment reminder scheduler

Appointment reminders are dispatched by a separate Cloudflare Worker so the application does not depend on Vercel Cron frequency limits. The Worker runs every 15 minutes (UTC) and sends an authenticated `POST` request to the existing `/api/cron/appointment-reminders` route. The route remains responsible for Appwrite reads/writes, reminder eligibility, deduplication, retries, and notification delivery.

### Configure the Cloudflare Worker

1. Create or select a Cloudflare account and install a current Wrangler CLI (Node.js 22 is used by this repository).
2. From the repository root, change into `scheduler/cloudflare`.
3. Set the Vercel application origin and the exact same `CRON_SECRET` value configured in the Vercel production environment. Do not commit either value or paste secrets into source control:
   ```bash
   npx wrangler secret put CAREPULSE_BASE_URL
   npx wrangler secret put CAREPULSE_CRON_SECRET
   ```
   For `CAREPULSE_BASE_URL`, enter only the HTTPS origin (for example, `https://your-production-domain.example`), without a path or trailing route.
4. Deploy the Worker and its configured Cron Trigger:
   ```bash
   npx wrangler deploy
   ```
5. In Cloudflare Workers & Pages, open `carepulse-appointment-reminder-scheduler`, then inspect Settings / Triggers and Cron Events. Allow up to 15 minutes for a new or changed Cron Trigger to propagate.

The Worker deliberately rejects non-HTTPS origins, does not follow redirects, never logs the bearer secret or endpoint response body, and fails the scheduled invocation on non-2xx responses so failures are visible in Cloudflare Cron Events. It does not perform blind retries; the existing application endpoint owns reminder processing and its idempotency controls.

### Local verification

From the repository root:
```bash
npm run test:unit
node --check scheduler/cloudflare/src/index.mjs
node --check scheduler/cloudflare/test/worker.test.mjs
```

The Cloudflare Worker and its schedule must be deployed and verified in the Cloudflare account before reminders can be considered operational. Removing the Vercel Cron entry alone does not activate the replacement scheduler. No Appwrite schema migration is required for this scheduler change.
