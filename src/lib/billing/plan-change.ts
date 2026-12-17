const PLAN_LOOKUP_KEYS = new Set([
  "jobsflow_core_monthly",
  "jobsflow_core_annual",
  "jobsflow_connect_monthly",
  "jobsflow_connect_annual",
  "jobsflow_grow_monthly",
  "jobsflow_grow_annual",
]);

const EXTRA_USER_LOOKUP_KEYS = new Set([
  "jobsflow_extra_user_monthly",
  "jobsflow_extra_user_annual",
]);

export type SubscriptionPlanItem = {
  id: string;
  lookupKey: string | null;
  quantity: number;
};

export type SubscriptionPlanChangeItem =
  | { id: string; price: string; quantity: number }
  | { id: string; deleted: true }
  | { price: string; quantity: number };

function isPlanLookupKey(lookupKey: string | null): boolean {
  return Boolean(lookupKey && PLAN_LOOKUP_KEYS.has(lookupKey));
}

function isExtraLookupKey(lookupKey: string | null): boolean {
  return Boolean(lookupKey && EXTRA_USER_LOOKUP_KEYS.has(lookupKey));
}

/**
 * Swap the base plan and extra-user items together.
 * Stripe's portal cannot change a subscription that has more than one item,
 * so Jobsflow updates both prices to the matching interval.
 */
export function subscriptionPlanChangeItems(input: {
  items: SubscriptionPlanItem[];
  planPriceId: string;
  extraUserPriceId: string;
  extraQuantity: number;
}): SubscriptionPlanChangeItem[] {
  const planItem = input.items.find((item) => isPlanLookupKey(item.lookupKey));
  if (!planItem) {
    throw new Error("Subscription has no Jobsflow plan item.");
  }
  const extraItem = input.items.find((item) => isExtraLookupKey(item.lookupKey));
  const extraQuantity = Math.max(0, Math.floor(input.extraQuantity));
  const changes: SubscriptionPlanChangeItem[] = [
    { id: planItem.id, price: input.planPriceId, quantity: 1 },
  ];

  if (extraQuantity > 0) {
    if (extraItem) {
      changes.push({
        id: extraItem.id,
        price: input.extraUserPriceId,
        quantity: extraQuantity,
      });
    } else {
      changes.push({
        price: input.extraUserPriceId,
        quantity: extraQuantity,
      });
    }
  } else if (extraItem) {
    changes.push({ id: extraItem.id, deleted: true });
  }

  return changes;
}

export function planChangeAlreadyApplied(input: {
  items: SubscriptionPlanItem[];
  planLookupKey: string;
  extraUserLookupKey: string;
  extraQuantity: number;
}): boolean {
  const planItem = input.items.find((item) => isPlanLookupKey(item.lookupKey));
  const extraItem = input.items.find((item) => isExtraLookupKey(item.lookupKey));
  const extraQuantity = Math.max(0, Math.floor(input.extraQuantity));
  if (!planItem || planItem.lookupKey !== input.planLookupKey) return false;
  if (extraQuantity === 0) return !extraItem;
  return (
    extraItem?.lookupKey === input.extraUserLookupKey &&
    extraItem.quantity === extraQuantity
  );
}
