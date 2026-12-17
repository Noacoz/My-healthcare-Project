# HTTP security headers and Sentry data minimization

## Per-request Content Security Policy

Next.js 16 uses `proxy.ts` to create a fresh per-request CSP nonce. The CSP is attached to both the forwarded request (so Next.js can nonce its own framework scripts) and the response (so browsers enforce it). Nonce-based CSP requires dynamic rendering and is deliberately matched only on application/API paths, not static assets or the Next image optimizer.

The policy:
- permits scripts from self plus the one-time nonce and `strict-dynamic`; development alone adds `unsafe-eval` for the React dev runtime;
- permits inline style attributes separately for component style props while style elements require the nonce;
- permits Appwrite Cloud (fra) for API, WebSocket, and storage image traffic;
- permits the configured Sentry ingest origin for telemetry;
- denies objects, frames, and external form actions; restricts base URI and frame ancestors.

Static headers in `next.config.mjs` add HSTS, nosniff, frame denial, strict-origin referrer policy and a restrictive Permissions-Policy. HSTS is applied to HTTPS production traffic by the hosting platform.

## Sentry

- Browser Replay integration and Replay sampling have been removed entirely.
- Client, Node and Edge tracing is sampled at 0.1.
- Default PII collection is disabled.
- Error events are stripped of user, request, query/body/header, breadcrumb, custom-context, tag and free-form message material before send.
- Exception values are redacted while structural stack information is retained.
- Sentry 11 span names are reduced to operation names and free-form descriptions, data and attributes are removed.
- Breadcrumbs are dropped to prevent request payloads or clinical values from travelling in breadcrumb metadata.

## Runtime validation limitations

CI can verify the build and unit-test the scrubbers and generated policy. It cannot prove that every browser extension, third-party script, Appwrite realtime use or deployment adapter behaves correctly with the CSP. Review a protected preview in a browser before merging. Do not weaken script-src with unsafe-inline to resolve a runtime warning; investigate the source and use an explicit nonce or same-origin resource.
