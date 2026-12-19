export type WaitlistOfferOccupancy = {
  status?: string;
  offeredSchedule?: string | Date | null;
  offerExpiresAt?: string | Date | null;
  durationMinutes?: number | string | null;
};

/**
 * An offered waitlist slot remains occupied until the persisted expiry time.
 * Missing or malformed timing fields fail closed: a broken active hold must
 * never be ignored while the provider edits availability.
 */
export function hasActiveWaitlistOfferOverlap(
  offers: WaitlistOfferOccupancy[],
  windowStart: number,
  windowEnd: number,
  providerBufferMinutes: number,
  now = Date.now(),
): boolean {
  if (!Number.isFinite(windowStart) || !Number.isFinite(windowEnd) || windowEnd <= windowStart ||
      !Number.isInteger(providerBufferMinutes) || providerBufferMinutes < 0 || providerBufferMinutes > 120 ||
      !Number.isFinite(now)) {
    throw new RangeError("Invalid waitlist occupancy interval.");
  }

  const bufferMs = providerBufferMinutes * 60_000;
  return offers.some(offer => {
    if (offer.status !== "offered") return false;

    const offeredStart = offer.offeredSchedule == null
      ? Number.NaN
      : new Date(offer.offeredSchedule).getTime();
    const expiresAt = offer.offerExpiresAt == null
      ? Number.NaN
      : new Date(offer.offerExpiresAt).getTime();

    if (!Number.isFinite(offeredStart) || !Number.isFinite(expiresAt)) return true;
    if (expiresAt <= now) return false;

    const rawDuration = Number(offer.durationMinutes);
    const durationMinutes = Number.isInteger(rawDuration) && rawDuration >= 5 && rawDuration <= 480
      ? rawDuration
      : 30;
    const offeredEnd = offeredStart + durationMinutes * 60_000;

    return offeredStart < windowEnd + bufferMs &&
      windowStart - bufferMs < offeredEnd;
  });
}


const WAITLIST_APPOINTMENT_REASON_FALLBACK = "Appointment requested from cancellation waitlist";

/**
 * A new waitlist booking must use only the accepting patient's own reason.
 * Never derive clinical text from the cancelled source appointment.
 */
export function resolveWaitlistAppointmentReason(value: unknown): string {
  if (typeof value !== "string") return WAITLIST_APPOINTMENT_REASON_FALLBACK;
  const reason = value.trim().slice(0, 500);
  return reason || WAITLIST_APPOINTMENT_REASON_FALLBACK;
}
