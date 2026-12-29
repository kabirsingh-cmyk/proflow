import assert from "node:assert/strict";
import { register } from "node:module";
import { after, afterEach, beforeEach, describe, it, mock } from "node:test";
import { Window } from "happy-dom";
import { applyChangeOrderLocally } from "./change-order-local.ts";
import { emptyCustomer } from "./customers.ts";
import { createExpense } from "./expenses.ts";
import { consumePartsOnJob, getInventorySnapshot } from "./inventory.ts";
import {
  createOrOpenInvoiceForJob,
  emptyInvoice,
  getInvoicesSnapshot,
  upsertInvoice,
  type Invoice,
} from "./invoices.ts";
import { clearNotifySentLog, getNotifySentLog } from "./notify/sent-log.ts";
import { createPartsRequest } from "./parts-requests.ts";
import { emptyQuote, upsertQuote } from "./quotes.ts";
import {
  addDaysIso,
  closeVisitPartsNeeded,
  completeVisit,
  currentVisitStretches,
  emptyJob,
  formatWallTimeIso,
  getJob,
  markEnRoute,
  scheduleReturnVisitOnJob,
  setJobStatus,
  startVisit,
  todayIsoDate,
  upsertJob,
  type Job,
} from "./schedule.ts";
import { DEFAULT_SETTINGS } from "./settings.ts";
import { emptyCrew, emptyMember } from "./team.ts";
import { getTimesheetsSnapshot, upsertManualEntry } from "./timesheets.ts";
import {
  getWorkspaceState,
  resetWorkspaceSessionForTests,
  setWorkspaceStateForTests,
} from "./workspace/store.ts";

register(new URL("../../scripts/test-next-hooks.mjs", import.meta.url));
register(new URL("../../scripts/tsx-hooks.mjs", import.meta.url));

const HOUR = 3_600_000;
const JOB = "job-status";
const today = todayIsoDate();

let browser: (Window & { happyDOM: { close: () => Promise<void> } }) | null = null;
const roots: Array<{ unmount: () => void }> = [];
let sent: string[] = [];
let reply: Record<string, unknown> = { ok: true, provider: "resend" };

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
  scope.__jobsflowTestNavPushes = [];
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: browser.navigator,
  });
  scope.requestAnimationFrame = (run: FrameRequestCallback) => setTimeout(() => run(Date.now()), 0);
  scope.cancelAnimationFrame = (id: number) => clearTimeout(id);
  scope.fetch = async (url: unknown, init?: RequestInit) => {
    let body: Record<string, unknown> = { pastDue: false, readOnly: false };
    if (String(url).startsWith("/api/notify/")) {
      sent.push(JSON.parse(String(init?.body)).entityId);
      body = reply;
    }
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };
  browser.alert = () => undefined;
  browser.confirm = () => true;
}

function seedJob(patch: Partial<Job> = {}) {
  upsertJob(
    emptyJob({
      id: JOB,
      title: "No cooling",
      service: "HVAC",
      customerId: "cus-status",
      date: today,
      status: "scheduled",
      ...patch,
    }),
    { skipFlow: true },
  );
}

const job = () => getJob(JOB)!;
const pause = () => new Promise((resolve) => setTimeout(resolve, 40));

