import assert from "node:assert/strict";
import { register } from "node:module";
import { afterEach, beforeEach, describe, it } from "node:test";
import { Window } from "happy-dom";
import type { Invoice } from "./invoices.ts";
import {
  resetWorkspace,
  setWorkspaceClientForTests,
  setWorkspaceStateForTests,
  workspaceRecordPayment,
} from "./workspace/store.ts";

register(new URL("../../scripts/test-next-hooks.mjs", import.meta.url));
register(new URL("../../scripts/tsx-hooks.mjs", import.meta.url));

type Row = Record<string, unknown>;

const ORG = "org-pay-retry";
const invoiceRow = {
  id: "inv-pay-retry",
  organization_id: ORG,
  number: 317,
  customer_id: "cus-1",
  site_id: null,
  job_id: null,
  status: "sent",
  issue_date: "2026-12-01",
  due_date: "2026-12-15",
  line_items: [{ id: "l1", description: "Service", quantity: 1, unitCents: 10000 }],
  tax_rate_bps: 0,
  memo: "",
  sent_via: "email",
  sent_at: "2026-12-01T17:00:00.000Z",
  paid_at: null,
  amount_paid_cents: 0,
  version: 1,
  created_at: "2026-12-01T16:00:00.000Z",
  updated_at: "2026-12-01T16:00:00.000Z",
};

const invoice: Invoice = {
  id: "inv-pay-retry",
  number: 317,
  customerId: "cus-1",
  siteId: null,
  jobId: null,
  status: "sent",
  issueDate: "2026-12-01",
  dueDate: "2026-12-15",
  lineItems: [{ id: "l1", description: "Service", quantity: 1, unitCents: 10000 }],
  taxRateBps: 0,
  notes: "",
  memo: "",
  sentVia: "email",
  sentAt: "2026-12-01T17:00:00.000Z",
  paidAt: null,
  paymentMethod: null,
  paymentIntentId: null,
  activity: [],
  createdAt: "2026-12-01T16:00:00.000Z",
  updatedAt: "2026-12-01T16:00:00.000Z",
  amountPaidCents: 0,
  version: 1,
};

let browserWindow: (Window & { happyDOM: { close: () => Promise<void> } }) | null =
  null;

