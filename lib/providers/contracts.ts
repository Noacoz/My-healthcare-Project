export type ProviderOperationResult =
  | { status: "disabled"; reason: "provider_not_configured" }
  | { status: "accepted"; reference: string };

export type TemplateId = "appointment_reminder" | "contact_verification" | "payment_receipt";

export type TemplateVariables = {
  clinicName?: string;
  supportEmail?: string;
  appointmentDateTime?: string;
  appointmentTimezone?: string;
  verificationCode?: string;
  amount?: string;
  currency?: string;
  paymentReference?: string;
};

export type TemplateMessage = {
  templateId: TemplateId;
  variables: TemplateVariables;
};

export interface SmsProvider {
  send(message: TemplateMessage): Promise<ProviderOperationResult>;
}

export interface EmailProvider {
  send(message: TemplateMessage): Promise<ProviderOperationResult>;
}

export interface PaymentProvider {
  createPayment(input: {
    amountMinor: number;
    currency: string;
    idempotencyKey: string;
  }): Promise<ProviderOperationResult>;
  verifyWebhook(input: {
    rawBody: string;
    signature: string;
  }): Promise<{ valid: false; reason: "provider_not_configured" }>;
}

export type ContactVerificationPlan = {
  channel: "sms" | "email";
  contactReference: string;
  challengeDigest: string;
  expiresInSeconds: 300;
  resendCooldownSeconds: 60;
  maximumAttempts: 5;
  persistRawDestination: false;
  sendAutomatically: false;
  auditDestination: false;
};
