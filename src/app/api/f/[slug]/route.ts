import { NextResponse } from "next/server";
import {
  findContactFormOrg,
  parseContactFormBody,
  submitContactFormRequest,
} from "@/lib/contact-form-server";
import { isJsonBodyTooLarge, jsonBodyTooLargePayload, readJsonBody } from "@/lib/json-body";
import { CONTACT_FORM_RATE_LIMIT } from "@/lib/rate-limit";
import { consumeSharedRateLimit } from "@/lib/shared-rate-limit";
import { createAdminClient } from "@/lib/supabase/admin";

function json(status: number, body: Record<string, unknown>) {
  return NextResponse.json(body, { status });
}

async function slugParam(params: Promise<{ slug: string }>) {
  const { slug } = await params;
  return slug;
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ slug: string }> },
) {
  const sb = createAdminClient();
  if (!sb) return json(503, { ok: false, error: "Form is unavailable." });
  const org = await findContactFormOrg(sb, await slugParam(context.params));
  if (!org || !org.settings.contactFormEnabled) {
    return json(404, { ok: false, error: "Form not available." });
  }
  return json(200, {
    ok: true,
    businessName: org.settings.businessName || org.name,
    buttonColor: org.settings.contactFormButtonColor,
  });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ slug: string }> },
) {
  const slug = await slugParam(context.params);
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const ip = forwarded || request.headers.get("x-real-ip") || "unknown";
  const admin = createAdminClient();
  const limited = await consumeSharedRateLimit({
    key: `contact-form:${slug.trim().toLowerCase()}:${ip}`,
    limit: CONTACT_FORM_RATE_LIMIT.limit,
    windowMs: CONTACT_FORM_RATE_LIMIT.windowMs,
    admin,
  });
  if (!limited.ok) {
    return NextResponse.json(
      { ok: false, error: "Too many requests. Try again shortly." },
      { status: 429, headers: { "Retry-After": String(limited.retryAfterSec) } },
    );
  }
  const sb = admin;
  if (!sb) return json(503, { ok: false, error: "Form is unavailable." });
  const org = await findContactFormOrg(sb, slug);
  if (!org || !org.settings.contactFormEnabled) {
    return json(404, { ok: false, error: "Form not available." });
  }
  let body: unknown;
  try {
    body = await readJsonBody(request);
  } catch (error) {
    if (isJsonBodyTooLarge(error)) {
      return NextResponse.json(jsonBodyTooLargePayload(), { status: 413 });
    }
    return json(400, { ok: false, error: "Enter your request." });
  }
  const parsed = parseContactFormBody(body);
  if ("error" in parsed) return json(400, { ok: false, error: parsed.error });
  try {
    const saved = await submitContactFormRequest(sb, org, parsed);
    return json(200, { ok: true, requestId: saved.requestId });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not save the request.";
    if (/requests|schema cache|does not exist/i.test(message)) {
      return json(503, { ok: false, error: "Requests are not available yet." });
    }
    return json(500, { ok: false, error: "Could not save the request." });
  }
}
