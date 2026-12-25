import { NextResponse } from "next/server";
import {
  PHOTO_LINK_MAX_BYTES,
  PHOTO_LINK_MAX_FILES,
  PHOTO_LINK_MAX_NOTE,
  PHOTO_LINK_MAX_TOTAL,
  PHOTO_LINK_MIME_TYPES,
  extensionForPhoto,
  normalizePhotoMime,
  parseCustomerPhotos,
  photoLinkIsOpen,
  photosSafeToSign,
  siteAddressLine,
  type CustomerAssessmentPhoto,
  type PhotoLinkPublicView,
} from "@/lib/assessment-photo-link";
import { PHOTO_LINK_RATE_LIMIT } from "@/lib/rate-limit";
import { consumeSharedRateLimit } from "@/lib/shared-rate-limit";
import { createAdminClient } from "@/lib/supabase/admin";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { createPublicClient } from "@/lib/supabase/public";

type AssessmentRow = {
  id: string;
  organization_id: string;
  site_id: string;
  status: string;
  photo_question: string;
  photo_link_token: string | null;
  photo_link_created_at: string | null;
  customer_photos?: unknown;
  customer_reply?: unknown;
};

function json(status: number, body: Record<string, unknown>) {
  return NextResponse.json(body, { status });
}

function unavailable() {
  return json(404, {
    ok: false,
    reason: "unavailable",
    error: "This photo link is invalid or no longer accepting photos.",
  });
}

async function loadOpenAssessment(id: string, token: string) {
  const admin = createAdminClient();
  if (!admin) {
    return {
      error: json(503, {
        ok: false,
        reason: "not_configured",
        error: "This photo link cannot be opened right now.",
      }),
    };
  }

  const { data, error } = await admin
    .from("assessments")
    .select(
      "id, organization_id, site_id, status, photo_question, photo_link_token, photo_link_created_at, customer_photos, customer_reply",
    )
    .eq("id", id)
    .maybeSingle();

  if (error) {
    const missingColumn = /customer_photos|customer_reply|schema cache|does not exist/i.test(
      error.message,
    );
    if (!missingColumn) {
      return {
        error: json(500, {
          ok: false,
          reason: "lookup_failed",
          error: "This photo link cannot be opened right now.",
        }),
      };
    }
    const retry = await admin
      .from("assessments")
      .select(
        "id, organization_id, site_id, status, photo_question, photo_link_token, photo_link_created_at",
      )
      .eq("id", id)
      .maybeSingle();
    if (retry.error || !retry.data) {
      return { error: unavailable() };
    }
    const row = retry.data as AssessmentRow;
    if (!photoLinkIsOpen({
      status: row.status,
      photoLinkToken: row.photo_link_token,
      token,
      createdAt: row.photo_link_created_at,
    })) {
      return { error: unavailable() };
    }
    return { admin, row, photosReady: false };
  }

  if (!data) return { error: unavailable() };
  const row = data as AssessmentRow;
  if (
    !photoLinkIsOpen({
      status: row.status,
      photoLinkToken: row.photo_link_token,
      token,
      createdAt: row.photo_link_created_at,
    })
  ) {
    return { error: unavailable() };
  }
  return { admin, row, photosReady: true };
}

