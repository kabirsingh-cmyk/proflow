import { NextResponse, type NextRequest } from "next/server";
import { creditMemoTotalCents } from "@/lib/credit-memos";
import {
  invoiceBalanceCents,
  type Invoice,
  type InvoiceLineItem,
} from "@/lib/invoices";
import { creditMemoFromRow } from "@/lib/workspace/mappers";
import { getStripe } from "@/lib/stripe/client";
import { jobPaymentMetadata } from "@/lib/stripe/job-payment";
import {
  isQuickBooksImportedInvoiceId,
  portalCheckoutIdempotencyKey,
  portalCheckoutRefusal,
  QUICKBOOKS_INVOICE_CHECKOUT_ERROR,
  type PortalCheckoutSession,
} from "@/lib/stripe/portal-checkout-guard";
import { isStripeConfigured } from "@/lib/stripe/env";
import {
  PORTAL_CHECKOUT_GENERIC_ERROR,
  portalCheckoutFailureLog,
} from "@/lib/stripe/portal-checkout-error";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";

type PortalLink = {
  organization_id?: string;
  customer_id?: string;
};

/**
 * Portal card pay (honest collect).
 * GET  → { available } when this customer's shop has Stripe charges enabled.
 * POST → Checkout Session on the connected account for the balance due.
 * Payment is recorded only from the Stripe webhook — never marked paid here.
 */
