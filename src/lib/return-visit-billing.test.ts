import assert from "node:assert/strict";
import { register } from "node:module";
import { after, afterEach, beforeEach, describe, it } from "node:test";
import { Window } from "happy-dom";
import { emptyCustomer } from "./customers.ts";
import { jobsNeedingInvoice } from "./dashboard-today.ts";
import {
  createOrOpenInvoiceForJob,
  getInvoicesSnapshot,
  upsertInvoice,
  type Invoice,
} from "./invoices.ts";
import {
  createPartsRequest,
  getPartsRequestsSnapshot,
  PARTS_REQUESTS_STORAGE_KEY,
  requestForJob,
  scheduleReturnVisit,
} from "./parts-requests.ts";
import { getQuotesSnapshot, upsertQuote } from "./quotes.ts";
import {
  addDaysIso,
  closeVisitPartsNeeded,
  completeVisit,
  emptyJob,
  getJob,
  getScheduleSnapshot,
  scheduleReturnVisitOnJob,
  subscribeSchedule,
  todayIsoDate,
  upsertJob,
  type Job,
} from "./schedule.ts";
import { DEFAULT_SETTINGS } from "./settings.ts";
import { jobFromRow, jobToRow } from "./workspace/mappers.ts";
import {
  resetWorkspaceSessionForTests,
  setWorkspaceStateForTests,
} from "./workspace/store.ts";

register(new URL("../../scripts/test-next-hooks.mjs", import.meta.url));

const HOUR = 3_600_000;
const today = todayIsoDate();
const tomorrow = addDaysIso(today, 1);
const JOB = "job-return";

let browser: (Window & { happyDOM: { close: () => Promise<void> } }) | null = null;
const roots: Array<{ unmount: () => void }> = [];

