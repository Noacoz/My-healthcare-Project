export const CAREPULSE_ASSISTANT_INTENTS = [
  "appointment_metrics",
  "appointment_statuses",
  "platform_help",
] as const;

export type CarePulseAssistantIntent = (typeof CAREPULSE_ASSISTANT_INTENTS)[number];

const externalApprovalFlags = [
  "CAREPULSE_AI_ZDR_VERIFIED",
  "CAREPULSE_AI_DPA_APPROVED",
  "CAREPULSE_AI_PRIVACY_REVIEW_APPROVED",
  "CAREPULSE_AI_CROSS_BORDER_REVIEW_APPROVED",
  "CAREPULSE_AI_RATE_LIMIT_VERIFIED",
] as const;

export function parseCarePulseAssistantIntent(
  value: unknown,
): CarePulseAssistantIntent | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;

  const record = value as Record<string, unknown>;
  const keys = Object.keys(record);

  // A request may contain only one fixed intent. Free text, chat history,
  // additional metadata and unexpected properties are rejected.
  if (keys.length !== 1 || keys[0] !== "intent") return null;

  const intent = record.intent;
  return typeof intent === "string" &&
    CAREPULSE_ASSISTANT_INTENTS.includes(intent as CarePulseAssistantIntent)
    ? (intent as CarePulseAssistantIntent)
    : null;
}

export function isCarePulseExternalAssistantRole(
  role: unknown,
): role is "admin" | "doctor" {
  return role === "admin" || role === "doctor";
}

export function isCarePulseExternalAssistantApproved(
  environment: Readonly<Record<string, string | undefined>>,
): boolean {
  return environment.CAREPULSE_EXTERNAL_AI_ENABLED === "true" &&
    externalApprovalFlags.every((name) => environment[name] === "true");
}

export function getCarePulseStaticAssistantAnswer(
  intent: CarePulseAssistantIntent,
): string | null {
  if (intent === "appointment_statuses") {
    return [
      "Appointment status guide:",
      "• Pending: the request is awaiting clinic review or confirmation.",
      "• Scheduled: the appointment has been confirmed.",
      "• Completed: the appointment has been marked as completed.",
      "• No-show: the appointment was recorded as not attended.",
      "• Cancelled: the appointment will not take place.",
      "Contact your clinic if a status does not look right.",
    ].join("\n");
  }

  if (intent === "platform_help") {
    return [
      "CarePulse help:",
      "• Overview: review the information available on your role-specific dashboard.",
      "• Appointments: view appointments and available actions for your account.",
      "• Availability: doctors can review and manage their published booking windows.",
      "• Notifications: open the notification centre to review updates sent within CarePulse.",
      "If a section is unavailable, ask your clinic administrator to check your account permissions.",
      "This assistant cannot change appointments or access medical records.",
    ].join("\n");
  }

  return null;
}

export function suppressAppointmentMetricBreakdown(
  total: number,
  counts: Readonly<Record<string, number>>,
  minimum = 5,
): {
  totalAppointments: number | null;
  statusCounts: Record<string, number | null>;
} {
  if (!Number.isSafeInteger(minimum) || minimum < 2) {
    throw new RangeError("The minimum aggregate count must be at least two.");
  }

  const statusCounts: Record<string, number | null> = {};
  let suppressedStatusCell = false;
  let knownStatusTotal = 0;

  for (const [status, count] of Object.entries(counts)) {
    if (!Number.isSafeInteger(count) || count < minimum) {
      statusCounts[status] = null;
      suppressedStatusCell = true;
    } else {
      statusCounts[status] = count;
      knownStatusTotal += count;
    }
  }

  // Suppressing a small status cell while retaining the total allows the
  // hidden value to be derived by subtraction. Also suppress the total if
  // the enumerated statuses do not account for every appointment.
  return {
    totalAppointments:
      !Number.isSafeInteger(total) ||
      total < minimum ||
      suppressedStatusCell ||
      knownStatusTotal !== total
        ? null
        : total,
    statusCounts,
  };
}
