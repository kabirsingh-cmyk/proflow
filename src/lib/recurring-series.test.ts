import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";

mock.module("next/navigation", {
  namedExports: { useRouter: () => ({ push() {}, replace() {} }) },
});
import { Window } from "happy-dom";
import { listRecurrenceDates } from "./recurring.ts";
import { emptyJob, type Job } from "./schedule.ts";
import { jobFromRow, jobToRow } from "./workspace/mappers.ts";
import {
  resetWorkspace,
  setWorkspaceClientForTests,
  setWorkspaceStateForTests,
  workspaceWritesSettled,
} from "./workspace/store.ts";

type Row = Record<string, unknown>;

const ORG = "org-series";
const SERIES = "visit-1";

/** Jobs table behind a fake Supabase client. `failSeriesLoad` breaks the series read only. */
function createShop(rows: Row[]) {
  const shop = {
    jobs: rows,
    writes: [] as Array<{ action: string; id: string; patch: Row }>,
    failSeriesLoad: false,
  };
  function from(table: string) {
    let action = "select";
    let payload: Row = {};
    let single = false;
    let series: string[] | null = null;
    const equals: Array<[string, string]> = [];
    const execute = () => {
      if (table !== "jobs") return { data: single ? null : [], error: null };
      if (series && shop.failSeriesLoad) {
        return { data: null, error: { message: "network down" } };
      }
      const found = shop.jobs.filter((row) =>
        series
          ? series.includes(String(row.series_id)) || series.includes(String(row.id))
          : equals.every(([column, value]) => String(row[column] ?? "") === value),
      );
      if (action === "insert") {
        shop.writes.push({ action, id: String(payload.id), patch: payload });
        shop.jobs.push({ ...payload, version: 1 });
        return { data: [payload], error: null };
      }
      if (action === "update") {
        for (const row of found) {
          shop.writes.push({ action, id: String(row.id), patch: payload });
          Object.assign(row, payload, { version: Number(row.version) + 1 });
        }
      }
      if (action === "delete") {
        for (const row of found) {
          shop.writes.push({ action, id: String(row.id), patch: {} });
        }
        shop.jobs = shop.jobs.filter((row) => !found.includes(row));
      }
      const data = found.map((row) => ({ ...row }));
      return { data: single ? (data[0] ?? null) : data, error: null };
    };
    const builder: Record<string, unknown> = {};
    for (const name of ["select", "order", "limit", "in"]) builder[name] = () => builder;
    builder.eq = (column: string, value: unknown) => {
      equals.push([column, String(value)]);
      return builder;
    };
    builder.or = (filter: string) => {
      series = filter.match(/series_id\.in\.\(([^)]*)\)/)?.[1].split(",") ?? null;
      return builder;
    };
    for (const name of ["insert", "update", "delete"]) {
      builder[name] = (next?: Row) => {
        action = name;
        payload = next ?? {};
        return builder;
      };
    }
    builder.maybeSingle = async () => {
      single = true;
      return execute();
    };
    builder.then = (
      resolve: (value: unknown) => unknown,
      reject?: (reason: unknown) => unknown,
    ) => Promise.resolve(execute()).then(resolve, reject);
    return builder;
  }
  setWorkspaceClientForTests({
    from,
    rpc: async () => ({ data: null, error: null }),
    removeChannel: async () => undefined,
  } as never);
  return shop;
}

function visit(id: string, date: string, patch: Partial<Job> = {}): Row {
  return {
    ...jobToRow(
      emptyJob({
        id,
        title: "Filter change",
        date,
        startTime: "09:00",
        recurrence: "weekly",
        seriesId: SERIES,
        visitBillingMode: "per_visit",
        ...patch,
      }),
      ORG,
    ),
    version: 1,
  };
}

