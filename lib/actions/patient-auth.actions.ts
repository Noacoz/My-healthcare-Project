"use server";

import { isIP } from "node:net";

import { cookies, headers } from "next/headers";
import { Account, Client, ID } from "node-appwrite";
import { z } from "zod";

import {
  API_KEY,
  ENDPOINT,
  PROJECT_ID,
  users,
  DATABASE_ID,
  tablesDB,
} from "@/lib/appwrite.config";
import {
  DOCTOR_SESSION_COOKIE,
  PATIENT_SESSION_COOKIE,
  SESSION_COOKIE,
  isCrossRoleAccount,
} from "@/lib/auth";
import { E164_PHONE_REGEX } from "@/lib/e164-phone";
import {
  buildOtpRateLimitRowId,
  evaluateOtpRateLimit,
  evaluateOtpVerificationAttempt,
  OTP_RATE_LIMIT_TRANSACTION_TTL_SECONDS,
} from "@/lib/otp-rate-limit";

async function clearOtherRoleSessions() {
  const cookieStore = await cookies();
  const cookieNames = [
    SESSION_COOKIE,
    PATIENT_SESSION_COOKIE,
    DOCTOR_SESSION_COOKIE,
  ];

  await Promise.all(
    cookieNames.map(async (cookieName) => {
      const secret = cookieStore.get(cookieName)?.value;

      if (secret) {
        try {
          const sessionClient = new Client()
            .setEndpoint(ENDPOINT!)
            .setProject(PROJECT_ID!)
            .setSession(secret);

          await new Account(sessionClient).deleteSession("current");
        } catch {
          // Expired sessions are still cleared from the browser.
        }
      }

      cookieStore.delete(cookieName);
    })
  );
}

const createPublicClient = () =>
  new Client()
    .setEndpoint(ENDPOINT!)
    .setProject(PROJECT_ID!);

const createKeyClient = () =>
  new Client().setEndpoint(ENDPOINT!).setProject(PROJECT_ID!).setKey(API_KEY!);

type VerifyOtpParams = {
  tokenId: string;
  code: string;
  name: string;
  phone: string;
};

const requestOtpSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().email().max(255),
  phone: z.string().trim().regex(E164_PHONE_REGEX),
}).strict();

const OTP_EMAIL_REQUEST_LIMIT = 3;
const OTP_IP_REQUEST_LIMIT = 10;
const OTP_VERIFICATION_IP_LIMIT = 20;
const OTP_REQUEST_WINDOW_MS = 15 * 60 * 1000;

async function getTrustedClientIp() {
  const requestHeaders = await headers();
  const value = requestHeaders.get("x-real-ip")?.trim();
  return value && isIP(value) ? value : null;
}

async function consumeOtpRequestRateLimit(scope: "email" | "ip" | "verify-ip", identifier: string, limit: number) {
  if (!DATABASE_ID || !API_KEY) throw new Error("OTP_RATE_LIMIT_STORAGE_NOT_CONFIGURED");
  const rowId = buildOtpRateLimitRowId(scope, identifier, API_KEY);
  const transaction = await tablesDB.createTransaction({ ttl: OTP_RATE_LIMIT_TRANSACTION_TTL_SECONDS });
  let transactionOpen = true;

  try {
    let existing: Record<string, unknown> | null = null;
    try {
      existing = await tablesDB.getRow({
        databaseId: DATABASE_ID,
        tableId: "otp_attempts",
        rowId,
        transactionId: transaction.$id,
      });
    } catch (error: unknown) {
      if ((error as { code?: number })?.code !== 404) throw error;
    }

    const decision = evaluateOtpRateLimit(existing, Date.now(), limit, OTP_REQUEST_WINDOW_MS);
    if (!decision.allowed) {
      await tablesDB.updateTransaction({ transactionId: transaction.$id, rollback: true });
      transactionOpen = false;
      return false;
    }

    const data = { failures: decision.failures, lockedUntil: decision.lockedUntil };
    if (existing) {
      await tablesDB.updateRow({
        databaseId: DATABASE_ID,
        tableId: "otp_attempts",
        rowId,
        transactionId: transaction.$id,
        data,
      });
    } else {
      await tablesDB.createRow({
        databaseId: DATABASE_ID,
        tableId: "otp_attempts",
        rowId,
        transactionId: transaction.$id,
        data,
      });
    }

    await tablesDB.updateTransaction({ transactionId: transaction.$id, commit: true });
    transactionOpen = false;
    return true;
  } catch (error: unknown) {
    if (transactionOpen) {
      await tablesDB.updateTransaction({ transactionId: transaction.$id, rollback: true }).catch(() => undefined);
    }
    if ((error as { code?: number })?.code === 409) return false;
    throw error;
  }
}

