import { NextResponse, type NextRequest } from "next/server";
import { getStripe } from "@/lib/stripe/client";
import {
  assertStripeAccountOwner,
  connectionMeta,
  localStripeMeta,
  readStripeConnection,
  requireStripeAdminClient,
  updateStripeConnectionFromAccount,
} from "@/lib/stripe/connection";
import { missingStripeEnvKeys } from "@/lib/stripe/env";
import { scopeErrorJson, scopeForRequest } from "@/lib/stripe/request";
import { enforceStripeRateLimit } from "@/lib/api-rate-limit";

export async function GET(request: NextRequest) {
  const limited = await enforceStripeRateLimit();
  if (limited) return limited;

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
    let row = await readStripeConnection(resolved.scope);
    const stripe = getStripe();
    // Pull live Account state so return-from-onboarding is current even
    // before the Connect webhook lands.
    if (stripe && row?.stripe_account_id && resolved.scope.kind === "org") {
      try {
        const account = await stripe.accounts.retrieve(row.stripe_account_id);
        assertStripeAccountOwner(
          account,
          resolved.scope.orgId,
          row.stripe_account_id,
        );
        // Flags only: matches on the saved account id and never changes it.
        row = await updateStripeConnectionFromAccount(
          requireStripeAdminClient(),
          resolved.scope.orgId,
          account,
          resolved.scope.sb,
        );
      } catch (err) {
        console.warn(
          "[stripe status] live account retrieve failed; using stored row",
          err instanceof Error ? err.message : err,
        );
      }
    }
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