/** Put rows in the browser. Leave some out to stand for visits this screen never loaded. */
function show(rows: Row[]) {
  setWorkspaceStateForTests({
    ready: true,
    orgId: ORG,
    userId: "user-1",
    membershipRole: "office",
    jobs: rows.map((row) => jobFromRow({ ...row })),
  });
}

function datesOf(rows: Row[]) {
  return rows.map((row) => String(row.date)).sort();
}

let browser: (Window & { happyDOM: { close: () => Promise<void> } }) | null = null;

function installDom() {
  browser = new Window({ url: "http://localhost/jobs/visit-1" });
  const scope = globalThis as typeof globalThis & Record<string, unknown>;
  for (const key of [
    "document",
    "Event",
    "CustomEvent",
    "localStorage",
    "sessionStorage",
    "HTMLElement",
    "HTMLInputElement",
    "HTMLSelectElement",
    "Node",
  ] as const) {
    scope[key] = browser[key];
  }
  scope.window = browser;
  scope.self = browser;
  browser.confirm = () => true;
}

async function openPanel(row: Row) {
  const React = await import("react");
  const { createRoot } = await import("react-dom/client");
  const { RecurringSchedulePanel } = await import(
    "../components/schedule/RecurringSchedulePanel.tsx"
  );
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  const messages: string[] = [];
  root.render(
    React.createElement(RecurringSchedulePanel, {
      job: jobFromRow({ ...row }),
      canEdit: true,
      onFlash: (message: string) => messages.push(message),
    }),
  );
  const pause = () => new Promise((resolve) => setTimeout(resolve, 20));
  await pause();
  const field = async (selector: string, value: string, event: string) => {
    const node = host.querySelector(selector) as HTMLInputElement;
    const proto = Object.getPrototypeOf(node);
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(node, value);
    node.dispatchEvent(new Event(event, { bubbles: true }));
    await pause();
  };
  return {
    messages,
    unmount: () => root.unmount(),
    frequency: (value: string) => field("select", value, "change"),
    endDate: (value: string) => field('input[type="date"]', value, "input"),
    async click(label: string) {
      const button = [...host.querySelectorAll("button")].find(
        (item) => item.textContent === label,
      );
      assert.ok(button, `${label} button`);
      const before = messages.length;
      button.click();
      // A schedule action always ends with a message. A billing tab does not.
      for (let turn = 0; turn < 100; turn += 1) {
        await pause();
        if (messages.length > before || button.getAttribute("role") === "tab") break;
      }
      await workspaceWritesSettled();
    },
  };
}