function installDom() {
  browser = new Window({ url: "http://localhost/jobs" });
  const scope = globalThis as typeof globalThis & Record<string, unknown>;
  for (const key of [
    "document", "Event", "CustomEvent", "localStorage", "sessionStorage",
    "HTMLElement", "HTMLInputElement", "HTMLSelectElement", "Node",
  ] as const) {
    scope[key] = browser[key];
  }
  scope.window = browser;
  scope.self = browser;
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: browser.navigator,
  });
  scope.requestAnimationFrame = (run: FrameRequestCallback) => setTimeout(() => run(Date.now()), 0);
  scope.cancelAnimationFrame = (id: number) => clearTimeout(id);
  scope.fetch = async () =>
    new Response(JSON.stringify({ pastDue: false, readOnly: false }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  browser.alert = () => undefined;
}

function seedJob(patch: Partial<Job> = {}) {
  upsertJob(
    emptyJob({
      id: JOB,
      title: "No cooling",
      service: "HVAC",
      customerId: "cus-return",
      date: today,
      status: "paused",
      startedAt: new Date(Date.now() - HOUR).toISOString(),
      pausedAt: new Date().toISOString(),
      onSiteAccumulatedMs: HOUR,
      billingType: "time_and_materials",
      charges: [charge("c1", "Trip fee", 2500)],
      ...patch,
    }),
    { skipFlow: true },
  );
}

function charge(id: string, label: string, amountCents: number) {
  return { id, label, amountCents, kind: "charge" as const, priceBookItemId: null };
}

const job = () => getJob(JOB)!;
const invoices = () => getInvoicesSnapshot().invoices.filter((row) => row.jobId === JOB);
const labels = (invoice: Invoice) => invoice.lineItems.map((line) => line.description);
const labor = (invoice: Invoice) =>
  invoice.lineItems.filter((line) => line.description.startsWith("Labor"));

function scheduleReturn() {
  return scheduleReturnVisitOnJob({ jobId: JOB, date: tomorrow, startTime: "09:00" });
}

function workReturnVisit() {
  upsertJob(
    {
      ...job(),
      status: "paused",
      startedAt: new Date(Date.now() - 2 * HOUR).toISOString(),
      pausedAt: new Date().toISOString(),
      onSiteAccumulatedMs: 2 * HOUR,
      charges: [...job().charges, charge("c2", "Repair fee", 4000)],
    },
    { skipFlow: true },
  );
  completeVisit(JOB);
}

async function invoiceFirstVisit(status: Invoice["status"]) {
  closeVisitPartsNeeded(JOB);
  const first = await createOrOpenInvoiceForJob(JOB);
  assert.equal(first.created, true);
  if (status !== "draft") upsertInvoice({ ...first.invoice, status });
  return first.invoice;
}

function readyPartsRequest() {
  const made = createPartsRequest({
    jobId: JOB,
    problemNotes: "Bad capacitor",
    lines: [{ itemId: null, freeTextName: "Capacitor", qty: 1 }],
  });
  assert.ok(made.ok);
  const request = made.request!;
  const state = getPartsRequestsSnapshot();
  window.localStorage.setItem(
    PARTS_REQUESTS_STORAGE_KEY,
    JSON.stringify({
      ...state,
      requests: state.requests.map((row) =>
        row.id === request.id ? { ...row, status: "ready" } : row,
      ),
    }),
  );
  const quote = getQuotesSnapshot().quotes.find((row) => row.id === request.quoteId)!;
  upsertQuote({ ...quote, status: "accepted" });
}

async function until(done: () => boolean, message: string) {
  for (let tries = 0; tries < 100; tries += 1) {
    if (done()) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.fail(message);
}

const pause = () => new Promise((resolve) => setTimeout(resolve, 40));

async function render(element: unknown) {
  const { createRoot } = await import("react-dom/client");
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  roots.push(root);
  root.render(element as never);
  await pause();
  const button = (text: string) =>
    [...host.querySelectorAll("button")].find((row) => row.textContent?.includes(text));
  return { host, button };
}

async function openPartsPanel() {
  const React = await import("react");
  const { PartsRequestPanel } = await import("../components/parts/PartsRequestPanel.tsx");
  const messages: string[] = [];
  function Host() {
    const schedule = React.useSyncExternalStore(subscribeSchedule, getScheduleSnapshot);
    const current = schedule.jobs.find((row) => row.id === JOB)!;
    return React.createElement(PartsRequestPanel, {
      job: current,
      onFlash: (message: string) => messages.push(message),
    });
  }
  const view = await render(React.createElement(Host));
  return { ...view, messages };
}

after(() => {
  setImmediate(() => process.exit(process.exitCode ?? 0));
});

describe("return visits and billing", () => {
  beforeEach(() => {
    installDom();
    resetWorkspaceSessionForTests();
    setWorkspaceStateForTests({
      ready: true,
      orgId: null,
      membershipRole: "office",
      jobs: [],
      invoices: [],
      quotes: [],
      customers: [{ ...emptyCustomer(), id: "cus-return", companyName: "Return Co" }],
      settings: { ...DEFAULT_SETTINGS, laborRateCents: 10000 },
    });
  });

  afterEach(async () => {
    for (const root of roots.splice(0)) root.unmount();
    await pause();
    resetWorkspaceSessionForTests();
    await browser?.happyDOM.close();
    browser = null;
  });

  describe("a) later visit billing", () => {
    it("adds the later visit to a draft invoice once", async () => {
      seedJob();
      const first = await invoiceFirstVisit("draft");
      assert.equal(scheduleReturn().ok, true);
      workReturnVisit();

      const result = await createOrOpenInvoiceForJob(JOB);
      assert.equal(result.invoice.id, first.id);
      assert.equal(invoices().length, 1);
      assert.ok(labels(invoices()[0]).includes("Repair fee"));
      assert.deepEqual(labor(invoices()[0]).map((line) => line.quantity), [1, 2]);
      assert.equal(labels(invoices()[0]).filter((l) => l === "Trip fee").length, 1);

      const again = await createOrOpenInvoiceForJob(JOB);
      assert.equal(again.invoice.id, first.id);
      assert.equal(invoices()[0].lineItems.length, result.invoice.lineItems.length);
    });

    for (const status of ["sent", "paid"] as const) {
      it(`creates one new invoice for the later visit when the first is ${status}`, async () => {
        seedJob({
          priceBookLines: [
            { id: "b1", priceBookItemId: "pbi-x", name: "Filter", description: "", quantity: 1, unitCents: 1500, itemType: "material" },
          ],
        });
        const first = await invoiceFirstVisit(status);
        assert.equal(scheduleReturn().ok, true);
        workReturnVisit();

        const result = await createOrOpenInvoiceForJob(JOB);
        assert.equal(result.created, true);
        assert.notEqual(result.invoice.id, first.id);
        assert.deepEqual(labor(result.invoice).map((line) => line.quantity), [2]);
        assert.ok(labels(result.invoice).includes("Repair fee"));
        assert.ok(!labels(result.invoice).includes("Trip fee"));
        assert.ok(!labels(result.invoice).includes("Filter"));

        const again = await createOrOpenInvoiceForJob(JOB);
        assert.equal(again.created, false);
        assert.equal(again.invoice.id, result.invoice.id);
        assert.equal(invoices().length, 2);
      });
    }

    it("counts a later visit with unbilled work as needing an invoice", async () => {
      seedJob();
      await invoiceFirstVisit("sent");
      assert.equal(scheduleReturn().ok, true);
      workReturnVisit();
      const needing = () =>
        jobsNeedingInvoice(getScheduleSnapshot().jobs, getInvoicesSnapshot().invoices).map((row) => row.id);
      assert.deepEqual(needing(), [JOB]);
      await createOrOpenInvoiceForJob(JOB);
      assert.deepEqual(needing(), []);
    });
  });

  describe("b) earlier visit work and records", () => {
    it("keeps unbilled labor and charges for the next invoice once", async () => {
      seedJob();
      closeVisitPartsNeeded(JOB);
      assert.equal(scheduleReturn().ok, true);
      workReturnVisit();

      const result = await createOrOpenInvoiceForJob(JOB);
      assert.equal(result.created, true);
      assert.equal(labels(result.invoice).filter((l) => l === "Trip fee").length, 1);
      assert.deepEqual(
        labor(result.invoice).map((line) => line.quantity).sort(),
        [1, 2],
      );

      upsertInvoice({ ...result.invoice, status: "sent" });
      assert.equal(scheduleReturn().ok, true);
      upsertJob({ ...job(), charges: [charge("c3", "Follow-up fee", 1000)] }, { skipFlow: true });
      completeVisit(JOB);
      const third = await createOrOpenInvoiceForJob(JOB);
      assert.deepEqual(labels(third.invoice), ["Follow-up fee"]);
    });

    it("keeps photos and the customer report with the earlier visit", () => {
      const photo = { id: "ph-1", label: "unit.jpg", createdAt: new Date().toISOString(), path: "o/j/before/ph-1.jpg" };
      seedJob({ beforePhotos: [photo], afterPhotos: [{ ...photo, id: "ph-2" }] });
      closeVisitPartsNeeded(JOB, { customerReportNotes: "Capacitor failed." });
      assert.equal(scheduleReturn().ok, true);

      const saved = jobFromRow(jobToRow(job(), "org-1"));
      const first = saved.visits[0] as unknown as Record<string, unknown>;
      assert.deepEqual(first.beforePhotos, [photo]);
      assert.equal((first.afterPhotos as unknown[] | undefined)?.length, 1);
      assert.equal(first.customerReportNotes, "Capacitor failed.");
      assert.deepEqual(saved.beforePhotos, []);
      assert.equal(saved.customerReportNotes, "");
    });
  });

  describe("c) diagnostic billing", () => {
    for (const billingType of ["time_and_materials", "flat_rate"] as const) {
      it(`adds the diagnostic once on ${billingType}`, async () => {
        seedJob({ billingType, charges: [], onSiteAccumulatedMs: 0 });
        readyPartsRequest();
        const panel = await openPartsPanel();
        panel.button("Close Visit 1 as parts needed")!.click();
        await until(() => panel.messages.length > 0, "close did not finish");
        assert.equal(invoices().length, 1);
        const diagnostic = labels(invoices()[0]).filter((l) => l.startsWith("Diagnostic visit"));
        assert.equal(diagnostic.length, 1);
        assert.equal(
          invoices()[0].lineItems.reduce((sum, line) => sum + line.quantity * line.unitCents, 0),
          9500,
        );
      });
    }
  });

  describe("d) one waiting return visit", () => {
    it("refuses a second return visit while one is waiting", () => {
      seedJob();
      readyPartsRequest();
      closeVisitPartsNeeded(JOB);
      const opts = { jobId: JOB, date: tomorrow, startTime: "09:00" };
      assert.equal(scheduleReturnVisit(opts).ok, true);
      assert.equal(scheduleReturnVisit(opts).ok, false);
      assert.equal(scheduleReturnVisitOnJob(opts).ok, false);
      assert.equal(job().currentVisitIndex, 2);
      assert.equal(job().visits.length, 2);
    });

    it("disables the schedule button after the first click", async () => {
      seedJob();
      readyPartsRequest();
      closeVisitPartsNeeded(JOB);
      const panel = await openPartsPanel();
      const button = panel.button("Schedule Visit")!;
      button.click();
      button.click();
      await pause();
      assert.equal(job().currentVisitIndex, 2);
      const after = panel.button("Schedule Visit");
      assert.ok(after, "schedule button stays on screen");
      assert.equal(after.disabled, true);
    });
  });

  describe("work added after the first invoice", () => {
    const book = (id: string, name: string) => ({
      id, priceBookItemId: `pbi-${id}`, name, description: "", quantity: 1, unitCents: 1500, itemType: "material" as const,
    });

    for (const status of ["draft", "sent"] as const) {
      it(`bills items and charges added after a ${status} invoice with the next visit`, async () => {
        seedJob({ priceBookLines: [book("b1", "Filter")] });
        await invoiceFirstVisit(status);
        upsertJob(
          {
            ...job(),
            priceBookLines: [...job().priceBookLines, book("b2", "Capacitor")],
            charges: [...job().charges, charge("c9", "Late fee", 1200)],
          },
          { skipFlow: true },
        );
        assert.equal(scheduleReturn().ok, true);
        assert.deepEqual(job().charges.map((c) => c.id), ["c9"]);
        workReturnVisit();

        const result = await createOrOpenInvoiceForJob(JOB);
        const billed = labels(result.invoice);
        assert.ok(billed.includes("Capacitor"));
        assert.ok(billed.includes("Late fee"));
        const all = invoices().flatMap(labels);
        assert.equal(all.filter((l) => l === "Filter").length, 1);
        assert.equal(all.filter((l) => l === "Trip fee").length, 1);
      });
    }

    it("does not bill again what was added to a draft", async () => {
      seedJob();
      await invoiceFirstVisit("draft");
      assert.equal(scheduleReturn().ok, true);
      upsertJob({ ...job(), priceBookLines: [book("b2", "Capacitor")] }, { skipFlow: true });
      workReturnVisit();
      await createOrOpenInvoiceForJob(JOB);
      upsertJob(
        { ...job(), charges: [...job().charges, charge("c9", "Late fee", 1200)] },
        { skipFlow: true },
      );
      assert.equal(scheduleReturn().ok, true);
      assert.deepEqual(job().charges.map((c) => c.id), ["c9"]);
      completeVisit(JOB);
      const third = await createOrOpenInvoiceForJob(JOB);
      const billed = labels(third.invoice);
      assert.equal(billed.filter((l) => l === "Capacitor").length, 1);
      assert.equal(billed.filter((l) => l === "Repair fee").length, 1);
      assert.equal(billed.filter((l) => l === "Late fee").length, 1);
    });
  });

  describe("first invoice while the return visit waits", () => {
    for (const status of ["draft", "sent", "paid"] as const) {
      it(`links only the earlier visit and bills the return visit when ${status}`, async () => {
        seedJob();
        closeVisitPartsNeeded(JOB);
        assert.equal(scheduleReturn().ok, true);
        const [first, twice] = await Promise.all([
          createOrOpenInvoiceForJob(JOB),
          createOrOpenInvoiceForJob(JOB),
        ]);
        assert.equal(job().invoiceId, null);
        assert.equal(job().visits[0].invoiceId, first.invoice.id);
        assert.equal(job().visits[1].invoiceId, null);
        assert.equal(twice.invoice.id, first.invoice.id);
        assert.equal(invoices().length, 1);
        if (status !== "draft") upsertInvoice({ ...first.invoice, status });

        workReturnVisit();
        const result = await createOrOpenInvoiceForJob(JOB);
        assert.ok(labels(result.invoice).includes("Repair fee"));
        const all = invoices().flatMap(labels);
        assert.equal(all.filter((l) => l === "Trip fee").length, 1);
        assert.deepEqual(invoices().flatMap(labor).map((l) => l.quantity).sort(), [1, 2]);
        if (status === "draft") {
          assert.equal(result.invoice.id, first.invoice.id);
          assert.equal(invoices().length, 1);
        } else {
          assert.equal(result.created, true);
          assert.equal(invoices().length, 2);
        }
        const again = await createOrOpenInvoiceForJob(JOB);
        assert.equal(again.invoice.id, result.invoice.id);
      });
    }
  });

  describe("diagnostic on a fixed-price flat-rate job", () => {
    for (const status of ["draft", "sent"] as const) {
      it(`bills the fixed price once with the return visit when the diagnostic is ${status}`, async () => {
        seedJob({ billingType: "flat_rate", priceCents: 30000, charges: [], onSiteAccumulatedMs: 0 });
        readyPartsRequest();
        const panel = await openPartsPanel();
        panel.button("Close Visit 1 as parts needed")!.click();
        await until(() => panel.messages.length > 0, "close did not finish");
        const first = invoices()[0];
        assert.deepEqual(first.lineItems.map((l) => l.unitCents), [9500]);
        if (status !== "draft") upsertInvoice({ ...first, status });

        assert.equal(scheduleReturn().ok, true);
        completeVisit(JOB);
        const result = await createOrOpenInvoiceForJob(JOB);
        assert.ok(result.invoice.lineItems.some((l) => l.unitCents === 30000));
        await createOrOpenInvoiceForJob(JOB);

        assert.equal(scheduleReturn().ok, true);
        completeVisit(JOB);
        await createOrOpenInvoiceForJob(JOB);
        const amounts = invoices().flatMap((row) => row.lineItems.map((l) => l.unitCents));
        assert.deepEqual(amounts.sort((a, b) => a - b), [9500, 30000]);
      });
    }
  });

  describe("e) finishing from the board", () => {
    it("closes the linked parts request", async () => {
      seedJob({ visitBillingMode: "manual" });
      readyPartsRequest();
      closeVisitPartsNeeded(JOB);
      assert.equal(
        scheduleReturnVisitOnJob({ jobId: JOB, date: today, startTime: "09:00" }).ok,
        true,
      );
      const React = await import("react");
      const { SchedulePage } = await import("../components/schedule/SchedulePage.tsx");
      const view = await render(React.createElement(SchedulePage));
      const select = view.host.querySelector(".jobs-board-list select") as HTMLSelectElement;
      assert.ok(select, "board status select");
      const proto = Object.getPrototypeOf(select);
      Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(select, "done");
      select.dispatchEvent(new Event("change", { bubbles: true }));
      await until(() => job().status === "done", "board did not finish the visit");
      await pause();
      assert.equal(requestForJob(getPartsRequestsSnapshot(), JOB)?.status, "fulfilled_on_return");
    });
  });
});
