import type {
  ContactVerificationPlan,
  EmailProvider,
  PaymentProvider,
  ProviderOperationResult,
  SmsProvider,
  TemplateMessage,
} from "./contracts";

const DISABLED: ProviderOperationResult = {
  status: "disabled",
  reason: "provider_not_configured",
};

/** Safe default: no network calls, credentials, queue writes, or message delivery. */
export const noopSmsProvider: SmsProvider = {
  async send(_message: TemplateMessage) {
    return DISABLED;
  },
};

/** Safe default: no network calls, credentials, queue writes, or message delivery. */
export const noopEmailProvider: EmailProvider = {
  async send(_message: TemplateMessage) {
    return DISABLED;
  },
};

/** Safe default: no checkout session, charge, refund, or webhook trust. */
export const noopPaymentProvider: PaymentProvider = {
  async createPayment(_input) {
    return DISABLED;
  },
  async verifyWebhook(_input) {
    return { valid: false, reason: "provider_not_configured" };
  },
};

/**
 * Describes a future verification transaction only. The caller supplies an opaque
 * contact reference and a precomputed digest; this function never receives a raw
 * phone number, email address, or plaintext verification code.
 */
export function buildContactVerificationPlan(input: {
  channel: "sms" | "email";
  contactReference: string;
  challengeDigest: string;
}): ContactVerificationPlan {
  if (!input.contactReference.trim() || !input.challengeDigest.trim()) {
    throw new Error("CONTACT_VERIFICATION_INPUT_INVALID");
  }

  return {
    channel: input.channel,
    contactReference: input.contactReference,
    challengeDigest: input.challengeDigest,
    expiresInSeconds: 300,
    resendCooldownSeconds: 60,
    maximumAttempts: 5,
    persistRawDestination: false,
    sendAutomatically: false,
    auditDestination: false,
  };
}
