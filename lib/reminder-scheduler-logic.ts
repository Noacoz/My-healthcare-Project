export type ReminderClaimState = {
  status?: unknown;
  scheduledFor?: unknown;
  lockedUntil?: unknown;
  attempts?: unknown;
};

export type ReminderClaimDecision =
  | "claim"
  | "busy"
  | "skip-late"
  | "skip-attempts"
  | "terminal";

export function getReminderAppointmentWindow(
  nowMs: number,
  offsetMinutes: number,
  maxLateMs: number,
  earlyDispatchMs: number,
) {
  if (!Number.isFinite(nowMs) || !Number.isInteger(offsetMinutes) || offsetMinutes < 1 ||
      !Number.isFinite(maxLateMs) || maxLateMs < 0 ||
      !Number.isFinite(earlyDispatchMs) || earlyDispatchMs < 0) {
    throw new RangeError("Invalid reminder appointment window arguments.");
  }

  const offsetMs = offsetMinutes * 60_000;
  return {
    startAt: new Date(nowMs + offsetMs - maxLateMs).toISOString(),
    endAt: new Date(nowMs + offsetMs + earlyDispatchMs).toISOString(),
  };
}

export function decideReminderClaim(
  reminder: ReminderClaimState,
  nowMs: number,
  maxLateMs: number,
  maxAttempts: number,
): ReminderClaimDecision {
  if (!Number.isFinite(nowMs) || !Number.isFinite(maxLateMs) || maxLateMs < 0 ||
      !Number.isInteger(maxAttempts) || maxAttempts < 1) {
    throw new RangeError("Invalid reminder claim decision arguments.");
  }

  if (reminder.status === "sent" || reminder.status === "skipped") return "terminal";
  if (reminder.status !== "pending" && reminder.status !== "failed" && reminder.status !== "processing") {
    return "terminal";
  }

  if (reminder.status === "processing" && reminder.lockedUntil) {
    const lockUntilMs = new Date(String(reminder.lockedUntil)).getTime();
    if (Number.isFinite(lockUntilMs) && lockUntilMs > nowMs) return "busy";
  }

  const scheduledForMs = new Date(String(reminder.scheduledFor ?? "")).getTime();
  if (!Number.isFinite(scheduledForMs) || nowMs - scheduledForMs > maxLateMs) return "skip-late";

  const attempts = Number(reminder.attempts) || 0;
  if (attempts >= maxAttempts) return "skip-attempts";

  return "claim";
}
