import assert from "node:assert/strict";
import { register } from "node:module";
import { afterEach, beforeEach, describe, it } from "node:test";
import { Window } from "happy-dom";
import { emptyCustomer } from "./customers.ts";
import type { Invoice } from "./invoices.ts";
import {
  getWorkspaceState,
  resetWorkspace,
  setWorkspaceClientForTests,
  setWorkspaceStateForTests,
  workspaceRecordPayment,
  workspaceRetryQuickBooksPush,
  workspaceSendInvoiceToQuickBooks,
  workspaceWritesSettled,
} from "./workspace/store.ts";

register(new URL("../../scripts/test-next-hooks.mjs", import.meta.url));
register(new URL("../../scripts/tsx-hooks.mjs", import.meta.url));

type Row = Record<string, unknown>;

const ORG = "org-books-send";
const INVOICE_ID = "inv-books-1";

let browserWindow: (Window & { happyDOM: { close: () => Promise<void> } }) | null =
  null;

function installBrowser() {
  browserWindow = new Window({ url: "http://localhost/invoices/inv-books-1" });
  const scope = globalThis as typeof globalThis & Record<string, unknown>;
  scope.window = browserWindow;
  scope.document = browserWindow.document;
  scope.Event = browserWindow.Event;
  scope.CustomEvent = browserWindow.CustomEvent;
  scope.KeyboardEvent = browserWindow.KeyboardEvent;
  scope.MouseEvent = browserWindow.MouseEvent;
  scope.localStorage = browserWindow.localStorage;
  scope.sessionStorage = browserWindow.sessionStorage;
  scope.HTMLElement = browserWindow.HTMLElement;
  scope.HTMLInputElement = browserWindow.HTMLInputElement;
  scope.Node = browserWindow.Node;
  scope.MutationObserver = browserWindow.MutationObserver;
  scope.getComputedStyle = browserWindow.getComputedStyle.bind(browserWindow);
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: browserWindow.navigator,
  });
  scope.requestAnimationFrame = (run: FrameRequestCallback) =>
    setTimeout(() => run(Date.now()), 0);
  scope.cancelAnimationFrame = (id: number) => clearTimeout(id);
}

const customer = {
  ...emptyCustomer(),
  id: "cus-1",
  companyName: "North Shop",
  email: "pat@north.test",
};

function invoiceFixture(partial: Partial<Invoice> = {}): Invoice {
  return {
    id: INVOICE_ID,
    number: 401,
    customerId: "cus-1",
    siteId: null,
    jobId: null,
    status: "draft",
    issueDate: "2026-12-01",
    dueDate: "2026-12-15",
    lineItems: [{ id: "l1", description: "Service", quantity: 1, unitCents: 10000 }],
    taxRateBps: 0,
    notes: "",
    memo: "",
    sentVia: null,
    sentAt: null,
    paidAt: null,
    paymentMethod: null,
    paymentIntentId: null,
    activity: [],
    createdAt: "2026-12-01T16:00:00.000Z",
    updatedAt: "2026-12-01T16:00:00.000Z",
    amountPaidCents: 0,
    version: 1,
    qboInvoiceId: null,
    qboPushState: null,
    qboPushError: null,
    ...partial,
  };
}

function invoiceToRow(invoice: Invoice): Row {
  return {
    id: invoice.id,
    organization_id: ORG,
    number: invoice.number,
    customer_id: invoice.customerId,
    site_id: invoice.siteId,
    job_id: invoice.jobId,
    status: invoice.status,
    issue_date: invoice.issueDate,
    due_date: invoice.dueDate,
    line_items: invoice.lineItems,
    tax_rate_bps: invoice.taxRateBps,
    memo: invoice.memo,
    notes: invoice.notes,
    sent_via: invoice.sentVia,
    sent_at: invoice.sentAt,
    paid_at: invoice.paidAt,
    amount_paid_cents: invoice.amountPaidCents ?? 0,
    version: invoice.version ?? 1,
    created_at: invoice.createdAt,
    updated_at: invoice.updatedAt,
    qbo_invoice_id: invoice.qboInvoiceId ?? null,
    qbo_push_state: invoice.qboPushState ?? null,
    qbo_push_error: invoice.qboPushError ?? null,
  };
}

type FetchCall = { url: string; body: Row | null };

