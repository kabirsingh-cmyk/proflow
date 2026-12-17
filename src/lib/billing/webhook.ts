import type { SupabaseClient } from "@supabase/supabase-js";
import type Stripe from "stripe";
import { normalizeSubscriptionStatus } from "@/lib/billing/access";
import {
  billingEventCreatedIso,
  decideBillingEvent,
} from "@/lib/billing/event-order";
import {
  isConnectStripeEvent,
  isSubscriptionCheckoutSession,
  subscriptionWorkspaceId,
} from "@/lib/billing/events";
import { syncSubscriptionSeats } from "@/lib/billing/seats";
import {
  customerIdOf,
  findWorkspaceByStripeCustomer,
  findWorkspaceByStripeSubscription,
  readWorkspaceSubscription,
  syncWorkspaceFromSubscription,
  upsertWorkspaceSubscription,
} from "@/lib/billing/subscription";

function invoiceSubscriptionId(invoice: Stripe.Invoice): string | null {
  const parent = invoice.parent?.subscription_details?.subscription;
  if (typeof parent === "string" && parent) return parent;
  if (parent && typeof parent === "object" && "id" in parent) return parent.id;
  return null;
}

async function resolveWorkspaceId(
  admin: SupabaseClient,
  input: {
    metadata?: Stripe.Metadata | null;
    subscriptionId?: string | null;
    customerId?: string | null;
  },
): Promise<string | null> {
  const fromMeta = subscriptionWorkspaceId(input.metadata ?? null);
  if (fromMeta) return fromMeta;
  if (input.subscriptionId) {
    const bySub = await findWorkspaceByStripeSubscription(
      admin,
      input.subscriptionId,
    );
    if (bySub) return bySub.organization_id;
  }
  if (input.customerId) {
    const byCustomer = await findWorkspaceByStripeCustomer(
      admin,
      input.customerId,
    );
    if (byCustomer) return byCustomer.organization_id;
  }
  return null;
}

async function billingUpdateAllowed(
  admin: SupabaseClient,
  workspaceId: string,
  input: {
    eventCreated: number;
    incomingSubscriptionId?: string | null;
    incomingStatus?: string | null;
  },
): Promise<boolean> {
  const existing = await readWorkspaceSubscription(admin, workspaceId);
  const decision = decideBillingEvent({
    lastEventAt: existing?.last_event_at,
    eventCreated: input.eventCreated,
    existingStatus: existing?.status,
    existingSubscriptionId: existing?.stripe_subscription_id,
    incomingSubscriptionId: input.incomingSubscriptionId,
    incomingStatus: input.incomingStatus,
  });
  if (decision === "apply") return true;
  console.info(
    `[stripe billing] ignored ${decision} event for workspace ${workspaceId}`,
  );
  return false;
}

/**
 * Platform Billing events only. Connected-account events (event.account set)
 * are job or invoice payments and must never update workspace subscriptions.
 */
export async function handlePlatformBillingEvent(
  stripe: Stripe,
  admin: SupabaseClient,
  event: Stripe.Event,
): Promise<boolean> {
  if (isConnectStripeEvent(event.account)) return false;

  switch (event.type) {
    case "checkout.session.completed": {
      const session = event.data.object as Stripe.Checkout.Session;
      if (!isSubscriptionCheckoutSession(session)) return false;
      await handleSubscriptionCheckout(stripe, admin, session, event.created);
      return true;
    }
    case "customer.subscription.created":
    case "customer.subscription.updated": {
      const subscription = event.data.object as Stripe.Subscription;
      await handleSubscriptionUpsert(stripe, admin, subscription, event.created);
      return true;
    }
    case "customer.subscription.deleted": {
      const subscription = event.data.object as Stripe.Subscription;
      await handleSubscriptionDeleted(admin, subscription, event.created);
      return true;
    }
    case "invoice.paid": {
      const invoice = event.data.object as Stripe.Invoice;
      await handleInvoicePaid(stripe, admin, invoice, event.created);
      return true;
    }
    case "invoice.payment_failed": {
      const invoice = event.data.object as Stripe.Invoice;
      await handleInvoicePaymentFailed(stripe, admin, invoice, event.created);
      return true;
    }
    default:
      return false;
  }
}