export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id: invoiceId } = await context.params;
  const gate = await resolvePortalInvoice(invoiceId);
  if (!gate.ok) {
    return NextResponse.json(
      { ok: false, available: false, error: gate.error, code: gate.code },
      { status: gate.status },
    );
  }

  if (isQuickBooksImportedInvoiceId(invoiceId)) {
    return NextResponse.json({
      ok: true,
      available: false,
      reason: "quickbooks_invoice",
      error: QUICKBOOKS_INVOICE_CHECKOUT_ERROR,
    });
  }

  if (!isStripeConfigured()) {
    return NextResponse.json({
      ok: true,
      available: false,
      reason: "not_configured",
    });
  }

  const { data: enabled, error } = await gate.sb.rpc(
    "portal_stripe_charges_enabled",
    { p_org: gate.orgId },
  );
  if (error) {
    return NextResponse.json(
      { ok: false, available: false, error: error.message },
      { status: 500 },
    );
  }

  return NextResponse.json({
    ok: true,
    available: enabled === true,
    reason: enabled === true ? null : "shop_not_ready",
  });
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id: invoiceId } = await context.params;
  const gate = await resolvePortalInvoice(invoiceId);
  if (!gate.ok) {
    return NextResponse.json(
      { ok: false, error: gate.error, code: gate.code },
      { status: gate.status },
    );
  }

  if (isQuickBooksImportedInvoiceId(invoiceId)) {
    return NextResponse.json(
      {
        ok: false,
        error: QUICKBOOKS_INVOICE_CHECKOUT_ERROR,
        code: "quickbooks_invoice",
      },
      { status: 400 },
    );
  }

  if (!isStripeConfigured()) {
    return NextResponse.json(
      {
        ok: false,
        error: "Card payments are not configured yet.",
        code: "not_configured",
      },
      { status: 503 },
    );
  }

  const stripe = getStripe();
  if (!stripe) {
    return NextResponse.json(
      { ok: false, error: "Card payments are not configured yet." },
      { status: 503 },
    );
  }

  const { data: enabled } = await gate.sb.rpc("portal_stripe_charges_enabled", {
    p_org: gate.orgId,
  });
  if (enabled !== true) {
    return NextResponse.json(
      {
        ok: false,
        error: "This business is not accepting card payments online yet.",
        code: "shop_not_ready",
      },
      { status: 400 },
    );
  }

  const admin = createAdminClient();
  if (!admin) {
    return NextResponse.json(
      { ok: false, error: "Server is missing service role for Stripe checkout." },
      { status: 500 },
    );
  }
  const { data: adminConn } = await admin
    .from("stripe_connections")
    .select("stripe_account_id, charges_enabled")
    .eq("organization_id", gate.orgId)
    .maybeSingle();
  if (!adminConn?.charges_enabled || !adminConn.stripe_account_id) {
    return NextResponse.json(
      {
        ok: false,
        error: "This business is not accepting card payments online yet.",
        code: "shop_not_ready",
      },
      { status: 400 },
    );
  }
  const accountId = String(adminConn.stripe_account_id);

  const [{ data: recorded }, { data: charges, error: chargeError }] =
    await Promise.all([
      admin
        .from("payments")
        .select("reference")
        .eq("organization_id", gate.orgId)
        .eq("invoice_id", invoiceId)
        .like("reference", "stripe:%"),
      admin
        .from("stripe_invoice_charges")
        .select("session_id")
        .eq("organization_id", gate.orgId)
        .eq("invoice_id", invoiceId),
    ]);
  if (chargeError && !/stripe_invoice_charges|schema cache|does not exist/i.test(chargeError.message)) {
    return NextResponse.json(
      {
        ok: false,
        error: "Could not confirm whether this invoice already has a card payment.",
        code: "checkout_check_failed",
      },
      { status: 503 },
    );
  }
  const recordedStripeSessionIds = [
    ...new Set([
      ...((recorded ?? []) as { reference?: string }[])
        .map((row) =>
          typeof row.reference === "string" && row.reference.startsWith("stripe:")
            ? row.reference.slice("stripe:".length)
            : "",
        )
        .filter(Boolean),
      ...((charges ?? []) as { session_id?: string }[])
        .map((row) => (typeof row.session_id === "string" ? row.session_id : ""))
        .filter(Boolean),
    ]),
  ];
  let sessions;
  try {
    sessions = await listPortalCheckoutSessions(stripe, accountId, invoiceId);
  } catch {
    return NextResponse.json(
      {
        ok: false,
        error: "Could not confirm whether this invoice already has a card payment.",
        code: "checkout_check_failed",
      },
      { status: 503 },
    );
  }
  const decision = portalCheckoutRefusal({
    invoiceId,
    balanceCents: gate.balanceCents,
    invoiceStatus: gate.invoiceStatus,
    recordedStripeSessionIds,
    sessions,
  });
  if (decision.refuse) {
    return NextResponse.json(
      { ok: false, error: decision.error, code: decision.code },
      { status: decision.status },
    );
  }
  if (decision.expireSessionIds.length > 0) {
    try {
      await expirePortalCheckoutSessions(
        stripe,
        accountId,
        decision.expireSessionIds,
      );
    } catch {
      return NextResponse.json(
        {
          ok: false,
          error: "Could not refresh checkout for the current invoice balance.",
          code: "checkout_expire_failed",
        },
        { status: 503 },
      );
    }
  }
  if (decision.reuseUrl) {
    return NextResponse.json({
      ok: true,
      url: decision.reuseUrl,
    });
  }

  const origin = request.nextUrl.origin;
  const successUrl = `${origin}/portal/invoices/${encodeURIComponent(invoiceId)}?paid=1`;
  const cancelUrl = `${origin}/portal/invoices/${encodeURIComponent(invoiceId)}?pay=cancelled`;

  try {
    const session = await stripe.checkout.sessions.create(
      {
        mode: "payment",
        success_url: successUrl,
        cancel_url: cancelUrl,
        customer_email: gate.customerEmail || undefined,
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency: "usd",
              unit_amount: gate.balanceCents,
              product_data: {
                name: gate.invoiceLabel,
                description: `Invoice payment · ${gate.businessName || "Jobsflow"}`,
              },
            },
          },
        ],
        metadata: jobPaymentMetadata({
          workspaceId: gate.orgId,
          invoiceId,
          customerId: gate.customerId,
        }),
        payment_intent_data: {
          // Platform fee stays 0. Direct charge lands on the contractor account.
          metadata: jobPaymentMetadata({
            workspaceId: gate.orgId,
            invoiceId,
            customerId: gate.customerId,
          }),
        },
      },
      {
        stripeAccount: accountId,
        idempotencyKey: portalCheckoutIdempotencyKey(
          invoiceId,
          gate.balanceCents,
          sessions.length,
        ),
      },
    );

    if (!session.url) {
      return NextResponse.json(
        { ok: false, error: "Stripe did not return a checkout URL." },
        { status: 500 },
      );
    }

    return NextResponse.json({
      ok: true,
      url: session.url,
      sessionId: session.id,
    });
  } catch (err) {
    console.error("[portal checkout]", portalCheckoutFailureLog(err));
    return NextResponse.json(
      {
        ok: false,
        error: PORTAL_CHECKOUT_GENERIC_ERROR,
      },
      { status: 500 },
    );
  }
}

