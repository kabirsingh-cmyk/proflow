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
import { isStripeConfigured } from "@/lib/stripe/env";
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

  if (gate.balanceCents <= 0) {
    return NextResponse.json(
      { ok: false, error: "This invoice is already paid.", code: "already_paid" },
      { status: 400 },
    );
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
      { stripeAccount: accountId },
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
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Could not start checkout",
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
    invoiceLabel: number ? `Invoice #${number}` : "Invoice",
    businessName,
    customerEmail:
      typeof customer?.email === "string" && customer.email.trim()
        ? customer.email.trim()
        : user.email ?? null,
  };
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
