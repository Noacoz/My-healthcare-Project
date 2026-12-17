export type PrescriptionFinalStatus = "completed" | "discontinued";

export type PrescriptionTransitionDecision =
  | { allowed: true; status: PrescriptionFinalStatus; reason: string }
  | { allowed: false; reason: string };

export function decidePrescriptionStatusTransition(input: {
  currentStatus: string;
  nextStatus: string;
  reason: string;
}): PrescriptionTransitionDecision {
  if (input.currentStatus !== "active") {
    return {
      allowed: false,
      reason: "Only an active prescription can be completed or discontinued.",
    };
  }

  if (input.nextStatus !== "completed" && input.nextStatus !== "discontinued") {
    return {
      allowed: false,
      reason: "A prescription can only be moved to completed or discontinued.",
    };
  }

  const reason = input.reason.trim();

  if (reason.length < 3 || reason.length > 500) {
    return {
      allowed: false,
      reason: "A reconciliation reason between 3 and 500 characters is required.",
    };
  }

  return {
    allowed: true,
    status: input.nextStatus,
    reason,
  };
}
