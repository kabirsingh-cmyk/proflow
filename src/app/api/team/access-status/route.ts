import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { ACCESS_OFF_MESSAGE } from "@/lib/team-remove";

export async function GET() {
  const sb = await createClient();
  const { data: userData } = await sb.auth.getUser();
  const user = userData.user;
  if (!user) {
    return NextResponse.json(
      { ok: false, error: "Sign in to continue." },
      { status: 401 },
    );
  }

  const admin = createAdminClient();
  if (!admin) {
    return NextResponse.json(
      { ok: false, error: "Could not check shop access." },
      { status: 500 },
    );
  }

  const { data: membership, error: membershipError } = await admin
    .from("organization_members")
    .select("organization_id")
    .eq("user_id", user.id)
    .limit(1)
    .maybeSingle();
  if (membershipError) {
    return NextResponse.json(
      { ok: false, error: membershipError.message },
      { status: 500 },
    );
  }
  if (membership?.organization_id) {
    return NextResponse.json({ ok: true, deactivated: false });
  }

  const { data: roster, error: rosterError } = await admin
    .from("team_members")
    .select("id")
    .eq("auth_user_id", user.id)
    .eq("status", "deactivated")
    .limit(1);
  if (rosterError) {
    return NextResponse.json(
      { ok: false, error: rosterError.message },
      { status: 500 },
    );
  }

  const deactivated = (roster ?? []).length > 0;
  return NextResponse.json({
    ok: true,
    deactivated,
    message: deactivated ? ACCESS_OFF_MESSAGE : null,
  });
}
