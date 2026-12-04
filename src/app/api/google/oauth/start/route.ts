import { NextResponse } from "next/server";
import { buildGoogleOAuthUrl } from "@/lib/google/oauth";
import { isGoogleOAuthConfigured } from "@/lib/google/env";
import { getRequestOrigin } from "@/lib/supabase/origin";

export async function GET(request: Request) {
  const origin = getRequestOrigin(request);
  const { searchParams } = new URL(request.url);
  const nextRaw = searchParams.get("next") ?? "/profile#integrations";
  const next = nextRaw.startsWith("/") ? nextRaw : "/profile#integrations";

  if (!isGoogleOAuthConfigured()) {
    return NextResponse.redirect(
      `${origin}/profile?google_oauth=missing#integrations`,
    );
  }

  const redirectUri = `${origin}/api/google/oauth/callback`;
  const state = Buffer.from(
    JSON.stringify({ next, nonce: crypto.randomUUID() }),
    "utf8",
  ).toString("base64url");

  const url = buildGoogleOAuthUrl({ redirectUri, state });
  if (!url) {
    return NextResponse.redirect(
      `${origin}/profile?google_oauth=missing#integrations`,
    );
  }

  const response = NextResponse.redirect(url);
  response.cookies.set("proflow_gbp_oauth_state", state, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 10,
  });
  return response;
}
