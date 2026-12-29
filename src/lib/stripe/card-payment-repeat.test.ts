import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import Stripe from "stripe";
import { NextRequest } from "next/server";

type Row = Record<string, unknown>;

const ORG = "11111111-1111-4111-8111-111111111111";
const USER = "22222222-2222-4222-8222-222222222222";
const PORTAL_USER = "33333333-3333-4333-8333-333333333333";
const ACCOUNT = "acct_card_repeat";
const CONNECT_SECRET = "whsec_card_repeat_connect";
const EMAIL = "jane@example.com";
const AMOUNT = 5000;

const stripeSdk = new Stripe("sk_test_card_payment_repeat", {
  apiVersion: "2026-02-25.clover",
});

type ChargeState = {
  id: string;
  amount: number;
  amount_refunded: number;
  payment_intent: string;
};

const db = {
  invoices: [] as Row[],
  invoice_staff: [] as Row[],
  customers: [] as Row[],
  organizations: [] as Row[],
  organization_members: [] as Row[],
  payments: [] as Row[],
  stripe_invoice_charges: [] as Row[],
  stripe_connections: [] as Row[],
  credit_memos: [] as Row[],
  quickbooks_connections: [] as Row[],
};

const stripeState = {
  unreadable: false,
  intents: new Map<string, { id: string; latest_charge: string | null }>(),
  charges: new Map<string, ChargeState>(),
  disputes: new Map<string, Array<{ status: string; amount: number }>>(),
  sessions: [] as Row[],
  refunds: [] as Array<{ payment_intent: string; sessionId?: string }>,
};

let sendDuring: (() => void) | null = null;

function resetDb() {
  db.invoices = [];
  db.invoice_staff = [];
  db.customers = [];
  db.organizations = [];
  db.organization_members = [];
  db.payments = [];
  db.stripe_invoice_charges = [];
  db.stripe_connections = [];
  db.credit_memos = [];
  db.quickbooks_connections = [];
  stripeState.unreadable = false;
  stripeState.intents.clear();
  stripeState.charges.clear();
  stripeState.disputes.clear();
  stripeState.sessions = [];
  stripeState.refunds = [];
  sendDuring = null;
}

function seedShop(opts: {
  invoiceId?: string;
  jobId?: string | null;
  status?: string;
  amountPaid?: number;
} = {}) {
  const invoiceId = opts.invoiceId ?? "inv-card-repeat";
  db.organizations.push({
    id: ORG,
    name: "Repeat Shop",
    settings: { businessName: "Repeat Shop", proflowSendsCustomerMessages: true },
  });
  db.organization_members.push({
    organization_id: ORG,
    user_id: USER,
    role: "office",
  });
  db.customers.push({
    id: "cus-card-repeat",
    organization_id: ORG,
    company_name: "Repeat Co",
    first_name: "Jane",
    last_name: "Doe",
    email: EMAIL,
    phone: "",
    auth_user_id: PORTAL_USER,
  });
  db.invoices.push({
    id: invoiceId,
    organization_id: ORG,
    number: 44,
    customer_id: "cus-card-repeat",
    job_id: opts.jobId ?? null,
    status: opts.status ?? "sent",
    issue_date: "2026-12-01",
    due_date: "2026-12-15",
    line_items: [{ id: "l1", description: "Service", quantity: 1, unitCents: AMOUNT }],
    tax_rate_bps: 0,
    tax_cents: 0,
    notes: "",
    memo: "",
    sent_via: "email",
    sent_at: "2026-12-01T00:00:00.000Z",
    paid_at: opts.status === "paid" ? "2026-12-02T00:00:00.000Z" : null,
    amount_paid_cents: opts.amountPaid ?? 0,
    version: 1,
    created_at: "2026-12-01T00:00:00.000Z",
    updated_at: "2026-12-01T00:00:00.000Z",
    send_started_at: null,
  });
  db.invoice_staff.push({
    invoice_id: invoiceId,
    organization_id: ORG,
    notes: "",
    activity: [],
  });
  db.stripe_connections.push({
    organization_id: ORG,
    stripe_account_id: ACCOUNT,
    charges_enabled: true,
  });
  return invoiceId;
}

