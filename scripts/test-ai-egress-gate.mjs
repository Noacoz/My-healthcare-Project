import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";

import ts from "typescript";

async function loadTypeScriptModule(relativePath) {
  const source = await readFile(new URL("../" + relativePath, import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
    },
  });
  return import("data:text/javascript;base64," + Buffer.from(compiled.outputText).toString("base64"));
}

const {
  CAREPULSE_ASSISTANT_INTENTS,
  parseCarePulseAssistantIntent,
  isCarePulseExternalAssistantRole,
  isCarePulseExternalAssistantApproved,
  getCarePulseStaticAssistantAnswer,
  suppressAppointmentMetricBreakdown,
} = await loadTypeScriptModule("lib/ai-assistant-policy.ts");

assert.deepEqual(
  CAREPULSE_ASSISTANT_INTENTS,
  ["appointment_metrics", "appointment_statuses", "platform_help"],
  "the server must expose only the documented fixed intents",
);

for (const intent of CAREPULSE_ASSISTANT_INTENTS) {
  assert.equal(
    parseCarePulseAssistantIntent({ intent }),
    intent,
    "each fixed intent must parse",
  );
}

for (const invalid of [
  null,
  undefined,
  [],
  "appointment_metrics",
  {},
  { intent: "free_text" },
  { intent: "appointment_metrics", content: "patient diagnosis" },
  { intent: "appointment_metrics", messages: [{ role: "user", content: "PHI" }] },
  { intent: "appointment_metrics", metadata: {} },
  { intent: ["appointment_metrics"] },
]) {
  assert.equal(
    parseCarePulseAssistantIntent(invalid),
    null,
    "unknown properties and free-text/chat-history payloads must be rejected",
  );
}

assert.equal(isCarePulseExternalAssistantRole("admin"), true);
assert.equal(isCarePulseExternalAssistantRole("doctor"), true);
assert.equal(isCarePulseExternalAssistantRole("patient"), false);
assert.equal(isCarePulseExternalAssistantRole("visitor"), false);

const approvals = {
  CAREPULSE_EXTERNAL_AI_ENABLED: "true",
  CAREPULSE_AI_ZDR_VERIFIED: "true",
  CAREPULSE_AI_DPA_APPROVED: "true",
  CAREPULSE_AI_PRIVACY_REVIEW_APPROVED: "true",
  CAREPULSE_AI_CROSS_BORDER_REVIEW_APPROVED: "true",
  CAREPULSE_AI_RATE_LIMIT_VERIFIED: "true",
};
assert.equal(isCarePulseExternalAssistantApproved({}), false);
for (const flag of [
  "CAREPULSE_AI_ZDR_VERIFIED",
  "CAREPULSE_AI_DPA_APPROVED",
  "CAREPULSE_AI_PRIVACY_REVIEW_APPROVED",
  "CAREPULSE_AI_CROSS_BORDER_REVIEW_APPROVED",
  "CAREPULSE_AI_RATE_LIMIT_VERIFIED",
]) {
  assert.equal(
    isCarePulseExternalAssistantApproved({
      ...approvals,
      [flag]: undefined,
    }),
    false,
    "the feature must fail closed when " + flag + " is missing",
  );
}
assert.equal(
  isCarePulseExternalAssistantApproved({
    ...approvals,
    CAREPULSE_EXTERNAL_AI_ENABLED: "false",
  }),
  false,
  "the master feature flag must remain independently required",
);
assert.equal(
  isCarePulseExternalAssistantApproved(approvals),
  true,
  "the provider gate should pass only when every independent approval is explicit",
);

const statusHelp = getCarePulseStaticAssistantAnswer("appointment_statuses");
const platformHelp = getCarePulseStaticAssistantAnswer("platform_help");
assert.match(statusHelp, /Pending/);
assert.match(statusHelp, /Scheduled/);
assert.match(statusHelp, /No-show/);
assert.match(platformHelp, /notification centre/i);
assert.equal(
  getCarePulseStaticAssistantAnswer("appointment_metrics"),
  null,
  "metrics insight must remain the only provider-backed intent",
);

const suppressedMetrics = suppressAppointmentMetricBreakdown(37, {
  pending: 12,
  scheduled: 20,
  completed: 4,
  no_show: 1,
  cancelled: 0,
});
assert.deepEqual(
  suppressedMetrics,
  {
    totalAppointments: null,
    statusCounts: {
      pending: 12,
      scheduled: 20,
      completed: null,
      no_show: null,
      cancelled: null,
    },
  },
  "a small status cell must force total suppression to prevent subtraction-based disclosure",
);
assert.deepEqual(
  suppressAppointmentMetricBreakdown(40, {
    pending: 12,
    scheduled: 20,
    completed: 5,
    no_show: 2,
    cancelled: 1,
  }),
  {
    totalAppointments: null,
    statusCounts: {
      pending: 12,
      scheduled: 20,
      completed: 5,
      no_show: null,
      cancelled: null,
    },
  },
  "the total must remain suppressed whenever any category is suppressed",
);
assert.deepEqual(
  suppressAppointmentMetricBreakdown(40, {
    pending: 12,
    scheduled: 20,
    completed: 5,
    no_show: 2,
    cancelled: 1,
  }).statusCounts,
  {
    pending: 12,
    scheduled: 20,
    completed: 5,
    no_show: null,
    cancelled: null,
  },
  "the breakdown must suppress every small count",
);
assert.equal(
  suppressAppointmentMetricBreakdown(45, {
    pending: 10,
    scheduled: 15,
    completed: 10,
    no_show: 5,
    cancelled: 5,
  }).totalAppointments,
  45,
  "the total may be disclosed when all category counts meet the threshold and cover every appointment",
);
assert.equal(
  suppressAppointmentMetricBreakdown(50, {
    pending: 10,
    scheduled: 15,
    completed: 10,
    no_show: 5,
    cancelled: 5,
  }).totalAppointments,
  null,
  "an unexplained remainder must not be recoverable from the grand total",
);


