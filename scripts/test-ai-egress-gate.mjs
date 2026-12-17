import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const route = readFileSync(new URL("../app/api/ai/assistant/route.ts", import.meta.url), "utf8");
const disabledGate = route.indexOf('process.env.CAREPULSE_EXTERNAL_AI_ENABLED !== "true"');
const providerRequest = route.indexOf("https://api.groq.com/openai/v1/chat/completions");
const providerFetch = route.indexOf("const response = await fetch(");

assert.notEqual(disabledGate, -1, "External AI must require explicit server-side opt-in.");
assert.notEqual(providerRequest, -1, "Expected Groq provider endpoint was not found.");
assert.notEqual(providerFetch, -1, "Expected provider fetch call was not found.");
assert.ok(disabledGate < providerFetch, "The disabled-by-default gate must run before any provider fetch.");
assert.ok(disabledGate < providerRequest, "The disabled-by-default gate must run before reaching provider request construction.");
assert.match(route, /temporarily unavailable while privacy safeguards are being reviewed/);
console.log("PASS: External AI forwarding is gated before any Groq request unless explicitly enabled.");
