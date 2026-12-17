import type Stripe from "stripe";
import {
  BILLING_LOOKUP_KEYS,
  extraUserLookupKey,
  planLookupKey,
  type BillingInterval,
  type BillingPlanId,
} from "./plans";

export type ResolvedBillingPrice = {
  id: string;
  lookupKey: string;
  unitAmount: number | null;
  interval: BillingInterval | null;
};

function intervalOf(price: Stripe.Price): BillingInterval | null {
  const recurring = price.recurring?.interval;
  if (recurring === "month") return "monthly";
  if (recurring === "year") return "annual";
  return null;
}

/** Fetch plan and extra-user prices by lookup key. No price ids in code or env. */
export async function listBillingPrices(
  stripe: Stripe,
): Promise<Map<string, ResolvedBillingPrice>> {
  const listed = await stripe.prices.list({
    lookup_keys: [...BILLING_LOOKUP_KEYS],
    expand: ["data.product"],
    limit: 10,
  });
  const byKey = new Map<string, ResolvedBillingPrice>();
  for (const price of listed.data) {
    const lookupKey = price.lookup_key?.trim();
    if (!lookupKey) continue;
    byKey.set(lookupKey, {
      id: price.id,
      lookupKey,
      unitAmount: price.unit_amount,
      interval: intervalOf(price),
    });
  }
  return byKey;
}

export function requirePlanPrice(
  prices: Map<string, ResolvedBillingPrice>,
  planId: BillingPlanId,
  interval: BillingInterval,
): ResolvedBillingPrice {
  const key = planLookupKey(planId, interval);
  const price = prices.get(key);
  if (!price) {
    throw new Error(`Stripe price lookup key ${key} was not found.`);
  }
  return price;
}

export function requireExtraUserPrice(
  prices: Map<string, ResolvedBillingPrice>,
  interval: BillingInterval,
): ResolvedBillingPrice {
  const key = extraUserLookupKey(interval);
  const price = prices.get(key);
  if (!price) {
    throw new Error(`Stripe price lookup key ${key} was not found.`);
  }
  return price;
}

export function missingLookupKeys(
  prices: Map<string, ResolvedBillingPrice>,
): string[] {
  return BILLING_LOOKUP_KEYS.filter((key) => !prices.has(key));
}
