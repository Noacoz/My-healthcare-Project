import { timingSafeEqual } from "node:crypto";

export function isAuthorizedCronRequest(authorizationHeader: string | null, secret: string | undefined) {
  if (!secret || !authorizationHeader || !authorizationHeader.startsWith("Bearer ")) return false;
  const supplied = authorizationHeader.slice(7);
  if (!supplied || supplied.length !== secret.length) return false;
  return timingSafeEqual(Buffer.from(secret), Buffer.from(supplied));
}
