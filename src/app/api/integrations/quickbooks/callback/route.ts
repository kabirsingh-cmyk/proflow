import { NextResponse, type NextRequest } from "next/server";
import { fetchCompanyName } from "@/lib/quickbooks/api";
import {
  consumeOAuthState,
  replaceConnection,
  resolveQuickBooksScope,
} from "@/lib/quickbooks/connection";
import { exchangeAuthorizationCode } from "@/lib/quickbooks/oauth";
import { quickBooksCallbackErrorCode } from "@/lib/quickbooks/oauth-error";

function back(request: NextRequest, key: "error" | "connected", value: string) {
  const dest = new URL("/integrations/quickbooks", request.url);
  dest.searchParams.set(key, value);
  return NextResponse.redirect(dest);
}

export async function GET(request: NextRequest) {
  const url = request.nextUrl;
  const error = url.searchParams.get("error");
  if (error) return back(request, "error", quickBooksCallbackErrorCode(error));

  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const realmId = url.searchParams.get("realmId");
  if (!code || !state || !realmId) {
    return back(request, "error", "missing_oauth_params");
  }

  const expected = await consumeOAuthState();
  if (!expected || expected.state !== state) {
    return back(request, "error", "invalid_state");
  }

  // Bind the tokens to the org that started the flow, and re-verify that the
  // same signed-in user still has office+ on it.
  const resolved = await resolveQuickBooksScope(expected.orgId);
  if (!resolved.ok) return back(request, "error", resolved.code);
  if (
    resolved.scope.kind === "org" &&
    (resolved.scope.orgId !== expected.orgId ||
      resolved.scope.userId !== expected.userId)
  ) {
    return back(request, "error", "org_mismatch");
  }

  try {
    let bundle = await exchangeAuthorizationCode({ code, realmId });
    const companyName = await fetchCompanyName(bundle);
    if (companyName) bundle = { ...bundle, companyName };
    await replaceConnection(resolved.scope, bundle);
    return back(request, "connected", "live");
  } catch (error) {
    const message = error instanceof Error ? error.message : "token_exchange_failed";
    console.error("[quickbooks callback]", message);
    return back(request, "error", "token_exchange_failed");
  }
}
