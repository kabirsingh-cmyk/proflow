import type Stripe from "stripe";
import { standardConnectAccountParams } from "@/lib/stripe/connect-account";
import {
  accountFields,
  readStripeConnection,
  upsertStripeConnection,
  type StripeScope,
} from "@/lib/stripe/connection";
import {
  getStripeAppUrl,
  stripeConnectRefreshUrl,
  stripeConnectReturnUrl,
} from "@/lib/stripe/urls";

/**
 * Create or resume a connected account and return a fresh onboarding Account Link.
 * New accounts are Standard (controller properties). An existing account id,
 * including an Express test account, is reused as-is.
 */
export async function createStripeOnboardingLink(opts: {
  stripe: Stripe;
  scope: Extract<StripeScope, { kind: "org" }>;
  requestOrigin?: string;
}): Promise<{ url: string; accountId: string }> {
  const { stripe, scope } = opts;
  const appUrl = getStripeAppUrl(opts.requestOrigin);
  const refreshUrl = stripeConnectRefreshUrl(appUrl);
  const returnUrl = stripeConnectReturnUrl(appUrl);

  let row = await readStripeConnection(scope);
  let accountId = row?.stripe_account_id;

  if (!accountId) {
    const account = await stripe.accounts.create(
      standardConnectAccountParams(scope.orgId),
    );
    accountId = account.id;
    row = await upsertStripeConnection(scope, accountId, accountFields(account));
  }

  const link = await stripe.accountLinks.create({
    account: accountId,
    refresh_url: refreshUrl,
    return_url: returnUrl,
    type: "account_onboarding",
  });

  if (!link.url) {
    throw new Error("Stripe did not return an onboarding URL");
  }

  return { url: link.url, accountId };
}
