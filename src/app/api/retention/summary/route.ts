import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";

/** Org Held / Retention still to bill. RLS limits the sum to the caller's orgs. */
export async function GET() {
  if (!isSupabaseConfigured()) {
    return NextResponse.json({ ok: false, message: "Sign in to a workspace first" }, { status: 503 });
  }
  const sb = await createClient();
  const { data: userData } = await sb.auth.getUser();
  if (!userData?.user) {
    return NextResponse.json({ ok: false, message: "Sign in first" }, { status: 401 });
  }
  const { data, error } = await sb.rpc("org_retention_still_to_bill");
  if (error) {
    return NextResponse.json({ ok: false, message: error.message }, { status: 500 });
  }
  return NextResponse.json({ ok: true, summary: data });
}
