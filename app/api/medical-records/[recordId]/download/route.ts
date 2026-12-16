import { getMedicalRecordForDownload } from "@/lib/actions/clinical.actions";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function safeDownloadName(value: string) {
  return value
    .replace(/[\r\n"]/g, "_")
    .replace(/[^a-zA-Z0-9._-]/g, "_")
    .slice(-150) || "medical-record";
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ recordId: string }> }
) {
  try {
    const { recordId } = await params;
    const file = await getMedicalRecordForDownload(recordId);
    const name = safeDownloadName(file.fileName);

    return new Response(new Uint8Array(file.content), {
      status: 200,
      headers: {
        "Content-Type": file.mimeType,
        "Content-Disposition": "attachment; filename=\"" + name + "\"",
        "Cache-Control": "private, no-store, max-age=0",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
      },
    });
  } catch {
    return Response.json(
      { error: "This medical record is unavailable." },
      {
        status: 404,
        headers: {
          "Cache-Control": "private, no-store, max-age=0",
          "X-Content-Type-Options": "nosniff",
        },
      }
    );
  }
}