function createShop(options: {
  invoice?: Invoice;
  connected?: boolean;
  failPush?: boolean;
  failPushOnce?: boolean;
  networkError?: boolean;
  failPayments?: boolean;
  failRetry?: boolean;
  holdPush?: boolean;
  holdPayments?: boolean;
} = {}) {
  const invoice = invoiceFixture(options.invoice);
  const connected = options.connected !== false;
  const tables: Record<string, Row[]> = {
    invoices: [invoiceToRow(invoice)],
    payments: [],
  };
  const fetchCalls: FetchCall[] = [];
  let invoiceCreates = 0;
  let paymentSends = 0;
  let failPushOnce = options.failPushOnce === true;
  let releasePush: (() => void) | null = null;
  const pushGate = options.holdPush
    ? new Promise<void>((resolve) => {
        releasePush = resolve;
      })
    : null;
  let releasePayments: (() => void) | null = null;
  const paymentsGate = options.holdPayments
    ? new Promise<void>((resolve) => {
        releasePayments = resolve;
      })
    : null;

  function from(table: string) {
    const filters: Array<(row: Row) => boolean> = [];
    const builder: Record<string, unknown> = {};
    const chain = () => builder;
    for (const name of ["select", "order", "limit", "in", "gte", "lte", "or", "neq", "is"]) {
      builder[name] = chain;
    }
    builder.eq = (column: string, value: unknown) => {
      filters.push((row) => String(row[column] ?? "") === String(value));
      return builder;
    };
    const execute = () => ({
      data: (tables[table] ?? []).filter((row) => filters.every((match) => match(row))),
      error: null,
    });
    builder.maybeSingle = async () => {
      const result = execute();
      return { data: result.data[0] ?? null, error: null };
    };
    builder.then = (
      resolve: (value: unknown) => unknown,
      reject?: (reason: unknown) => unknown,
    ) => Promise.resolve(execute()).then(resolve, reject);
    return builder;
  }

  const applyPaid = (amountPaid: number, status: Invoice["status"]) => {
    const current = tables.invoices[0]!;
    const next = {
      ...current,
      amount_paid_cents: amountPaid,
      status,
      paid_at: status === "paid" ? "2026-12-02T17:00:00.000Z" : null,
      version: Number(current.version ?? 1) + 1,
    };
    tables.invoices = [next];
    return next;
  };

  const client = {
    auth: {
      getSession: async () => ({
        data: { session: { user: { id: "user-office", email: "office@example.com", user_metadata: {} } } },
        error: null,
      }),
    },
    rpc: async (name: string, args: Row) => {
      if (name === "god_active_support_session") return { data: [], error: null };
      if (name === "org_quickbooks_connected") return { data: connected, error: null };
      if (name === "record_invoice_payment") {
        const amount = Number(args.p_amount_cents ?? 0);
        const paid = tables.payments.reduce((sum, row) => sum + Number(row.amount_cents ?? 0), 0) + amount;
        const payment = {
          id: String(args.p_payment_id ?? `pay_${tables.payments.length + 1}`),
          invoice_id: INVOICE_ID,
          organization_id: ORG,
          method: args.p_method,
          amount_cents: amount,
          received_on: args.p_received_on,
          reference: args.p_reference ?? "",
          source: "jobsflow",
          qbo_push_state: tables.invoices[0]?.qbo_push_state ? "pending" : null,
          qbo_push_error: null,
          created_at: "2026-12-02T17:00:00.000Z",
          updated_at: "2026-12-02T17:00:00.000Z",
        };
        tables.payments.push(payment);
        const saved = applyPaid(paid, paid >= 10000 ? "paid" : String(tables.invoices[0]?.status ?? "draft") === "draft" ? "draft" : "sent");
        return { data: { invoice: saved, payment }, error: null };
      }
      if (name === "update_invoice_payment") {
        const amount = Number(args.p_amount_cents ?? 0);
        const payment = tables.payments.find((row) => row.id === args.p_payment_id);
        if (payment) {
          payment.amount_cents = amount;
          payment.method = args.p_method;
          payment.received_on = args.p_received_on;
          payment.reference = args.p_reference ?? "";
        }
        const paid = tables.payments.reduce((sum, row) => sum + Number(row.amount_cents ?? 0), 0);
        const saved = applyPaid(paid, paid >= 10000 ? "paid" : String(tables.invoices[0]?.status ?? "draft"));
        return { data: { invoice: saved, payment }, error: null };
      }
      return { data: null, error: null };
    },
    from,
    channel: () => {
      const channel = { on: () => channel, subscribe: () => channel };
      return channel;
    },
    removeChannel: async () => undefined,
  };

  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    let body: Row | null = null;
    if (typeof init?.body === "string" && init.body) {
      try {
        body = JSON.parse(init.body) as Row;
      } catch {
        body = null;
      }
    }
    fetchCalls.push({ url, body });

    if (url.includes(`/api/invoices/${INVOICE_ID}/quickbooks`) || url.includes(`/api/invoices/${encodeURIComponent(INVOICE_ID)}/quickbooks`)) {
      if (pushGate) await pushGate;
      if (options.networkError) throw new TypeError("Failed to fetch");
      const current = tables.invoices[0]!;
      if (options.failPush || failPushOnce || (options.failRetry && body?.retry === true)) {
        failPushOnce = false;
        current.qbo_push_state = "failed";
        current.qbo_push_error = "Couldn't send to QuickBooks";
        current.version = Number(current.version ?? 1) + 1;
        for (const payment of tables.payments) {
          if (payment.qbo_push_state == null) payment.qbo_push_state = "pending";
        }
        return json({
          ok: false,
          outcome: "failed",
          message: "Couldn't send to QuickBooks",
          invoice: invoiceFixture({
            ...invoice,
            status: current.status as Invoice["status"],
            amountPaidCents: Number(current.amount_paid_cents ?? 0),
            version: Number(current.version),
            qboPushState: "failed",
            qboPushError: "Couldn't send to QuickBooks",
          }),
        });
      }
      if (!current.qbo_invoice_id) invoiceCreates += 1;
      current.qbo_invoice_id = current.qbo_invoice_id ?? "qb-created-1";
      current.qbo_push_state = "synced";
      current.qbo_push_error = null;
      current.version = Number(current.version ?? 1) + 1;
      for (const payment of tables.payments) {
        if (payment.qbo_push_state == null) payment.qbo_push_state = "pending";
      }
      return json({
        ok: true,
        outcome: "synced",
        message: "Sent to QuickBooks",
        invoice: invoiceFixture({
          ...invoice,
          status: current.status as Invoice["status"],
          amountPaidCents: Number(current.amount_paid_cents ?? 0),
          paidAt: current.paid_at as string | null,
          version: Number(current.version),
          qboInvoiceId: String(current.qbo_invoice_id),
          qboPushState: "synced",
        }),
      });
    }

    if (url.includes("/payments/quickbooks")) {
      if (paymentsGate) await paymentsGate;
      if (options.failPayments) {
        return json({ ok: false, error: "Couldn't send payments to QuickBooks" });
      }
      if (!tables.invoices[0]?.qbo_invoice_id) {
        return json({ ok: true, skipped: "nothing_queued" });
      }
      const queued = tables.payments.filter((row) => row.qbo_push_state === "pending" || row.qbo_push_state === "pushing");
      if (queued.length === 0) {
        return json({ ok: true, skipped: "nothing_queued" });
      }
      paymentSends += queued.length;
      for (const payment of queued) {
        payment.qbo_push_state = "synced";
        payment.qbo_push_error = null;
      }
      return json({ ok: true });
    }

    return json({ pastDue: false, readOnly: false });
  }) as typeof fetch;

  return {
    client,
    tables,
    fetchCalls,
    invoiceCreates: () => invoiceCreates,
    paymentSends: () => paymentSends,
    releasePush() {
      releasePush?.();
    },
    releasePayments() {
      releasePayments?.();
    },
    restore() {
      releasePush?.();
      releasePayments?.();
      globalThis.fetch = originalFetch;
    },
  };
}

