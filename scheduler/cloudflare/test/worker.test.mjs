import assert from "node:assert/strict";
import test from "node:test";

import worker, { dispatchAppointmentReminders } from "../src/index.mjs";

const env = {
  CAREPULSE_BASE_URL: "https://carepulse.example",
  CAREPULSE_CRON_SECRET: "test-secret-never-use-in-production",
};

test("dispatches POST to the existing reminder route with bearer auth", async () => {
  let captured;
  const result = await dispatchAppointmentReminders(env, async (url, options) => {
    captured = { url, options };
    return new Response(null, { status: 200 });
  });

  assert.equal(captured.url, "https://carepulse.example/api/cron/appointment-reminders");
  assert.equal(captured.options.method, "POST");
  assert.equal(captured.options.headers.Authorization, "Bearer test-secret-never-use-in-production");
  assert.equal(captured.options.headers.Accept, "application/json");
  assert.equal(captured.options.redirect, "manual");
  assert.ok(captured.options.signal instanceof AbortSignal);
  assert.deepEqual(result, { status: 200 });
});

test("rejects when the shared secret is missing without making a request", async () => {
  let called = false;
  await assert.rejects(
    dispatchAppointmentReminders({ CAREPULSE_BASE_URL: env.CAREPULSE_BASE_URL }, async () => {
      called = true;
    }),
    /CAREPULSE_CRON_SECRET is not configured/,
  );
  assert.equal(called, false);
});

test("rejects an invalid or non-HTTPS base URL", async () => {
  await assert.rejects(
    dispatchAppointmentReminders({ ...env, CAREPULSE_BASE_URL: "http://carepulse.example" }, async () => new Response()),
    /HTTPS origin/,
  );
});

test("rejects base URLs containing paths, credentials, queries, or fragments", async () => {
  for (const base of [
    "https://user:pass@carepulse.example",
    "https://carepulse.example/app",
    "https://carepulse.example?debug=1",
    "https://carepulse.example/#fragment",
  ]) {
    await assert.rejects(
      dispatchAppointmentReminders({ ...env, CAREPULSE_BASE_URL: base }, async () => new Response()),
      /HTTPS origin/,
    );
  }
});

test("surfaces non-success responses without reading or logging their bodies", async () => {
  await assert.rejects(
    dispatchAppointmentReminders(env, async () => new Response("sensitive response content", { status: 503 })),
    /HTTP 503/,
  );
});

test("does not follow redirects that could forward the bearer secret", async () => {
  let captured;
  await assert.rejects(
    dispatchAppointmentReminders(env, async (_url, options) => {
      captured = options;
      return new Response(null, { status: 307 });
    }),
    /HTTP 307/,
  );
  assert.equal(captured.redirect, "manual");
});

test("scheduled handler invokes the existing endpoint and accepts a successful response", async () => {
  const originalFetch = globalThis.fetch;
  let captured;
  globalThis.fetch = async (url, options) => {
    captured = { url, options };
    return new Response(null, { status: 202 });
  };

  try {
    await worker.scheduled({ cron: "*/15 * * * *", scheduledTime: 1 }, env);
    assert.equal(captured.url, "https://carepulse.example/api/cron/appointment-reminders");
    assert.equal(captured.options.method, "POST");
    assert.equal(captured.options.headers.Authorization, "Bearer test-secret-never-use-in-production");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("scheduled handler rethrows unsuccessful endpoint responses for Cron Events", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response("do not log", { status: 503 });

  try {
    await assert.rejects(
      worker.scheduled({ cron: "*/15 * * * *", scheduledTime: 1 }, env),
      /HTTP 503/,
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});