function installBrowser() {
  browserWindow = new Window({ url: "http://localhost/invoices/inv-pay-retry" });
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
  scope.fetch = async () =>
    new Response(JSON.stringify({ pastDue: false, readOnly: false, skipped: "nothing_queued" }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
}

function createShop(options: { failFirst?: boolean } = {}) {
  const rpcCalls: Array<{ name: string; args: Row }> = [];
  let failFirst = options.failFirst === true;
  const tables: Record<string, Row[]> = {
    payments: [],
    invoices: [{ ...invoiceRow }],
  };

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

  const client = {
    auth: {
      getSession: async () => ({
        data: { session: { user: { id: "user-office", email: "office@example.com", user_metadata: {} } } },
        error: null,
      }),
    },
    rpc: async (name: string, args: Row) => {
      rpcCalls.push({ name, args });
      if (name === "god_active_support_session") return { data: [], error: null };
      if (name === "org_quickbooks_connected") return { data: false, error: null };
      if (name !== "record_invoice_payment") return { data: null, error: null };
      if (failFirst) {
        failFirst = false;
        return { data: null, error: { message: "Payment wasn't saved" } };
      }
      const amount = Number(args.p_amount_cents ?? 0);
      const paidRow = {
        ...invoiceRow,
        amount_paid_cents: amount,
        status: amount >= 10000 ? "paid" : "sent",
        version: 2,
      };
      tables.invoices = [paidRow];
      return {
        data: {
          invoice: paidRow,
          payment: {
            id: String(args.p_payment_id ?? "pay_generated"),
            invoice_id: invoiceRow.id,
            method: args.p_method,
            amount_cents: amount,
            received_on: args.p_received_on,
            reference: args.p_reference ?? "",
          },
        },
        error: null,
      };
    },
    from,
    channel: () => {
      const channel = { on: () => channel, subscribe: () => channel };
      return channel;
    },
    removeChannel: async () => undefined,
  };

  return { client, rpcCalls };
}

async function until(done: () => boolean, message: string) {
  for (let tries = 0; tries < 100; tries += 1) {
    if (done()) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.fail(message);
}

function setInput(el: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(
    browserWindow!.HTMLInputElement.prototype,
    "value",
  )?.set;
  setter?.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

describe("payment retries and portal sent-only", () => {
  beforeEach(() => {
    installBrowser();
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-test-key";
    resetWorkspace();
    setWorkspaceStateForTests({
      ready: true,
      orgId: ORG,
      orgSlug: "pay-retry-shop",
      userId: "user-office",
      membershipRole: "office",
      invoices: [invoice],
      payments: [],
    });
  });

  afterEach(async () => {
    resetWorkspace();
    setWorkspaceClientForTests(null);
    await browserWindow?.happyDOM.close();
    browserWindow = null;
  });

  it("sends the payment id it was given", async () => {
    const shop = createShop();
    setWorkspaceClientForTests(shop.client as never);
    const result = await workspaceRecordPayment("inv-pay-retry", {
      method: "check",
      amountCents: 2500,
      receivedOn: "2026-12-02",
      reference: "1042",
    }, "pay_given_id");
    assert.equal(result.ok, true);
    const call = shop.rpcCalls.find((row) => row.name === "record_invoice_payment");
    assert.ok(call, "record_invoice_payment was not called");
    assert.equal(call.args.p_payment_id, "pay_given_id");
  });

  it("sends the same id when a save fails and is tried again, and a new id after close and reopen", async () => {
    const shop = createShop({ failFirst: true });
    setWorkspaceClientForTests(shop.client as never);
    const React = await import("react");
    const { createRoot } = await import("react-dom/client");
    const { InvoicePaymentsPanel } = await import(
      "../components/invoices/InvoicePayments.tsx"
    );

    let formOpen = true;
    const renderPanel = () => {
      root.render(
        React.createElement(InvoicePaymentsPanel, {
          invoice,
          formOpen,
          onFormOpenChange: (open: boolean) => {
            formOpen = open;
            renderPanel();
          },
          onFlash: () => undefined,
        }),
      );
    };

    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    renderPanel();

    const button = (text: string) =>
      [...host.querySelectorAll("button")].find((row) => row.textContent?.includes(text));
    const recordCalls = () =>
      shop.rpcCalls.filter((row) => row.name === "record_invoice_payment");

    await until(() => Boolean(button("Record payment")), "payment form did not open");
    const amount = [...host.querySelectorAll("input")].find(
      (row) => row.getAttribute("placeholder") === "0.00",
    ) as HTMLInputElement | undefined;
    assert.ok(amount, "amount field missing");
    setInput(amount, "25.00");
    button("Record payment")!.click();
    await until(
      () => Boolean(host.querySelector(".form-error")),
      "failed save did not show an error",
    );
    await until(() => recordCalls().length === 1, "first save did not reach the store");
    const firstId = recordCalls()[0]?.args.p_payment_id;
    assert.equal(typeof firstId, "string");
    assert.match(String(firstId), /^pay_/);

    button("Record payment")!.click();
    await until(() => recordCalls().length === 2, "retry did not reach the store");
    assert.equal(recordCalls()[1]?.args.p_payment_id, firstId);

    await until(() => !host.querySelector("form"), "form did not close after a successful retry");

    formOpen = true;
    renderPanel();
    await until(() => Boolean(button("Record payment")), "form did not reopen");
    const amountAgain = [...host.querySelectorAll("input")].find(
      (row) => row.getAttribute("placeholder") === "0.00",
    ) as HTMLInputElement | undefined;
    assert.ok(amountAgain, "amount field missing after reopen");
    setInput(amountAgain, "25.00");
    button("Record payment")!.click();
    await until(() => recordCalls().length === 3, "save after reopen did not reach the store");
    const thirdId = recordCalls()[2]?.args.p_payment_id;
    assert.equal(typeof thirdId, "string");
    assert.notEqual(thirdId, firstId);
    await until(() => !host.querySelector("form"), "form did not close after reopen save");

    root.unmount();
  });
});
