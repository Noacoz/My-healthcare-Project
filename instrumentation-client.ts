// Client-side Sentry configuration. Session Replay is intentionally not initialized
// because CarePulse renders patient and clinical information.

import * as Sentry from "@sentry/nextjs";

import { scrubSentryEvent, scrubSentrySpan } from "@/lib/sentry-scrub";

Sentry.init({
  dsn: "https://5c4c828d76d047fcc47a1be7aac51261@o4508324611883008.ingest.us.sentry.io/4508324640391168",
  tunnel: true,
  sendDefaultPii: false,
  sampleRate: 1,
  tracesSampleRate: 0.1,
  beforeSend: scrubSentryEvent,
  beforeSendSpan: scrubSentrySpan,
  beforeBreadcrumb: () => null,
  debug: false,
});

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
