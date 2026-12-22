import { NextResponse } from "next/server";
import { clearAppLocalStorageScript } from "@/lib/auth/clear-app-storage";
import { createClient } from "@/lib/supabase/server";
import { getAuthRedirectOrigin } from "@/lib/supabase/origin";
import { isSupabaseConfigured } from "@/lib/supabase/env";

export async function POST(request: Request) {
  if (isSupabaseConfigured()) {
    const supabase = await createClient();
    await supabase.auth.signOut();
  }
  const origin = getAuthRedirectOrigin(request);
  const login = `${origin}/login`;
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Signing out</title></head><body><script>${clearAppLocalStorageScript()}location.replace(${JSON.stringify(login)});</script><p>Signing out…</p></body></html>`;
  return new NextResponse(html, {
    status: 200,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}