describe("repeating job series", () => {
  beforeEach(() => {
    mock.timers.enable({ apis: ["Date"], now: new Date("2027-01-04T18:00:00Z") });
    installDom();
    resetWorkspace();
  });

  afterEach(async () => {
    await workspaceWritesSettled();
    resetWorkspace();
    setWorkspaceClientForTests(null);
    await browser?.happyDOM.close();
    browser = null;
    mock.timers.reset();
  });

  describe("loads the whole series first", () => {
    const series = () => [
      visit("visit-1", "2027-01-04", { recurrenceEndDate: "2027-02-01" }),
      visit("visit-2", "2027-01-11", { recurrenceEndDate: "2027-02-01" }),
      visit("visit-3", "2027-01-18", { recurrenceEndDate: "2027-02-01" }),
      visit("visit-4", "2027-01-25", { recurrenceEndDate: "2027-02-01" }),
    ];

    it("saves onto visits this screen had not loaded", async () => {
      const shop = createShop(series());
      show([shop.jobs[0]]);
      const panel = await openPanel(shop.jobs[0]);
      await panel.click("Manual");
      await panel.click("Save schedule");
      panel.unmount();
      assert.deepEqual(
        shop.jobs.map((row) => [row.id, row.visit_billing_mode]),
        ["visit-1", "visit-2", "visit-3", "visit-4"].map((id) => [id, "manual"]),
      );
    });

    it("generates without repeating visits this screen had not loaded", async () => {
      const shop = createShop(series());
      show([shop.jobs[0]]);
      const panel = await openPanel(shop.jobs[0]);
      await panel.click("Generate upcoming");
      panel.unmount();
      assert.deepEqual(datesOf(shop.jobs), [
        "2027-01-04",
        "2027-01-11",
        "2027-01-18",
        "2027-01-25",
        "2027-02-01",
      ]);
      assert.deepEqual(panel.messages, ["Added 1 visit to the schedule"]);
    });

    it("rebuilds without repeating visits this screen had not loaded", async () => {
      const shop = createShop(series());
      show([shop.jobs[0]]);
      const panel = await openPanel(shop.jobs[0]);
      await panel.click("Rebuild chain");
      panel.unmount();
      assert.deepEqual(datesOf(shop.jobs), [
        "2027-01-04",
        "2027-01-11",
        "2027-01-18",
        "2027-01-25",
        "2027-02-01",
      ]);
    });

    for (const label of ["Save schedule", "Generate upcoming", "Rebuild chain"]) {
      it(`changes nothing and says so when the load fails: ${label}`, async () => {
        const shop = createShop(series());
        shop.failSeriesLoad = true;
        show([shop.jobs[0]]);
        const panel = await openPanel(shop.jobs[0]);
        await panel.click("Manual");
        await panel.click(label);
        panel.unmount();
        assert.deepEqual(shop.writes, []);
        assert.deepEqual(panel.messages, [
          "Could not load every visit in this series, so nothing was changed. Try again.",
        ]);
      });
    }
  });

  describe("Generate upcoming", () => {
    async function generateFrom(rows: Row[], openId = "visit-1") {
      const shop = createShop(rows);
      show(rows);
      const before = new Set(rows.map((row) => row.id));
      const panel = await openPanel(rows.find((row) => row.id === openId)!);
      await panel.click("Generate upcoming");
      panel.unmount();
      return datesOf(shop.jobs.filter((row) => !before.has(row.id)));
    }
    const end = { recurrenceEndDate: "2027-02-15" };

    it("leaves an earlier gap empty", async () => {
      assert.deepEqual(
        await generateFrom([
          visit("visit-1", "2027-01-04", end),
          visit("visit-3", "2027-01-18", end),
          visit("visit-5", "2027-02-01", end),
        ]),
        ["2027-02-08", "2027-02-15"],
      );
    });

    it("counts a cancelled last visit", async () => {
      assert.deepEqual(
        await generateFrom([
          visit("visit-1", "2027-01-04", end),
          visit("visit-2", "2027-01-11", end),
          visit("visit-6", "2027-02-08", { ...end, status: "cancelled" }),
        ]),
        ["2027-02-15"],
      );
    });

    it("counts a last visit moved earlier or later, and keeps the usual weekday", async () => {
      assert.deepEqual(
        await generateFrom([
          visit("visit-1", "2027-01-04", end),
          visit("visit-5", "2027-02-05", { ...end, rescheduledFrom: "2027-02-08" }),
        ]),
        ["2027-02-15"],
      );
      resetWorkspace();
      assert.deepEqual(
        await generateFrom([
          visit("visit-1", "2027-01-04", end),
          visit("visit-5", "2027-02-10", { ...end, rescheduledFrom: "2027-02-08" }),
        ]),
        ["2027-02-15"],
      );
    });

    it("follows the later visits when an earlier one still has the old settings", async () => {
      assert.deepEqual(
        await generateFrom([
          visit("visit-1", "2026-12-21", { status: "in_progress" }),
          visit("visit-2", "2027-01-05", { ...end, recurrence: "biweekly" }),
          visit("visit-3", "2027-01-19", { ...end, recurrence: "biweekly" }),
        ]),
        ["2027-02-02"],
      );
    });
  });

  describe("Save schedule", () => {
    it("updates only what changed, in place, from the edited visit on", async () => {
      const rows = [
        visit("visit-1", "2026-12-28", { status: "done" }),
        visit("visit-2", "2027-01-04"),
        visit("visit-3", "2027-01-11"),
        visit("visit-4", "2027-01-18", { crewId: "crew-2", visitBillingMode: "manual" }),
        visit("visit-5", "2027-01-25", { status: "cancelled" }),
        visit("visit-6", "2027-02-01", { status: "in_progress" }),
        visit("visit-7", "2027-02-10", { rescheduledFrom: "2027-02-08" }),
      ];
      const shop = createShop(rows);
      show(rows);
      const panel = await openPanel(rows[2]);
      await panel.endDate("2027-06-28");
      await panel.click("Save schedule");
      panel.unmount();
      assert.deepEqual(
        shop.writes.map((write) => [write.action, write.id, write.patch]),
        ["visit-3", "visit-4", "visit-7"].map((id) => [
          "update",
          id,
          { recurrence_end_date: "2027-06-28" },
        ]),
      );
    });

    it("changes nothing when nothing on the form changed", async () => {
      const rows = [
        visit("visit-1", "2027-01-04"),
        visit("visit-2", "2027-01-11", { visitBillingMode: "manual" }),
        visit("visit-3", "2027-01-18", { recurrenceEndDate: "2027-03-01" }),
      ];
      const shop = createShop(rows);
      show(rows);
      const panel = await openPanel(rows[0]);
      await panel.click("Save schedule");
      panel.unmount();
      assert.deepEqual(shop.writes, []);
    });

    it("keeps visits past an earlier end date and says how many", async () => {
      const rows = [
        visit("visit-1", "2027-01-04"),
        visit("visit-2", "2027-01-11"),
        visit("visit-3", "2027-01-18"),
      ];
      const shop = createShop(rows);
      show(rows);
      const panel = await openPanel(rows[0]);
      await panel.endDate("2027-01-12");
      await panel.click("Save schedule");
      panel.unmount();
      assert.equal(shop.jobs.length, 3);
      assert.deepEqual(panel.messages, [
        "Schedule saved · 3 visits on the board · 1 is after the end date",
      ]);
    });

    it("rebuilds a new pattern without touching earlier or closed visits", async () => {
      const end = { recurrenceEndDate: "2027-02-22" };
      const rows = [
        visit("visit-1", "2026-12-28", { ...end, status: "done" }),
        visit("visit-2", "2027-01-04", end),
        visit("visit-3", "2027-01-11", end),
        visit("visit-4", "2027-01-18", end),
        visit("visit-5", "2027-01-26", { ...end, status: "cancelled" }),
        visit("visit-6", "2027-02-02", { ...end, status: "paused" }),
        visit("visit-7", "2027-02-09", { ...end, status: "done" }),
      ];
      const untouched = ["visit-1", "visit-2", "visit-5", "visit-6", "visit-7"];
      const before = structuredClone(rows.filter((row) => untouched.includes(String(row.id))));
      const shop = createShop(rows);
      show(rows);
      const panel = await openPanel(rows[2]);
      await panel.frequency("biweekly");
      await panel.click("Save schedule");
      panel.unmount();
      assert.deepEqual(
        shop.jobs.filter((row) => untouched.includes(String(row.id))),
        before,
      );
      assert.equal(shop.jobs.some((row) => row.id === "visit-4"), false);
      assert.deepEqual(
        shop.jobs
          .filter((row) => row.recurrence === "biweekly")
          .map((row) => row.date),
        ["2027-01-11", "2027-01-25", "2027-02-08", "2027-02-22"],
      );
    });

    it("rebuilds from a running visit without changing it, and says so", async () => {
      const end = { recurrenceEndDate: "2027-02-01" };
      const rows = [
        visit("visit-1", "2027-01-04", { ...end, status: "in_progress" }),
        visit("visit-2", "2027-01-11", end),
      ];
      const before = structuredClone(rows[0]);
      const shop = createShop(rows);
      show(rows);
      const panel = await openPanel(rows[0]);
      await panel.frequency("biweekly");
      await panel.click("Save schedule");
      panel.unmount();
      assert.deepEqual(shop.jobs[0], before);
      assert.deepEqual(
        shop.jobs.slice(1).map((row) => [row.date, row.recurrence]),
        [
          ["2027-01-18", "biweekly"],
          ["2027-02-01", "biweekly"],
        ],
      );
      assert.deepEqual(panel.messages, [
        "Schedule saved · 2 upcoming visits on the board · this visit kept its own settings",
      ]);
    });
  });

  describe("rebuilding keeps cancelled days empty", () => {
    const end = { recurrenceEndDate: "2027-02-15" };
    const series = () => [
      visit("visit-1", "2027-01-04", end),
      visit("visit-2", "2027-01-11", end),
      visit("visit-3", "2027-01-18", { ...end, status: "cancelled" }),
      visit("visit-4", "2027-01-25", end),
      visit("visit-5", "2027-02-01", { ...end, status: "cancelled" }),
    ];
    const openDates = (rows: Row[]) =>
      datesOf(rows.filter((row) => row.status !== "cancelled"));

    it("on Rebuild chain, including cancelled visits this screen had not loaded", async () => {
      const shop = createShop(series());
      show([shop.jobs[0]]);
      const panel = await openPanel(shop.jobs[0]);
      await panel.click("Rebuild chain");
      panel.unmount();
      assert.deepEqual(openDates(shop.jobs), [
        "2027-01-04",
        "2027-01-11",
        "2027-01-25",
        "2027-02-08",
        "2027-02-15",
      ]);
    });

    it("on Save schedule with a new pattern", async () => {
      const shop = createShop(series());
      show(shop.jobs);
      const panel = await openPanel(shop.jobs[0]);
      await panel.frequency("biweekly");
      await panel.click("Save schedule");
      panel.unmount();
      assert.deepEqual(openDates(shop.jobs), ["2027-01-04", "2027-02-15"]);
    });
  });

  describe("monthly repeats", () => {
    it("uses the last day of shorter months and returns to the original day", () => {
      assert.deepEqual(
        listRecurrenceDates("2027-01-31", "monthly", { endDate: "2027-06-30" }),
        ["2027-02-28", "2027-03-31", "2027-04-30", "2027-05-31", "2027-06-30"],
      );
      assert.deepEqual(
        listRecurrenceDates("2027-12-30", "monthly", { endDate: "2028-03-30" }),
        ["2028-01-30", "2028-02-29", "2028-03-30"],
      );
    });

    const monthly = { recurrence: "monthly", recurrenceEndDate: "2027-05-31" } as const;

    it("keeps the original day when generating after a short month", async () => {
      const rows = [
        visit("visit-1", "2027-01-31", monthly),
        visit("visit-2", "2027-02-28", monthly),
      ];
      const shop = createShop(rows);
      show(rows);
      const panel = await openPanel(rows[1]);
      await panel.click("Generate upcoming");
      panel.unmount();
      assert.deepEqual(datesOf(shop.jobs), [
        "2027-01-31",
        "2027-02-28",
        "2027-03-31",
        "2027-04-30",
        "2027-05-31",
      ]);
    });

    it("keeps the original day when rebuilding from a moved visit", async () => {
      const rows = [
        visit("visit-1", "2027-01-31", monthly),
        visit("visit-2", "2027-03-02", { ...monthly, rescheduledFrom: "2027-02-28" }),
        visit("visit-3", "2027-04-02", monthly),
      ];
      const shop = createShop(rows);
      show(rows);
      const panel = await openPanel(rows[1]);
      await panel.click("Rebuild chain");
      panel.unmount();
      assert.deepEqual(datesOf(shop.jobs), [
        "2027-01-31",
        "2027-03-02",
        "2027-03-31",
        "2027-04-30",
        "2027-05-31",
      ]);
    });
  });
});
