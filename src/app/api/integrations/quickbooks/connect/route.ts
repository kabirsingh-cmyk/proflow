import { randomBytes } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  createDemoBundle,
  writeOAuthState,
  writeTokenBundle,
} from "@/lib/quickbooks/connection";
import { isIntuitConfigured, missingIntuitEnvKeys } from "@/lib/quickbooks/env";
import { buildAuthorizeUrl } from "@/lib/quickbooks/oauth";

export async function GET(request: NextRequest) {
  const preferDemo =
    request.nextUrl.searchParams.get("demo") === "1" ||
    request.nextUrl.searchParams.get("mode") === "demo";

  if (preferDemo || !isIntuitConfigured()) {
    await writeTokenBundle(createDemoBundle());
    const redirect = new URL("/integrations/quickbooks", request.url);
    redirect.searchParams.set("connected", "demo");
    return NextResponse.redirect(redirect);
  }

  const state = randomBytes(24).toString("hex");
  await writeOAuthState(state);
  const url = buildAuthorizeUrl(state);
  return NextResponse.redirect(url);
}

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as {
    demo?: boolean;
  };

  if (body.demo) {
    const bundle = createDemoBundle();
    await writeTokenBundle(bundle);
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
        error:
          "QuickBooks live connect is not configured in this environment yet.",
        missingEnv: missingIntuitEnvKeys(),
      },
      { status: 400 },
    );
  }

  const state = randomBytes(24).toString("hex");
  await writeOAuthState(state);
  return NextResponse.json({
    ok: true,
    mode: "live" as const,
    authorizeUrl: buildAuthorizeUrl(state),
  });
}
