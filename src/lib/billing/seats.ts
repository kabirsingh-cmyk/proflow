import type { SupabaseClient } from "@supabase/supabase-js";
import type Stripe from "stripe";
import {
  extraUserLookupKey,
  extraUserQuantity,
  isExtraUserLookupKey,
} from "@/lib/billing/plans";
import { listBillingPrices, requireExtraUserPrice } from "@/lib/billing/prices";
import { joinedSeatCount } from "@/lib/billing/seats-count";
import { readWorkspaceSubscription } from "@/lib/billing/subscription";

/** Joined members in organization_members. Pending invites are not billed. */
export async function countBillableUsers(
  admin: SupabaseClient,
  organizationId: string,
): Promise<number> {
  const { count, error } = await admin
    .from("organization_members")
    .select("user_id", { count: "exact", head: true })
    .eq("organization_id", organizationId);
  if (error) throw new Error(error.message);
  return joinedSeatCount(count ?? 0);
}

/** Re-sync extra-user quantity after a membership change. Failures are logged. */
export async function syncSeatsAfterMembershipChange(
  organizationId: string,
): Promise<void> {
  const { getStripe } = await import("@/lib/stripe/client");
  const { createAdminClient } = await import("@/lib/supabase/admin");
  const stripe = getStripe();
  const admin = createAdminClient();
  if (!stripe || !admin) return;
  try {
    await syncSubscriptionSeats(stripe, admin, organizationId);
  } catch (err) {
    console.error(
      "[billing] seat sync failed",
      organizationId,
      err instanceof Error ? err.message : err,
    );
  }
}

function lookupKeyOf(price: string | Stripe.Price): string | null {
  if (typeof price === "string") return null;
  return price.lookup_key?.trim() || null;
}

/**
 * Keep the extra-user subscription item in sync with team size.
 * Quantity is users − 1. The extra-user price matches the plan interval.
 */
export async function syncSubscriptionSeats(
  stripe: Stripe,
  admin: SupabaseClient,
  organizationId: string,
): Promise<{ userCount: number; extraQuantity: number; updated: boolean }> {
  const row = await readWorkspaceSubscription(admin, organizationId);
  const userCount = await countBillableUsers(admin, organizationId);
  const extraQuantity = extraUserQuantity(userCount);
  if (!row?.stripe_subscription_id || !row.interval) {
    return { userCount, extraQuantity, updated: false };
  }
  if (row.status === "canceled" || row.status === "incomplete_expired") {
    return { userCount, extraQuantity, updated: false };
  }

  const subscription = await stripe.subscriptions.retrieve(
    row.stripe_subscription_id,
    { expand: ["items.data.price"] },
  );
  const extraItem = subscription.items.data.find((item) =>
    isExtraUserLookupKey(lookupKeyOf(item.price)),
  );
  const wantedKey = extraUserLookupKey(row.interval);

  if (extraQuantity === 0) {
    if (!extraItem) return { userCount, extraQuantity, updated: false };
    await stripe.subscriptions.update(subscription.id, {
      items: [{ id: extraItem.id, deleted: true }],
      proration_behavior: "create_prorations",
    });
    return { userCount, extraQuantity, updated: true };
  }

  const prices = await listBillingPrices(stripe);
  const extraPrice = requireExtraUserPrice(prices, row.interval);
  const currentKey = extraItem ? lookupKeyOf(extraItem.price) : null;
  if (
    extraItem &&
    extraItem.quantity === extraQuantity &&
    currentKey === wantedKey
  ) {
    return { userCount, extraQuantity, updated: false };
  }

  await stripe.subscriptions.update(subscription.id, {
    items: extraItem
      ? [
          {
            id: extraItem.id,
            price: extraPrice.id,
            quantity: extraQuantity,
          },
        ]
      : [{ price: extraPrice.id, quantity: extraQuantity }],
    proration_behavior: "create_prorations",
  });
  return { userCount, extraQuantity, updated: true };
}
