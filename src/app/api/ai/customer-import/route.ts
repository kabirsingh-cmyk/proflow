import { NextResponse } from "next/server";
import { enforceOpenAiRateLimit } from "@/lib/api-rate-limit";
import { openAiRouteFailure } from "@/lib/ai/openai-spend-cap";
import {
  CUSTOMER_IMPORT_PROMPT_VERSION,
  extractCustomersFromDocument,
} from "@/lib/ai/customer-import";
import { isOpenAiConfigured } from "@/lib/ai/env";
import { DOCUMENT_READ_FAILED_MESSAGE } from "@/lib/google/document-ai";
import { isDocumentAiConfigured } from "@/lib/google/document-ai-env";
import {
  isOfficeOrAbove,
  parseMembershipRole,
  type MembershipRole,
} from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { LARGE_JSON_BODY_MAX_BYTES, isJsonBodyTooLarge, jsonBodyTooLargePayload, readJsonBody, readJsonBodyOrEmpty } from "@/lib/json-body";

const MAX_BYTES = 12 * 1024 * 1024;
const ALLOWED_MIME = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/gif",
  "application/pdf",
  "text/plain",
  "text/csv",
]);

type JsonBody = {
  organizationId?: unknown;
  contentBase64?: unknown;
  mimeType?: unknown;
  fileName?: unknown;
};

async function resolveMembership(
  userId: string,
  requestedOrg: string,
): Promise<
  | { ok: true; organizationId: string; role: MembershipRole }
  | { ok: false; status: number; reason: string; error: string }
> {
  const sb = await createClient();
  const { data: memberships, error: memErr } = await sb
    .from("organization_members")
    .select("organization_id, role")
    .eq("user_id", userId);
  if (memErr) {
    return {
      ok: false,
      status: 500,
      reason: "membership_lookup_failed",
      error: memErr.message,
    };
  }
  const parsed: Array<{ organization_id: string; role: MembershipRole }> = [];
  for (const row of memberships ?? []) {
    const role = parseMembershipRole(row.role);
    if (!role) continue;
    parsed.push({ organization_id: row.organization_id as string, role });
  }
  if (!parsed.length) {
    return {
      ok: false,
      status: 401,
      reason: "no_org",
      error: "No workspace membership",
    };
  }
  const pick =
    (requestedOrg
      ? parsed.find((m) => m.organization_id === requestedOrg)
      : null) ?? parsed[0]!;
  return {
    ok: true,
    organizationId: pick.organization_id,
    role: pick.role,
  };
}

/**
 * Office+: photo / PDF / text of a customer list → proposed rows.
 * Propose only — client confirms before addCustomersBulk.
 * Never returns invented demo customers.
 */
