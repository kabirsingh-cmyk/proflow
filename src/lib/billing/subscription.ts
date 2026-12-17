import type { SupabaseClient } from "@supabase/supabase-js";
import type Stripe from "stripe";
import {
  normalizeSubscriptionStatus,
  type WorkspaceSubscriptionStatus,
} from "@/lib/billing/access";
import {
  isBillingInterval,
  isBillingPlanId,
  isExtraUserLookupKey,
  planFromLookupKey,
  type BillingInterval,
  type BillingPlanId,
} from "@/lib/billing/plans";

export type WorkspaceSubscriptionRow = {
  organization_id: string;
  stripe_customer_id: string | null;
  stripe_subscription_id: string | null;
  plan: BillingPlanId | null;
  interval: BillingInterval | null;
  status: WorkspaceSubscriptionStatus;
  trial_ends_at: string | null;
  current_period_end: string | null;
  cancel_at_period_end: boolean;
  updated_at: string;
};

const ROW_SELECT =
  "organization_id, stripe_customer_id, stripe_subscription_id, plan, interval, status, trial_ends_at, current_period_end, cancel_at_period_end, updated_at";

function asRow(raw: Record<string, unknown> | null): WorkspaceSubscriptionRow | null {
  if (!raw || typeof raw.organization_id !== "string") return null;
  const plan = typeof raw.plan === "string" ? raw.plan : null;
  const interval = typeof raw.interval === "string" ? raw.interval : null;
  return {
    organization_id: raw.organization_id,
    stripe_customer_id:
      typeof raw.stripe_customer_id === "string" ? raw.stripe_customer_id : null,
    stripe_subscription_id:
      typeof raw.stripe_subscription_id === "string"
        ? raw.stripe_subscription_id
        : null,
    plan: isBillingPlanId(plan) ? plan : null,
    interval: isBillingInterval(interval) ? interval : null,
    status: normalizeSubscriptionStatus(
      typeof raw.status === "string" ? raw.status : "none",
    ),
    trial_ends_at:
      typeof raw.trial_ends_at === "string" ? raw.trial_ends_at : null,
    current_period_end:
      typeof raw.current_period_end === "string" ? raw.current_period_end : null,
    cancel_at_period_end: Boolean(raw.cancel_at_period_end),
    updated_at: typeof raw.updated_at === "string" ? raw.updated_at : "",
  };
}

