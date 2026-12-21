"use server";

import { cookies } from "next/headers";
import { Account, Client } from "node-appwrite";

import {
  API_KEY,
  ENDPOINT,
  PROJECT_ID,
} from "@/lib/appwrite.config";
import {
  DOCTOR_SESSION_COOKIE,
  PATIENT_SESSION_COOKIE,
  SESSION_COOKIE,
  isCrossRoleAccount,
} from "@/lib/auth";
import { hasAdminPatientRoleConflict } from "@/lib/auth-role-boundaries";
import { hasCarePulsePermission } from "@/lib/iam";
import { getApplicationSessionCookieExpiryMs } from "@/lib/session-cookie-policy";

type LoginResult = { ok: true } | { ok: false };

function createPrivilegedClient() {
  if (!ENDPOINT || !PROJECT_ID || !API_KEY) {
    throw new Error("Authentication is not configured.");
  }

  return new Client()
    .setEndpoint(ENDPOINT)
    .setProject(PROJECT_ID)
    .setKey(API_KEY);
}

function createSessionClient(secret: string) {
  if (!ENDPOINT || !PROJECT_ID) {
    throw new Error("Authentication is not configured.");
  }

  return new Client()
    .setEndpoint(ENDPOINT)
    .setProject(PROJECT_ID)
    .setSession(secret);
}

async function setSessionCookies(
  names: string[],
  secret: string,
  expiresAt: string
) {
  const cookieExpiryMs = getApplicationSessionCookieExpiryMs(expiresAt);
  if (cookieExpiryMs === null) {
    throw new Error("INVALID_SESSION_EXPIRY");
  }

  const cookieStore = await cookies();
  for (const name of names) {
    cookieStore.set(name, secret, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "strict",
      path: "/",
      expires: new Date(cookieExpiryMs),
    });
  }
}

async function clearRoleSessions() {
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
          await new Account(createSessionClient(secret)).deleteSession("current");
        } catch {
          // Expired sessions are still cleared from the browser.
        }
      }

      cookieStore.delete(cookieName);
    })
  );
}

async function createRoleSession(
  email: string,
  password: string,
  role: "admin" | "doctor",
  cookieName: string
): Promise<LoginResult> {
  let sessionSecret: string | undefined;

  try {
    const session = await new Account(createPrivilegedClient())
      .createEmailPasswordSession(email.trim().toLowerCase(), password);

    sessionSecret = session.secret;

    const account = await new Account(
      createSessionClient(session.secret)
    ).get();

    if (role === "admin" && hasAdminPatientRoleConflict(account.labels)) {
      await new Account(createSessionClient(session.secret))
        .deleteSession("current")
        .catch(() => undefined);
      return { ok: false };
    }

    const hasRole = account.labels.includes(role);
    const conflictingRole = role === "admin" ? "doctor" : "admin";
    const hasConflictingRole = account.labels.includes(conflictingRole);

    const crossRoleAccess = isCrossRoleAccount(account);

    if (!crossRoleAccess && (!hasRole || hasConflictingRole)) {
      await new Account(createSessionClient(session.secret))
        .deleteSession("current")
        .catch(() => undefined);

      return { ok: false };
    }

    await clearRoleSessions();
    await setSessionCookies(
      crossRoleAccess
        ? [SESSION_COOKIE, PATIENT_SESSION_COOKIE, DOCTOR_SESSION_COOKIE]
        : [cookieName],
      session.secret,
      session.expire
    );
    return { ok: true };
  } catch (error: unknown) {
    if (sessionSecret) {
      await new Account(createSessionClient(sessionSecret))
        .deleteSession("current")
        .catch(() => undefined);
    }

    const appwriteError = error as { code?: number; type?: string };
    console.error("Role sign-in failed:", {
      role,
      code: appwriteError?.code,
      type: appwriteError?.type,
    });

    return { ok: false };
  }
}

export async function staffLogin(
  email: string,
  password: string
): Promise<LoginResult> {
  let sessionSecret: string | undefined;
  try {
    const session = await new Account(createPrivilegedClient())
      .createEmailPasswordSession(email.trim().toLowerCase(), password);
    sessionSecret = session.secret;
    const account = await new Account(createSessionClient(session.secret)).get();
    const allowed = account.status && hasCarePulsePermission(account.labels, "dashboard:admin:read") &&
      !account.labels.includes("doctor") &&
      !account.labels.includes("patient");
    if (!allowed) {
      await new Account(createSessionClient(session.secret)).deleteSession("current").catch(() => undefined);
      return { ok: false };
    }
    await clearRoleSessions();
    await setSessionCookies([SESSION_COOKIE], session.secret, session.expire);
    return { ok: true };
  } catch (error: unknown) {
    if (sessionSecret) {
      await new Account(createSessionClient(sessionSecret)).deleteSession("current").catch(() => undefined);
    }
    const appwriteError = error as { code?: number; type?: string };
    console.error("Staff sign-in failed:", { code: appwriteError?.code, type: appwriteError?.type });
    return { ok: false };
  }
}

export async function adminLogin(
  email: string,
  password: string
): Promise<LoginResult> {
  return createRoleSession(email, password, "admin", SESSION_COOKIE);
}

export async function doctorLogin(
  email: string,
  password: string
): Promise<LoginResult> {
  return createRoleSession(email, password, "doctor", DOCTOR_SESSION_COOKIE);
}

export async function logout() {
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
          await new Account(createSessionClient(secret)).deleteSession("current");
        } catch {
          // Expired or revoked sessions are still removed from the browser.
        }
      }

      cookieStore.delete(cookieName);
    })
  );
}