async function resolvePortalInvoice(invoiceId: string): Promise<
  | {
      ok: true;
      sb: Awaited<ReturnType<typeof createClient>>;
      orgId: string;
      customerId: string;
      balanceCents: number;
      invoiceStatus: string;
      invoiceLabel: string;
      businessName: string;
      customerEmail: string | null;
    }
  | { ok: false; status: number; code: string; error: string }
> {
  if (!isSupabaseConfigured()) {
    return {
      ok: false,
      status: 503,
      code: "not_configured",
      error: "Portal pay needs a live Jobsflow workspace.",
    };
  }

  const sb = await createClient();
  const { data: userData } = await sb.auth.getUser();
  const user = userData?.user;
  if (!user) {
    return {
      ok: false,
      status: 401,
      code: "not_signed_in",
      error: "Sign in to pay this invoice.",
    };
  }

  const { data: linksRaw } = await sb.rpc("get_my_portal_links");
  const links = (Array.isArray(linksRaw) ? linksRaw : []) as PortalLink[];
  if (links.length === 0) {
    return {
      ok: false,
      status: 403,
      code: "not_portal",
      error: "This account is not linked to a customer portal.",
    };
  }

  const { data: invoice, error } = await sb
    .from("invoices")
    .select(
      "id, number, status, customer_id, organization_id, line_items, tax_rate_bps, tax_cents, amount_paid_cents",
    )
    .eq("id", invoiceId)
    .maybeSingle();

  if (error || !invoice) {
    return {
      ok: false,
      status: 404,
      code: "not_found",
      error: "Invoice not found.",
    };
  }

  const orgId = String(invoice.organization_id);
  const customerId = String(invoice.customer_id);
  const link = links.find(
    (item) =>
      String(item.organization_id) === orgId &&
      String(item.customer_id) === customerId,
  );
  if (!link) {
    return {
      ok: false,
      status: 403,
      code: "forbidden",
      error: "This invoice is not on your account.",
    };
  }

  if (invoice.status !== "sent" && invoice.status !== "overdue") {
    return {
      ok: false,
      status: 400,
      code: "not_payable",
      error: "This invoice cannot be paid online right now.",
    };
  }

  const lineItems = parseLineItems(invoice.line_items);
  const stub = {
    status: invoice.status as Invoice["status"],
    lineItems,
    taxRateBps: Number(invoice.tax_rate_bps) || 0,
    taxCents:
      typeof invoice.tax_cents === "number" ? invoice.tax_cents : null,
    amountPaidCents: Number(invoice.amount_paid_cents) || 0,
    creditAppliedCents: 0,
  } as Pick<
    Invoice,
    "status" | "lineItems" | "taxRateBps" | "taxCents" | "amountPaidCents" | "creditAppliedCents"
  >;
  const { data: qbConnected } = await sb.rpc("org_quickbooks_connected", { p_org: orgId });
  if (qbConnected !== true) {
    const { data: creditRows } = await sb
      .from("credit_memos")
      .select("line_items, tax_rate_bps, status, invoice_id")
      .eq("invoice_id", invoiceId)
      .eq("status", "issued");
    stub.creditAppliedCents = ((creditRows ?? []) as Record<string, unknown>[]).reduce(
      (sum, row) => sum + creditMemoTotalCents(creditMemoFromRow(row)),
      0,
    );
  }
  const balanceCents = invoiceBalanceCents(stub as Invoice);

  const { data: orgRaw } = await sb.rpc("get_portal_organization", { p_org_id: orgId });
  const org =
    orgRaw && typeof orgRaw === "object"
      ? (orgRaw as { name?: unknown; settings?: unknown })
      : null;
  const settings =
    org?.settings && typeof org.settings === "object"
      ? (org.settings as Record<string, unknown>)
      : {};
  const businessName =
    (typeof settings.businessName === "string" && settings.businessName) ||
    (typeof org?.name === "string" ? org.name : "") ||
    "Business";

  const { data: customer } = await sb
    .from("customers")
    .select("email")
    .eq("id", customerId)
    .maybeSingle();

  const number =
    typeof invoice.number === "number"
      ? invoice.number
      : Number(invoice.number) || 0;

  return {
    ok: true,
    sb,
    orgId,
    customerId,
    balanceCents,
    invoiceStatus: String(invoice.status),
    invoiceLabel: number ? `Invoice #${number}` : "Invoice",
    businessName,
    customerEmail:
      typeof customer?.email === "string" && customer.email.trim()
        ? customer.email.trim()
        : user.email ?? null,
  };
}

