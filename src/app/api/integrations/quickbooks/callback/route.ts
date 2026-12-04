import { NextRequest, NextResponse } from "next/server";
import { fetchCompanyName } from "@/lib/quickbooks/api";
import {
  consumeOAuthState,
  writeTokenBundle,
} from "@/lib/quickbooks/connection";
import { exchangeAuthorizationCode } from "@/lib/quickbooks/oauth";

export async function GET(request: NextRequest) {
  const url = request.nextUrl;
  const error = url.searchParams.get("error");
  if (error) {
    const dest = new URL("/integrations/quickbooks", request.url);
    dest.searchParams.set("error", error);
    return NextResponse.redirect(dest);
  }

  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const realmId = url.searchParams.get("realmId");

  if (!code || !state || !realmId) {
    const dest = new URL("/integrations/quickbooks", request.url);
    dest.searchParams.set("error", "missing_oauth_params");
    return NextResponse.redirect(dest);
  }

  const expected = await consumeOAuthState();
  if (!expected || expected !== state) {
    const dest = new URL("/integrations/quickbooks", request.url);
    dest.searchParams.set("error", "invalid_state");
    return NextResponse.redirect(dest);
  }

  try {
    let bundle = await exchangeAuthorizationCode({ code, realmId });
    const companyName = await fetchCompanyName(bundle);
    if (companyName) {
      bundle = { ...bundle, companyName };
    }
    await writeTokenBundle(bundle);
    const dest = new URL("/integrations/quickbooks", request.url);
    dest.searchParams.set("connected", "live");
    return NextResponse.redirect(dest);
  } catch (err) {
    const dest = new URL("/integrations/quickbooks", request.url);
    dest.searchParams.set(
      "error",
      err instanceof Error ? err.message : "token_exchange_failed",
    );
    return NextResponse.redirect(dest);
  }
}
