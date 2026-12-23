import { NextResponse, type NextRequest } from "next/server";
import { joinRequestError } from "@/lib/auth/join-gate";
import { syncSeatsAfterMembershipChange } from "@/lib/billing/seats";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { isJsonBodyTooLarge, jsonBodyTooLargePayload, readJsonBody, readJsonBodyOrEmpty } from "@/lib/json-body";

/**
 * Accept a workspace invite, then re-sync subscription seats on the server.
 * A workspace slug is not enough to join.
 */
export async function POST(request: NextRequest) {
  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      { ok: false, error: "Sign in to join a workspace." },
      { status: 503 },
    );
  }

  let body: {
    inviteToken?: string;
    joinSlug?: string;
    joinRole?: string | null;
  };
  try {
    body = (await readJsonBodyOrEmpty(request)) as {
    inviteToken?: string;
    joinSlug?: string;
    joinRole?: string | null;
  };
  } catch (error) {
    if (isJsonBodyTooLarge(error)) {
      return NextResponse.json(jsonBodyTooLargePayload(), { status: 413 });
    }
    body = {} as {
    inviteToken?: string;
    joinSlug?: string;
    joinRole?: string | null;
  };
  }

  const sb = await createClient();
  const { data: userData } = await sb.auth.getUser();
  if (!userData.user) {
    return NextResponse.json(
      { ok: false, error: "Sign in to join a workspace." },
      { status: 401 },
    );
  }

  const inviteToken = body.inviteToken?.trim() || "";
  const joinSlug = body.joinSlug?.trim().toLowerCase() || "";
  const gateError = joinRequestError({ inviteToken, joinSlug });
  if (gateError) {
    return NextResponse.json({ ok: false, error: gateError }, { status: 400 });
  }

  try {
    const { data, error } = await sb.rpc("accept_organization_invite", {
      invite_token: inviteToken,
    });
    if (error) {
      return NextResponse.json(
        { ok: false, error: error.message || "Invite could not be accepted" },
        { status: 400 },
      );
    }
    const organizationId = data ? String(data) : null;

    if (!organizationId) {
      return NextResponse.json(
        { ok: false, error: "Invite could not be accepted" },
        { status: 404 },
      );
    }

    await syncSeatsAfterMembershipChange(organizationId);
    return NextResponse.json({ ok: true, organizationId });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Could not join workspace",
      },
      { status: 500 },
    );
  }
}