const route = readFileSync(
  new URL("../app/api/ai/assistant/route.ts", import.meta.url),
  "utf8",
);
const parsedIntent = route.indexOf("parseCarePulseAssistantIntent(body)");
const externalApprovalGate = route.indexOf(
  "if (!isCarePulseExternalAssistantApproved(process.env))",
);
const metricsQuery = route.indexOf(
  "metrics = await getOperationalMetrics(identity.role, identity.accountId)",
);
const providerRequest = route.indexOf(
  "https://api.groq.com/openai/v1/chat/completions",
);
const providerFetch = route.indexOf("const response = await fetch(");

assert.notEqual(parsedIntent, -1, "the route must parse the strict request allowlist");
assert.notEqual(externalApprovalGate, -1, "all independent approval gates must be enforced");
assert.notEqual(metricsQuery, -1, "the provider-backed feature must use the metrics-only function");
assert.notEqual(providerRequest, -1, "the expected Groq provider endpoint must remain explicit");
assert.notEqual(providerFetch, -1, "the provider request must remain explicit");
assert.ok(
  parsedIntent < externalApprovalGate &&
    externalApprovalGate < metricsQuery &&
    metricsQuery < providerFetch &&
    providerFetch < providerRequest,
  "request validation, approval, aggregate query and provider call must occur in that order",
);
assert.match(route, /const MAX_REQUEST_BYTES = 1024/);
assert.match(route, /MINIMUM_AGGREGATE_COUNT = 5/);
assert.match(route, /suppressAppointmentMetricBreakdown\(/);
assert.match(route, /suppressAppointmentMetricBreakdown\(\s*totalResult\.total/);
assert.match(
  route,
  /suppressAppointmentMetricBreakdown\([\s\S]*?MINIMUM_AGGREGATE_COUNT/,
  "the route must use the thresholded aggregate suppression policy",
);
assert.match(route, /role: "user",\s*content: "Explain the supplied aggregate appointment counts/);
assert.doesNotMatch(route, /validMessages|ChatMessage|body\?\.messages|\.messages\s*\|\|/);
assert.doesNotMatch(
  route.slice(route.indexOf("async function getOperationalMetrics("), route.indexOf("function jsonResponse(")),
  /Query\.equal\("(?:patientId|diagnosis|prescriptionId|medicalRecordId|clinicalNotes|phone|email)"/i,
  "the provider-bound metrics function must not query patient/clinical attributes",
);

const component = readFileSync(
  new URL("../components/ai/CarePulseAssistant.tsx", import.meta.url),
  "utf8",
);
assert.match(
  component,
  /body:\s*JSON\.stringify\(\{\s*intent\s*\}\)/,
  "the UI must send only a predefined intent",
);
assert.doesNotMatch(component, /<textarea|<input\b|setInput|messages:\s*nextMessages/);
assert.match(component, /type AssistantIntent = "appointment_metrics" \| "appointment_statuses" \| "platform_help"/);
assert.match(component, /What do appointment statuses mean\?/);
assert.match(component, /How can I use CarePulse\?/);
assert.doesNotMatch(
  component,
  /Explain my appointment metrics/,
  "the provider-backed metrics topic must not be offered while its activation gates are closed",
);
assert.match(component, /No free-text messages or chat history are sent/);

const docs = readFileSync(
  new URL("../docs/ai-assistant-privacy.md", import.meta.url),
  "utf8",
);
for (const flag of [
  "CAREPULSE_EXTERNAL_AI_ENABLED",
  "CAREPULSE_AI_ZDR_VERIFIED",
  "CAREPULSE_AI_DPA_APPROVED",
  "CAREPULSE_AI_PRIVACY_REVIEW_APPROVED",
  "CAREPULSE_AI_CROSS_BORDER_REVIEW_APPROVED",
  "CAREPULSE_AI_RATE_LIMIT_VERIFIED",
]) {
  assert.ok(docs.includes(flag), "privacy documentation must list " + flag);
}

console.log("PASS: Strict assistant request allowlist rejects free text and chat history.");
console.log("PASS: Only admin/doctor aggregate metrics may be sent to the external model.");
console.log("PASS: Counts below five and totals that enable subtraction-based disclosure are suppressed before provider egress.");
console.log("PASS: Static guidance is answered locally without external model processing.");
console.log("PASS: All independent privacy, retention, processor and transfer gates are required.");
console.log("PASS: The assistant UI cannot submit free-text content.");
