import { NextResponse } from "next/server";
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

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const ALLOWED_MIME = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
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

  const contentType = request.headers.get("content-type") || "";
  let organizationId = "";
  let equipmentId = "";
  let customerId = "";
  let imageDataUrl = "";
  let mimeType = "image/jpeg";
  let imageBytes: ArrayBuffer | Uint8Array | null = null;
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
      mimeType =
        (file.type || "image/jpeg").toLowerCase() === "image/jpg"
          ? "image/jpeg"
          : (file.type || "image/jpeg").toLowerCase();
      if (!ALLOWED_MIME.has(mimeType) && !mimeType.startsWith("image/")) {
        return NextResponse.json(
          {
            ok: false,
            reason: "unsupported_type",
            error: "Use a JPEG, PNG, or WebP photo",
          },
          { status: 400 },
        );
      }
      imageBytes = await file.arrayBuffer();
      if (file instanceof File && file.name) filename = file.name;
      imageDataUrl = toDataUrl(imageBytes, mimeType);
    }
  } else {
    let body: JsonBody = {};
    try {
      body = (await request.json()) as JsonBody;
    } catch {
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
    imageBytes = Uint8Array.from(Buffer.from(b64, "base64"));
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

  // Persist plate under visit-photos/{org}/equipment/… for source_photo_path.
  let sourcePhotoPath: string | null = null;
  if (imageBytes) {
    const ext =
      filename.split(".").pop()?.toLowerCase().replace(/[^a-z0-9]/g, "") ||
      (mimeType.includes("png")
        ? "png"
        : mimeType.includes("webp")
          ? "webp"
          : "jpg");
    const id = `plate-${Date.now().toString(36)}`;
    const path = `${membership.organizationId}/equipment/${customerId || "unknown"}/${id}.${ext}`;
    const { error: upErr } = await sb.storage
      .from("visit-photos")
      .upload(path, imageBytes, {
        upsert: true,
        contentType: mimeType || "image/jpeg",
      });
    if (upErr) {
      // Soft-fail storage — still return the vision draft.
      console.error("[data-plate] storage upload failed", upErr.message);
    } else {
      sourcePhotoPath = path;
    }
  }

  const drafted = await draftDataPlate({
    organizationId: membership.organizationId,
    imageDataUrl,
    equipmentId: equipmentId || null,
    customerId: customerId || null,
    createdBy: user.id,
  });

  if (!drafted.ok) {
    return NextResponse.json(
      {
        ok: false,
        reason: drafted.reason,
        error:
          drafted.reason === "empty_plate_fields"
            ? "Could not read manufacturer, model, or serial from this photo"
            : drafted.reason,
        aiRunId: drafted.aiRunId,
        sourcePhotoPath,
      },
      { status: 422 },
    );
  }

  return NextResponse.json({
    ok: true,
    proposal: drafted.proposal,
    aiRunId: drafted.aiRunId,
    model: drafted.model,
    sourcePhotoPath,
    promptVersion: DATA_PLATE_PROMPT_VERSION,
  });
}
