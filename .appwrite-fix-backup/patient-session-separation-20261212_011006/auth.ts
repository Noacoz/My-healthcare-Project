import { cookies } from "next/headers";
import { Account, Client } from "node-appwrite";

import { ENDPOINT, PROJECT_ID } from "@/lib/appwrite.config";

export const SESSION_COOKIE = "cp-session";

export async function requireUser() {
  const secret = cookies().get(SESSION_COOKIE)?.value;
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

export async function requireAdmin() {
  const user = await requireUser();
  if (!user.labels.includes("admin")) throw new Error("FORBIDDEN");
  return user;
}
