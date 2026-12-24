import assert from "node:assert/strict";
import { register } from "node:module";
import { after, afterEach, beforeEach, describe, it } from "node:test";
import { Window } from "happy-dom";
import { computeInsightsSnapshot, insightsPeriodFor, priorInsightsPeriod } from "./insights.ts";
import type { Invoice } from "./invoices.ts";
import { TIMESHEETS_STORAGE_KEY } from "./timesheets.ts";
import { ensureWorkspace, resetWorkspace, setWorkspaceStateForTests } from "./workspace/store.ts";

register(new URL("../../scripts/test-next-hooks.mjs", import.meta.url));

/** A Wednesday. The week runs Monday 11 to Sunday 17. */
const WEDNESDAY = "2027-01-13";

let browserWindow: (Window & { happyDOM: { close: () => Promise<void> } }) | null = null;
const previousUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const previousKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

function restoreEnv(key: string, value: string | undefined) {
  if (value === undefined) delete process.env[key];
  else process.env[key] = value;
}

beforeEach(() => {
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  browserWindow = new Window({ url: "http://localhost/" });
  const scope = globalThis as typeof globalThis & Record<string, unknown>;
  for (const key of [
    "document", "Event", "CustomEvent", "localStorage", "sessionStorage", "HTMLElement", "Node",
  ] as const) {
    scope[key] = browserWindow[key];
  }
  scope.window = browserWindow;
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: browserWindow.navigator,
  });
  scope.fetch = async () => new Response("{}", { status: 200 });
});

afterEach(async () => {
  resetWorkspace();
  await browserWindow?.happyDOM.close();
  restoreEnv("NEXT_PUBLIC_SUPABASE_URL", previousUrl);
  restoreEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", previousKey);
});

after(() => {
  setImmediate(() => process.exit(process.exitCode ?? 0));
});

function invoice(patch: Partial<Invoice> & { id: string }, dollars: number): Invoice {
  return {
    number: 1,
    customerId: "cus-1",
    siteId: null,
    jobId: null,
    status: "sent",
    issueDate: "2027-01-12",
    dueDate: "2027-01-31",
    lineItems: [{ id: `${patch.id}-line`, description: "Work", quantity: 1, unitCents: dollars * 100 }],
    taxRateBps: 0,
    notes: "",
    memo: "",
    sentVia: null,
    sentAt: null,
    paidAt: null,
    paymentMethod: null,
    paymentIntentId: null,
    activity: [],
    createdAt: "2027-01-12T18:00:00.000Z",
    updatedAt: "2027-01-12T18:00:00.000Z",
    ...patch,
  };
}

function snapshotFor(invoices: Invoice[]) {
  setWorkspaceStateForTests({ ready: true, invoices, jobs: [], customers: [] });
  return computeInsightsSnapshot("week", WEDNESDAY);
}

describe("Insights invoiced", () => {
  it("counts sent and paid invoices, not drafts or voids", () => {
    const snapshot = snapshotFor([
      invoice({ id: "sent" }, 100),
      invoice({ id: "paid", status: "paid", customerId: "cus-2" }, 50),
      invoice({ id: "draft", status: "draft", customerId: "cus-3" }, 900),
      invoice({ id: "void", status: "void", customerId: "cus-4" }, 700),
    ]);

    assert.equal(snapshot.invoicedCents.value, 15000);
    assert.equal(snapshot.sparkline.reduce((sum, day) => sum + day.invoicedCents, 0), 15000);
    assert.deepEqual(snapshot.topCustomers.map((row) => row.id), ["cus-1", "cus-2"]);
  });

  it("opens a list without the drafts it left out", () => {
    const { drill, period } = snapshotFor([]);
    assert.equal(
      drill.invoiced,
      `/invoices?status=unpaid,paid&from=${period.start}&to=${period.end}`,
    );
  });
});

describe("Insights money owed", () => {
  it("takes part payments off the aging list and the invoice rows", () => {
    const snapshot = snapshotFor([
      invoice({ id: "part", dueDate: "2027-01-08", amountPaidCents: 6000 }, 100),
      invoice({ id: "current" }, 30),
    ]);

    assert.equal(snapshot.outstandingArCents, 7000);
    assert.equal(snapshot.arAging.reduce((sum, row) => sum + row.cents, 0), 7000);
    assert.equal(snapshot.arAging.find((row) => row.id === "d1_7")?.cents, 4000);
    assert.equal(snapshot.attentionInvoices.find((row) => row.id === "part")?.cents, 4000);
  });
});

