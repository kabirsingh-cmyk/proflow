import { NextResponse } from "next/server";
import { enforceOpenAiRateLimit } from "@/lib/api-rate-limit";
import { openAiRouteFailure } from "@/lib/ai/openai-spend-cap";
import { isOpenAiConfigured } from "@/lib/ai/env";
import { loadOrgPriceBookItems } from "@/lib/ai/load-org-price-book";
import { runAiTranscribe } from "@/lib/ai/transcribe";
import {
  draftVoiceWrapup,
  VOICE_WRAPUP_MAX_AUDIO_SECONDS,
} from "@/lib/ai/voice-wrapup";
import {
  parseMembershipRole,
  type MembershipRole,
} from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { isJsonBodyTooLarge, jsonBodyTooLargePayload, readJsonBody } from "@/lib/json-body";

const MAX_AUDIO_BYTES = 8 * 1024 * 1024;

type JsonBody = {
  organizationId?: unknown;
  jobId?: unknown;
  transcript?: unknown;
  audioSeconds?: unknown;
  // Client price-book catalogs are ignored — server loads price_book_items.
  jobContext?: unknown;
};

function asJobContext(raw: unknown): {
  title?: string;
  service?: string;
  billingType?: string;
  existingVisitNotes?: string;
  existingCustomerReportNotes?: string;
} | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Record<string, unknown>;
  return {
    title: typeof row.title === "string" ? row.title : undefined,
    service: typeof row.service === "string" ? row.service : undefined,
    billingType:
      typeof row.billingType === "string" ? row.billingType : undefined,
    existingVisitNotes:
      typeof row.existingVisitNotes === "string"
        ? row.existingVisitNotes
        : undefined,
    existingCustomerReportNotes:
      typeof row.existingCustomerReportNotes === "string"
        ? row.existingCustomerReportNotes
        : undefined,
  };
}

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
 * Field + office: voice (or pasted transcript) → notes + price-book charge drafts.
 * Price book loaded server-side from `price_book_items`. Transcription logged to ai_runs.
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
        error: "Sign in to a workspace to run voice wrap-up",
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
  let jobId = "";
  let transcript = "";
  let audioSeconds: number | null = null;
  let jobContext: ReturnType<typeof asJobContext> = null;
  let audioBlob: Blob | null = null;
  let audioFilename = "wrapup.webm";

  if (contentType.includes("multipart/form-data")) {
    const form = await request.formData();
    organizationId = String(form.get("organizationId") || "").trim();
    jobId = String(form.get("jobId") || "").trim();
    transcript = String(form.get("transcript") || "").trim();
    const secondsRaw = String(form.get("audioSeconds") || "").trim();
    if (secondsRaw) {
      const n = Number.parseFloat(secondsRaw);
      if (Number.isFinite(n)) audioSeconds = n;
    }
    // Client-supplied priceBook intentionally ignored.
    const ctxRaw = String(form.get("jobContext") || "");
    if (ctxRaw) {
      try {
        jobContext = asJobContext(JSON.parse(ctxRaw) as unknown);
      } catch {
        jobContext = null;
      }
    }
    const file = form.get("audio");
    if (file instanceof Blob && file.size > 0) {
      if (file.size > MAX_AUDIO_BYTES) {
        return NextResponse.json(
          {
            ok: false,
            reason: "audio_too_large",
            error: "Audio must be under 8 MB",
          },
          { status: 400 },
        );
      }
      audioBlob = file;
      if (file instanceof File && file.name) {
        audioFilename = file.name;
      }
    }
  } else {
    let body: JsonBody = {};
    try {
      body = (await readJsonBody(request)) as JsonBody;
    } catch (error) {
      if (isJsonBodyTooLarge(error)) {
        return NextResponse.json(jsonBodyTooLargePayload(), { status: 413 });
      }
      body = {};
    }
    organizationId =
      typeof body.organizationId === "string" ? body.organizationId.trim() : "";
    jobId = typeof body.jobId === "string" ? body.jobId.trim() : "";
    transcript =
      typeof body.transcript === "string" ? body.transcript.trim() : "";
    if (
      typeof body.audioSeconds === "number" &&
      Number.isFinite(body.audioSeconds)
    ) {
      audioSeconds = body.audioSeconds;
    }
    jobContext = asJobContext(body.jobContext);
  }

  if (!jobId) {
    return NextResponse.json(
      { ok: false, reason: "job_required", error: "jobId required" },
      { status: 400 },
    );
  }

  if (
    audioSeconds != null &&
    audioSeconds > VOICE_WRAPUP_MAX_AUDIO_SECONDS + 5
  ) {
    return NextResponse.json(
      {
        ok: false,
        reason: "audio_too_long",
        error: `Keep wrap-ups under ${VOICE_WRAPUP_MAX_AUDIO_SECONDS / 60} minutes`,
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

  let transcribeAiRunId: string | null = null;

  if (audioBlob && !transcript) {
    const transcribed = await runAiTranscribe({
      organizationId: membership.organizationId,
      entityType: "job",
      entityId: jobId,
      createdBy: user.id,
      file: audioBlob,
      filename: audioFilename,
      audioSeconds,
    });
    if (!transcribed.ok) {
      const mapped = openAiRouteFailure(
        transcribed.reason,
        transcribed.error || transcribed.reason,
      );
      return NextResponse.json(
        {
          ok: false,
          reason: transcribed.reason,
          error: mapped.error,
          aiRunId: transcribed.aiRunId,
        },
        { status: mapped.status },
      );
    }
    transcript = transcribed.text;
    transcribeAiRunId = transcribed.aiRunId;
    if (audioSeconds == null) {
      audioSeconds = transcribed.audioSeconds;
    }
  }

  if (!transcript) {
    return NextResponse.json(
      {
        ok: false,
        reason: "transcript_required",
        error: "Record audio or paste a transcript",
      },
      { status: 400 },
    );
  }

  const bookLoad = await loadOrgPriceBookItems(
    sb,
    membership.organizationId,
    membership.role,
  );
  if (!bookLoad.ok) {
    return NextResponse.json(
      {
        ok: false,
        reason: "price_book_load_failed",
        error: bookLoad.reason,
      },
      { status: 500 },
    );
  }

  const drafted = await draftVoiceWrapup({
    organizationId: membership.organizationId,
    jobId,
    transcript,
    priceBook: bookLoad.items,
    createdBy: user.id,
    jobContext,
    audioSeconds,
  });

  if (!drafted.ok) {
    const mapped = openAiRouteFailure(drafted.reason, drafted.reason);
    return NextResponse.json(
      {
        ok: false,
        reason: drafted.reason,
        error: mapped.error,
        aiRunId: drafted.aiRunId,
        transcribeAiRunId,
      },
      { status: mapped.status },
    );
  }

  return NextResponse.json({
    ok: true,
    visitNotes: drafted.visitNotes,
    customerReportNotes: drafted.customerReportNotes,
    charges: drafted.charges,
    unmatched: drafted.unmatched,
    transcript: drafted.transcript,
    aiRunId: drafted.aiRunId,
    transcribeAiRunId,
    model: drafted.model,
    audioSeconds: drafted.audioSeconds,
  });
}
