import { NextResponse } from "next/server";
import { createEphemeralAuthClient } from "@/lib/supabase/ephemeral";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { isJsonBodyTooLarge, jsonBodyTooLargePayload, readJsonBody, readJsonBodyOrEmpty } from "@/lib/json-body";

type Body = {
  currentPassword?: unknown;
  newPassword?: unknown;
  nonce?: unknown;
};

/**
 * Change password on the existing cookie session (preserves AAL2).
 * Verifies current password via an ephemeral client — never signIn on the
 * browser session (Kabir #62). Optional nonce when Auth requires reauthenticate.
 */
export async function POST(request: Request) {
  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      { error: "Supabase is not configured" },
      { status: 503 },
    );
  }

  const sb = await createClient();
  const { data: userData, error: userError } = await sb.auth.getUser();
  if (userError || !userData.user) {
    return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  }

  let body: Body = {};
  try {
    body = (await readJsonBody(request)) as Body;
  } catch (error) {
    if (isJsonBodyTooLarge(error)) {
      return NextResponse.json(jsonBodyTooLargePayload(), { status: 413 });
    }
    body = {};
  }

  const currentPassword =
    typeof body.currentPassword === "string" ? body.currentPassword : "";
  const newPassword =
    typeof body.newPassword === "string" ? body.newPassword : "";
  const nonce = typeof body.nonce === "string" ? body.nonce.trim() : "";

  if (!currentPassword || !newPassword) {
    return NextResponse.json(
      { error: "Current and new passwords are required" },
      { status: 400 },
    );
  }
  if (newPassword.length < 8) {
    return NextResponse.json(
      { error: "Use a stronger password (8+ characters)" },
      { status: 400 },
    );
  }

  const email = userData.user.email?.trim();
  if (!email) {
    return NextResponse.json(
      { error: "No email on this account — cannot verify current password" },
      { status: 400 },
    );
  }

  const probe = createEphemeralAuthClient();
  if (!probe) {
    return NextResponse.json(
      { error: "Supabase is not configured" },
      { status: 503 },
    );
  }
  const { error: verifyError } = await probe.auth.signInWithPassword({
    email,
    password: currentPassword,
  });
  if (verifyError) {
    return NextResponse.json(
      { error: "Current password is incorrect." },
      { status: 401 },
    );
  }

  const attrs: { password: string; nonce?: string } = { password: newPassword };
  if (nonce) attrs.nonce = nonce;

  const { error: updateError } = await sb.auth.updateUser(attrs);
  if (updateError) {
    const msg = updateError.message || "Could not update password";
    const lower = msg.toLowerCase();
    if (
      lower.includes("reauthentication") ||
      lower.includes("reauthenticate") ||
      lower.includes("nonce")
    ) {
      return NextResponse.json(
        { error: msg, needsNonce: true },
        { status: 401 },
      );
    }
    return NextResponse.json({ error: msg }, { status: 400 });
  }

  return NextResponse.json({ ok: true });
}