async function reservePatientOtpVerificationAttempt(tokenId: string) {
  if (!DATABASE_ID || !API_KEY) throw new Error("OTP_ATTEMPT_STORAGE_NOT_CONFIGURED");

  const transaction = await tablesDB.createTransaction({ ttl: OTP_RATE_LIMIT_TRANSACTION_TTL_SECONDS });
  let transactionOpen = true;

  try {
    let existing: Record<string, unknown> | null = null;
    try {
      existing = await tablesDB.getRow({
        databaseId: DATABASE_ID,
        tableId: "otp_attempts",
        rowId: tokenId,
        transactionId: transaction.$id,
      });
    } catch (error: unknown) {
      if ((error as { code?: number })?.code !== 404) throw error;
    }

    const decision = evaluateOtpVerificationAttempt(existing, Date.now(), 5, OTP_REQUEST_WINDOW_MS);
    if (!decision.allowed) {
      await tablesDB.updateTransaction({ transactionId: transaction.$id, rollback: true });
      transactionOpen = false;
      return false;
    }

    const data = {
      failures: decision.failures,
      lockedUntil: decision.lockedUntil,
    };
    if (existing) {
      await tablesDB.updateRow({
        databaseId: DATABASE_ID,
        tableId: "otp_attempts",
        rowId: tokenId,
        transactionId: transaction.$id,
        data,
      });
    } else {
      await tablesDB.createRow({
        databaseId: DATABASE_ID,
        tableId: "otp_attempts",
        rowId: tokenId,
        transactionId: transaction.$id,
        data,
      });
    }

    await tablesDB.updateTransaction({ transactionId: transaction.$id, commit: true });
    transactionOpen = false;
    return true;
  } catch (error: unknown) {
    if (transactionOpen) {
      await tablesDB.updateTransaction({ transactionId: transaction.$id, rollback: true }).catch(() => undefined);
    }
    // A concurrent reservation loses the transaction conflict and is denied.
    if ((error as { code?: number })?.code === 409) return false;
    throw error;
  }
}

export async function requestPatientOtp(input: unknown) {
  const parsed = requestOtpSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false as const,
      error: "Please provide a valid name, email address, and phone number.",
    };
  }

  try {
    const normalizedEmail = parsed.data.email.toLowerCase();
    const clientIp = await getTrustedClientIp();

    if (!clientIp) {
      return {
        success: false as const,
        error: "We could not send your verification code. Please try again.",
      };
    }

    const [emailAllowed, ipAllowed] = await Promise.all([
      consumeOtpRequestRateLimit("email", normalizedEmail, OTP_EMAIL_REQUEST_LIMIT),
      consumeOtpRequestRateLimit("ip", clientIp, OTP_IP_REQUEST_LIMIT),
    ]);

    if (!emailAllowed || !ipAllowed) {
      return {
        success: false as const,
        error: "Too many verification requests. Please wait before trying again.",
      };
    }

    const account = new Account(createPublicClient());
    const token = await account.createEmailToken(ID.unique(), normalizedEmail);
    return {
      success: true as const,
      tokenId: token.userId,
      email: normalizedEmail,
    };
  } catch (error: unknown) {
    const appwriteError = error as { code?: number; type?: string };
    console.error("Patient OTP request failed:", {
      code: appwriteError?.code,
      type: appwriteError?.type,
    });
    return {
      success: false as const,
      error: "We could not send your verification code. Please try again.",
    };
  }
}

