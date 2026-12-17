/**
 * Jobsflow SaaS plans. Prices are resolved by Stripe lookup key, never by
 * a price id in code or env.
 *
 * Each plan includes 1 user. Extra users use the extra-user price that
 * matches the plan interval.
 */

export const BILLING_PLAN_IDS = ["core", "connect", "grow"] as const;

export type BillingPlanId = (typeof BILLING_PLAN_IDS)[number];

export type BillingInterval = "monthly" | "annual";

export type BillingPlan = {
  id: BillingPlanId;
  name: string;
  monthlyUsd: number;
  annualUsd: number;
  includedUsers: number;
  summary: string;
  lookupKeys: Record<BillingInterval, string>;
};

export const BILLING_PLANS: BillingPlan[] = [
  {
    id: "core",
    name: "Core",
    monthlyUsd: 49,
    annualUsd: 348,
    includedUsers: 1,
    summary: "Quotes, jobs, invoices, and online payments for a solo shop.",
    lookupKeys: {
      monthly: "jobsflow_core_monthly",
      annual: "jobsflow_core_annual",
    },
  },
  {
    id: "connect",
    name: "Connect",
    monthlyUsd: 139,
    annualUsd: 1188,
    includedUsers: 1,
    summary: "Reminders, follow-ups, checklists, and QuickBooks sync.",
    lookupKeys: {
      monthly: "jobsflow_connect_monthly",
      annual: "jobsflow_connect_annual",
    },
  },
  {
    id: "grow",
    name: "Grow",
    monthlyUsd: 199,
    annualUsd: 1788,
    includedUsers: 1,
    summary: "Job costing, two-way SMS, and custom workflow automations.",
    lookupKeys: {
      monthly: "jobsflow_grow_monthly",
      annual: "jobsflow_grow_annual",
    },
  },
];

export const EXTRA_USER_LOOKUP_KEYS: Record<BillingInterval, string> = {
  monthly: "jobsflow_extra_user_monthly",
  annual: "jobsflow_extra_user_annual",
};

export const EXTRA_USER_MONTHLY_USD = 29;
export const EXTRA_USER_ANNUAL_USD = 348;

export const BILLING_TRIAL_DAYS = 14;

export const BILLING_LOOKUP_KEYS = [
  ...BILLING_PLANS.flatMap((plan) => [
    plan.lookupKeys.monthly,
    plan.lookupKeys.annual,
  ]),
  EXTRA_USER_LOOKUP_KEYS.monthly,
  EXTRA_USER_LOOKUP_KEYS.annual,
];

export function isBillingPlanId(value: string | null | undefined): value is BillingPlanId {
  return BILLING_PLAN_IDS.includes(value as BillingPlanId);
}

export function isBillingInterval(
  value: string | null | undefined,
): value is BillingInterval {
  return value === "monthly" || value === "annual";
}

export function billingPlan(id: string | null | undefined): BillingPlan | null {
  if (!isBillingPlanId(id)) return null;
  return BILLING_PLANS.find((plan) => plan.id === id) ?? null;
}

export function planLookupKey(
  planId: BillingPlanId,
  interval: BillingInterval,
): string {
  return billingPlan(planId)!.lookupKeys[interval];
}

export function extraUserLookupKey(interval: BillingInterval): string {
  return EXTRA_USER_LOOKUP_KEYS[interval];
}

export function planFromLookupKey(
  lookupKey: string | null | undefined,
): { plan: BillingPlanId; interval: BillingInterval } | null {
  const wanted = lookupKey?.trim();
  if (!wanted) return null;
  for (const plan of BILLING_PLANS) {
    if (plan.lookupKeys.monthly === wanted) {
      return { plan: plan.id, interval: "monthly" };
    }
    if (plan.lookupKeys.annual === wanted) {
      return { plan: plan.id, interval: "annual" };
    }
  }
  return null;
}

export function intervalFromLookupKey(
  lookupKey: string | null | undefined,
): BillingInterval | null {
  const plan = planFromLookupKey(lookupKey);
  if (plan) return plan.interval;
  if (lookupKey === EXTRA_USER_LOOKUP_KEYS.monthly) return "monthly";
  if (lookupKey === EXTRA_USER_LOOKUP_KEYS.annual) return "annual";
  return null;
}

export function isExtraUserLookupKey(lookupKey: string | null | undefined): boolean {
  return (
    lookupKey === EXTRA_USER_LOOKUP_KEYS.monthly ||
    lookupKey === EXTRA_USER_LOOKUP_KEYS.annual
  );
}

/** Extra seats billed on top of the 1 user included in every plan. */
export function extraUserQuantity(userCount: number): number {
  const users = Number.isFinite(userCount) ? Math.floor(userCount) : 1;
  return Math.max(0, users - 1);
}
