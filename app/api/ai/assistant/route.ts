import { Query } from "node-appwrite";

import {
  APPOINTMENT_COLLECTION_ID,
  DATABASE_ID,
  DOCTOR_COLLECTION_ID,
  tablesDB,
} from "@/lib/appwrite.config";
import { requireAdmin, requireDoctor, requirePatient } from "@/lib/auth";
import {
  getCarePulseStaticAssistantAnswer,
  isCarePulseExternalAssistantApproved,
  isCarePulseExternalAssistantRole,
  parseCarePulseAssistantIntent,
  type CarePulseAssistantIntent,
} from "@/lib/ai-assistant-policy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type AssistantRole = "admin" | "doctor" | "patient" | "visitor";

const APPOINTMENT_STATUSES = [
  "pending",
  "scheduled",
  "completed",
  "no_show",
  "cancelled",
] as const;

const MAX_REQUEST_BYTES = 1024;
const MINIMUM_AGGREGATE_COUNT = 5;

async function resolveRole(): Promise<{
  role: AssistantRole;
  accountId?: string;
}> {
  try {
    const account = await requireAdmin();
    return { role: "admin", accountId: account.$id };
  } catch {
    // Continue to the next role-specific session cookie.
  }

  try {
    const account = await requireDoctor();
    return { role: "doctor", accountId: account.$id };
  } catch {
    // Continue to the next role-specific session cookie.
  }

  try {
    const account = await requirePatient();
    return { role: "patient", accountId: account.$id };
  } catch {
    return { role: "visitor" };
  }
}

