"use server";

import { cookies } from "next/headers";
import { Account, Client, ID } from "node-appwrite";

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

type RequestOtpParams = {
  name: string;
  email: string;
  phone: string;
};

type VerifyOtpParams = {
  tokenId: string;
  code: string;
  name: string;
  phone: string;
};

export async function requestPatientOtp({
  name,
  email,
  phone,
}: RequestOtpParams) {
  try {
    const normalizedName = name.trim();
    const normalizedEmail = email.trim().toLowerCase();
    const normalizedPhone = phone.trim();

    if (
      normalizedName.length < 2 ||
      normalizedName.length > 100 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail) ||
      !/^\+[1-9]\d{6,14}$/.test(normalizedPhone)
    ) {
      return {
        success: false as const,
        error: "Please provide a valid name, email address, and phone number.",
      };
    }

    const account = new Account(createPublicClient());
    const token = await account.createEmailToken(
      ID.unique(),
      normalizedEmail
    );

    return {
      success: true as const,
      tokenId: token.userId,
      email: normalizedEmail,
    };
  } catch (error: unknown) {
    const appwriteError = error as {
      code?: number;
      type?: string;
    };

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
      !tokenId ||
      tokenId.length > 128 ||
      !/^\d{6}$/.test(normalizedCode) ||
      normalizedName.length < 2 ||
      normalizedName.length > 100 ||
      !/^\+[1-9]\d{6,14}$/.test(normalizedPhone)
    ) {
      return {
        success: false as const,
        error: "Please enter the six-digit code and check your details.",
      };
    }

    const attemptsTable = {
      databaseId: DATABASE_ID!,
      tableId: "otp_attempts",
    };

    let failures = 0;
    let attemptsRowExists = false;

    try {
      const attemptsRow = await tablesDB.getRow({
        ...attemptsTable,
        rowId: tokenId,
      });
      attemptsRowExists = true;
      failures = Number(attemptsRow.failures) || 0;

      if (
        attemptsRow.lockedUntil &&
        new Date(String(attemptsRow.lockedUntil)).getTime() > Date.now()
      ) {
        return {
          success: false as const,
          error: "Too many incorrect attempts. Request a new code and try again.",
        };
      }
    } catch (readError: unknown) {
      if ((readError as { code?: number })?.code !== 404) {
        console.error(
          "OTP attempt lookup failed:",
          (readError as { type?: string })?.type
        );
      }
    }

    const session = await new Account(createKeyClient())
      .createSession(tokenId, normalizedCode)
      .catch(async (exchangeError: unknown) => {
        failures += 1;
        const data = {
          failures,
          ...(failures >= 5
            ? { lockedUntil: new Date(Date.now() + 15 * 60 * 1000).toISOString() }
            : {}),
        };

        try {
          if (attemptsRowExists) {
            await tablesDB.updateRow({
              ...attemptsTable,
              rowId: tokenId,
              data,
            });
          } else {
            await tablesDB.createRow({
              ...attemptsTable,
              rowId: tokenId,
              data,
            });
          }
        } catch (recordError: unknown) {
          console.error(
            "OTP attempt record failed:",
            (recordError as { type?: string })?.type
          );
        }

        throw exchangeError;
      });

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

    if (attemptsRowExists) {
      await tablesDB.deleteRow({
        ...attemptsTable,
        rowId: tokenId,
      }).catch(() => undefined);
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

    console.error(
      "Patient OTP verification failed:",
      error instanceof Error ? error.message : "",
      {
        code: appwriteError?.code,
        type: appwriteError?.type,
      }
    );

    return {
      success: false as const,
      error: "The verification code is invalid or has expired. Request a new code and try again.",
    };
  }
}
