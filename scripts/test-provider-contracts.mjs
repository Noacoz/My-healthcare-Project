import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import ts from "typescript";

const sourcePaths = [
  new URL("../lib/providers/noop.ts", import.meta.url),
  new URL("../lib/providers/templates.ts", import.meta.url),
];
const modules = [];
for (const sourcePath of sourcePaths) {
  const source = await readFile(sourcePath, "utf8");
  const javascript = ts.transpile(source, {
    module: ts.ModuleKind.ES2022,
    target: ts.ScriptTarget.ES2022,
  });
  const dataUrl = `data:text/javascript;base64,${Buffer.from(javascript).toString("base64")}`;
  modules.push(await import(dataUrl));
}
const [providers, templates] = modules;

const reminder = { templateId: "appointment_reminder", variables: {
  clinicName: "Northstar Fixture Clinic",
  appointmentDateTime: "2026-12-25 09:30",
  appointmentTimezone: "Africa/Nairobi",
  supportEmail: "support@example.invalid",
} };
assert.deepEqual(await providers.noopSmsProvider.send(reminder), {
  status: "disabled", reason: "provider_not_configured",
});
assert.deepEqual(await providers.noopEmailProvider.send(reminder), {
  status: "disabled", reason: "provider_not_configured",
});
assert.deepEqual(await providers.noopPaymentProvider.createPayment({
  amountMinor: 1000, currency: "KES", idempotencyKey: "fixture-idempotency-key",
}), { status: "disabled", reason: "provider_not_configured" });
assert.deepEqual(await providers.noopPaymentProvider.verifyWebhook({
  rawBody: "{}", signature: "fixture",
}), { valid: false, reason: "provider_not_configured" });

const rendered = templates.renderOperationalTemplate("appointment_reminder", reminder.variables);
assert.match(rendered, /Northstar Fixture Clinic/);
assert.match(rendered, /Africa\/Nairobi/);
assert.throws(() => templates.renderOperationalTemplate("appointment_reminder", {
  ...reminder.variables, diagnosis: "fixture",
}), /TEMPLATE_VARIABLE_NOT_ALLOW_LISTED/);
assert.throws(() => templates.renderOperationalTemplate("appointment_reminder", {
  ...reminder.variables, patientName: "fixture",
}), /TEMPLATE_VARIABLE_NOT_ALLOW_LISTED/);
assert.throws(() => templates.renderOperationalTemplate("appointment_reminder", {
  ...reminder.variables, medication: "fixture",
}), /TEMPLATE_VARIABLE_NOT_ALLOW_LISTED/);
assert.throws(() => templates.renderOperationalTemplate("appointment_reminder", {
  ...reminder.variables, verificationCode: "123456",
}), /TEMPLATE_VARIABLE_NOT_ALLOW_LISTED/);

const plan = providers.buildContactVerificationPlan({
  channel: "email",
  contactReference: "opaque-contact-ref",
  challengeDigest: "sha256:fixture-digest",
});
assert.equal(plan.expiresInSeconds, 300);
assert.equal(plan.resendCooldownSeconds, 60);
assert.equal(plan.maximumAttempts, 5);
assert.equal(plan.persistRawDestination, false);
assert.equal(plan.sendAutomatically, false);
assert.equal(plan.auditDestination, false);
assert.throws(() => providers.buildContactVerificationPlan({
  channel: "sms", contactReference: " ", challengeDigest: "digest",
}), /CONTACT_VERIFICATION_INPUT_INVALID/);

const contracts = await readFile(new URL("../lib/providers/contracts.ts", import.meta.url), "utf8");
assert.match(contracts, /export interface SmsProvider/);
assert.match(contracts, /export interface EmailProvider/);
assert.match(contracts, /export interface PaymentProvider/);
assert.doesNotMatch(contracts, /diagnosis|medication|prescription|laboratoryResult|medicalRecord/i);

console.log("Phase 5 provider no-op defaults, allow-listed templates, PHI exclusion and contact-verification design passed.");
