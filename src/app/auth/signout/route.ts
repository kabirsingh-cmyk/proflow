import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getAuthRedirectOrigin } from "@/lib/supabase/origin";

export async function POST(request: Request) {
  const supabase = await createClient();
  await supabase.auth.signOut();
  const origin = getAuthRedirectOrigin(request);
  return NextResponse.redirect(`${origin}/login`, { status: 303 });
}
