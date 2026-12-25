import { NextResponse, type NextRequest } from "next/server";
import {
  deleteStripeConnection,
  resolveStripeScope,
} from "@/lib/stripe/connection";
import { orgHintFrom, scopeErrorJson } from "@/lib/stripe/request";
import { enforceStripeRateLimit } from "@/lib/api-rate-limit";
import {
  isJsonBodyTooLarge,
  jsonBodyTooLargePayload,
  readJsonBodyOrEmpty,
} from "@/lib/json-body";

/**
 * POST: drop the local Connect link for this org.
 * Does not delete the Stripe connected account (shop can reconnect / finish
 * onboarding later). Platform keys stay on Vercel.
 */
export async function POST(request: NextRequest) {
  const limited = await enforceStripeRateLimit();
  if (limited) return limited;

  let body: { orgId?: string } = {};
  try {
    body = (await readJsonBodyOrEmpty(request)) as { orgId?: string };
  } catch (error) {
    if (isJsonBodyTooLarge(error)) {
      return NextResponse.json(jsonBodyTooLargePayload(), { status: 413 });
    }
    body = {};
  }
  const resolved = await resolveStripeScope(
    body.orgId || orgHintFrom(request),
    "manage",
  );
  if (!resolved.ok) return scopeErrorJson(resolved);

  if (resolved.scope.kind === "local") {
    return NextResponse.json(
      { ok: false, error: "No live workspace to disconnect.", code: "local_only" },
      { status: 400 },
    );
  }

  try {
    await deleteStripeConnection(resolved.scope);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Disconnect failed",
      },
      { status: 500 },
    );
  }
}
