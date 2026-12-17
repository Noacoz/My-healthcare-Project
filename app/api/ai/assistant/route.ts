import { Query } from "node-appwrite";

import {
  APPOINTMENT_COLLECTION_ID,
  DATABASE_ID,
  DOCTOR_COLLECTION_ID,
  tablesDB,
} from "@/lib/appwrite.config";
import { requireAdmin, requireDoctor, requirePatient } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type AssistantRole = "admin" | "doctor" | "patient" | "visitor";
type ChatMessage = { role: "user" | "assistant"; content: string };

const APPOINTMENT_STATUSES = [
  "pending",
  "scheduled",
  "completed",
  "no_show",
  "cancelled",
] as const;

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
  } catch {}

  return { role: "visitor" };
}

async function getOperationalMetrics(role: AssistantRole, accountId: string) {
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
  } else if (role === "patient") {
    scopeQueries = [Query.equal("userId", [accountId])];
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

  const statusCounts = Object.fromEntries(
    APPOINTMENT_STATUSES.map((status, index) => [
      status,
      statusResults[index].total,
    ])
  );
  const knownStatusTotal = Object.values(statusCounts).reduce(
    (sum, count) => sum + Number(count),
    0
  );

  return {
    totalAppointments: totalResult.total,
    statusCounts,
    otherStatusCount: Math.max(0, totalResult.total - knownStatusTotal),
    scope:
      role === "admin"
        ? "all clinic appointments"
        : role === "doctor"
          ? "appointments assigned to the signed-in doctor"
          : "appointments belonging to the signed-in patient",
    coverage:
      "Counts come from Appwrite filtered totals, not the dashboard's recent-record display samples.",
  };
}

function validMessages(value: unknown): ChatMessage[] | null {
  if (!Array.isArray(value) || value.length < 1 || value.length > 8) {
    return null;
  }

  const messages: ChatMessage[] = [];
  let totalCharacters = 0;

  for (const item of value) {
    if (
      !item ||
      typeof item !== "object" ||
      !["user", "assistant"].includes((item as ChatMessage).role) ||
      typeof (item as ChatMessage).content !== "string"
    ) {
      return null;
    }

    const content = (item as ChatMessage).content.trim();
    if (!content || content.length > 1200) return null;

    totalCharacters += content.length;
    if (totalCharacters > 5000) return null;

    messages.push({
      role: (item as ChatMessage).role,
      content,
    });
  }

  if (messages[messages.length - 1]?.role !== "user") return null;
  return messages;
}

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return Response.json(body, {
    status,
    headers: {
      "Cache-Control": "private, no-store, max-age=0",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

function instructionsFor(role: AssistantRole, metrics: unknown) {
  const roleGuidance = {
    admin:
      "You are assisting a clinic administrator. Help interpret clinic-wide operational appointment metrics and explain workflow or reporting concepts.",
    doctor:
      "You are assisting a signed-in clinician. Help interpret only that clinician's aggregate appointment workload and explain CarePulse workflows. Never reveal or infer another clinician's or patient's information.",
    patient:
      "You are assisting a patient using the CarePulse portal. Explain portal features, appointment statuses, and how to contact their clinic. Do not disclose information about other patients or staff.",
    visitor:
      "You are answering general questions about CarePulse for a visitor. Explain public product features only. Do not imply that you can access an account or private records.",
  }[role];

  return [
    "You are CarePulse AI, an operational and patient-portal assistant inside a healthcare management application.",
    roleGuidance,
    "Use only the operational metrics included below. If metrics are unavailable, say so. Never invent counts, trends, appointments, policies, or capabilities.",
    "The metrics are aggregate counts only. Do not ask for, expose, infer, or process patient names, contact details, identification numbers, diagnoses, prescriptions, medical records, or clinical notes.",
    "You are not a medical professional and must not diagnose, recommend treatment, interpret symptoms, prescribe medication, or make clinical decisions. Direct medical questions to the patient's licensed clinician. For emergencies, tell the person to contact local emergency services immediately.",
    "Do not make appointment changes, send notifications, access records, or claim to have performed actions. You are read-only and informational.",
    "Be clear, practical, concise, and transparent about the limits of the available data.",
    "Operational context (JSON): " + JSON.stringify(metrics ?? { available: false }),
  ].join("\n\n");
}

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) {
    return jsonResponse({ error: "This request is not allowed." }, 403);
  }

  // External model processing is disabled by default for this clinical application.
  // It must be explicitly enabled only after privacy, consent and processor reviews.
  if (process.env.CAREPULSE_EXTERNAL_AI_ENABLED !== "true") {
    return jsonResponse(
      { error: "The CarePulse assistant is temporarily unavailable while privacy safeguards are being reviewed." },
      503
    );
  }

  const contentLength = Number(request.headers.get("content-length") || 0);
  if (contentLength > 12000) {
    return jsonResponse({ error: "The message is too large." }, 413);
  }

  const identity = await resolveRole();
  const body = await request.json().catch(() => null);
  const messages = validMessages(body?.messages);

  if (!messages) {
    return jsonResponse(
      { error: "Send a valid message of up to 1,200 characters." },
      400
    );
  }

  const groqApiKey = process.env.GROQ_API_KEY;

  if (!groqApiKey) {
    return jsonResponse(
      { error: "The AI assistant is not configured yet. Please contact the CarePulse administrator." },
      503
    );
  }

  let metrics: unknown = null;
  if (
    identity.accountId &&
    ["admin", "doctor", "patient"].includes(identity.role)
  ) {
    try {
      metrics = await getOperationalMetrics(
        identity.role,
        identity.accountId
      );
    } catch (error: unknown) {
      const appwriteError = error as { code?: number; type?: string };
      console.error("CarePulse AI metrics lookup failed:", {
        code: appwriteError?.code,
        type: appwriteError?.type,
      });
    }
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
            ...messages,
          ],
          max_tokens: 650,
          temperature: 0.2,
        }),
        cache: "no-store",
        signal: AbortSignal.timeout(25000),
      }
    );

    if (!response.ok) {
      console.error("CarePulse AI Gateway request failed:", {
        status: response.status,
      });

      if (response.status === 401 || response.status === 403) {
        return jsonResponse(
          { error: "The AI provider rejected the server credentials. Please contact the CarePulse administrator." },
          503
        );
      }

      if (response.status === 429) {
        return jsonResponse(
          { error: "The AI assistant is temporarily at capacity. Please wait a moment and try again." },
          429
        );
      }

      return jsonResponse(
        { error: "The AI assistant could not process that request. Please try again." },
        502
      );
    }

    const result = await response.json();
    const answer = result?.choices?.[0]?.message?.content;

    if (typeof answer !== "string" || !answer.trim()) {
      return jsonResponse(
        { error: "The AI assistant returned an empty response. Please try again." },
        502
      );
    }

    return jsonResponse({ answer: answer.trim(), role: identity.role });
  } catch (error: unknown) {
    console.error("CarePulse AI request failed:", {
      name: error instanceof Error ? error.name : "UNKNOWN",
    });
    return jsonResponse(
      { error: "The AI assistant could not complete that request. Please try again." },
      502
    );
  }
}