async function getOperationalMetrics(
  role: "admin" | "doctor",
  accountId: string,
) {
  if (!DATABASE_ID || !APPOINTMENT_COLLECTION_ID) return null;

  let scopeQueries: string[] = [];

  if (role === "doctor") {
    if (!DOCTOR_COLLECTION_ID) return null;

    const profiles = await tablesDB.listRows({
      databaseId: DATABASE_ID,
      tableId: DOCTOR_COLLECTION_ID,
      queries: [
        Query.equal("userId", [accountId]),
        Query.limit(1),
        Query.select(["$id", "isActive"]),
      ],
    });
    const profile = profiles.rows[0];

    if (!profile || profile.isActive !== true) return null;
    scopeQueries = [Query.equal("doctorId", [String(profile.$id)])];
  }

  const base = {
    databaseId: DATABASE_ID,
    tableId: APPOINTMENT_COLLECTION_ID,
  };

  const [totalResult, statusResults] = await Promise.all([
    tablesDB.listRows({
      ...base,
      queries: [...scopeQueries, Query.limit(1), Query.select(["$id"])],
    }),
    Promise.all(
      APPOINTMENT_STATUSES.map((status) =>
        tablesDB.listRows({
          ...base,
          queries: [
            ...scopeQueries,
            Query.equal("status", [status]),
            Query.limit(1),
            Query.select(["$id"]),
          ],
        })
      )
    ),
  ]);

  const suppressSmallCount = (count: number) =>
    count < MINIMUM_AGGREGATE_COUNT ? null : count;

  const statusCounts = Object.fromEntries(
    APPOINTMENT_STATUSES.map((status, index) => [
      status,
      suppressSmallCount(statusResults[index].total),
    ])
  );

  return {
    totalAppointments: suppressSmallCount(totalResult.total),
    statusCounts,
    suppressedValueMeaning:
      "A null count means fewer than five records and is intentionally suppressed.",
    minimumAggregateCount: MINIMUM_AGGREGATE_COUNT,
    scope:
      role === "admin"
        ? "all clinic appointments"
        : "appointments assigned to the signed-in doctor",
    coverage:
      "Counts are Appwrite filtered totals. No appointment rows, identifiers, names, contact details or clinical fields are included.",
  };
}

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return Response.json(body, {
    status,
    headers: {
      "Cache-Control": "private, no-store, max-age=0",
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
}

function instructionsFor(
  role: "admin" | "doctor",
  metrics: unknown,
) {
  const roleGuidance = role === "admin"
    ? "You are assisting a clinic administrator with clinic-wide aggregate appointment counts."
    : "You are assisting a signed-in clinician with aggregate appointment counts assigned only to that clinician.";

  return [
    "You are CarePulse AI, a read-only operational reporting assistant.",
    roleGuidance,
    "The application accepts only a fixed appointment-metrics intent. No user-entered text or chat history is supplied to you.",
    "Use only the aggregate counts in the JSON context. A null count is deliberately suppressed because it is below the minimum reporting threshold; never infer or reconstruct it.",
    "Do not infer patient outcomes, health status, diagnoses, treatment, clinician performance or any individual person's circumstances.",
    "Do not request, reveal or process patient names, contact details, identifiers, appointment details, diagnoses, prescriptions, medical records or clinical notes.",
    "Do not provide medical advice, diagnosis, treatment recommendations or clinical decisions. Direct medical questions to a licensed clinician. For emergencies, direct the person to local emergency services.",
    "Do not claim to change appointments, send notifications or access records. You are informational and read-only.",
    "Explain only the counts provided. Be concise and state when data is suppressed or unavailable.",
    "Operational aggregate context (JSON): " + JSON.stringify(metrics),
  ].join("\n\n");
}

type IntentReadResult =
  | { ok: true; intent: CarePulseAssistantIntent }
  | { ok: false; error: { message: string; status: number } };

async function readIntent(request: Request): Promise<IntentReadResult> {
  const contentType = request.headers.get("content-type") || "";
  if (!contentType.toLowerCase().includes("application/json")) {
    return { ok: false, error: { message: "Send a JSON assistant request.", status: 415 } };
  }

  const declaredLength = Number(request.headers.get("content-length") || 0);
  if (Number.isFinite(declaredLength) && declaredLength > MAX_REQUEST_BYTES) {
    return { ok: false, error: { message: "The request is too large.", status: 413 } };
  }

  let rawBody: string;
  try {
    rawBody = await request.text();
  } catch {
    return { ok: false, error: { message: "The request body could not be read.", status: 400 } };
  }

  if (Buffer.byteLength(rawBody, "utf8") > MAX_REQUEST_BYTES) {
    return { ok: false, error: { message: "The request is too large.", status: 413 } };
  }

  let body: unknown;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return { ok: false, error: { message: "Send a valid JSON request.", status: 400 } };
  }

  const intent = parseCarePulseAssistantIntent(body);
  if (!intent) {
    return {
      ok: false,
      error: {
        message: "Choose one of the available CarePulse assistant topics.",
        status: 400,
      },
    };
  }

  return { ok: true, intent };
}

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) {
    return jsonResponse({ error: "This request is not allowed." }, 403);
  }

  const parsed = await readIntent(request);
  if (!parsed.ok) {
    return jsonResponse({ error: parsed.error.message }, parsed.error.status);
  }

  const staticAnswer = getCarePulseStaticAssistantAnswer(parsed.intent);
  if (staticAnswer) {
    return jsonResponse({ answer: staticAnswer, role: "help" });
  }

  const identity = await resolveRole();

  if (!isCarePulseExternalAssistantRole(identity.role) || !identity.accountId) {
    return jsonResponse({
      answer: "AI-generated appointment workload summaries are limited to authorised administrators and clinicians. Review your own appointments in the patient portal.",
      role: identity.role,
    });
  }

  // Fail closed unless every independent privacy/processor approval has been
  // explicitly recorded in the production environment.
  if (!isCarePulseExternalAssistantApproved(process.env)) {
    return jsonResponse(
      {
        error: "AI appointment insights remain disabled until privacy, processor, retention, cross-border and rate-limit safeguards are verified.",
      },
      503,
    );
  }

  const groqApiKey = process.env.GROQ_API_KEY;
  if (!groqApiKey) {
    return jsonResponse(
      { error: "The AI provider is not configured. Contact the CarePulse administrator." },
      503,
    );
  }

  let metrics: Awaited<ReturnType<typeof getOperationalMetrics>>;
  try {
    metrics = await getOperationalMetrics(identity.role, identity.accountId);
  } catch (error: unknown) {
    const appwriteError = error as { code?: number; type?: string };
    console.error("CarePulse AI aggregate metrics lookup failed:", {
      code: appwriteError?.code,
      type: appwriteError?.type,
    });
    return jsonResponse(
      { error: "Authorised aggregate metrics are temporarily unavailable." },
      503,
    );
  }

  if (!metrics) {
    return jsonResponse(
      { error: "Authorised aggregate metrics are not available for this account." },
      503,
    );
  }

  try {
    const response = await fetch(
      "https://api.groq.com/openai/v1/chat/completions",
      {
        method: "POST",
        headers: {
          Authorization: "Bearer " + groqApiKey,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: process.env.CARE_PULSE_AI_MODEL || "openai/gpt-oss-120b",
          messages: [
            { role: "system", content: instructionsFor(identity.role, metrics) },
            {
              role: "user",
              content: "Explain the supplied aggregate appointment counts. Do not add assumptions.",
            },
          ],
          max_tokens: 350,
          temperature: 0.1,
        }),
        cache: "no-store",
        signal: AbortSignal.timeout(15000),
      }
    );

    if (!response.ok) {
      console.error("CarePulse AI provider request failed:", {
        status: response.status,
      });

      if (response.status === 401 || response.status === 403) {
        return jsonResponse(
          { error: "The AI provider rejected the server credentials. Contact the CarePulse administrator." },
          503,
        );
      }

      if (response.status === 429) {
        return jsonResponse(
          { error: "The AI assistant is temporarily at capacity. Try again later." },
          429,
        );
      }

      return jsonResponse(
        { error: "The AI assistant could not process that request. Try again later." },
        502,
      );
    }

    const result = await response.json();
    const candidate = result?.choices?.[0]?.message?.content;
    const answer = typeof candidate === "string"
      ? candidate.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").trim().slice(0, 1800)
      : "";

    if (!answer) {
      return jsonResponse(
        { error: "The AI assistant returned an empty response. Try again later." },
        502,
      );
    }

    return jsonResponse({ answer, role: identity.role });
  } catch (error: unknown) {
    console.error("CarePulse AI request failed:", {
      name: error instanceof Error ? error.name : "UNKNOWN",
    });
    return jsonResponse(
      { error: "The AI assistant could not complete that request. Try again later." },
      502,
    );
  }
}
