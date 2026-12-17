import { createHmac } from "node:crypto";

export type OtpRateLimitScope = "email" | "ip";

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
  const prefix = scope === "email" ? "otp-rate-email-" : "otp-rate-ip-";
  const digest = createHmac("sha256", secret).update(identifier).digest("hex");
  return prefix + digest.slice(0, 36 - prefix.length);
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
