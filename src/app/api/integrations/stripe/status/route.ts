import { NextResponse, type NextRequest } from "next/server";
import {
  connectionMeta,
  localStripeMeta,
  readStripeConnection,
} from "@/lib/stripe/connection";
import { missingStripeEnvKeys } from "@/lib/stripe/env";
import { scopeErrorJson, scopeForRequest } from "@/lib/stripe/request";

export async function GET(request: NextRequest) {
  const resolved = await scopeForRequest(request);
  if (!resolved.ok) return scopeErrorJson(resolved);

  if (resolved.scope.kind === "local") {
    return NextResponse.json({
      ok: true,
      ...localStripeMeta(),
      missingEnv: missingStripeEnvKeys(),
    });
  }

  try {
    const row = await readStripeConnection(resolved.scope);
    return NextResponse.json({
      ok: true,
      ...connectionMeta(row),
      missingEnv: missingStripeEnvKeys(),
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Could not read Stripe status",
        ...localStripeMeta(),
      },
      { status: 500 },
    );
  }
}