export async function verifyPatientOtp({
  tokenId,
  code,
  name,
  phone,
}: VerifyOtpParams) {
  let createdSessionSecret: string | undefined;

  try {
    const normalizedCode = code.trim();
    const normalizedName = name.trim();
    const normalizedPhone = phone.trim();

    if (
      typeof tokenId !== "string" ||
      !/^[A-Za-z0-9][A-Za-z0-9._-]{0,35}$/.test(tokenId) ||
      !/^\d{6}$/.test(normalizedCode) ||
      normalizedName.length < 2 ||
      normalizedName.length > 100 ||
      !E164_PHONE_REGEX.test(normalizedPhone)
    ) {
      return {
        success: false as const,
        error: "Please enter the six-digit code and check your details.",
      };
    }

    const clientIp = await getTrustedClientIp();
    if (!clientIp) {
      return {
        success: false as const,
        error: "We could not verify your code right now. Please try again.",
      };
    }

    const verificationIpAllowed = await consumeOtpRequestRateLimit(
      "verify-ip",
      clientIp,
      OTP_VERIFICATION_IP_LIMIT,
    );
    if (!verificationIpAllowed) {
      return {
        success: false as const,
        error: "Too many verification attempts. Please wait before trying again.",
      };
    }

    const attemptReserved = await reservePatientOtpVerificationAttempt(tokenId);
    if (!attemptReserved) {
      return {
        success: false as const,
        error: "Too many incorrect attempts. Request a new code and try again.",
      };
    }

    const session = await new Account(createKeyClient()).createSession(tokenId, normalizedCode);

    createdSessionSecret = session.secret;

    if (!session.secret || !session.expire) {
      throw new Error("Appwrite did not return a valid session.");
    }

    const sessionClient = new Client()
      .setEndpoint(ENDPOINT!)
      .setProject(PROJECT_ID!)
      .setSession(session.secret);

    const authenticatedAccount = new Account(sessionClient);
    const currentUser = await authenticatedAccount.get();

    // Clear the reserved attempt row only after Appwrite has accepted the code
    // and the authenticated account can be read. Failure revokes the new session.
    await tablesDB.deleteRow({
      databaseId: DATABASE_ID!,
      tableId: "otp_attempts",
      rowId: tokenId,
    });

    const crossRoleAccess = isCrossRoleAccount(currentUser);

    if (
      !crossRoleAccess &&
      (currentUser.labels.includes("admin") ||
        currentUser.labels.includes("doctor"))
    ) {
      await authenticatedAccount.deleteSession("current");
      createdSessionSecret = undefined;

      return {
        success: false as const,
        error: "This account is not registered as a patient. Use the correct sign-in page.",
      };
    }

    if (!currentUser.name?.trim()) {
      await authenticatedAccount.updateName(normalizedName);
    }

    if (!currentUser.phone?.trim()) {
      try {
        await users.updatePhone(currentUser.$id, normalizedPhone);
      } catch (phoneError: unknown) {
        const appwriteError = phoneError as {
          code?: number;
          type?: string;
        };

        console.error("Patient contact number update failed:", {
          code: appwriteError?.code,
          type: appwriteError?.type,
        });
      }
    }

    const expiresAt = new Date(
      Math.min(
        new Date(session.expire).getTime(),
        Date.now() + 8 * 60 * 60 * 1000
      )
    );

    await clearOtherRoleSessions();
    const cookieStore = await cookies();

    const sessionCookieNames = crossRoleAccess
      ? [SESSION_COOKIE, PATIENT_SESSION_COOKIE, DOCTOR_SESSION_COOKIE]
      : [PATIENT_SESSION_COOKIE];

    for (const cookieName of sessionCookieNames) {
      cookieStore.set(cookieName, session.secret, {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "strict",
        path: "/",
        expires: expiresAt,
      });
    }

    createdSessionSecret = undefined;

    return {
      success: true as const,
      userId: currentUser.$id,
    };
  } catch (error: unknown) {
    if (createdSessionSecret) {
      const sessionClient = new Client()
        .setEndpoint(ENDPOINT!)
        .setProject(PROJECT_ID!)
        .setSession(createdSessionSecret);

      await new Account(sessionClient)
        .deleteSession("current")
        .catch(() => undefined);
    }

    const appwriteError = error as {
      code?: number;
      type?: string;
    };

    console.error("Patient OTP verification failed:", {
      code: appwriteError?.code,
      type: appwriteError?.type,
    });

    return {
      success: false as const,
      error: "The verification code is invalid or has expired. Request a new code and try again.",
    };
  }
}