function seedCharge(input: {
  sessionId: string;
  invoiceId: string;
  paymentIntent: string;
  chargeId: string;
  amount?: number;
  refunded?: number;
}) {
  const amount = input.amount ?? AMOUNT;
  stripeState.intents.set(input.paymentIntent, {
    id: input.paymentIntent,
    latest_charge: input.chargeId,
  });
  stripeState.charges.set(input.chargeId, {
    id: input.chargeId,
    amount,
    amount_refunded: input.refunded ?? 0,
    payment_intent: input.paymentIntent,
  });
  stripeState.sessions.push({
    id: input.sessionId,
    object: "checkout.session",
    mode: "payment",
    payment_status: "paid",
    status: "complete",
    amount_total: amount,
    payment_intent: input.paymentIntent,
    url: "https://checkout.example/session",
    metadata: {
      type: "job_payment",
      invoice_id: input.invoiceId,
      workspace_id: ORG,
    },
  });
}

function tableRows(table: string): Row[] {
  const rows = (db as Record<string, Row[]>)[table];
  if (!rows) (db as Record<string, Row[]>)[table] = [];
  return (db as Record<string, Row[]>)[table]!;
}

function matches(row: Row, filters: Array<(row: Row) => boolean>) {
  return filters.every((match) => match(row));
}

function invoiceDue(invoice: Row) {
  const lines = Array.isArray(invoice.line_items) ? invoice.line_items : [];
  return lines.reduce((sum, line) => {
    const item = line as { quantity?: number; unitCents?: number };
    return sum + (Number(item.quantity) || 0) * (Number(item.unitCents) || 0);
  }, 0);
}

function applyPayments(invoiceId: string) {
  const invoice = db.invoices.find((row) => row.id === invoiceId);
  if (!invoice) return;
  const paid = db.payments
    .filter((row) => row.invoice_id === invoiceId)
    .reduce((sum, row) => sum + Number(row.amount_cents || 0), 0);
  invoice.amount_paid_cents = paid;
  if (paid >= invoiceDue(invoice) && invoice.status !== "void") {
    invoice.status = "paid";
    invoice.paid_at = new Date().toISOString();
  } else if (invoice.status === "paid" && paid < invoiceDue(invoice)) {
    invoice.status = "sent";
    invoice.paid_at = null;
  }
}

function recordStripePayment(args: Row) {
  const org = String(args.p_org ?? "");
  const invoiceId = String(args.p_invoice_id ?? "");
  const amount = Number(args.p_amount_cents);
  const sessionId = String(args.p_stripe_session_id ?? "").trim();
  const ref = `stripe:${sessionId}`;
  const existing = db.payments.find(
    (row) => row.organization_id === org && row.reference === ref,
  );
  const invoice = db.invoices.find(
    (row) => row.id === invoiceId && row.organization_id === org,
  );
  if (existing) {
    return {
      data: { invoice, payment: existing, duplicate: true },
      error: null,
    };
  }
  if (!invoice) return { data: null, error: { message: "Invoice not found" } };
  if (invoice.status === "void") {
    return { data: null, error: { message: "Voided invoices can't take payments" } };
  }
  if (invoice.status === "paid") {
    return { data: null, error: { message: "This invoice is already paid" } };
  }
  const paid = db.payments
    .filter((row) => row.invoice_id === invoiceId)
    .reduce((sum, row) => sum + Number(row.amount_cents || 0), 0);
  if (paid + amount > invoiceDue(invoice)) {
    return { data: null, error: { message: "That's more than the $0.00 still owed" } };
  }
  const payment = {
    id: `pay_${sessionId}`,
    organization_id: org,
    invoice_id: invoiceId,
    method: "card",
    amount_cents: amount,
    received_on: args.p_received_on,
    reference: ref,
    stripe_original_cents: amount,
  };
  db.payments.push(payment);
  if (
    !db.stripe_invoice_charges.some(
      (row) => row.organization_id === org && row.session_id === sessionId,
    )
  ) {
    db.stripe_invoice_charges.push({
      organization_id: org,
      session_id: sessionId,
      invoice_id: invoiceId,
      original_cents: amount,
      last_collected_cents: amount,
      received_on: args.p_received_on,
    });
  }
  applyPayments(invoiceId);
  return { data: { invoice, payment, duplicate: false }, error: null };
}