async function expirePortalCheckoutSessions(
  stripe: NonNullable<ReturnType<typeof getStripe>>,
  accountId: string,
  sessionIds: string[],
): Promise<void> {
  for (const sessionId of sessionIds) {
    await stripe.checkout.sessions.expire(sessionId, {
      stripeAccount: accountId,
    });
  }
}

async function listPortalCheckoutSessions(
  stripe: NonNullable<ReturnType<typeof getStripe>>,
  accountId: string,
  invoiceId: string,
): Promise<PortalCheckoutSession[]> {
  const found: PortalCheckoutSession[] = [];
  let startingAfter: string | undefined;
  for (let page = 0; page < 5; page += 1) {
    const listed = await stripe.checkout.sessions.list(
      {
        limit: 100,
        ...(startingAfter ? { starting_after: startingAfter } : {}),
      },
      { stripeAccount: accountId },
    );
    for (const session of listed.data) {
      const sessionInvoice =
        session.metadata?.invoice_id || session.metadata?.jobsflow_invoice_id || null;
      if (sessionInvoice !== invoiceId) continue;
      found.push({
        id: session.id,
        url: session.url,
        status: session.status,
        paymentStatus: session.payment_status,
        invoiceId: sessionInvoice,
        amountTotal:
          typeof session.amount_total === "number" ? session.amount_total : null,
      });
    }
    if (!listed.has_more || listed.data.length === 0) break;
    startingAfter = listed.data[listed.data.length - 1]?.id;
  }
  return found;
}

function parseLineItems(raw: unknown): InvoiceLineItem[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((item, index) => {
    const row = (item && typeof item === "object" ? item : {}) as Record<
      string,
      unknown
    >;
    return {
      id: typeof row.id === "string" ? row.id : `line_${index}`,
      description: typeof row.description === "string" ? row.description : "",
      quantity: typeof row.quantity === "number" ? row.quantity : Number(row.quantity) || 0,
      unitCents:
        typeof row.unitCents === "number"
          ? row.unitCents
          : Number(row.unitCents) || 0,
      priceBookItemId:
        typeof row.priceBookItemId === "string" ? row.priceBookItemId : null,
    };
  });
}