export async function POST(request: Request) {
  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      {
        ok: false,
        reason: "supabase_not_configured",
        error: "Sign in to a workspace to import customers from a photo or PDF",
      },
      { status: 503 },
    );
  }

  const sb = await createClient();
  const { data: userData } = await sb.auth.getUser();
  const user = userData?.user;
  if (!user) {
    return NextResponse.json(
      { ok: false, reason: "not_signed_in", error: "Sign in required" },
      { status: 401 },
    );
  }

  const limited = await enforceOpenAiRateLimit();
  if (limited) return limited;

  const contentType = request.headers.get("content-type") || "";
  let organizationId = "";
  let contentBase64 = "";
  let mimeType = "image/jpeg";
  let fileName = "customer-list";

  if (contentType.includes("multipart/form-data")) {
    const form = await request.formData();
    organizationId = String(form.get("organizationId") || "").trim();
    const file = form.get("file") ?? form.get("photo") ?? form.get("image");
    if (file instanceof Blob && file.size > 0) {
      if (file.size > MAX_BYTES) {
        return NextResponse.json(
          {
            ok: false,
            reason: "file_too_large",
            error: "File must be under 12 MB",
          },
          { status: 400 },
        );
      }
      if (file instanceof File && file.name) fileName = file.name;
      mimeType = (file.type || "image/jpeg").toLowerCase();
      if (mimeType === "image/jpg") mimeType = "image/jpeg";
      const bytes = await file.arrayBuffer();
      contentBase64 = Buffer.from(bytes).toString("base64");
    }
  } else {
    let body: JsonBody = {};
    try {
      body = (await readJsonBody(request, LARGE_JSON_BODY_MAX_BYTES)) as JsonBody;
    } catch (error) {
      if (isJsonBodyTooLarge(error)) {
        return NextResponse.json(jsonBodyTooLargePayload(), { status: 413 });
      }
      body = {};
    }
    organizationId =
      typeof body.organizationId === "string" ? body.organizationId.trim() : "";
    contentBase64 =
      typeof body.contentBase64 === "string" ? body.contentBase64.trim() : "";
    mimeType =
      typeof body.mimeType === "string" && body.mimeType.trim()
        ? body.mimeType.trim().toLowerCase()
        : "image/jpeg";
    if (mimeType === "image/jpg") mimeType = "image/jpeg";
    fileName =
      typeof body.fileName === "string" && body.fileName.trim()
        ? body.fileName.trim()
        : fileName;
  }

  if (!contentBase64) {
    return NextResponse.json(
      {
        ok: false,
        reason: "file_required",
        error: "Photo, PDF, or text file required",
      },
      { status: 400 },
    );
  }

  if (contentBase64.length > 16_000_000) {
    return NextResponse.json(
      {
        ok: false,
        reason: "file_too_large",
        error: "File must be under 12 MB",
      },
      { status: 413 },
    );
  }

  if (
    mimeType === "image/heic" ||
    mimeType === "image/heif" ||
    /\.heic$/i.test(fileName) ||
    /\.heif$/i.test(fileName)
  ) {
    return NextResponse.json(
      {
        ok: false,
        reason: "unsupported_type",
        error:
          "HEIC/HEIF is not supported for list import. Use JPEG, PNG, WebP, GIF, PDF, or TXT.",
      },
      { status: 400 },
    );
  }

  if (!ALLOWED_MIME.has(mimeType)) {
    return NextResponse.json(
      {
        ok: false,
        reason: "unsupported_type",
        error: "Use a JPEG, PNG, WebP, GIF, PDF, TXT, or CSV file",
      },
      { status: 400 },
    );
  }

  const membership = await resolveMembership(user.id, organizationId);
  if (!membership.ok) {
    return NextResponse.json(
      {
        ok: false,
        reason: membership.reason,
        error: membership.error,
      },
      { status: membership.status },
    );
  }

  if (!isOfficeOrAbove(membership.role)) {
    return NextResponse.json(
      { ok: false, reason: "forbidden", error: "Office role required" },
      { status: 403 },
    );
  }

  if (!isOpenAiConfigured()) {
    return NextResponse.json(
      {
        ok: false,
        reason: "openai_key_missing",
        error: "Customer import AI is not configured",
      },
      { status: 503 },
    );
  }

  try {
    const extracted = await extractCustomersFromDocument({
      organizationId: membership.organizationId,
      contentBase64,
      mimeType,
      fileName,
      createdBy: user.id,
    });

    if (!extracted.ok) {
      const fallbackError =
        extracted.error ||
        (extracted.reason === "empty_customer_rows"
          ? "Could not find customer names in this file"
          : extracted.reason === "document_read_failed"
            ? DOCUMENT_READ_FAILED_MESSAGE
            : extracted.reason === "unsupported_type"
              ? "Use a JPEG, PNG, WebP, GIF, PDF, TXT, or CSV file"
              : extracted.reason === "openai_key_missing"
                ? "Customer import AI is not configured"
                : extracted.reason);
      const fallbackStatus =
        extracted.reason === "openai_key_missing" ? 503 : 422;
      const mapped = openAiRouteFailure(
        extracted.reason,
        fallbackError,
        fallbackStatus,
      );
      const error = mapped.error;
      const status = mapped.status;
      return NextResponse.json(
        {
          ok: false,
          reason: extracted.reason,
          error,
          aiRunId: extracted.aiRunId,
        },
        { status },
      );
    }

    // Belt: never surface demo invents even if a future path sets mode=demo.
    if (extracted.mode === "demo") {
      return NextResponse.json(
        {
          ok: false,
          reason: "demo_blocked",
          error: DOCUMENT_READ_FAILED_MESSAGE,
        },
        { status: 422 },
      );
    }

    return NextResponse.json({
      ok: true,
      rows: extracted.rows,
      mode: extracted.mode,
      ocrMode: extracted.ocrMode ?? null,
      warning: extracted.warning ?? null,
      aiRunId: extracted.aiRunId,
      model: extracted.model,
      promptVersion: CUSTOMER_IMPORT_PROMPT_VERSION,
      configured: {
        openai: isOpenAiConfigured(),
        documentAi: isDocumentAiConfigured(),
      },
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Customer import extract failed";
    if (message === DOCUMENT_READ_FAILED_MESSAGE) {
      return NextResponse.json(
        {
          ok: false,
          reason: "document_read_failed",
          error: DOCUMENT_READ_FAILED_MESSAGE,
        },
        { status: 422 },
      );
    }
    const status = /\b403\b|PERMISSION_DENIED/i.test(message) ? 403 : 502;
    return NextResponse.json({ ok: false, error: message }, { status });
  }
}