function syncStripePayment(args: Row) {
  const org = String(args.p_org ?? "");
  const sessionId = String(args.p_stripe_session_id ?? "").trim();
  const collected = Number(args.p_collected_cents);
  const charge = db.stripe_invoice_charges.find(
    (row) => row.organization_id === org && row.session_id === sessionId,
  );
  if (!charge) return { data: { updated: false, reason: "unknown_charge" }, error: null };
  charge.last_collected_cents = Math.min(Number(charge.original_cents), collected);
  const ref = `stripe:${sessionId}`;
  const payment = db.payments.find(
    (row) => row.organization_id === org && row.reference === ref,
  );
  if (collected <= 0 && payment) {
    db.payments = db.payments.filter((row) => row.id !== payment.id);
  } else if (payment) {
    payment.amount_cents = collected;
  }
  applyPayments(String(charge.invoice_id));
  return { data: { updated: true }, error: null };
}

function markSent(args: Row) {
  const invoice = db.invoices.find((row) => row.id === args.p_id);
  if (!invoice) return { data: null, error: null };
  if (Number(invoice.version) !== Number(args.p_expected_version)) {
    return { data: null, error: null };
  }
  if (invoice.status === "void" || invoice.status === "paid") {
    return { data: null, error: { message: "This invoice cannot be marked sent" } };
  }
  invoice.status = "sent";
  invoice.sent_at = args.p_sent_at;
  invoice.sent_via = args.p_sent_via;
  invoice.paid_at = null;
  invoice.send_started_at = null;
  invoice.version = Number(invoice.version) + 1;
  return { data: { ...invoice }, error: null };
}