function sendButtons(host: ParentNode) {
  return [...host.querySelectorAll("button")].filter((row) =>
    row.textContent?.includes("Send to QuickBooks"),
  );
}

function retryButtons(host: ParentNode) {
  return [...host.querySelectorAll("button")].filter((row) => row.textContent?.includes("Retry"));
}

function refusedPaidInvoice(): Invoice {
  return invoiceFixture({
    status: "paid",
    amountPaidCents: 10000,
    paidAt: "2026-12-02T17:00:00.000Z",
    qboPushState: "failed",
    qboPushError: "Couldn't send to QuickBooks",
  });
}

function seedPendingPayment(shop: ReturnType<typeof createShop>) {
  shop.tables.invoices[0]!.qbo_push_state = "failed";
  shop.tables.invoices[0]!.qbo_push_error = "Couldn't send to QuickBooks";
  shop.tables.invoices[0]!.status = "paid";
  shop.tables.invoices[0]!.amount_paid_cents = 10000;
  shop.tables.payments.push({
    id: "pay_full",
    invoice_id: INVOICE_ID,
    organization_id: ORG,
    method: "check",
    amount_cents: 10000,
    received_on: "2026-12-02",
    reference: "9",
    source: "jobsflow",
    qbo_push_state: "pending",
    qbo_push_error: null,
    created_at: "2026-12-02T17:00:00.000Z",
    updated_at: "2026-12-02T17:00:00.000Z",
  });
}

