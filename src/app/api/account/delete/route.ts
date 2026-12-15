import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";

type Body = {
  confirm?: unknown;
};

/**
 * Permanently delete the signed-in Auth user.
 * Blocks when the user is the sole owner of any organization (transfer first).
 * Memberships cascade via organization_members.user_id → auth.users ON DELETE CASCADE.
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
    body = (await request.json()) as Body;
  } catch {
    body = {};
  }
  if (body.confirm !== "DELETE") {
    return NextResponse.json(
      { error: "Confirmation required — send { confirm: \"DELETE\" }" },
      { status: 400 },
    );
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

  const { error: deleteError } = await admin.auth.admin.deleteUser(userId);
  if (deleteError) {
    return NextResponse.json({ error: deleteError.message }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}
