import { cookies } from "next/headers";
import { Account, Client } from "node-appwrite";

import { ENDPOINT, PROJECT_ID } from "@/lib/appwrite.config";
import { hasAdminPatientRoleConflict } from "@/lib/auth-role-boundaries";
import { hasCarePulsePermission, type CarePulsePermission } from "@/lib/iam";

const CROSS_ROLE_EMAIL = process.env.CARE_PULSE_CROSS_ROLE_EMAIL?.trim().toLowerCase();

export function isCrossRoleAccount(user: { email?: string | null }) {
  return Boolean(
    CROSS_ROLE_EMAIL &&
      user.email?.trim().toLowerCase() === CROSS_ROLE_EMAIL
  );
}

export const SESSION_COOKIE = "cp-session";
export const PATIENT_SESSION_COOKIE = "cp-patient-session";
export const DOCTOR_SESSION_COOKIE = "cp-doctor-session";

async function getAccountFromCookie(cookieName: string) {
  const cookieStore = await cookies();
  const secret = cookieStore.get(cookieName)?.value;
  if (!secret) {
    console.warn("CarePulse session cookie missing on protected request.", {
      cookieName,
    });
    throw new Error("UNAUTHORIZED");
  }

  const client = new Client()
    .setEndpoint(ENDPOINT!)
    .setProject(PROJECT_ID!)
    .setSession(secret);

  try {
    return await new Account(client).get();
  } catch (error: unknown) {
    const appwriteError = error as { code?: number; type?: string };
    console.error("CarePulse Appwrite session validation failed.", {
      cookieName,
      code: appwriteError?.code,
      type: appwriteError?.type,
    });
    throw new Error("UNAUTHORIZED");
  }
}

export async function requireUser() {
  return getAccountFromCookie(SESSION_COOKIE);
}

export async function requirePatient() {
  const user = await getAccountFromCookie(PATIENT_SESSION_COOKIE);

  if (
    !isCrossRoleAccount(user) &&
    (user.labels.includes("admin") || user.labels.includes("doctor") || hasCarePulsePermission(user.labels, "dashboard:admin:read"))
  ) {
    throw new Error("FORBIDDEN");
  }

  return user;
}

export async function requireDoctor() {
  const user = await getAccountFromCookie(DOCTOR_SESSION_COOKIE);

  if (
    !isCrossRoleAccount(user) &&
    (!user.labels.includes("doctor") || user.labels.includes("admin") || hasCarePulsePermission(user.labels, "dashboard:admin:read"))
  ) {
    throw new Error("FORBIDDEN");
  }

  return user;
}

export async function requireAdminWorkspace() {
  const user = await getAccountFromCookie(SESSION_COOKIE);
  if (
    hasAdminPatientRoleConflict(user.labels) ||
    (!isCrossRoleAccount(user) && (user.labels.includes("doctor") || user.labels.includes("patient"))) ||
    !hasCarePulsePermission(user.labels, "dashboard:admin:read")
  ) {
    throw new Error("FORBIDDEN");
  }
  return user;
}

export async function requireAdminPermission(permission: CarePulsePermission) {
  const user = await requireAdminWorkspace();
  if (!hasCarePulsePermission(user.labels, permission)) {
    throw new Error("FORBIDDEN");
  }
  return user;
}

export async function requireAdmin() {
  const user = await requireUser();

  if (
    hasAdminPatientRoleConflict(user.labels) ||
    (!isCrossRoleAccount(user) &&
      (!user.labels.includes("admin") || user.labels.includes("doctor")))
  ) {
    throw new Error("FORBIDDEN");
  }

  return user;
}