async function handleSubscriptionCheckout(
  stripe: Stripe,
  admin: SupabaseClient,
  session: Stripe.Checkout.Session,
  eventCreated: number,
) {
  const workspaceId =
    subscriptionWorkspaceId(session.metadata) ||
    session.client_reference_id?.trim() ||
    null;
  if (!workspaceId) {
    console.error(
      "[stripe billing] subscription checkout missing workspace_id",
      session.id,
    );
    return;
  }

  const subscriptionId =
    typeof session.subscription === "string"
      ? session.subscription
      : session.subscription?.id;
  const customerId = customerIdOf(session.customer);

  if (!subscriptionId) {
    const allowed = await billingUpdateAllowed(admin, workspaceId, {
      eventCreated,
      incomingStatus: null,
    });
    if (!allowed) return;
    await upsertWorkspaceSubscription(admin, {
      organizationId: workspaceId,
      stripeCustomerId: customerId,
      lastEventAt: billingEventCreatedIso(eventCreated),
    });
    return;
  }

  const subscription = await stripe.subscriptions.retrieve(subscriptionId, {
    expand: ["items.data.price"],
  });
  const allowed = await billingUpdateAllowed(admin, workspaceId, {
    eventCreated,
    incomingSubscriptionId: subscription.id,
    incomingStatus: subscription.status,
  });
  if (!allowed) return;
  await syncWorkspaceFromSubscription(
    admin,
    workspaceId,
    subscription,
    undefined,
    billingEventCreatedIso(eventCreated),
  );
  await syncSubscriptionSeats(stripe, admin, workspaceId);
}

async function handleSubscriptionUpsert(
  stripe: Stripe,
  admin: SupabaseClient,
  subscription: Stripe.Subscription,
  eventCreated: number,
) {
  const workspaceId = await resolveWorkspaceId(admin, {
    metadata: subscription.metadata,
    subscriptionId: subscription.id,
    customerId: customerIdOf(subscription.customer),
  });
  if (!workspaceId) {
    console.error(
      "[stripe billing] subscription has no workspace",
      subscription.id,
    );
    return;
  }
  const expanded = subscription.items.data.some(
    (item) => typeof item.price !== "string" && item.price?.lookup_key,
  )
    ? subscription
    : await stripe.subscriptions.retrieve(subscription.id, {
        expand: ["items.data.price"],
      });
  const allowed = await billingUpdateAllowed(admin, workspaceId, {
    eventCreated,
    incomingSubscriptionId: expanded.id,
    incomingStatus: expanded.status,
  });
  if (!allowed) return;
  await syncWorkspaceFromSubscription(
    admin,
    workspaceId,
    expanded,
    undefined,
    billingEventCreatedIso(eventCreated),
  );
  await syncSubscriptionSeats(stripe, admin, workspaceId);
}

async function handleSubscriptionDeleted(
  admin: SupabaseClient,
  subscription: Stripe.Subscription,
  eventCreated: number,
) {
  const workspaceId = await resolveWorkspaceId(admin, {
    metadata: subscription.metadata,
    subscriptionId: subscription.id,
    customerId: customerIdOf(subscription.customer),
  });
  if (!workspaceId) return;
  const allowed = await billingUpdateAllowed(admin, workspaceId, {
    eventCreated,
    incomingSubscriptionId: subscription.id,
    incomingStatus: "canceled",
  });
  if (!allowed) return;
  await upsertWorkspaceSubscription(admin, {
    organizationId: workspaceId,
    stripeCustomerId: customerIdOf(subscription.customer),
    stripeSubscriptionId: subscription.id,
    status: "canceled",
    cancelAtPeriodEnd: false,
    currentPeriodEnd: null,
    lastEventAt: billingEventCreatedIso(eventCreated),
  });
}

async function handleInvoicePaid(
  stripe: Stripe,
  admin: SupabaseClient,
  invoice: Stripe.Invoice,
  eventCreated: number,
) {
  const subscriptionId = invoiceSubscriptionId(invoice);
  if (!subscriptionId) return;
  const subscription = await stripe.subscriptions.retrieve(subscriptionId, {
    expand: ["items.data.price"],
  });
  const workspaceId = await resolveWorkspaceId(admin, {
    metadata: subscription.metadata,
    subscriptionId,
    customerId: customerIdOf(invoice.customer),
  });
  if (!workspaceId) return;
  const allowed = await billingUpdateAllowed(admin, workspaceId, {
    eventCreated,
    incomingSubscriptionId: subscription.id,
    incomingStatus: subscription.status,
  });
  if (!allowed) return;
  await syncWorkspaceFromSubscription(
    admin,
    workspaceId,
    subscription,
    normalizeSubscriptionStatus(subscription.status),
    billingEventCreatedIso(eventCreated),
  );
}

async function handleInvoicePaymentFailed(
  stripe: Stripe,
  admin: SupabaseClient,
  invoice: Stripe.Invoice,
  eventCreated: number,
) {
  const subscriptionId = invoiceSubscriptionId(invoice);
  if (!subscriptionId) return;
  const subscription = await stripe.subscriptions.retrieve(subscriptionId, {
    expand: ["items.data.price"],
  });
  const workspaceId = await resolveWorkspaceId(admin, {
    metadata: subscription.metadata,
    subscriptionId,
    customerId: customerIdOf(invoice.customer),
  });
  if (!workspaceId) return;
  const allowed = await billingUpdateAllowed(admin, workspaceId, {
    eventCreated,
    incomingSubscriptionId: subscription.id,
    incomingStatus: "past_due",
  });
  if (!allowed) return;
  await syncWorkspaceFromSubscription(
    admin,
    workspaceId,
    subscription,
    "past_due",
    billingEventCreatedIso(eventCreated),
  );
}
