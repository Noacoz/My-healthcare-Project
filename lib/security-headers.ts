export const SECURITY_CSP_ORIGINS = {
  appwrite: "https://fra.cloud.appwrite.io",
  sentry: "https://o4508324611883008.ingest.us.sentry.io",
} as const;

export function buildContentSecurityPolicy(nonce: string, isDevelopment = false) {
  if (!nonce || !/^[A-Za-z0-9+/_=-]+$/.test(nonce)) {
    throw new Error("A valid per-request CSP nonce is required.");
  }

  const directives = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDevelopment ? " 'unsafe-eval'" : ""}`,
    `style-src 'self' 'nonce-${nonce}'`,
    "style-src-attr 'unsafe-inline'",
    "img-src 'self' data: blob: https://fra.cloud.appwrite.io",
    "font-src 'self' data:",
    "connect-src 'self' https://fra.cloud.appwrite.io wss://fra.cloud.appwrite.io https://o4508324611883008.ingest.us.sentry.io",
    "media-src 'self' blob:",
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ];

  if (!isDevelopment) directives.push("upgrade-insecure-requests");
  return directives.join("; ");
}
