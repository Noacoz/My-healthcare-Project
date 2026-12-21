/**
 * Allow doctors to update only their contact phone from the self-service
 * profile page. Professional identity and credential fields require review.
 */
export type DoctorSelfServiceProfilePatch = {
  phone: string;
};

export function parseDoctorSelfServiceProfilePatch(
  input: unknown,
): DoctorSelfServiceProfilePatch | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return null;
  }

  const value = input as Record<string, unknown>;
  const keys = Object.keys(value);

  if (keys.length !== 1 || keys[0] !== "phone" || typeof value.phone !== "string") {
    return null;
  }

  const phone = value.phone.trim();
  if (phone.length > 20) return null;

  return { phone };
}
