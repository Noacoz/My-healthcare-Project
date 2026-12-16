import { cookies } from "next/headers";
import { Account, Client } from "node-appwrite";

import { ENDPOINT, PROJECT_ID } from "@/lib/appwrite.config";

export const SESSION_COOKIE = "cp-session";
export const PATIENT_SESSION_COOKIE = "cp-patient-session";
export const DOCTOR_SESSION_COOKIE = "cp-doctor-session";

async function getAccountFromCookie(cookieName: string) {
  const cookieStore = await cookies();
  const secret = cookieStore.get(cookieName)?.value;
  if (!secret) throw new Error("UNAUTHORIZED");

  const client = new Client()
    .setEndpoint(ENDPOINT!)
    .setProject(PROJECT_ID!)
    .setSession(secret);

  try {
    return await new Account(client).get();
  } catch {
    throw new Error("UNAUTHORIZED");
  }
}

export async function requireUser() {
  return getAccountFromCookie(SESSION_COOKIE);
}

export async function requirePatient() {
  const user = await getAccountFromCookie(PATIENT_SESSION_COOKIE);

  if (user.labels.includes("admin") || user.labels.includes("doctor")) {
    throw new Error("FORBIDDEN");
  }

  return user;
}

export async function requireDoctor() {
  const user = await getAccountFromCookie(DOCTOR_SESSION_COOKIE);

  if (!user.labels.includes("doctor") || user.labels.includes("admin")) {
    throw new Error("FORBIDDEN");
  }

  return user;
}

export async function requireAdmin() {
  const user = await requireUser();

  if (!user.labels.includes("admin") || user.labels.includes("doctor")) {
    throw new Error("FORBIDDEN");
  }

  return user;
}
