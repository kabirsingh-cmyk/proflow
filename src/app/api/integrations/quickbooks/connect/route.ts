import { randomBytes } from "crypto";
import { NextResponse, type NextRequest } from "next/server";
import {
  createDemoBundle,
  readConnection,
  replaceConnection,
  resolveQuickBooksScope,
  writeOAuthState,
} from "@/lib/quickbooks/connection";
import {
  LIVE_QUICKBOOKS_DEMO_ERROR,
  liveQuickBooksBlocksDemo,
} from "@/lib/quickbooks/demo-guard";
import { isIntuitConfigured, missingIntuitEnvKeys } from "@/lib/quickbooks/env";
import { buildAuthorizeUrl } from "@/lib/quickbooks/oauth";
import { isJsonBodyTooLarge, jsonBodyTooLargePayload, readJsonBody, readJsonBodyOrEmpty } from "@/lib/json-body";
import {
  orgHintFrom,
  scopeErrorJson,
  scopeForRequest,
} from "@/lib/quickbooks/request";


/**
 * GET: navigation entry. `?demo=1` (or no Intuit keys) → demo books.
 * Otherwise → Intuit authorize URL. Falling through to demo without keys is
 * intentional; the UI labels that connection as Demo, never live.
 */
export async function GET(request: NextRequest) {
  const resolved = await scopeForRequest(request);
  if (!resolved.ok) {
    const dest = new URL("/integrations/quickbooks", request.url);
    dest.searchParams.set("error", resolved.code);
    return NextResponse.redirect(dest);
  }

  const preferDemo =
    request.nextUrl.searchParams.get("demo") === "1" ||
    request.nextUrl.searchParams.get("mode") === "demo";

  if (preferDemo || !isIntuitConfigured()) {
    const existing = await readConnection(resolved.scope);
    if (liveQuickBooksBlocksDemo(existing?.bundle.mode)) {
      const dest = new URL("/integrations/quickbooks", request.url);
      dest.searchParams.set("error", "live_connection");
      return NextResponse.redirect(dest);
    }
    await replaceConnection(resolved.scope, createDemoBundle());
    const redirect = new URL("/integrations/quickbooks", request.url);
    redirect.searchParams.set("connected", "demo");
    return NextResponse.redirect(redirect);
  }

  const state = randomBytes(24).toString("hex");
  await writeOAuthState(state, resolved.scope);
  return NextResponse.redirect(buildAuthorizeUrl(state));
}

export async function POST(request: NextRequest) {
  let body: {
    demo?: boolean;
    orgId?: string;
  };
  try {
    body = (await readJsonBodyOrEmpty(request)) as {
    demo?: boolean;
    orgId?: string;
  };
  } catch (error) {
    if (isJsonBodyTooLarge(error)) {
      return NextResponse.json(jsonBodyTooLargePayload(), { status: 413 });
    }
    body = {} as {
    demo?: boolean;
    orgId?: string;
  };
  }

  const resolved = await resolveQuickBooksScope(body.orgId || orgHintFrom(request));
  if (!resolved.ok) return scopeErrorJson(resolved);

  if (body.demo) {
    const existing = await readConnection(resolved.scope);
    if (liveQuickBooksBlocksDemo(existing?.bundle.mode)) {
      return NextResponse.json(
        { ok: false, error: LIVE_QUICKBOOKS_DEMO_ERROR, code: "live_connection" },
        { status: 409 },
      );
    }
    const bundle = createDemoBundle();
    try {
      await replaceConnection(resolved.scope, bundle);
    } catch (err) {
      return NextResponse.json(
        { ok: false, error: err instanceof Error ? err.message : "Demo connect failed" },
        { status: 500 },
      );
    }
    return NextResponse.json({
      ok: true,
      mode: "demo" as const,
      redirectTo: "/integrations/quickbooks?connected=demo",
      companyName: bundle.companyName,
      realmId: bundle.realmId,
    });
  }

  if (!isIntuitConfigured()) {
    return NextResponse.json(
      {
        ok: false,
        mode: "live" as const,
        error: "QuickBooks live connect is not configured in this environment yet.",
        missingEnv: missingIntuitEnvKeys(),
      },
      { status: 400 },
    );
  }

  const state = randomBytes(24).toString("hex");
  await writeOAuthState(state, resolved.scope);
  return NextResponse.json({
    ok: true,
    mode: "live" as const,
    authorizeUrl: buildAuthorizeUrl(state),
  });
}
