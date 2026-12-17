import { NextResponse, type NextRequest } from "next/server";
import { syncSeatsAfterMembershipChange } from "@/lib/billing/seats";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";

/**
 * Accept an invite or join by slug, then re-sync subscription seats on the server.
 */
export async function POST(request: NextRequest) {
  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      { ok: false, error: "Sign in to join a workspace." },
      { status: 503 },
    );
  }

  const body = (await request.json().catch(() => ({}))) as {
    inviteToken?: string;
    joinSlug?: string;
    joinRole?: string | null;
  };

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
  if (!inviteToken && !joinSlug) {
    return NextResponse.json(
      { ok: false, error: "Invite or workspace slug is required." },
      { status: 400 },
    );
  }

  try {
    let organizationId: string | null = null;
    if (inviteToken) {
      const { data, error } = await sb.rpc("accept_organization_invite", {
        invite_token: inviteToken,
      });
      if (error) {
        return NextResponse.json(
          { ok: false, error: error.message || "Invite could not be accepted" },
          { status: 400 },
        );
      }
      organizationId = data ? String(data) : null;
    } else {
      const { data, error } = await sb.rpc("join_organization", {
        org_slug: joinSlug,
        p_membership_role: body.joinRole || null,
      });
      if (error) {
        return NextResponse.json(
          { ok: false, error: error.message || "Workspace not found" },
          { status: 400 },
        );
      }
      organizationId = data ? String(data) : null;
    }

    if (!organizationId) {
      return NextResponse.json(
        { ok: false, error: "Workspace not found" },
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
