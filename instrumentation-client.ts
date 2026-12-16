// Next.js 16 loads browser instrumentation from instrumentation-client.ts.
// All visible text, form values, and media are masked in session replays to avoid
// capturing patient information from the CarePulse portals.

import * as Sentry from "@sentry/nextjs";

Sentry.init({
  dsn: "https://5c4c828d76d047fcc47a1be7aac51261@o4508324611883008.ingest.us.sentry.io/4508324640391168",
  tunnel: true,
  integrations: [
    Sentry.replayIntegration({
      maskAllText: true,
      maskAllInputs: true,
      blockAllMedia: true,
    }),
  ],
  tracesSampleRate: 1,
  replaysSessionSampleRate: 0.1,
  replaysOnErrorSampleRate: 1.0,
  debug: false,
});

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
