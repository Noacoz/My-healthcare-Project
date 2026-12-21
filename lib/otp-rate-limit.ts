import { createHmac } from "node:crypto";

/** Appwrite TablesDB transaction TTL must be between 60 and 3,600 seconds. */
export const OTP_RATE_LIMIT_TRANSACTION_TTL_SECONDS = 120;

export type OtpRateLimitScope = "email" | "ip" | "verify-ip";

export type OtpRateLimitRecord = {
  failures?: unknown;
  lockedUntil?: unknown;
} | null | undefined;

export type OtpRateLimitDecision = {
  allowed: boolean;
  failures: number;
  lockedUntil: string;
};

export function buildOtpRateLimitRowId(
  scope: OtpRateLimitScope,
  identifier: string,
  secret: string,
): string {
  if (!identifier || !secret) throw new Error("OTP_RATE_LIMIT_IDENTIFIER_REQUIRED");
  // Keep row IDs within Appwrite's 36-character limit while retaining
  // 120 bits of keyed digest output for collision resistance.
  const prefix = scope === "email" ? "otp-e-" : scope === "ip" ? "otp-i-" : "otp-v-";
  const digest = createHmac("sha256", secret).update(identifier).digest("hex");
  return prefix + digest.slice(0, 36 - prefix.length);
}

export type OtpVerificationAttemptDecision = {
  allowed: boolean;
  failures: number;
  lockedUntil: string | null;
};

export function evaluateOtpVerificationAttempt(
  record: OtpRateLimitRecord,
  now: number,
  maxAttempts = 5,
  windowMs = 15 * 60 * 1000,
): OtpVerificationAttemptDecision {
  if (!Number.isFinite(now) || !Number.isSafeInteger(maxAttempts) || maxAttempts < 1 ||
      !Number.isFinite(windowMs) || windowMs <= 0) {
    throw new RangeError("Invalid OTP verification-attempt configuration.");
  }

  const newLockExpiry = new Date(now + windowMs).toISOString();
  const rawLockedUntil = record?.lockedUntil;
  const parsedLockedUntil = rawLockedUntil == null || rawLockedUntil === ""
    ? Number.NaN
    : Date.parse(String(rawLockedUntil));

  if (rawLockedUntil != null && rawLockedUntil !== "" && !Number.isFinite(parsedLockedUntil)) {
    return { allowed: false, failures: maxAttempts, lockedUntil: newLockExpiry };
  }

  if (Number.isFinite(parsedLockedUntil) && parsedLockedUntil > now) {
    return {
      allowed: false,
      failures: Number(record?.failures) || maxAttempts,
      lockedUntil: new Date(parsedLockedUntil).toISOString(),
    };
  }

  let failures = Number(record?.failures ?? 0);
  if (!Number.isSafeInteger(failures) || failures < 0) {
    return { allowed: false, failures: maxAttempts, lockedUntil: newLockExpiry };
  }

  // A previously expired lock starts a fresh attempt window.
  if (Number.isFinite(parsedLockedUntil) && parsedLockedUntil <= now) {
    failures = 0;
  }

  if (failures >= maxAttempts) {
    return { allowed: false, failures, lockedUntil: newLockExpiry };
  }

  failures += 1;
  return {
    allowed: true,
    failures,
    lockedUntil: failures >= maxAttempts ? newLockExpiry : null,
  };
}

export function evaluateOtpRateLimit(
  record: OtpRateLimitRecord,
  now: number,
  limit: number,
  windowMs: number,
): OtpRateLimitDecision {
  if (!Number.isFinite(now) || !Number.isSafeInteger(limit) || limit < 1 ||
      !Number.isFinite(windowMs) || windowMs <= 0) {
    throw new RangeError("Invalid OTP rate-limit configuration.");
  }

  const newWindowEnd = new Date(now + windowMs).toISOString();
  if (!record) {
    return { allowed: true, failures: 1, lockedUntil: newWindowEnd };
  }

  const existingFailures = Number(record.failures);
  const existingWindowEnd = Date.parse(String(record.lockedUntil || ""));
  if (!Number.isSafeInteger(existingFailures) || existingFailures < 1 ||
      !Number.isFinite(existingWindowEnd)) {
    return { allowed: false, failures: limit, lockedUntil: newWindowEnd };
  }

  if (existingWindowEnd <= now) {
    return { allowed: true, failures: 1, lockedUntil: newWindowEnd };
  }

  if (existingFailures >= limit) {
    return {
      allowed: false,
      failures: existingFailures,
      lockedUntil: new Date(existingWindowEnd).toISOString(),
    };
  }

  return {
    allowed: true,
    failures: existingFailures + 1,
    lockedUntil: new Date(existingWindowEnd).toISOString(),
  };
}
