import { z } from "zod";

import {
  BUCKET_ID,
  DATABASE_ID,
  PATIENT_COLLECTION_ID,
  storage,
  tablesDB,
} from "@/lib/appwrite.config";
import { requireAdmin } from "@/lib/auth";
import { createCarePulseAuditEvent } from "@/lib/server/operations";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const patientIdSchema = z.string().trim().min(1).max(36);
const allowedMimeTypes: Record<string, string> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
};

function unavailable(status = 404) {
  return Response.json(
    { error: "This identification document is unavailable." },
    {
      status,
      headers: {
        "Cache-Control": "private, no-store, max-age=0",
        Pragma: "no-cache",
        Expires: "0",
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "no-referrer",
      },
    },
  );
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ patientId: string }> },
) {
  try {
    // This route is intentionally stricter than the patient-directory permission.
    const administrator = await requireAdmin();
    const { patientId: rawPatientId } = await params;
    const parsedPatientId = patientIdSchema.safeParse(rawPatientId);

    if (!parsedPatientId.success || !DATABASE_ID || !PATIENT_COLLECTION_ID || !BUCKET_ID) {
      return unavailable();
    }

    const patientId = parsedPatientId.data;
    const patient = await tablesDB.getRow({
      databaseId: DATABASE_ID,
      tableId: PATIENT_COLLECTION_ID,
      rowId: patientId,
    });

    const fileId = patient.identificationDocumentId;
    if (typeof fileId !== "string" || !fileId.trim() || fileId.length > 36) {
      return unavailable();
    }

    const file = await storage.getFile({
      bucketId: BUCKET_ID,
      fileId,
    });
    const mimeType = String(file.mimeType || "");
    const extension = allowedMimeTypes[mimeType];
    const fileSize = Number(file.sizeOriginal);

    if (!extension || !Number.isFinite(fileSize) || fileSize <= 0 || fileSize > 10 * 1024 * 1024) {
      return unavailable();
    }

    const content = await storage.getFileDownload({
      bucketId: BUCKET_ID,
      fileId,
    });

    const auditRecorded = await createCarePulseAuditEvent({
      actorUserId: administrator.$id,
      actorRole: "admin",
      action: "patient.identification_document.downloaded",
      resourceType: "patient",
      resourceId: patientId,
      patientId,
      summary: "Administrator viewed a patient identification document.",
    });

    if (!auditRecorded) {
      // Do not release an identity document when its access audit cannot be persisted.
      return unavailable(503);
    }

    return new Response(new Uint8Array(content), {
      status: 200,
      headers: {
        "Content-Type": mimeType,
        "Content-Disposition": 'inline; filename="patient-identification-document.' + extension + '"',
        "Cache-Control": "private, no-store, max-age=0",
        Pragma: "no-cache",
        Expires: "0",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
        "Referrer-Policy": "no-referrer",
        "Cross-Origin-Resource-Policy": "same-origin",
      },
    });
  } catch (error: unknown) {
    const appwriteError = error as { code?: number; type?: string };
    console.error("Patient identification document access failed:", {
      code: appwriteError?.code,
      type: appwriteError?.type,
    });
    return unavailable();
  }
}