function createFakeClient(kind: "user" | "admin") {
  function from(table: string) {
    const filters: Array<(row: Row) => boolean> = [];
    let patch: Row | null = null;
    let write: Row[] | null = null;
    let upsertOpts: { onConflict?: string; ignoreDuplicates?: boolean } | null = null;
    let single = false;
    let wantSelect = false;
    const builder: Record<string, unknown> = {};
    builder.select = () => ((wantSelect = true), builder);
    builder.eq = (column: string, value: unknown) => {
      filters.push((row) => String(row[column] ?? "") === String(value));
      return builder;
    };
    builder.like = (column: string, pattern: string) => {
      const prefix = pattern.endsWith("%") ? pattern.slice(0, -1) : pattern;
      filters.push((row) => String(row[column] ?? "").startsWith(prefix));
      return builder;
    };
    builder.or = (expression: string) => {
      filters.push((row) => {
        if (expression.includes("send_started_at.is.null")) {
          const cutoff = expression.split("send_started_at.lt.")[1] ?? "";
          return row.send_started_at == null || String(row.send_started_at) < cutoff;
        }
        return true;
      });
      return builder;
    };
    builder.update = (payload: Row) => ((patch = payload), builder);
    builder.insert = (payload: Row | Row[]) => {
      write = Array.isArray(payload) ? payload : [payload];
      return builder;
    };
    builder.upsert = (
      payload: Row | Row[],
      opts?: { onConflict?: string; ignoreDuplicates?: boolean },
    ) => {
      write = Array.isArray(payload) ? payload : [payload];
      upsertOpts = opts ?? {};
      return builder;
    };
    const execute = () => {
      if (write) {
        for (const row of write) {
          if (table === "stripe_invoice_charges") {
            const exists = tableRows(table).some(
              (old) =>
                old.organization_id === row.organization_id &&
                old.session_id === row.session_id,
            );
            if (exists && upsertOpts?.ignoreDuplicates) continue;
            if (exists) {
              return { data: null, error: { message: "duplicate charge" } };
            }
          }
          tableRows(table).push({ ...row });
        }
        return { data: wantSelect ? write : null, error: null };
      }
      const found = tableRows(table).filter((row) => matches(row, filters));
      if (patch) {
        if (table === "invoices" && patch.send_started_at && sendDuring) {
          sendDuring();
        }
        for (const row of found) {
          Object.assign(row, patch);
          if (table === "invoices" && patch.status) {
            row.version = Number(row.version || 1) + 1;
          }
        }
      }
      const data = found.map((row) => ({ ...row }));
      if (single) return { data: data[0] ?? null, error: null };
      return { data, error: null };
    };
    builder.maybeSingle = async () => ((single = true), execute());
    builder.single = builder.maybeSingle;
    builder.then = (
      resolve: (value: unknown) => unknown,
      reject?: (reason: unknown) => unknown,
    ) => Promise.resolve(execute()).then(resolve, reject);
    return builder;
  }

  return {
    from,
    auth: {
      getUser: async () => ({
        data: { user: { id: kind === "admin" ? USER : USER } },
        error: null,
      }),
    },
    rpc: async (name: string, args: Row = {}) => {
      if (name === "record_stripe_invoice_payment") return recordStripePayment(args);
      if (name === "sync_stripe_invoice_payment") return syncStripePayment(args);
      if (name === "mark_invoice_sent_with_retention") return markSent(args);
      if (name === "org_can_send_customer_messages") return { data: true, error: null };
      if (name === "org_quickbooks_connected") return { data: false, error: null };
      if (name === "portal_stripe_charges_enabled") return { data: true, error: null };
      if (name === "get_my_portal_links") {
        return {
          data: [{ organization_id: ORG, customer_id: "cus-card-repeat" }],
          error: null,
        };
      }
      if (name === "get_portal_organization") {
        return {
          data: { name: "Repeat Shop", settings: { businessName: "Repeat Shop" } },
          error: null,
        };
      }
      return { data: null, error: { message: `unexpected rpc ${name}` } };
    },
  };
}

const userClient = createFakeClient("user");
const adminClient = createFakeClient("admin");

const fakeStripe = {
  webhooks: stripeSdk.webhooks,
  paymentIntents: {
    retrieve: async (id: string) => {
      if (stripeState.unreadable) throw new Error("Stripe is unavailable");
      const intent = stripeState.intents.get(id);
      if (!intent) throw new Error("No such payment_intent");
      const charge = intent.latest_charge
        ? stripeState.charges.get(intent.latest_charge)
        : null;
      return { ...intent, latest_charge: charge ?? intent.latest_charge };
    },
  },
  charges: {
    retrieve: async (id: string) => {
      if (stripeState.unreadable) throw new Error("Stripe is unavailable");
      const charge = stripeState.charges.get(id);
      if (!charge) throw new Error("No such charge");
      return charge;
    },
  },
  disputes: {
    list: async ({ charge }: { charge: string }) => ({
      data: stripeState.disputes.get(charge) ?? [],
    }),
  },
  refunds: {
    create: async (params: { payment_intent?: string }) => {
      const paymentIntent = String(params.payment_intent ?? "");
      stripeState.refunds.push({ payment_intent: paymentIntent });
      const charge = [...stripeState.charges.values()].find(
        (row) => row.payment_intent === paymentIntent,
      );
      if (charge) charge.amount_refunded = charge.amount;
      return { id: `re_${paymentIntent}` };
    },
  },
  checkout: {
    sessions: {
      list: async (params: { payment_intent?: string }) => {
        const data = params.payment_intent
          ? stripeState.sessions.filter(
              (row) => row.payment_intent === params.payment_intent,
            )
          : stripeState.sessions;
        return { data, has_more: false };
      },
      create: async () => ({
        id: "cs_new_portal",
        url: "https://checkout.example/new",
      }),
      expire: async () => ({}),
    },
  },
};