export async function readWorkspaceSubscription(
  admin: SupabaseClient,
  organizationId: string,
): Promise<WorkspaceSubscriptionRow | null> {
  const { data, error } = await admin
    .from("workspace_subscriptions")
    .select(ROW_SELECT)
    .eq("organization_id", organizationId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return asRow((data as Record<string, unknown> | null) ?? null);
}

export async function findWorkspaceByStripeCustomer(
  admin: SupabaseClient,
  customerId: string,
): Promise<WorkspaceSubscriptionRow | null> {
  const { data, error } = await admin
    .from("workspace_subscriptions")
    .select(ROW_SELECT)
    .eq("stripe_customer_id", customerId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return asRow((data as Record<string, unknown> | null) ?? null);
}

export async function findWorkspaceByStripeSubscription(
  admin: SupabaseClient,
  subscriptionId: string,
): Promise<WorkspaceSubscriptionRow | null> {
  const { data, error } = await admin
    .from("workspace_subscriptions")
    .select(ROW_SELECT)
    .eq("stripe_subscription_id", subscriptionId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return asRow((data as Record<string, unknown> | null) ?? null);
}

export function subscriptionPeriodEndIso(
  subscription: Stripe.Subscription,
): string | null {
  const ends = subscription.items.data
    .map((item) => item.current_period_end)
    .filter((value): value is number => typeof value === "number" && value > 0);
  if (ends.length === 0) return null;
  return new Date(Math.min(...ends) * 1000).toISOString();
}

function priceLookupKey(price: string | Stripe.Price | null | undefined): string | null {
  if (!price || typeof price === "string") return null;
  return price.lookup_key?.trim() || null;
}

export function planAndIntervalFromSubscription(
  subscription: Stripe.Subscription,
): { plan: BillingPlanId | null; interval: BillingInterval | null } {
  const metaPlan = subscription.metadata?.plan;
  const metaInterval = subscription.metadata?.interval;
  let plan = isBillingPlanId(metaPlan) ? metaPlan : null;
  let interval = isBillingInterval(metaInterval) ? metaInterval : null;

  for (const item of subscription.items.data) {
    const lookup = priceLookupKey(item.price);
    if (!lookup || isExtraUserLookupKey(lookup)) continue;
    const matched = planFromLookupKey(lookup);
    if (!matched) continue;
    plan = matched.plan;
    interval = matched.interval;
    break;
  }

  if (!interval) {
    const recurring = subscription.items.data.find((item) => {
      const lookup = priceLookupKey(item.price);
      return lookup && !isExtraUserLookupKey(lookup);
    })?.price;
    if (recurring && typeof recurring !== "string") {
      if (recurring.recurring?.interval === "year") interval = "annual";
      if (recurring.recurring?.interval === "month") interval = "monthly";
    }
  }

  return { plan, interval };
}

export function planFromSubscription(
  subscription: Stripe.Subscription,
): BillingPlanId | null {
  return planAndIntervalFromSubscription(subscription).plan;
}

export function customerIdOf(
  customer: string | Stripe.Customer | Stripe.DeletedCustomer | null,
): string | null {
  if (!customer) return null;
  if (typeof customer === "string") return customer;
  if ("deleted" in customer && customer.deleted) return null;
  return customer.id;
}

export async function upsertWorkspaceSubscription(
  admin: SupabaseClient,
  patch: {
    organizationId: string;
    stripeCustomerId?: string | null;
    stripeSubscriptionId?: string | null;
    plan?: BillingPlanId | null;
    interval?: BillingInterval | null;
    status?: WorkspaceSubscriptionStatus;
    trialEndsAt?: string | null;
    currentPeriodEnd?: string | null;
    cancelAtPeriodEnd?: boolean;
  },
): Promise<void> {
  const existing = await readWorkspaceSubscription(admin, patch.organizationId);
  const row = {
    organization_id: patch.organizationId,
    stripe_customer_id:
      patch.stripeCustomerId === undefined
        ? (existing?.stripe_customer_id ?? null)
        : patch.stripeCustomerId,
    stripe_subscription_id:
      patch.stripeSubscriptionId === undefined
        ? (existing?.stripe_subscription_id ?? null)
        : patch.stripeSubscriptionId,
    plan: patch.plan === undefined ? (existing?.plan ?? null) : patch.plan,
    interval:
      patch.interval === undefined ? (existing?.interval ?? null) : patch.interval,
    status: patch.status ?? existing?.status ?? "none",
    trial_ends_at:
      patch.trialEndsAt === undefined
        ? (existing?.trial_ends_at ?? null)
        : patch.trialEndsAt,
    current_period_end:
      patch.currentPeriodEnd === undefined
        ? (existing?.current_period_end ?? null)
        : patch.currentPeriodEnd,
    cancel_at_period_end:
      patch.cancelAtPeriodEnd === undefined
        ? (existing?.cancel_at_period_end ?? false)
        : patch.cancelAtPeriodEnd,
    updated_at: new Date().toISOString(),
  };
  const { error } = await admin.from("workspace_subscriptions").upsert(row, {
    onConflict: "organization_id",
  });
  if (error) throw new Error(error.message);
}

export async function syncWorkspaceFromSubscription(
  admin: SupabaseClient,
  organizationId: string,
  subscription: Stripe.Subscription,
  statusOverride?: WorkspaceSubscriptionStatus,
): Promise<void> {
  const matched = planAndIntervalFromSubscription(subscription);
  const trialEnd =
    typeof subscription.trial_end === "number" && subscription.trial_end > 0
      ? new Date(subscription.trial_end * 1000).toISOString()
      : undefined;
  await upsertWorkspaceSubscription(admin, {
    organizationId,
    stripeCustomerId: customerIdOf(subscription.customer),
    stripeSubscriptionId: subscription.id,
    plan: matched.plan,
    interval: matched.interval,
    status: statusOverride ?? normalizeSubscriptionStatus(subscription.status),
    ...(trialEnd ? { trialEndsAt: trialEnd } : {}),
    currentPeriodEnd: subscriptionPeriodEndIso(subscription),
    cancelAtPeriodEnd: Boolean(subscription.cancel_at_period_end),
  });
}
