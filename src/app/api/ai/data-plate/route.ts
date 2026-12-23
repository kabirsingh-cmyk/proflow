import { NextResponse } from "next/server";
import { enforceOpenAiRateLimit } from "@/lib/api-rate-limit";
import { openAiRouteFailure } from "@/lib/ai/openai-spend-cap";
import {
  DATA_PLATE_PROMPT_VERSION,
  draftDataPlate,
} from "@/lib/ai/data-plate";
import { isOpenAiConfigured } from "@/lib/ai/env";
import {
  parseMembershipRole,
  type MembershipRole,
} from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { LARGE_JSON_BODY_MAX_BYTES, isJsonBodyTooLarge, jsonBodyTooLargePayload, readJsonBody, readJsonBodyOrEmpty } from "@/lib/json-body";

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
/** OpenAI vision accepts these only — HEIC/HEIF rejected (iPhone must convert). */
const ALLOWED_MIME = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/gif",
]);

type JsonBody = {
  organizationId?: unknown;
  equipmentId?: unknown;
  customerId?: unknown;
  contentBase64?: unknown;
  mimeType?: unknown;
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

function toDataUrl(bytes: ArrayBuffer, mimeType: string): string {
  const b64 = Buffer.from(bytes).toString("base64");
  return `data:${mimeType};base64,${b64}`;
}

/**
 * Field + office: data-plate photo → proposed equipment fields.
 * Propose only — client confirms/edits before upserting equipment.
 */
export async function POST(request: Request) {
  if (!isOpenAiConfigured()) {
    return NextResponse.json(
      {
        ok: false,
        reason: "openai_key_missing",
        error: "OPENAI_API_KEY is not configured",
      },
      { status: 503 },
    );
  }

  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      {
        ok: false,
        reason: "supabase_not_configured",
        error: "Sign in to a workspace to read a data plate",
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
  let equipmentId = "";
  let customerId = "";
  let imageDataUrl = "";
  let mimeType = "image/jpeg";
  let filename = "plate.jpg";

  if (contentType.includes("multipart/form-data")) {
    const form = await request.formData();
    organizationId = String(form.get("organizationId") || "").trim();
    equipmentId = String(form.get("equipmentId") || "").trim();
    customerId = String(form.get("customerId") || "").trim();
    const file = form.get("photo") ?? form.get("image");
    if (file instanceof Blob && file.size > 0) {
      if (file.size > MAX_IMAGE_BYTES) {
        return NextResponse.json(
          {
            ok: false,
            reason: "image_too_large",
            error: "Photo must be under 8 MB",
          },
          { status: 400 },
        );
      }
      if (file instanceof File && file.name) filename = file.name;
      mimeType =
        (file.type || "image/jpeg").toLowerCase() === "image/jpg"
          ? "image/jpeg"
          : (file.type || "image/jpeg").toLowerCase();
      if (
        mimeType === "image/heic" ||
        mimeType === "image/heif" ||
        /\.heic$/i.test(filename) ||
        /\.heif$/i.test(filename)
      ) {
        return NextResponse.json(
          {
            ok: false,
            reason: "unsupported_type",
            error:
              "HEIC/HEIF is not supported for plate reads. Use JPEG, PNG, WebP, or GIF.",
          },
          { status: 400 },
        );
      }
      if (!ALLOWED_MIME.has(mimeType)) {
        return NextResponse.json(
          {
            ok: false,
            reason: "unsupported_type",
            error: "Use a JPEG, PNG, WebP, or GIF photo",
          },
          { status: 400 },
        );
      }
      const bytes = await file.arrayBuffer();
      imageDataUrl = toDataUrl(bytes, mimeType);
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
    equipmentId =
      typeof body.equipmentId === "string" ? body.equipmentId.trim() : "";
    customerId =
      typeof body.customerId === "string" ? body.customerId.trim() : "";
    const b64 =
      typeof body.contentBase64 === "string" ? body.contentBase64.trim() : "";
    mimeType =
      typeof body.mimeType === "string" && body.mimeType.trim()
        ? body.mimeType.trim().toLowerCase()
        : "image/jpeg";
    if (mimeType === "image/jpg") mimeType = "image/jpeg";
    if (
      mimeType === "image/heic" ||
      mimeType === "image/heif" ||
      !ALLOWED_MIME.has(mimeType)
    ) {
      return NextResponse.json(
        {
          ok: false,
          reason: "unsupported_type",
          error:
            mimeType === "image/heic" || mimeType === "image/heif"
              ? "HEIC/HEIF is not supported for plate reads. Use JPEG, PNG, WebP, or GIF."
              : "Use a JPEG, PNG, WebP, or GIF photo",
        },
        { status: 400 },
      );
    }
    if (!b64) {
      return NextResponse.json(
        {
          ok: false,
          reason: "photo_required",
          error: "Plate photo required",
        },
        { status: 400 },
      );
    }
    if (b64.length > 11_000_000) {
      return NextResponse.json(
        {
          ok: false,
          reason: "image_too_large",
          error: "Photo must be under 8 MB",
        },
        { status: 413 },
      );
    }
    imageDataUrl = `data:${mimeType};base64,${b64}`;
  }

  if (!imageDataUrl) {
    return NextResponse.json(
      {
        ok: false,
        reason: "photo_required",
        error: "Plate photo required",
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

  // Propose only — do not upload to visit-photos here (orphans on cancel).
  // Client uploads on Confirm via uploadEquipmentPlatePhoto.
  const drafted = await draftDataPlate({
    organizationId: membership.organizationId,
    imageDataUrl,
    equipmentId: equipmentId || null,
    customerId: customerId || null,
    createdBy: user.id,
  });

  if (!drafted.ok) {
    const mapped = openAiRouteFailure(
      drafted.reason,
      drafted.reason === "empty_plate_fields"
        ? "Could not read manufacturer, model, or serial from this photo"
        : drafted.reason,
    );
    return NextResponse.json(
      {
        ok: false,
        reason: drafted.reason,
        error: mapped.error,
        aiRunId: drafted.aiRunId,
        sourcePhotoPath: null,
      },
      { status: mapped.status },
    );
  }

  return NextResponse.json({
    ok: true,
    proposal: drafted.proposal,
    aiRunId: drafted.aiRunId,
    model: drafted.model,
    sourcePhotoPath: null,
    promptVersion: DATA_PLATE_PROMPT_VERSION,
  });
}
