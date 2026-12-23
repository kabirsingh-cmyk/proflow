import { NextResponse } from "next/server";
import {
  CONTACT_FORM_SLUG_TAKEN,
  contactFormSlugTaken,
} from "@/lib/contact-form-server";
import { isJsonBodyTooLarge, jsonBodyTooLargePayload, readJsonBody } from "@/lib/json-body";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";

export async function POST(request: Request) {
  if (!isSupabaseConfigured()) {
    return NextResponse.json({ ok: true });
  }
  const sb = await createClient();
  const { data: userData } = await sb.auth.getUser();
  const user = userData.user;
  if (!user) {
    return NextResponse.json({ ok: false, error: "Sign in required." }, { status: 401 });
  }
  const { data: membership } = await sb
    .from("organization_members")
    .select("organization_id, role")
    .eq("user_id", user.id)
    .in("role", ["owner", "admin", "office"])
    .limit(1)
    .maybeSingle();
  if (!membership?.organization_id) {
    return NextResponse.json({ ok: false, error: "No workspace membership." }, { status: 403 });
  }
  let body: unknown;
  try {
    body = await readJsonBody(request);
  } catch (error) {
    if (isJsonBodyTooLarge(error)) {
      return NextResponse.json(jsonBodyTooLargePayload(), { status: 413 });
    }
    return NextResponse.json({ ok: false, error: "Enter a form address." }, { status: 400 });
  }
  const slug =
    body && typeof body === "object" && typeof (body as { slug?: unknown }).slug === "string"
      ? (body as { slug: string }).slug
      : "";
  if (!/^[a-z0-9-]+$/.test(slug.trim().toLowerCase())) {
    return NextResponse.json(
      { ok: false, error: "Use letters, numbers, and dashes only." },
      { status: 400 },
    );
  }
  const admin = createAdminClient();
  if (!admin) {
    return NextResponse.json({ ok: false, error: "Could not check that address." }, { status: 503 });
  }
  const taken = await contactFormSlugTaken(
    admin,
    slug,
    String(membership.organization_id),
  );
  if (taken) {
    return NextResponse.json(
      { ok: false, error: CONTACT_FORM_SLUG_TAKEN },
      { status: 409 },
    );
  }
  return NextResponse.json({ ok: true });
}
