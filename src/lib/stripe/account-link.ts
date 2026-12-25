import type Stripe from "stripe";
import { standardConnectAccountParams } from "@/lib/stripe/connect-account";
import {
  accountFields,
  assertStripeAccountOwner,
  readStripeConnection,
  requireStripeAdminClient,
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

  const row = await readStripeConnection(scope);
  let accountId = row?.stripe_account_id;

  if (accountId) {
    const account = await stripe.accounts.retrieve(accountId);
    assertStripeAccountOwner(account, scope.orgId, accountId);
  } else {
    // Fail before Stripe makes an account we could not save.
    requireStripeAdminClient();
    const account = await stripe.accounts.create(
      standardConnectAccountParams(scope.orgId),
    );
    accountId = account.id;
    await upsertStripeConnection(scope, accountId, accountFields(account));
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