function json(body: unknown) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

async function until(done: () => boolean, message: string) {
  for (let tries = 0; tries < 80; tries += 1) {
    if (done()) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.fail(message);
}

function invoicePushCalls(shop: ReturnType<typeof createShop>) {
  return shop.fetchCalls.filter(
    (call) => call.url.includes("/quickbooks") && !call.url.includes("/payments/quickbooks"),
  );
}

function paymentPushCalls(shop: ReturnType<typeof createShop>) {
  return shop.fetchCalls.filter((call) => call.url.includes("/payments/quickbooks"));
}

async function renderInvoice(invoice: Invoice, options: { connected?: boolean; role?: "office" | "tech" } = {}) {
  setWorkspaceStateForTests({
    ready: true,
    orgId: ORG,
    orgSlug: "books-shop",
    userId: "user-office",
    membershipRole: options.role ?? "office",
    quickBooksConnected: options.connected !== false,
    customers: [customer],
    invoices: [invoice],
    payments: [],
  });
  const React = await import("react");
  const { createRoot } = await import("react-dom/client");
  const { InvoiceDetail } = await import("../components/invoices/InvoiceDetail.tsx");
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  root.render(React.createElement(InvoiceDetail, { invoiceId: invoice.id }));
  await until(
    () => Boolean(host.textContent?.includes("Send history") || host.textContent?.includes("Invoice not found")),
    "invoice page did not render",
  );
  return { host, root };
}

describe("invoice books send", () => {
  beforeEach(() => {
    installBrowser();
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-test-key";
    resetWorkspace();
    setWorkspaceStateForTests({
      ready: true,
      orgId: ORG,
      orgSlug: "books-shop",
      userId: "user-office",
      membershipRole: "office",
      quickBooksConnected: true,
      customers: [customer],
      invoices: [invoiceFixture()],
      payments: [],
    });
  });

  afterEach(async () => {
    await Promise.race([
      workspaceWritesSettled().catch(() => undefined),
      new Promise((resolve) => setTimeout(resolve, 200)),
    ]);
    resetWorkspace();
    setWorkspaceClientForTests(null);
    document.body.innerHTML = "";
    await browserWindow?.happyDOM.close();
    browserWindow = null;
  });

  it("sends a fully paid invoice and both payments after the last part payment", async () => {
    const shop = createShop();
    setWorkspaceClientForTests(shop.client as never);
    try {
      const first = await workspaceRecordPayment(
        INVOICE_ID,
        { method: "check", amountCents: 4000, receivedOn: "2026-12-02", reference: "1" },
        "pay_first",
      );
      assert.equal(first.ok, true);
      await workspaceWritesSettled();
      await until(() => paymentPushCalls(shop).length >= 1, "first payment did not settle");
      assert.equal(invoicePushCalls(shop).length, 0);
      assert.equal(shop.invoiceCreates(), 0);

      const second = await workspaceRecordPayment(
        INVOICE_ID,
        { method: "cash", amountCents: 6000, receivedOn: "2026-12-03", reference: "2" },
        "pay_second",
      );
      assert.equal(second.ok, true);
      await until(() => shop.invoiceCreates() === 1, "paid invoice was not sent once");
      await workspaceWritesSettled();
      await until(
        () => shop.tables.payments.every((row) => row.qbo_push_state === "synced"),
        "both payments were not sent",
      );
      assert.equal(shop.invoiceCreates(), 1);
      assert.equal(shop.paymentSends(), 2);
      assert.equal(invoicePushCalls(shop).length, 1);
      assert.equal(invoicePushCalls(shop)[0]?.body?.retry, false);
    } finally {
      shop.restore();
    }
  });

  it("does not create an invoice that is already in the books", async () => {
    const shop = createShop({
      invoice: invoiceFixture({
        status: "sent",
        sentVia: "email",
        sentAt: "2026-12-01T17:00:00.000Z",
        qboInvoiceId: "qb-already",
        qboPushState: "synced",
      }),
    });
    setWorkspaceClientForTests(shop.client as never);
    setWorkspaceStateForTests({
      invoices: [
        invoiceFixture({
          status: "sent",
          sentVia: "email",
          sentAt: "2026-12-01T17:00:00.000Z",
          qboInvoiceId: "qb-already",
          qboPushState: "synced",
        }),
      ],
    });
    try {
      const result = await workspaceRecordPayment(
        INVOICE_ID,
        { method: "check", amountCents: 10000, receivedOn: "2026-12-02", reference: "9" },
        "pay_full",
      );
      assert.equal(result.ok, true);
      await workspaceWritesSettled();
      await until(() => paymentPushCalls(shop).length >= 1, "payment send did not run");
      assert.equal(shop.invoiceCreates(), 0);
      assert.equal(invoicePushCalls(shop).length, 0);
    } finally {
      shop.restore();
    }
  });

  it("does not send when the books connection is off", async () => {
    const shop = createShop({ connected: false });
    setWorkspaceClientForTests(shop.client as never);
    setWorkspaceStateForTests({ quickBooksConnected: false });
    try {
      const first = await workspaceRecordPayment(
        INVOICE_ID,
        { method: "check", amountCents: 4000, receivedOn: "2026-12-02", reference: "1" },
        "pay_first",
      );
      assert.equal(first.ok, true);
      const second = await workspaceRecordPayment(
        INVOICE_ID,
        { method: "cash", amountCents: 6000, receivedOn: "2026-12-03", reference: "2" },
        "pay_second",
      );
      assert.equal(second.ok, true);
      await workspaceWritesSettled();
      assert.equal(invoicePushCalls(shop).length, 0);
      assert.equal(shop.invoiceCreates(), 0);

      const view = await renderInvoice(
        invoiceFixture({ status: "paid", amountPaidCents: 10000, paidAt: "2026-12-03T17:00:00.000Z" }),
        { connected: false },
      );
      assert.equal(view.host.textContent?.includes("Not in QuickBooks"), false);
      assert.equal(
        [...view.host.querySelectorAll("button")].some((row) => row.textContent?.includes("Send to QuickBooks")),
        false,
      );
      view.root.unmount();
    } finally {
      shop.restore();
    }
  });

  it("keeps the payment when the books send fails", async () => {
    const shop = createShop({ failPush: true });
    setWorkspaceClientForTests(shop.client as never);
    try {
      const result = await workspaceRecordPayment(
        INVOICE_ID,
        { method: "check", amountCents: 10000, receivedOn: "2026-12-02", reference: "9" },
        "pay_full",
      );
      assert.equal(result.ok, true);
      if (result.ok) assert.equal(result.invoice.status, "paid");
      await until(() => invoicePushCalls(shop).length === 1, "books send did not run");
      await workspaceWritesSettled();
      assert.equal(shop.tables.payments[0]?.amount_cents, 10000);
      assert.equal(getWorkspaceState().invoices[0]?.status, "paid");
      assert.equal(getWorkspaceState().invoices[0]?.qboPushState, "failed");

      const view = await renderInvoice(getWorkspaceState().invoices[0]!);
      await until(
        () => Boolean(view.host.textContent?.includes("Retry")),
        "failed books send did not show Retry",
      );
      view.root.unmount();
    } finally {
      shop.restore();
    }
  });

  it("sends an older paid invoice and its payments from the invoice page", async () => {
    const paid = invoiceFixture({
      status: "paid",
      amountPaidCents: 10000,
      paidAt: "2026-12-02T17:00:00.000Z",
    });
    const shop = createShop({ invoice: paid });
    shop.tables.payments.push({
      id: "pay_old",
      invoice_id: INVOICE_ID,
      organization_id: ORG,
      method: "check",
      amount_cents: 10000,
      received_on: "2026-12-02",
      reference: "9",
      source: "jobsflow",
      qbo_push_state: null,
      qbo_push_error: null,
      created_at: "2026-12-02T17:00:00.000Z",
      updated_at: "2026-12-02T17:00:00.000Z",
    });
    setWorkspaceClientForTests(shop.client as never);
    try {
      const view = await renderInvoice(paid);
      const button = [...view.host.querySelectorAll("button")].find((row) =>
        row.textContent?.includes("Send to QuickBooks"),
      );
      assert.ok(button, "send button missing");
      assert.equal(view.host.textContent?.includes("Not in QuickBooks"), true);
      button.click();
      await until(() => shop.invoiceCreates() === 1, "older paid invoice was not sent");
      await until(
        () => shop.tables.payments[0]?.qbo_push_state === "synced",
        "older payment was not sent",
      );
      await until(
        () => Boolean(view.host.textContent?.includes("Sent to QuickBooks")),
        "result message missing",
      );
      assert.equal(invoicePushCalls(shop)[0]?.body?.retry, false);
      view.root.unmount();
    } finally {
      shop.restore();
    }
  });

  it("hides the send action for draft, void, and imported invoices", async () => {
    const shop = createShop();
    setWorkspaceClientForTests(shop.client as never);
    try {
      for (const invoice of [
        invoiceFixture({ id: "inv-draft", status: "draft" }),
        invoiceFixture({ id: "inv-void", status: "void" }),
        invoiceFixture({ id: "qb-inv-99", status: "paid", amountPaidCents: 10000 }),
      ]) {
        const view = await renderInvoice(invoice);
        assert.equal(
          [...view.host.querySelectorAll("button")].some((row) =>
            row.textContent?.includes("Send to QuickBooks"),
          ),
          false,
          `${invoice.id} showed the send button`,
        );
        view.root.unmount();
        document.body.innerHTML = "";
      }
    } finally {
      shop.restore();
    }
  });

  it("sends the invoice once when the button is pressed twice or during the automatic send", async () => {
    const paid = invoiceFixture({
      status: "paid",
      amountPaidCents: 10000,
      paidAt: "2026-12-02T17:00:00.000Z",
    });
    const shop = createShop({ invoice: paid, holdPush: true });
    shop.tables.payments.push({
      id: "pay_old",
      invoice_id: INVOICE_ID,
      organization_id: ORG,
      method: "check",
      amount_cents: 10000,
      received_on: "2026-12-02",
      reference: "9",
      source: "jobsflow",
      qbo_push_state: null,
      qbo_push_error: null,
      created_at: "2026-12-02T17:00:00.000Z",
      updated_at: "2026-12-02T17:00:00.000Z",
    });
    setWorkspaceClientForTests(shop.client as never);
    setWorkspaceStateForTests({ invoices: [paid] });
    try {
      const first = workspaceSendInvoiceToQuickBooks(INVOICE_ID);
      const second = workspaceSendInvoiceToQuickBooks(INVOICE_ID);
      await until(() => invoicePushCalls(shop).length >= 1, "held send did not start");
      shop.releasePush();
      const [firstResult, secondResult] = await Promise.all([first, second]);
      assert.equal(firstResult.ok, true);
      assert.equal(secondResult.ok, true);
      await workspaceWritesSettled();
      assert.equal(invoicePushCalls(shop).length, 1);
      assert.equal(shop.invoiceCreates(), 1);
      assert.equal(getWorkspaceState().invoices[0]?.qboPushState, "synced");
    } finally {
      shop.restore();
    }

    resetWorkspace();
    setWorkspaceStateForTests({
      ready: true,
      orgId: ORG,
      orgSlug: "books-shop",
      userId: "user-office",
      membershipRole: "office",
      quickBooksConnected: true,
      customers: [customer],
      invoices: [invoiceFixture()],
      payments: [],
    });
    const auto = createShop({ holdPush: true });
    setWorkspaceClientForTests(auto.client as never);
    try {
      const paidResult = await workspaceRecordPayment(
        INVOICE_ID,
        { method: "check", amountCents: 10000, receivedOn: "2026-12-02", reference: "9" },
        "pay_full",
      );
      assert.equal(paidResult.ok, true);
      await until(() => invoicePushCalls(auto).length >= 1, "automatic send did not start");
      const during = workspaceSendInvoiceToQuickBooks(INVOICE_ID);
      auto.releasePush();
      const duringResult = await during;
      assert.equal(duringResult.ok, true);
      await workspaceWritesSettled();
      assert.equal(invoicePushCalls(auto).length, 1);
      assert.equal(auto.invoiceCreates(), 1);
      assert.equal(getWorkspaceState().invoices[0]?.qboPushState, "synced");
    } finally {
      auto.restore();
    }
  });

  it("shows Sending to QuickBooks with no button until the send ends", async () => {
    const paid = invoiceFixture({
      status: "paid",
      amountPaidCents: 10000,
      paidAt: "2026-12-02T17:00:00.000Z",
    });

    async function runCase(options: {
      failPush?: boolean;
      networkError?: boolean;
      expect: (host: ParentNode) => void;
    }) {
      const shop = createShop({ invoice: paid, holdPush: true, ...options });
      setWorkspaceClientForTests(shop.client as never);
      let view: Awaited<ReturnType<typeof renderInvoice>> | null = null;
      try {
        view = await renderInvoice(paid);
        const button = sendButtons(view.host)[0];
        assert.ok(button, "send button missing");
        button.click();
        await until(
          () => Boolean(view?.host.textContent?.includes("Sending to QuickBooks…")),
          "sending line missing",
        );
        assert.equal(sendButtons(view.host).length, 0);
        shop.releasePush();
        await workspaceWritesSettled();
        await until(
          () => !view?.host.textContent?.includes("Sending to QuickBooks…"),
          "sending line did not clear",
        );
        options.expect(view.host);
      } finally {
        view?.root.unmount();
        document.body.innerHTML = "";
        shop.restore();
      }
    }

    await runCase({
      expect: (host) => {
        assert.equal(host.textContent?.includes("Sent to QuickBooks"), true);
        assert.equal(sendButtons(host).length, 0);
      },
    });
    await runCase({
      failPush: true,
      expect: (host) => {
        assert.equal(host.textContent?.includes("Couldn't send to QuickBooks"), true);
        assert.equal(
          [...host.querySelectorAll("button")].some((row) => row.textContent?.includes("Retry")),
          true,
        );
      },
    });
    await runCase({
      networkError: true,
      expect: (host) => {
        assert.equal(host.textContent?.includes("Not in QuickBooks"), true);
        assert.equal(sendButtons(host).length, 1);
      },
    });
  });

  it("retries a refused invoice and then sends its payment", async () => {
    const shop = createShop({ failPushOnce: true });
    setWorkspaceClientForTests(shop.client as never);
    try {
      const result = await workspaceRecordPayment(
        INVOICE_ID,
        { method: "check", amountCents: 10000, receivedOn: "2026-12-02", reference: "9" },
        "pay_full",
      );
      assert.equal(result.ok, true);
      await until(() => invoicePushCalls(shop).length === 1, "first books send did not run");
      await workspaceWritesSettled();
      assert.equal(getWorkspaceState().invoices[0]?.qboPushState, "failed");
      assert.notEqual(shop.tables.payments[0]?.qbo_push_state, "synced");

      const view = await renderInvoice(getWorkspaceState().invoices[0]!);
      const retry = [...view.host.querySelectorAll("button")].find((row) =>
        row.textContent?.includes("Retry"),
      );
      assert.ok(retry, "Retry missing after refusal");
      retry.click();
      await until(() => invoicePushCalls(shop).length === 2, "retry did not send the invoice");
      await until(
        () => shop.tables.payments[0]?.qbo_push_state === "synced",
        "retry did not send the payment",
      );
      await until(
        () => getWorkspaceState().invoices[0]?.qboPushState === "synced",
        "invoice did not end as sent",
      );
      assert.equal(invoicePushCalls(shop)[1]?.body?.retry, true);
      assert.equal(shop.invoiceCreates(), 1);
      view.root.unmount();

      const paymentFail = createShop({ failPayments: true });
      setWorkspaceClientForTests(paymentFail.client as never);
      resetWorkspace();
      setWorkspaceStateForTests({
        ready: true,
        orgId: ORG,
        quickBooksConnected: true,
        invoices: [
          invoiceFixture({
            status: "paid",
            amountPaidCents: 10000,
            qboPushState: "failed",
            qboPushError: "Couldn't send to QuickBooks",
          }),
        ],
      });
      paymentFail.tables.invoices[0]!.qbo_push_state = "failed";
      paymentFail.tables.invoices[0]!.status = "paid";
      paymentFail.tables.payments.push({
        id: "pay_full",
        invoice_id: INVOICE_ID,
        organization_id: ORG,
        method: "check",
        amount_cents: 10000,
        received_on: "2026-12-02",
        reference: "9",
        source: "jobsflow",
        qbo_push_state: "pending",
        qbo_push_error: null,
        created_at: "2026-12-02T17:00:00.000Z",
        updated_at: "2026-12-02T17:00:00.000Z",
      });
      const retryResult = await workspaceRetryQuickBooksPush(INVOICE_ID);
      assert.equal(retryResult.ok, true);
      paymentFail.restore();
    } finally {
      shop.restore();
    }
  });

  it("shows Sending to QuickBooks with no Retry button until the payment has been sent", async () => {
    const refused = refusedPaidInvoice();
    const shop = createShop({ invoice: refused, holdPayments: true });
    seedPendingPayment(shop);
    setWorkspaceClientForTests(shop.client as never);
    let view: Awaited<ReturnType<typeof renderInvoice>> | null = null;
    try {
      view = await renderInvoice(refused);
      const retry = retryButtons(view.host)[0];
      assert.ok(retry, "Retry missing");
      retry.click();
      await until(() => invoicePushCalls(shop).length === 1, "retry did not start");
      await until(
        () => Boolean(view?.host.textContent?.includes("Sending to QuickBooks…")),
        "sending line missing during retry",
      );
      assert.equal(retryButtons(view.host).length, 0);
      await until(() => paymentPushCalls(shop).length >= 1, "payment send did not start");
      assert.equal(view.host.textContent?.includes("Sending to QuickBooks…"), true);
      assert.equal(retryButtons(view.host).length, 0);
      shop.releasePayments();
      await workspaceWritesSettled();
      await until(
        () => shop.tables.payments[0]?.qbo_push_state === "synced",
        "payment was not sent",
      );
      await until(
        () => !view?.host.textContent?.includes("Sending to QuickBooks…"),
        "sending line did not clear after the payment",
      );
    } finally {
      view?.root.unmount();
      document.body.innerHTML = "";
      shop.restore();
    }
  });

  it("clears the Retry sending line after success, refusal, a network error, and a refused payment", async () => {
    async function runCase(options: {
      failRetry?: boolean;
      networkError?: boolean;
      failPayments?: boolean;
      expect: (host: ParentNode) => void;
    }) {
      const refused = refusedPaidInvoice();
      const shop = createShop({ invoice: refused, holdPush: true, ...options });
      seedPendingPayment(shop);
      setWorkspaceClientForTests(shop.client as never);
      let view: Awaited<ReturnType<typeof renderInvoice>> | null = null;
      try {
        view = await renderInvoice(refused);
        const retry = retryButtons(view.host)[0];
        assert.ok(retry, "Retry missing");
        retry.click();
        await until(
          () => Boolean(view?.host.textContent?.includes("Sending to QuickBooks…")),
          "sending line missing during retry",
        );
        assert.equal(retryButtons(view.host).length, 0);
        shop.releasePush();
        await workspaceWritesSettled();
        await until(
          () => !view?.host.textContent?.includes("Sending to QuickBooks…"),
          "sending line did not clear",
        );
        options.expect(view.host);
      } finally {
        view?.root.unmount();
        document.body.innerHTML = "";
        shop.restore();
        resetWorkspace();
        setWorkspaceStateForTests({
          ready: true,
          orgId: ORG,
          orgSlug: "books-shop",
          userId: "user-office",
          membershipRole: "office",
          quickBooksConnected: true,
          customers: [customer],
          invoices: [invoiceFixture()],
          payments: [],
        });
      }
    }

    await runCase({
      expect: (host) => {
        assert.equal(host.textContent?.includes("Sent to QuickBooks"), true);
        assert.equal(retryButtons(host).length, 0);
      },
    });
    await runCase({
      failRetry: true,
      expect: (host) => {
        assert.equal(host.textContent?.includes("Couldn't send to QuickBooks"), true);
        assert.equal(retryButtons(host).length, 1);
      },
    });
    await runCase({
      networkError: true,
      expect: (host) => {
        assert.equal(host.textContent?.includes("Couldn't send to QuickBooks"), true);
        assert.equal(retryButtons(host).length, 1);
      },
    });
    await runCase({
      failPayments: true,
      expect: (host) => {
        assert.equal(host.textContent?.includes("Sent to QuickBooks"), true);
        assert.equal(retryButtons(host).length, 0);
      },
    });
  });

  it("starts a second Retry push only after the first Retry payments finish", async () => {
    const refused = refusedPaidInvoice();
    const shop = createShop({ invoice: refused, holdPayments: true });
    seedPendingPayment(shop);
    setWorkspaceClientForTests(shop.client as never);
    setWorkspaceStateForTests({ invoices: [refused] });
    try {
      const first = workspaceRetryQuickBooksPush(INVOICE_ID);
      await until(() => invoicePushCalls(shop).length === 1, "first retry did not start");
      await until(() => paymentPushCalls(shop).length === 1, "first retry payments did not start");
      const second = workspaceRetryQuickBooksPush(INVOICE_ID);
      await new Promise((resolve) => setTimeout(resolve, 80));
      assert.equal(invoicePushCalls(shop).length, 1);
      shop.releasePayments();
      const [firstResult, secondResult] = await Promise.all([first, second]);
      assert.equal(firstResult.ok, true);
      assert.equal(secondResult.ok, true);
      await workspaceWritesSettled();
      assert.equal(invoicePushCalls(shop).length, 2);
      assert.equal(invoicePushCalls(shop)[1]?.body?.retry, true);
    } finally {
      shop.restore();
    }
  });
});
