/**
 * Jobsflow plans copy Jobber month-to-month list prices (1-user starting tier;
 * Plus starts at 5 users). Billed flat per workspace. Price IDs live in env.
 *
 * https://www.getjobber.com/pricing/ — no-commitment monthly, checked 2026-12-17.
 * Trial is none: Checkout charges immediately so a paid test card lands active.
 */

export const BILLING_PLAN_IDS = ["core", "connect", "grow", "plus"] as const;

export type BillingPlanId = (typeof BILLING_PLAN_IDS)[number];

export type BillingPlan = {
  id: BillingPlanId;
  name: string;
  monthlyUsd: number;
  includedUsers: number;
  priceEnv: string;
  summary: string;
};

export const BILLING_PLANS: BillingPlan[] = [
  {
    id: "core",
    name: "Core",
    monthlyUsd: 49,
    includedUsers: 1,
    priceEnv: "STRIPE_PRICE_CORE_MONTHLY",
    summary: "Quotes, jobs, invoices, and online payments for a solo shop.",
  },
  {
    id: "connect",
    name: "Connect",
    monthlyUsd: 139,
    includedUsers: 1,
    priceEnv: "STRIPE_PRICE_CONNECT_MONTHLY",
    summary: "Reminders, follow-ups, checklists, and QuickBooks sync.",
  },
  {
    id: "grow",
    name: "Grow",
    monthlyUsd: 199,
    includedUsers: 1,
    priceEnv: "STRIPE_PRICE_GROW_MONTHLY",
    summary: "Job costing, two-way SMS, and custom workflow automations.",
  },
  {
    id: "plus",
    name: "Plus",
    monthlyUsd: 499,
    includedUsers: 5,
    priceEnv: "STRIPE_PRICE_PLUS_MONTHLY",
    summary: "Plus features for a crew, starting at 5 users.",
  },
];

export const BILLING_TRIAL_DAYS = 0;

export function isBillingPlanId(value: string | null | undefined): value is BillingPlanId {
  return BILLING_PLAN_IDS.includes(value as BillingPlanId);
}

export function billingPlan(id: string | null | undefined): BillingPlan | null {
  if (!isBillingPlanId(id)) return null;
  return BILLING_PLANS.find((plan) => plan.id === id) ?? null;
}

export function priceIdForPlan(id: string | null | undefined): string | undefined {
  const plan = billingPlan(id);
  if (!plan) return undefined;
  return process.env[plan.priceEnv]?.trim() || undefined;
}

export function planIdForPriceId(priceId: string | null | undefined): BillingPlanId | null {
  const wanted = priceId?.trim();
  if (!wanted) return null;
  for (const plan of BILLING_PLANS) {
    if (process.env[plan.priceEnv]?.trim() === wanted) return plan.id;
  }
  return null;
}

export function missingBillingPriceEnv(): string[] {
  return BILLING_PLANS.filter((plan) => !process.env[plan.priceEnv]?.trim()).map(
    (plan) => plan.priceEnv,
  );
}
