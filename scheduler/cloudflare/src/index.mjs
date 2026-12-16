const REMINDER_PATH = "/api/cron/appointment-reminders";
const REQUEST_TIMEOUT_MS = 65_000;

function getEndpoint(baseUrl) {
  if (!baseUrl) throw new Error("CAREPULSE_BASE_URL is not configured.");

  let parsed;
  try {
    parsed = new URL(baseUrl);
  } catch {
    throw new Error("CAREPULSE_BASE_URL must be a valid HTTPS origin.");
  }

  if (parsed.protocol !== "https:" || parsed.username || parsed.password ||
      parsed.pathname !== "/" || parsed.search || parsed.hash) {
    throw new Error("CAREPULSE_BASE_URL must be an HTTPS origin without credentials, path, query, or fragment.");
  }

  return new URL(REMINDER_PATH, parsed.origin).toString();
}

export async function dispatchAppointmentReminders(env, fetchImpl = fetch) {
  if (!env?.CAREPULSE_CRON_SECRET) {
    throw new Error("CAREPULSE_CRON_SECRET is not configured.");
  }

  const endpoint = getEndpoint(env.CAREPULSE_BASE_URL);
  const response = await fetchImpl(endpoint, {
    method: "POST",
    headers: {
      Authorization: "Bearer " + env.CAREPULSE_CRON_SECRET,
      Accept: "application/json",
    },
    redirect: "manual",
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  if (!response.ok) {
    // Do not log response bodies: the application may include operational or patient context.
    throw new Error("CarePulse reminder endpoint returned HTTP " + response.status + ".");
  }

  return { status: response.status };
}

const worker = {
  async scheduled(controller, env) {
    try {
      const result = await dispatchAppointmentReminders(env);
      console.log("CarePulse reminder dispatch completed.", {
        cron: controller.cron,
        scheduledTime: controller.scheduledTime,
        status: result.status,
      });
    } catch (error) {
      // Throw so the failed scheduled invocation is visible in Cloudflare Cron Events.
      console.error("CarePulse reminder dispatch failed.", {
        cron: controller.cron,
        scheduledTime: controller.scheduledTime,
        error: error instanceof Error ? error.message : "Unknown scheduler error.",
      });
      throw error;
    }
  },

  async fetch() {
    return new Response("Not found.", { status: 404 });
  },
};

export default worker;