mock.module("@/lib/stripe/client", {
  namedExports: {
    getStripe: () => fakeStripe,
  },
});
mock.module("@/lib/supabase/admin", {
  namedExports: {
    createAdminClient: () => adminClient,
    getServiceRoleKey: () => "service-role-test",
  },
});
mock.module("@/lib/supabase/server", {
  namedExports: {
    createClient: async () => userClient,
  },
});

const { POST: webhookPost } = await import(
  "../../app/api/integrations/stripe/webhook/route.ts"
);
const { POST: sendPost } = await import("../../app/api/invoices/[id]/send/route.ts");
const { POST: checkoutPost } = await import(
  "../../app/api/portal/invoices/[id]/checkout/route.ts"
);

function sign(payload: string) {
  return stripeSdk.webhooks.generateTestHeaderString({
    payload,
    secret: CONNECT_SECRET,
  });
}

async function postWebhook(event: Row) {
  const payload = JSON.stringify(event);
  const request = new NextRequest("http://localhost/api/integrations/stripe/webhook", {
    method: "POST",
    headers: {
      "stripe-signature": sign(payload),
      "content-type": "application/json",
    },
    body: payload,
  });
  return webhookPost(request);
}

function checkoutEvent(sessionId: string) {
  const session = stripeState.sessions.find((row) => row.id === sessionId);
  return {
    id: `evt_${sessionId}`,
    object: "event",
    account: ACCOUNT,
    type: "checkout.session.completed",
    data: { object: session },
  };
}

function refundedEvent(chargeId: string) {
  const charge = stripeState.charges.get(chargeId);
  return {
    id: `evt_refund_${chargeId}`,
    object: "event",
    account: ACCOUNT,
    type: "charge.refunded",
    data: { object: { ...charge, object: "charge" } },
  };
}

async function postSend(invoiceId: string) {
  const request = new Request(`http://localhost/api/invoices/${invoiceId}/send`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ channel: "email" }),
  });
  return sendPost(request, { params: Promise.resolve({ id: invoiceId }) });
}

