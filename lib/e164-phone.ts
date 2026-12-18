export const E164_PHONE_REGEX = /^\+[1-9]\d{6,14}$/;

export function isE164PhoneNumber(value: unknown): value is string {
  return typeof value === "string" && E164_PHONE_REGEX.test(value);
}
