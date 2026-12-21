export function canApproveAppointmentChange(input: {
  appointmentUpdatedAt: unknown;
  requestSnapshot: unknown;
  appointmentUserId: unknown;
  requestPatientUserId: unknown;
  appointmentStatus: unknown;
  requestOriginalStatus: unknown;
  appointmentSchedule: unknown;
  requestOriginalSchedule: unknown;
}) {
  return typeof input.appointmentUpdatedAt === "string" &&
    input.appointmentUpdatedAt === input.requestSnapshot &&
    input.appointmentUserId === input.requestPatientUserId &&
    ["pending", "scheduled"].includes(String(input.appointmentStatus)) &&
    input.appointmentStatus === input.requestOriginalStatus &&
    typeof input.appointmentSchedule === "string" &&
    input.appointmentSchedule === input.requestOriginalSchedule;
}

export function isValidPatientAppointmentChange(input: unknown): boolean {
  if (!input || typeof input !== "object") return false;
  const value = input as Record<string, unknown>;
  if (typeof value.appointmentId !== "string" || !value.appointmentId.trim() || value.appointmentId.length > 36) return false;
  if (value.type === "cancel") {
    return typeof value.cancellationReason === "string" &&
      value.cancellationReason.trim().length >= 2 &&
      value.cancellationReason.trim().length <= 500 &&
      Object.keys(value).every((key) => ["appointmentId", "type", "cancellationReason"].includes(key));
  }
  if (value.type === "reschedule") {
    const date = new Date(value.schedule as string | Date);
    return Number.isFinite(date.getTime()) &&
      typeof value.reason === "string" &&
      value.reason.trim().length >= 2 &&
      value.reason.trim().length <= 500 &&
      Object.keys(value).every((key) => ["appointmentId", "type", "schedule", "reason"].includes(key));
  }
  return false;
}

export function isValidAppointmentChangeReview(input: unknown): boolean {
  if (!input || typeof input !== "object") return false;
  const value = input as Record<string, unknown>;
  if (typeof value.requestId !== "string" || !value.requestId.trim() || value.requestId.length > 36) return false;
  if (value.decision !== "approve" && value.decision !== "reject") return false;
  if (value.reviewReason !== undefined &&
      (typeof value.reviewReason !== "string" || value.reviewReason.length > 500)) return false;
  return value.decision !== "reject" ||
    (typeof value.reviewReason === "string" && value.reviewReason.trim().length >= 2);
}
