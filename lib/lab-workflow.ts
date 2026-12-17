export type LabOrderStatus =
  | "requested"
  | "collected"
  | "processing"
  | "result_ready"
  | "reviewed"
  | "cancelled";

export type LabOrderProgressStatus =
  | "collected"
  | "processing"
  | "result_ready"
  | "cancelled";

export type LabOrderProgressInput = {
  currentStatus: string;
  nextStatus: string;
  resultSummary?: string;
  resultDetails?: string;
  resultUrgency?: string;
  cancellationReason?: string;
};

export type LabOrderTransitionDecision =
  | {
      allowed: true;
      status: LabOrderProgressStatus;
      resultSummary?: string;
      resultDetails?: string;
      resultUrgency?: "routine" | "urgent";
      cancellationReason?: string;
    }
  | { allowed: false; reason: string };

const allowedTransitions: Record<string, string[]> = {
  requested: ["collected", "cancelled"],
  collected: ["processing", "cancelled"],
  processing: ["result_ready"],
};

export function decideLabOrderProgress(
  input: LabOrderProgressInput,
): LabOrderTransitionDecision {
  const allowed = allowedTransitions[input.currentStatus] || [];

  if (!allowed.includes(input.nextStatus)) {
    return {
      allowed: false,
      reason: "This laboratory order cannot move from its current status to the requested status.",
    };
  }

  if (input.nextStatus === "cancelled") {
    const cancellationReason = String(input.cancellationReason || "").trim();

    if (cancellationReason.length < 3 || cancellationReason.length > 500) {
      return {
        allowed: false,
        reason: "A cancellation reason between 3 and 500 characters is required.",
      };
    }

    return {
      allowed: true,
      status: "cancelled",
      cancellationReason,
    };
  }

  if (input.nextStatus === "result_ready") {
    const resultSummary = String(input.resultSummary || "").trim();
    const resultDetails = String(input.resultDetails || "").trim();
    const resultUrgency = input.resultUrgency || "routine";

    if (resultSummary.length < 3 || resultSummary.length > 1000) {
      return {
        allowed: false,
        reason: "A result summary between 3 and 1,000 characters is required.",
      };
    }

    if (resultDetails.length < 3 || resultDetails.length > 10000) {
      return {
        allowed: false,
        reason: "Result details between 3 and 10,000 characters are required.",
      };
    }

    if (resultUrgency !== "routine" && resultUrgency !== "urgent") {
      return {
        allowed: false,
        reason: "Choose a valid laboratory result urgency.",
      };
    }

    return {
      allowed: true,
      status: "result_ready",
      resultSummary,
      resultDetails,
      resultUrgency,
    };
  }

  if (input.nextStatus === "collected" || input.nextStatus === "processing") {
    return {
      allowed: true,
      status: input.nextStatus,
    };
  }

  return {
    allowed: false,
    reason: "Unsupported laboratory order update.",
  };
}

export function canPatientViewLabResult(input: {
  status: string;
  reviewedAt?: string | null;
  reviewedByUserId?: string | null;
}): boolean {
  return (
    input.status === "reviewed" &&
    Boolean(input.reviewedAt) &&
    Boolean(input.reviewedByUserId)
  );
}

export function canDoctorReviewLabResult(input: {
  status: string;
  orderDoctorId: string;
  authenticatedDoctorId: string;
}): boolean {
  return (
    input.status === "result_ready" &&
    Boolean(input.authenticatedDoctorId) &&
    input.orderDoctorId === input.authenticatedDoctorId
  );
}