describe("card payment repeat", () => {
  const original = {
    connect: process.env.STRIPE_CONNECT_WEBHOOK_SECRET,
    platform: process.env.STRIPE_WEBHOOK_SECRET,
    stripe: process.env.STRIPE_SECRET_KEY,
    url: process.env.NEXT_PUBLIC_SUPABASE_URL,
    anon: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    service: process.env.SUPABASE_SERVICE_ROLE_KEY,
    resend: process.env.RESEND_API_KEY,
    resendLower: process.env.resend_api_key,
  };

  beforeEach(() => {
    resetDb();
    process.env.STRIPE_CONNECT_WEBHOOK_SECRET = CONNECT_SECRET;
    process.env.STRIPE_WEBHOOK_SECRET = "whsec_card_repeat_platform";
    process.env.STRIPE_SECRET_KEY = "sk_test_card_payment_repeat";
    process.env.NEXT_PUBLIC_SUPABASE_URL = "http://supabase.local";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-test";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-test";
    delete process.env.RESEND_API_KEY;
    delete process.env.resend_api_key;
  });

  afterEach(() => {
    const restore = (key: string, value: string | undefined) => {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    };
    restore("STRIPE_CONNECT_WEBHOOK_SECRET", original.connect);
    restore("STRIPE_WEBHOOK_SECRET", original.platform);
    restore("STRIPE_SECRET_KEY", original.stripe);
    restore("NEXT_PUBLIC_SUPABASE_URL", original.url);
    restore("NEXT_PUBLIC_SUPABASE_ANON_KEY", original.anon);
    restore("SUPABASE_SERVICE_ROLE_KEY", original.service);
    restore("RESEND_API_KEY", original.resend);
    restore("resend_api_key", original.resendLower);
  });

  it("records a normal card payment in full and does not refund", async () => {
    const invoiceId = seedShop();
    seedCharge({
      sessionId: "cs_normal",
      invoiceId,
      paymentIntent: "pi_normal",
      chargeId: "ch_normal",
    });
    const response = await postWebhook(checkoutEvent("cs_normal"));
    assert.equal(response.status, 200);
    assert.equal(db.payments.length, 1);
    assert.equal(db.payments[0]?.amount_cents, AMOUNT);
    assert.equal(stripeState.refunds.length, 0);
    assert.equal(db.invoices[0]?.status, "paid");
  });

  it("records no payment when the session was refunded first, and the portal can start a new card payment", async () => {
    const invoiceId = seedShop();
    seedCharge({
      sessionId: "cs_refunded_first",
      invoiceId,
      paymentIntent: "pi_refunded_first",
      chargeId: "ch_refunded_first",
      refunded: AMOUNT,
    });
    const response = await postWebhook(checkoutEvent("cs_refunded_first"));
    assert.equal(response.status, 200);
    assert.equal(db.payments.length, 0);
    assert.equal(db.stripe_invoice_charges.length, 1);
    assert.equal(db.stripe_invoice_charges[0]?.session_id, "cs_refunded_first");
    assert.equal(db.stripe_invoice_charges[0]?.original_cents, AMOUNT);
    assert.equal(db.stripe_invoice_charges[0]?.last_collected_cents, 0);
    assert.equal(db.invoices[0]?.status, "sent");

    const checkout = await checkoutPost(
      new NextRequest(`http://localhost/api/portal/invoices/${invoiceId}/checkout`, {
        method: "POST",
      }),
      { params: Promise.resolve({ id: invoiceId }) },
    );
    const body = (await checkout.json()) as { ok?: boolean; url?: string };
    assert.equal(checkout.status, 200);
    assert.equal(body.ok, true);
    assert.equal(typeof body.url, "string");
  });

  it("records only what is left after a partial refund", async () => {
    const invoiceId = seedShop();
    seedCharge({
      sessionId: "cs_partial",
      invoiceId,
      paymentIntent: "pi_partial",
      chargeId: "ch_partial",
      refunded: 2000,
    });
    const response = await postWebhook(checkoutEvent("cs_partial"));
    assert.equal(response.status, 200);
    assert.equal(db.payments.length, 1);
    assert.equal(db.payments[0]?.amount_cents, 3000);
    assert.equal(stripeState.refunds.length, 0);
  });

  it("does not bring a payment back when the message repeats after a full refund", async () => {
    const invoiceId = seedShop();
    seedCharge({
      sessionId: "cs_repeat_refund",
      invoiceId,
      paymentIntent: "pi_repeat_refund",
      chargeId: "ch_repeat_refund",
    });
    const first = await postWebhook(checkoutEvent("cs_repeat_refund"));
    assert.equal(first.status, 200);
    assert.equal(db.payments.length, 1);

    const charge = stripeState.charges.get("ch_repeat_refund");
    if (charge) charge.amount_refunded = AMOUNT;
    const refunded = await postWebhook(refundedEvent("ch_repeat_refund"));
    assert.equal(refunded.status, 200);
    assert.equal(db.payments.length, 0);

    const again = await postWebhook(checkoutEvent("cs_repeat_refund"));
    assert.equal(again.status, 200);
    assert.equal(db.payments.length, 0);
    assert.equal(db.invoices[0]?.status, "sent");
  });

  it("refunds a second card payment on a paid invoice once and answers 200", async () => {
    const invoiceId = seedShop();
    seedCharge({
      sessionId: "cs_first",
      invoiceId,
      paymentIntent: "pi_first",
      chargeId: "ch_first",
    });
    const first = await postWebhook(checkoutEvent("cs_first"));
    assert.equal(first.status, 200);
    assert.equal(db.invoices[0]?.status, "paid");

    seedCharge({
      sessionId: "cs_second",
      invoiceId,
      paymentIntent: "pi_second",
      chargeId: "ch_second",
    });
    const second = await postWebhook(checkoutEvent("cs_second"));
    assert.equal(second.status, 200);
    assert.equal(stripeState.refunds.length, 1);
    assert.equal(stripeState.refunds[0]?.payment_intent, "pi_second");
    assert.equal(db.payments.length, 1);
    const zero = db.stripe_invoice_charges.find((row) => row.session_id === "cs_second");
    assert.equal(zero?.original_cents, AMOUNT);
    assert.equal(zero?.last_collected_cents, 0);
  });

  it("answers 500 and records nothing when Stripe cannot be read", async () => {
    const invoiceId = seedShop();
    seedCharge({
      sessionId: "cs_unreadable",
      invoiceId,
      paymentIntent: "pi_unreadable",
      chargeId: "ch_unreadable",
    });
    stripeState.unreadable = true;
    const response = await postWebhook(checkoutEvent("cs_unreadable"));
    assert.equal(response.status, 500);
    assert.equal(db.payments.length, 0);
    assert.equal(db.stripe_invoice_charges.length, 0);
    assert.equal(stripeState.refunds.length, 0);
  });

  for (const jobId of [null, "job-card-repeat"] as const) {
    for (const nextStatus of ["void", "paid"] as const) {
      it(`keeps a ${nextStatus} invoice ${jobId ? "with" : "without"} a job from going back to sent`, async () => {
        const invoiceId = seedShop({
          invoiceId: `inv-${nextStatus}-${jobId ?? "none"}`,
          jobId,
          status: "draft",
        });
        db.invoices[0]!.sent_at = null;
        db.invoices[0]!.sent_via = null;
        sendDuring = () => {
          const invoice = db.invoices[0]!;
          invoice.status = nextStatus;
          invoice.version = Number(invoice.version) + 1;
          if (nextStatus === "paid") {
            invoice.paid_at = "2026-12-03T00:00:00.000Z";
            invoice.amount_paid_cents = AMOUNT;
          }
        };
        const response = await postSend(invoiceId);
        const body = (await response.json()) as {
          ok?: boolean;
          reason?: string;
          message?: string;
          sent?: { to?: string };
        };
        assert.equal(response.status, 200);
        assert.equal(body.ok, true);
        assert.equal(body.reason, "not_marked_sent");
        assert.equal(body.sent?.to, EMAIL);
        assert.equal(
          body.message,
          nextStatus === "void"
            ? `Sent to ${EMAIL}, but the invoice was voided while it was sending, so it stays void.`
            : `Sent to ${EMAIL}, but the invoice was paid while it was sending, so it stays paid.`,
        );
        assert.equal(db.invoices[0]?.status, nextStatus);
      });
    }
  }

  it("still marks a normal send, and can send an already sent invoice again", async () => {
    const invoiceId = seedShop({ status: "draft" });
    db.invoices[0]!.sent_at = null;
    db.invoices[0]!.sent_via = null;
    const first = await postSend(invoiceId);
    const firstBody = (await first.json()) as { ok?: boolean; message?: string };
    assert.equal(first.status, 200);
    assert.equal(firstBody.ok, true);
    assert.match(String(firstBody.message), /emailed/);
    assert.equal(db.invoices[0]?.status, "sent");

    db.invoices[0]!.send_started_at = null;
    const again = await postSend(invoiceId);
    const againBody = (await again.json()) as { ok?: boolean };
    assert.equal(again.status, 200);
    assert.equal(againBody.ok, true);
    assert.equal(db.invoices[0]?.status, "sent");
  });
});
