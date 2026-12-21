/**
 * The application cookie must expire no later than twelve hours after login,
 * even when the Appwrite session itself has a longer lifetime.
 */
export const APPLICATION_SESSION_COOKIE_MAX_AGE_MS = 12 * 60 * 60 * 1000;

export function getApplicationSessionCookieExpiryMs(
  appwriteExpiresAt: string,
  nowMs = Date.now(),
): number | null {
  const appwriteExpiryMs = Date.parse(appwriteExpiresAt);

  if (
    !Number.isFinite(nowMs) ||
    !Number.isFinite(appwriteExpiryMs) ||
    appwriteExpiryMs <= nowMs
  ) {
    return null;
  }

  return Math.min(
    appwriteExpiryMs,
    nowMs + APPLICATION_SESSION_COOKIE_MAX_AGE_MS,
  );
}