describe("Insights comparison period", () => {
  const prior = (kind: "week" | "month", asOf: string) => {
    const { start, end } = priorInsightsPeriod(insightsPeriodFor(kind, asOf), asOf);
    return [start, end];
  };

  it("compares the week so far with the same days last week", () => {
    assert.deepEqual(prior("week", "2027-01-11"), ["2027-01-04", "2027-01-04"]);
    assert.deepEqual(prior("week", WEDNESDAY), ["2027-01-04", "2027-01-06"]);
    assert.deepEqual(prior("week", "2027-01-17"), ["2027-01-04", "2027-01-10"]);
  });

  it("still compares the month so far with the same days last month", () => {
    assert.deepEqual(prior("month", WEDNESDAY), ["2026-12-01", "2026-12-13"]);
    assert.deepEqual(prior("month", "2027-03-31"), ["2027-02-01", "2027-02-28"]);
  });

  it("leaves later days last week out of the change", () => {
    const snapshot = snapshotFor([
      invoice({ id: "now" }, 100),
      invoice({ id: "same-days", issueDate: "2027-01-05" }, 60),
      invoice({ id: "later", issueDate: "2027-01-08" }, 500),
    ]);
    assert.equal(snapshot.invoicedCents.prior, 6000);
    assert.equal(snapshot.invoicedCents.delta.absolute, 4000);
    assert.equal(snapshot.period.end, "2027-01-17");
  });

  it("measures crew time against a full week both times", async () => {
    await ensureWorkspace({ force: true });
    localStorage.setItem(
      TIMESHEETS_STORAGE_KEY,
      JSON.stringify({
        entries: [
          { id: "now", workDate: "2027-01-12", hours: 8 },
          { id: "same-days", workDate: "2027-01-05", hours: 8 },
          { id: "later", workDate: "2027-01-08", hours: 8 },
        ],
      }),
    );

    const { utilizationPct } = computeInsightsSnapshot("week", WEDNESDAY);
    assert.ok(utilizationPct.value > 0);
    assert.equal(utilizationPct.prior, utilizationPct.value);
  });
});

describe("Exception desk", () => {
  it("shows every row when View all is pressed", async () => {
    const { BACKOFFICE_STORAGE_KEY } = await import("./backoffice/store.ts");
    const proposals = Array.from({ length: 7 }, (_, index) => ({
      id: `p-${index}`,
      orgId: null,
      skill: "invoice",
      type: "invoice.underbill_flag",
      status: "pending",
      fingerprint: `p-${index}`,
      payload: {},
      reason: `Reason ${index}`,
      confidence: 1,
      source: "deterministic",
      sourceFlowEventId: null,
      entityType: null,
      entityId: null,
      createdAt: "2027-01-12T18:00:00.000Z",
      decidedAt: null,
      decidedBy: null,
      decisionNote: null,
    }));
    localStorage.setItem(BACKOFFICE_STORAGE_KEY, JSON.stringify({ proposals, updatedAt: null }));
    await ensureWorkspace({ force: true });

    const React = await import("react");
    const { createRoot } = await import("react-dom/client");
    const { ExceptionDesk } = await import("../components/backoffice/ExceptionDesk.tsx");
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    root.render(React.createElement(ExceptionDesk, { compact: true }));

    const settle = () => new Promise((resolve) => setTimeout(resolve, 150));
    const rowCount = () => host.querySelectorAll(".exception-desk-row").length;
    const button = (label: RegExp) =>
      [...host.querySelectorAll("button")].find((item) => label.test(item.textContent ?? ""));

    await settle();
    assert.equal(rowCount(), 5);
    const total = Number(/(\d+) pending/.exec(host.textContent ?? "")?.[1]);
    assert.ok(total >= 7);

    button(/View all/)?.click();
    await settle();
    assert.equal(rowCount(), total);

    button(/Show less/)?.click();
    await settle();
    assert.equal(rowCount(), 5);
    root.unmount();
  });
});
