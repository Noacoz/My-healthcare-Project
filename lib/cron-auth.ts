import { timingSafeEqual } from "node:crypto";

export function isAuthorizedCronRequest(authorizationHeader: string | null, secret: string | undefined) {
  if (!secret || !authorizationHeader || !authorizationHeader.startsWith("Bearer ")) return false;

  const supplied = authorizationHeader.slice(7);
  if (!supplied) return false;

  const expectedBytes = Buffer.from(secret, "utf8");
  const suppliedBytes = Buffer.from(supplied, "utf8");
  if (expectedBytes.length !== suppliedBytes.length) return false;

  return timingSafeEqual(expectedBytes, suppliedBytes);
}
