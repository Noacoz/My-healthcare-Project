"use server";

import { cookies } from "next/headers";
import { Account, Client } from "node-appwrite";

import { API_KEY, ENDPOINT, PROJECT_ID } from "@/lib/appwrite.config";
import { SESSION_COOKIE } from "@/lib/auth";

export async function adminLogin(email: string, password: string) {
  try {
    const keyClient = new Client()
      .setEndpoint(ENDPOINT!)
      .setProject(PROJECT_ID!)
      .setKey(API_KEY!);

    const session = await new Account(keyClient).createEmailPasswordSession(
      email,
      password
    );

    const me = await new Account(
      new Client()
        .setEndpoint(ENDPOINT!)
        .setProject(PROJECT_ID!)
        .setSession(session.secret)
    ).get();

    if (!me.labels.includes("admin")) {
      console.error('adminLogin failed: user has no admin label');
      return { ok: false };
    }

    cookies().set(SESSION_COOKIE, session.secret, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "strict",
      path: "/",
      expires: new Date(session.expire),
    });

    return { ok: true };
  } catch (err: any) {
    console.error('adminLogin failed:', err?.code, err?.type, err?.message);
    return { ok: false };
  }
}

export async function logout() {
  const secret = cookies().get(SESSION_COOKIE)?.value;

  if (secret) {
    try {
      await new Account(
        new Client()
          .setEndpoint(ENDPOINT!)
          .setProject(PROJECT_ID!)
          .setSession(secret)
      ).deleteSession("current");
    } catch {
      // The session may already be expired; the cookie is cleared either way.
    }
  }

  cookies().delete(SESSION_COOKIE);
}
