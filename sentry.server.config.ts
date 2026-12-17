// Server-side Sentry configuration. Keep telemetry free of patient context.

import * as Sentry from "@sentry/nextjs";

import { scrubSentryEvent, scrubSentrySpan } from "@/lib/sentry-scrub";

Sentry.init({
  dsn: "https://5c4c828d76d047fcc47a1be7aac51261@o4508324611883008.ingest.us.sentry.io/4508324640391168",
  integrations: [Sentry.serveTunnelIntegration()],
  sendDefaultPii: false,
  sampleRate: 1,
  tracesSampleRate: 0.1,
  beforeSend: scrubSentryEvent,
  beforeSendSpan: scrubSentrySpan,
  beforeBreadcrumb: () => null,
  debug: false,
});
