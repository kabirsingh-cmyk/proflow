import { NextResponse } from "next/server";
import { syncSeatsAfterMembershipChange } from "@/lib/billing/seats";
import { createAdminClient } from "@/lib/supabase/admin";
import { createEphemeralAuthClient } from "@/lib/supabase/ephemeral";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { isJsonBodyTooLarge, jsonBodyTooLargePayload, readJsonBody, readJsonBodyOrEmpty } from "@/lib/json-body";

type Body = {
  confirm?: unknown;
  /** Current password — required when the user has no verified MFA factor. */
  password?: unknown;
  /** TOTP code — required when the user has a verified MFA factor (Kabir #60). */
  mfaCode?: unknown;
  factorId?: unknown;
};

/**
 * Permanently delete the signed-in Auth user.
 * Re-checks identity first: password (ephemeral verify) or fresh TOTP when enrolled.
 * Blocks when the user is the sole owner of any organization (transfer first).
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
  if (body.confirm !== "DELETE") {
    return NextResponse.json(
      { error: 'Confirmation required — send { confirm: "DELETE" }' },
      { status: 400 },
    );
  }

  const { data: factorsData, error: factorsError } =
    await sb.auth.mfa.listFactors();
  if (factorsError) {
    return NextResponse.json({ error: factorsError.message }, { status: 500 });
  }
  const totpFactors = factorsData?.totp ?? [];
  const hasMfa = totpFactors.length > 0;

  if (hasMfa) {
    const code =
      typeof body.mfaCode === "string"
        ? body.mfaCode.replace(/\s+/g, "")
        : "";
    if (!/^\d{6}$/.test(code)) {
      return NextResponse.json(
        { error: "Enter a fresh 6-digit authenticator code to delete your account." },
        { status: 401 },
      );
    }
    const factorId =
      (typeof body.factorId === "string" && body.factorId) ||
      totpFactors[0]?.id;
    if (!factorId) {
      return NextResponse.json(
        { error: "No authenticator factor found." },
        { status: 400 },
      );
    }
    const { data: challenge, error: challengeError } =
      await sb.auth.mfa.challenge({ factorId });
    if (challengeError) {
      return NextResponse.json(
        { error: challengeError.message },
        { status: 401 },
      );
    }
    const { error: verifyError } = await sb.auth.mfa.verify({
      factorId,
      challengeId: challenge.id,
      code,
    });
    if (verifyError) {
      return NextResponse.json(
        { error: "That authenticator code is invalid. Try the latest code." },
        { status: 401 },
      );
    }
  } else {
    const password = typeof body.password === "string" ? body.password : "";
    if (!password) {
      return NextResponse.json(
        { error: "Enter your current password to delete your account." },
        { status: 401 },
      );
    }
    const email = userData.user.email?.trim();
    if (!email) {
      return NextResponse.json(
        {
          error:
            "No email/password on this account. Enroll an authenticator, then delete with a 2FA code.",
        },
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
      password,
    });
    if (verifyError) {
      return NextResponse.json(
        { error: "Current password is incorrect." },
        { status: 401 },
      );
    }
  }

  const userId = userData.user.id;

  const { data: memberships, error: memError } = await sb
    .from("organization_members")
    .select("organization_id, role")
    .eq("user_id", userId);
  if (memError) {
    return NextResponse.json({ error: memError.message }, { status: 500 });
  }

  const ownedOrgIds = (memberships ?? [])
    .filter((row) => row.role === "owner")
    .map((row) => row.organization_id as string);

  for (const orgId of ownedOrgIds) {
    const { data: owners, error: ownersError } = await sb
      .from("organization_members")
      .select("user_id")
      .eq("organization_id", orgId)
      .eq("role", "owner");
    if (ownersError) {
      return NextResponse.json({ error: ownersError.message }, { status: 500 });
    }
    const otherOwners = (owners ?? []).filter((row) => row.user_id !== userId);
    if (otherOwners.length === 0) {
      return NextResponse.json(
        {
          error:
            "You are the only owner of a business. Transfer ownership (or delete the business) before deleting your account.",
        },
        { status: 409 },
      );
    }
  }

  const admin = createAdminClient();
  if (!admin) {
    return NextResponse.json(
      {
        error:
          "Account delete isn’t configured on this deploy (missing SUPABASE_SERVICE_ROLE_KEY).",
      },
      { status: 503 },
    );
  }

  const orgIds = (memberships ?? [])
    .map((row) => String(row.organization_id))
    .filter(Boolean);

  const { error: deleteError } = await admin.auth.admin.deleteUser(userId);
  if (deleteError) {
    return NextResponse.json({ error: deleteError.message }, { status: 500 });
  }

  for (const orgId of orgIds) {
    await syncSeatsAfterMembershipChange(orgId);
  }

  return NextResponse.json({ ok: true });
}
