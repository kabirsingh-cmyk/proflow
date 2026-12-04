import { NextResponse } from "next/server";
import {
  encodeTokenPayload,
  exchangeCodeForTokens,
  getOAuthCookieName,
  listGbpAccounts,
  listGbpLocations,
} from "@/lib/google/oauth";
import { getRequestOrigin } from "@/lib/supabase/origin";

export async function GET(request: Request) {
  const origin = getRequestOrigin(request);
  const { searchParams } = new URL(request.url);
  const code = searchParams.get("code");
  const state = searchParams.get("state");
  const error = searchParams.get("error");

  if (error || !code || !state) {
    return NextResponse.redirect(
      `${origin}/profile?google_oauth=denied#integrations`,
    );
  }

  let next = "/profile#integrations";
  try {
    const parsed = JSON.parse(
      Buffer.from(state, "base64url").toString("utf8"),
    ) as { next?: string };
    if (parsed.next?.startsWith("/")) next = parsed.next;
  } catch {
    // keep default
  }

  try {
    const redirectUri = `${origin}/api/google/oauth/callback`;
    const tokens = await exchangeCodeForTokens({ code, redirectUri });
    const accounts = await listGbpAccounts(tokens.accessToken);
    if (!accounts.length) {
      const res = NextResponse.redirect(
        `${origin}/profile?google_oauth=no_accounts#integrations`,
      );
      res.cookies.set(getOAuthCookieName(), encodeTokenPayload(tokens), {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        path: "/",
        maxAge: 60 * 60 * 24 * 30,
      });
      return res;
    }

    const locations = await listGbpLocations(
      tokens.accessToken,
      accounts[0].name,
    );
    const first = locations[0];
    const params = new URLSearchParams({
      google_oauth: "ok",
      account: accounts[0].name,
    });
    if (first) {
      params.set("location", first.name);
      params.set("location_title", first.title);
      if (first.storefrontAddress) {
        params.set("location_address", first.storefrontAddress);
      }
      if (first.mapsUri) params.set("maps_uri", first.mapsUri);
    }

    // Preserve hash route: send to a bridge page query, client moves to integrations.
    const target = next.includes("#")
      ? `${next.split("#")[0]}?${params.toString()}#${next.split("#")[1]}`
      : `${next}?${params.toString()}`;

    const res = NextResponse.redirect(`${origin}${target}`);
    res.cookies.set(getOAuthCookieName(), encodeTokenPayload(tokens), {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24 * 30,
    });
    res.cookies.delete("proflow_gbp_oauth_state");
    return res;
  } catch (err) {
    const message =
      err instanceof Error ? encodeURIComponent(err.message.slice(0, 120)) : "error";
    return NextResponse.redirect(
      `${origin}/profile?google_oauth=error&detail=${message}#integrations`,
    );
  }
}
