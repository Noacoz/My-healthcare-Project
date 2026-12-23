import { NextRequest, NextResponse } from "next/server";

import { buildContentSecurityPolicy } from "@/lib/security-headers";

export function proxy(request: NextRequest) {
  // This route contains synthetic fixtures only and is built into the CI preview
  // output only. Keep it an actual HTTP 404 in every default production build.
  if (
    request.nextUrl.pathname === "/ci-fixtures/clinical-intelligence" &&
    process.env.CAREPULSE_FIXTURE_PREVIEW_ENABLED !== "true"
  ) {
    const notFoundResponse = new NextResponse(null, { status: 404 });
    notFoundResponse.headers.set("Cache-Control", "no-store");
    return notFoundResponse;
  }

  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const policy = buildContentSecurityPolicy(nonce, process.env.NODE_ENV === "development");
  const requestHeaders = new Headers(request.headers);

  // Next.js reads this request CSP during rendering and applies its nonce to
  // framework scripts. The response header is the browser's enforcement policy.
  requestHeaders.set("Content-Security-Policy", policy);
  requestHeaders.set("x-nonce", nonce);

  const response = NextResponse.next({
    request: { headers: requestHeaders },
  });
  response.headers.set("Content-Security-Policy", policy);
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|assets/).*)"],
};
