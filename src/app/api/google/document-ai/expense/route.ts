import { NextResponse } from "next/server";
import { enforceGoogleRateLimit } from "@/lib/api-rate-limit";
import { parseExpenseReceipt } from "@/lib/google/document-ai";
import { isDocumentAiConfigured } from "@/lib/google/document-ai-env";
import { LARGE_JSON_BODY_MAX_BYTES, isJsonBodyTooLarge, jsonBodyTooLargePayload, readJsonBody, readJsonBodyOrEmpty } from "@/lib/json-body";

type Body = {
  contentBase64?: string;
  mimeType?: string;
  fileName?: string;
};

export async function POST(request: Request) {
  const limited = await enforceGoogleRateLimit();
  if (limited) return limited;

  let body: Body = {};
  try {
    body = (await readJsonBody(request, LARGE_JSON_BODY_MAX_BYTES)) as Body;
  } catch (error) {
    if (isJsonBodyTooLarge(error)) {
      return NextResponse.json(jsonBodyTooLargePayload(), { status: 413 });
    }
    return NextResponse.json({ ok: false, error: "Invalid JSON" }, { status: 400 });
  }

  const contentBase64 = (body.contentBase64 || "").trim();
  if (!contentBase64) {
    return NextResponse.json(
      { ok: false, error: "contentBase64 is required" },
      { status: 400 },
    );
  }

  // Soft size guard (~8MB base64 ≈ 6MB binary) — Document AI also has limits.
  if (contentBase64.length > 11_000_000) {
    return NextResponse.json(
      { ok: false, error: "Receipt image is too large (max ~8MB)" },
      { status: 413 },
    );
  }

  const mimeType = (body.mimeType || "image/jpeg").trim() || "image/jpeg";
  if (!mimeType.startsWith("image/") && mimeType !== "application/pdf") {
    return NextResponse.json(
      { ok: false, error: "Only image or PDF receipts are supported" },
      { status: 400 },
    );
  }

  try {
    const parsed = await parseExpenseReceipt({
      contentBase64,
      mimeType,
      fileName: body.fileName,
    });

    return NextResponse.json({
      ok: true,
      configured: isDocumentAiConfigured(),
      ...parsed,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Document AI expense parse failed";
    const status = /\b403\b|PERMISSION_DENIED/i.test(message) ? 403 : 502;
    return NextResponse.json({ ok: false, error: message }, { status });
  }
}