async function publicView(
  admin: NonNullable<ReturnType<typeof createAdminClient>>,
  row: AssessmentRow,
): Promise<PhotoLinkPublicView> {
  const [{ data: org }, { data: site }] = await Promise.all([
    admin
      .from("organizations")
      .select("name, settings")
      .eq("id", row.organization_id)
      .maybeSingle(),
    row.site_id
      ? admin
          .from("sites")
          .select("line1, line2, city, state, zip")
          .eq("id", row.site_id)
          .eq("organization_id", row.organization_id)
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  const settings =
    org?.settings && typeof org.settings === "object"
      ? (org.settings as Record<string, unknown>)
      : null;
  const businessName =
    (typeof settings?.businessName === "string" && settings.businessName.trim()) ||
    (typeof org?.name === "string" && org.name.trim()) ||
    "Your contractor";

  const stored = photosSafeToSign(
    parseCustomerPhotos(row.customer_photos),
    row.organization_id,
    row.id,
  );
  const photos = await Promise.all(
    stored.map(async (photo) => {
      const { data } = await admin.storage
        .from("visit-photos")
        .createSignedUrl(photo.path, 60 * 60);
      return {
        id: photo.id,
        label: photo.label,
        url: data?.signedUrl ?? null,
      };
    }),
  );

  return {
    businessName,
    photoQuestion: row.photo_question.trim() || "Please send a few photos of the property.",
    siteAddress: siteAddressLine(site),
    askedAt: row.photo_link_created_at,
    photos,
    reply: typeof row.customer_reply === "string" ? row.customer_reply : "",
  };
}

async function viewFromRpc(id: string, token: string) {
  const sb = createPublicClient();
  if (!sb) {
    return json(503, {
      ok: false,
      reason: "not_configured",
      error: "This photo link cannot be opened right now.",
    });
  }
  const { data, error } = await sb.rpc("get_assessment_photo_link", {
    p_id: id,
    p_token: token,
  });
  if (error) {
    return json(503, {
      ok: false,
      reason: "lookup_failed",
      error: "This photo link cannot be opened right now.",
    });
  }
  if (!data || typeof data !== "object") return unavailable();
  const row = data as Record<string, unknown>;
  const photos = parseCustomerPhotos(row.photos).map((photo) => ({
    id: photo.id,
    label: photo.label,
    url: null as string | null,
  }));
  const view: PhotoLinkPublicView = {
    businessName:
      typeof row.businessName === "string" && row.businessName.trim()
        ? row.businessName
        : "Your contractor",
    photoQuestion:
      typeof row.photoQuestion === "string" && row.photoQuestion.trim()
        ? row.photoQuestion
        : "Please send a few photos of the property.",
    siteAddress: typeof row.siteAddress === "string" ? row.siteAddress : null,
    askedAt: typeof row.askedAt === "string" ? row.askedAt : null,
    photos,
    reply: typeof row.reply === "string" ? row.reply : "",
  };
  return json(200, { ok: true, request: view });
}

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  if (!isSupabaseConfigured()) {
    return json(503, {
      ok: false,
      reason: "not_configured",
      error: "This photo link cannot be opened right now.",
    });
  }
  const { id } = await context.params;
  const token = new URL(request.url).searchParams.get("t")?.trim() || "";
  if (!id || !token) return unavailable();

  if (!createAdminClient()) {
    return viewFromRpc(id, token);
  }

  const loaded = await loadOpenAssessment(id, token);
  if ("error" in loaded && loaded.error) return loaded.error;
  const view = await publicView(loaded.admin, loaded.row);
  return json(200, { ok: true, request: view });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  if (!isSupabaseConfigured()) {
    return json(503, {
      ok: false,
      reason: "not_configured",
      error: "This photo link cannot accept photos right now.",
    });
  }

  const { id } = await context.params;
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const ip = forwarded || request.headers.get("x-real-ip") || "unknown";
  const limited = await consumeSharedRateLimit({
    key: `photo-link:${id}:${ip}`,
    limit: PHOTO_LINK_RATE_LIMIT.limit,
    windowMs: PHOTO_LINK_RATE_LIMIT.windowMs,
    admin: createAdminClient(),
  });
  if (!limited.ok) {
    return NextResponse.json(
      {
        ok: false,
        reason: "rate_limited",
        error: "Too many requests. Try again shortly.",
      },
      { status: 429, headers: { "Retry-After": String(limited.retryAfterSec) } },
    );
  }
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return json(400, {
      ok: false,
      reason: "invalid_form",
      error: "Add a photo or a note first.",
    });
  }

  const token = String(form.get("t") || "").trim();
  const note = String(form.get("note") || "").trim();
  if (!id || !token) return unavailable();
  if (note.length > PHOTO_LINK_MAX_NOTE) {
    return json(400, {
      ok: false,
      reason: "note_too_long",
      error: "Notes can be 2000 characters or fewer.",
    });
  }

  const files = form
    .getAll("photos")
    .filter((item): item is File => item instanceof File && item.size > 0);
  if (files.length === 0 && !note) {
    return json(400, {
      ok: false,
      reason: "empty",
      error: "Add a photo or a note first.",
    });
  }
  if (files.length > PHOTO_LINK_MAX_FILES) {
    return json(400, {
      ok: false,
      reason: "too_many",
      error: "You can add up to 10 photos per submission.",
    });
  }

  const loaded = await loadOpenAssessment(id, token);
  if ("error" in loaded && loaded.error) return loaded.error;
  if (!loaded.photosReady) {
    return json(503, {
      ok: false,
      reason: "photos_not_ready",
      error: "This photo link cannot accept photos right now.",
    });
  }

  const existing = parseCustomerPhotos(loaded.row.customer_photos);
  if (existing.length + files.length > PHOTO_LINK_MAX_TOTAL) {
    return json(400, {
      ok: false,
      reason: "cap",
      error: "This assessment can no longer accept more photos.",
    });
  }

  const uploaded: CustomerAssessmentPhoto[] = [];
  for (const file of files) {
    const mime = normalizePhotoMime(file.name, file.type || "");
    if (!PHOTO_LINK_MIME_TYPES.has(mime)) {
      return json(400, {
        ok: false,
        reason: "wrong_type",
        error: "Photos must be images (JPEG, PNG, WebP, or HEIC).",
      });
    }
    if (file.size > PHOTO_LINK_MAX_BYTES) {
      return json(400, {
        ok: false,
        reason: "too_large",
        error: "Each photo must be 10 MB or smaller.",
      });
    }

    const photoId = `pho_${crypto.randomUUID().replace(/-/g, "")}`;
    const ext = extensionForPhoto(file.name, mime);
    const path = `${loaded.row.organization_id}/assessments/${loaded.row.id}/${photoId}.${ext}`;
    const buffer = Buffer.from(await file.arrayBuffer());
    const { error: uploadError } = await loaded.admin.storage
      .from("visit-photos")
      .upload(path, buffer, { contentType: mime, upsert: false });
    if (uploadError) {
      return json(500, {
        ok: false,
        reason: "upload_failed",
        error: "A photo didn't upload. Try again.",
      });
    }
    uploaded.push({
      id: photoId,
      label: file.name || "Photo",
      createdAt: new Date().toISOString(),
      path,
    });
  }

  const dropUploaded = async () => {
    if (uploaded.length === 0) return;
    await loaded.admin.storage
      .from("visit-photos")
      .remove(uploaded.map((photo) => photo.path));
  };

  const { data: saved, error: saveError } = await loaded.admin.rpc(
    "append_assessment_photo_link",
    {
      p_id: loaded.row.id,
      p_token: token,
      p_items: uploaded.map((photo) => ({
        id: photo.id,
        label: photo.label,
        createdAt: photo.createdAt,
        path: photo.path,
      })),
      p_note: note,
    },
  );

  if (saveError || !saved || typeof saved !== "object") {
    await dropUploaded();
    const missingFn = /append_assessment_photo_link|schema cache|does not exist/i.test(
      saveError?.message || "",
    );
    return json(503, {
      ok: false,
      reason: missingFn ? "photos_not_ready" : "save_failed",
      error: "This photo link cannot accept photos right now.",
    });
  }

  const result = saved as {
    ok?: unknown;
    reason?: unknown;
    photos?: unknown;
    reply?: unknown;
  };
  if (result.ok !== true) {
    await dropUploaded();
    if (result.reason === "cap") {
      return json(400, {
        ok: false,
        reason: "cap",
        error: "This assessment can no longer accept more photos.",
      });
    }
    if (result.reason === "note_too_long") {
      return json(400, {
        ok: false,
        reason: "note_too_long",
        error: "Notes can be 2000 characters or fewer.",
      });
    }
    if (result.reason === "unavailable") return unavailable();
    return json(400, {
      ok: false,
      reason: "save_failed",
      error: "This photo link cannot accept photos right now.",
    });
  }

  const view = await publicView(loaded.admin, {
    ...loaded.row,
    customer_photos: result.photos,
    customer_reply: result.reply,
  });
  return json(200, { ok: true, request: view });
}