async function until(done: () => boolean, message: string) {
  for (let tries = 0; tries < 100; tries += 1) {
    if (done()) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.fail(message);
}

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

async function openJobPage() {
  const React = await import("react");
  const { JobDetail } = await import("../components/schedule/JobDetail.tsx");
  const view = await render(React.createElement(JobDetail, { jobId: JOB }));
  await until(() => Boolean(view.host.querySelector(".visit-more-btn")), "job page did not open");
  return view;
}

async function openMore() {
  const view = await openJobPage();
  (view.host.querySelector(".visit-more-btn") as HTMLButtonElement).click();
  await until(() => Boolean(view.button("Cancel this visit")), "more menu did not open");
  return view;
}

function choose(select: HTMLSelectElement, value: string) {
  const proto = Object.getPrototypeOf(select);
  Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(select, value);
  select.dispatchEvent(new Event("change", { bubbles: true }));
}

function runClock(ms: number) {
  startVisit(JOB);
  upsertJob({ ...job(), startedAt: new Date(Date.now() - ms).toISOString() }, { skipFlow: true });
}

async function onMyWay() {
  let result: { ok: boolean; reason?: string } | null | undefined;
  markEnRoute(JOB, (next) => {
    result = next;
  });
  await until(() => result !== undefined, "on my way did not finish");
  return result;
}

after(() => {
  setImmediate(() => process.exit(process.exitCode ?? 0));
});

describe("visit status updates", () => {
  beforeEach(() => {
    installDom();
    sent = [];
    reply = { ok: true, provider: "resend" };
    clearNotifySentLog();
    resetWorkspaceSessionForTests();
    setWorkspaceStateForTests({
      ready: true,
      orgId: null,
      membershipRole: "office",
      jobs: [],
      invoices: [],
      quotes: [],
      members: [{ ...emptyMember(), id: "mem-1", fullName: "Jordan Lee", status: "active" }],
      crews: [{ ...emptyCrew(), id: "crew-1", name: "Crew One" }],
      customers: [
        { ...emptyCustomer(), id: "cus-status", companyName: "Status Co", email: "a@status.test" },
      ],
      settings: { ...DEFAULT_SETTINGS, laborRateCents: 10000, proflowSendsCustomerMessages: true },
    });
  });

  afterEach(async () => {
    mock.timers.reset();
    for (const root of roots.splice(0)) root.unmount();
    await pause();
    resetWorkspaceSessionForTests();
    await browser?.happyDOM.close();
    browser = null;
  });

  describe("a) stopping a running visit", () => {
    for (const status of ["scheduled", "rescheduled", "en_route"] as const) {
      it(`keeps the time worked when set to ${status}`, async () => {
        seedJob({ assigneeId: "mem-1" });
        runClock(HOUR);
        if (status === "en_route") await onMyWay();
        else setJobStatus(JOB, status);
        assert.equal(job().status, status);
        assert.ok(job().onSiteAccumulatedMs >= HOUR, "time worked was dropped");
        assert.ok(currentVisitStretches(job()).every((row) => row.toMs != null));
        await until(
          () => getTimesheetsSnapshot().entries.some((row) => row.jobId === JOB && row.durationMs >= HOUR),
          "timesheet did not keep the time",
        );
        startVisit(JOB);
        assert.ok(job().onSiteAccumulatedMs >= HOUR);
        assert.equal(currentVisitStretches(job()).filter((row) => row.toMs == null).length, 1);
      });
    }

    it("keeps the time worked from the Edit page", async () => {
      seedJob({ assigneeId: "mem-1" });
      runClock(HOUR);
      const React = await import("react");
      const { JobForm } = await import("../components/schedule/JobForm.tsx");
      const view = await render(React.createElement(JobForm, { mode: "edit", initial: job() }));
      const select = [...view.host.querySelectorAll("select")].find((row) => row.value === "in_progress")!;
      choose(select, "scheduled");
      await pause();
      view.host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      await until(() => job().status === "scheduled", "edit page did not save");
      assert.ok(job().onSiteAccumulatedMs >= HOUR, "time worked was dropped");
      assert.ok(currentVisitStretches(job()).every((row) => row.toMs != null));
    });
  });

  describe("b) dispatch", () => {
    it("leaves done and cancelled visits out of Select lane", async () => {
      seedJob({ crewId: "crew-1" });
      seedJob({ id: "job-done", title: "Finished", crewId: "crew-1", status: "done" });
      seedJob({ id: "job-cancelled", title: "Dropped", crewId: "crew-1", status: "cancelled" });
      const React = await import("react");
      const { DispatchShell } = await import("../components/schedule/DispatchShell.tsx");
      const view = await render(React.createElement(DispatchShell, { date: today }));
      const lane = view.host.querySelector(".dispatch-lane-crew")!;
      [...lane.querySelectorAll("button")].find((row) => row.textContent?.includes("Select lane"))!.click();
      await pause();
      const checked = [...lane.querySelectorAll("input[type=checkbox]")]
        .filter((row) => (row as HTMLInputElement).checked)
        .map((row) => row.getAttribute("aria-label"));
      assert.deepEqual(checked, ["Select No cooling"]);
    });

    it("does not offer running or paused visits in Add stop", async () => {
      seedJob();
      seedJob({ id: "job-run", title: "Running visit", status: "in_progress" });
      seedJob({ id: "job-pause", title: "Paused visit", status: "paused" });
      const React = await import("react");
      const { AddStopSheet } = await import("../components/schedule/AddStopSheet.tsx");
      const view = await render(
        React.createElement(AddStopSheet, { date: today, crewId: "crew-1", onClose: () => undefined }),
      );
      const offered = [...view.host.querySelectorAll(".dispatch-job-row strong")].map((row) => row.textContent);
      assert.deepEqual(offered, ["No cooling · Status Co"]);
    });
  });

  describe("c) on my way", () => {
    it("sends once per visit and day", async () => {
      mock.timers.enable({ apis: ["Date"], now: new Date("2027-01-04T18:00:00Z") });
      seedJob();
      assert.equal((await onMyWay())?.ok, true);
      setJobStatus(JOB, "scheduled");
      assert.equal((await onMyWay())?.reason, "already_sent");
      assert.equal(sent.length, 1);

      upsertJob({ ...job(), status: "scheduled", currentVisitIndex: 2 }, { skipFlow: true });
      assert.equal((await onMyWay())?.ok, true);
      assert.equal(sent.length, 2);

      mock.timers.setTime(new Date("2027-01-05T18:00:00Z").getTime());
      setJobStatus(JOB, "scheduled");
      assert.equal((await onMyWay())?.ok, true);
      assert.equal(sent.length, 3);
      assert.equal(getNotifySentLog().filter((row) => row.ok).length, 3);
    });

    it("sends once when asked twice at the same time", async () => {
      seedJob();
      const results: unknown[] = [];
      markEnRoute(JOB, (result) => results.push(result));
      markEnRoute(JOB, (result) => results.push(result));
      await until(() => results.length === 2, "on my way did not finish");
      assert.equal(sent.length, 1);
    });

    it("tells the user on the job page when it isn't sent", async () => {
      reply = { ok: false, provider: "resend", reason: "provider_error" };
      seedJob();
      const view = await openJobPage();
      view.button("On my way")!.click();
      await until(() => Boolean(view.host.textContent?.includes("wasn't sent")), "no message on the job page");
    });

    it("tells the user on the board when it isn't sent", async () => {
      reply = { ok: false, provider: "resend", reason: "provider_error" };
      seedJob();
      const React = await import("react");
      const { SchedulePage } = await import("../components/schedule/SchedulePage.tsx");
      const view = await render(React.createElement(SchedulePage));
      choose(view.host.querySelector(".jobs-board-list select") as HTMLSelectElement, "en_route");
      await until(() => Boolean(view.host.textContent?.includes("wasn't sent")), "no message on the board");
    });

    it("tells the user on dispatch when it isn't sent", async () => {
      reply = { ok: false, provider: "resend", reason: "provider_error" };
      seedJob({ crewId: "crew-1" });
      const React = await import("react");
      const { DispatchShell } = await import("../components/schedule/DispatchShell.tsx");
      const view = await render(React.createElement(DispatchShell, { date: today }));
      view.button("En route")!.click();
      await until(() => Boolean(view.host.textContent?.includes("wasn't sent")), "no message on dispatch");
    });
  });

  describe("d) shop time zone", () => {
    it("uses the time zone from Settings for today and clock times", () => {
      mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-30T06:00:00Z") });
      setWorkspaceStateForTests({
        settings: { ...getWorkspaceState().settings, timezone: "America/New_York" },
      });
      assert.equal(todayIsoDate(), "2026-12-30");
      assert.equal(emptyJob().date, "2026-12-30");
      assert.equal(formatWallTimeIso("2026-12-30T06:00:00Z"), "1:00 AM");
      assert.equal(todayIsoDate("America/Los_Angeles"), "2026-12-29");
    });

    it("shows job activity in the time zone from Settings", async () => {
      setWorkspaceStateForTests({
        settings: { ...getWorkspaceState().settings, timezone: "America/New_York" },
      });
      seedJob({ createdAt: "2026-12-30T06:00:00Z" });
      const view = await openJobPage();
      const time = view.host.querySelector('.visit-activity-list time[datetime="2026-12-30T06:00:00Z"]');
      assert.equal(time?.textContent?.replace(/\s/g, " "), "Dec 30, 1:00 AM");
    });
  });

  describe("e) deleting a job", () => {
    it("hides Delete job from techs", async () => {
      seedJob();
      setWorkspaceStateForTests({ membershipRole: "tech" });
      const view = await openMore();
      assert.ok(!view.button("Delete job"), "Delete job is shown to a tech");
    });

    const records: Array<[string, () => unknown]> = [
      ["an invoice", () => upsertInvoice(emptyInvoice({ customerId: "cus-status", jobId: JOB }))],
      ["hours", () => upsertManualEntry({ workDate: today, hours: 1, memberId: "mem-1", jobId: JOB })],
      ["a receipt", () => createExpense({ vendor: "Supply", expenseDate: today, totalCents: 1200, jobId: JOB })],
      [
        "parts used",
        () => {
          const stock = getInventorySnapshot();
          const result = consumePartsOnJob({
            jobId: JOB,
            locationId: stock.locations[0].id,
            lines: [{ itemId: stock.items[0].id, qty: 1, shortageReason: "test" }],
          });
          assert.equal(result.ok, true);
        },
      ],
      [
        "a parts request",
        () => {
          const made = createPartsRequest({
            jobId: JOB,
            problemNotes: "Bad capacitor",
            lines: [{ itemId: null, freeTextName: "Capacitor", qty: 1 }],
          });
          assert.ok(made.ok);
        },
      ],
    ];
    for (const [name, add] of records) {
      it(`keeps a job that has ${name}`, async () => {
        seedJob();
        await add();
        const view = await openMore();
        view.button("Delete job")!.click();
        await until(() => Boolean(getWorkspaceState().saveNotice), "no reason shown");
        assert.ok(getJob(JOB));
        assert.match(getWorkspaceState().saveNotice!, /cancel it instead/);
        assert.deepEqual((globalThis as Record<string, unknown>).__jobsflowTestNavPushes, []);
      });
    }
  });

  describe("f) change orders on a fixed-price flat-rate job", () => {
    function approveChangeOrder(id = "co-1", n = 1) {
      const quote = emptyQuote({
        id,
        kind: "change_order",
        jobId: JOB,
        changeOrderNumber: n,
        customerId: "cus-status",
        status: "accepted",
        taxRateBps: 1000,
        services: [
          {
            id: "s1", name: "Extra vent", description: "", quantity: 1, unitCents: 5000,
            scheduleNote: "", priceBookItemId: null, itemType: "labor",
          },
        ],
      });
      upsertQuote(quote);
      applyChangeOrderLocally(quote);
    }
    const invoices = () => getInvoicesSnapshot().invoices.filter((row) => row.jobId === JOB);
    const amounts = () =>
      invoices()
        .flatMap((row) => row.lineItems)
        .filter((line) => !line.heading)
        .map((line) => line.unitCents)
        .sort((a, b) => a - b);
    const fixed = () => seedJob({ billingType: "flat_rate", priceCents: 30000 });

    it("bills the fixed price and the change order once each", async () => {
      fixed();
      approveChangeOrder();
      assert.equal(job().priceCents, 35500);
      completeVisit(JOB);
      const result = await createOrOpenInvoiceForJob(JOB);
      assert.equal(result.created, true);
      await createOrOpenInvoiceForJob(JOB);
      assert.deepEqual(amounts(), [5000, 30000]);
    });

    function closeDiagnostic() {
      upsertJob(
        {
          ...job(),
          charges: [{ id: "diag", label: "Diagnostic", amountCents: 9500, kind: "charge", priceBookItemId: null }],
        },
        { skipFlow: true },
      );
      closeVisitPartsNeeded(JOB, { diagnosticOnly: true });
    }
    const scheduleReturn = () =>
      assert.equal(
        scheduleReturnVisitOnJob({ jobId: JOB, date: addDaysIso(today, 1), startTime: "09:00" }).ok,
        true,
      );

    for (const status of ["draft", "sent"] as Invoice["status"][]) {
      for (const when of ["before", "after"] as const) {
        it(`bills the waiting fixed price once when the change order came ${when} a ${status} diagnostic`, async () => {
          fixed();
          if (when === "before") approveChangeOrder();
          closeDiagnostic();
          const first = await createOrOpenInvoiceForJob(JOB);
          assert.ok(!first.invoice.lineItems.some((line) => line.jobItemId === "price"));
          if (status !== "draft") upsertInvoice({ ...first.invoice, status });
          if (when === "after") approveChangeOrder();
          scheduleReturn();
          completeVisit(JOB);
          await createOrOpenInvoiceForJob(JOB);
          await createOrOpenInvoiceForJob(JOB);
          scheduleReturn();
          completeVisit(JOB);
          await createOrOpenInvoiceForJob(JOB);
          assert.deepEqual(amounts(), [5000, 9500, 30000]);
        });
      }
    }
  });
});
