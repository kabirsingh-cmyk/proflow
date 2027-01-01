import assert from "node:assert/strict";
import { register } from "node:module";
import { after, afterEach, beforeEach, describe, it, mock } from "node:test";
import { Window } from "happy-dom";
import { quoteIsQuiet, stopIsLate } from "./dashboard-today.ts";
import { computeInsightsSnapshot } from "./insights.ts";
import { emptyInvoice, type Invoice } from "./invoices.ts";
import { canSeeJobListPrice } from "./jobs-page.ts";
import { paymentListMetrics } from "./payments-page.ts";
import { emptyJob, todayIsoDate, type Job } from "./schedule.ts";
import { minutesNowInScheduleTz } from "./schedule-blocks.ts";
import { DEFAULT_SETTINGS } from "./settings.ts";
import { emptyMember, type Crew } from "./team.ts";
import {
  computeJobCosting,
  TIMESHEETS_STORAGE_KEY,
} from "./timesheets.ts";
import {
  dashboardInsightsSettled,
  ensureWorkspace,
  getDashboardInsightsState,
  getWorkspaceState,
  loadScreenData,
  resetWorkspace,
  resetWorkspaceSessionForTests,
  setDashboardInsightsLoadedAtForTests,
  setWorkspaceClientForTests,
  setWorkspaceStateForTests,
} from "./workspace/store.ts";

register(new URL("../../scripts/test-next-hooks.mjs", import.meta.url));

let browserWindow: (Window & { happyDOM: { close: () => Promise<void> } }) | null =
  null;
const roots: Array<{ unmount: () => void }> = [];

function installDom(url = "http://localhost/") {
  browserWindow = new Window({ url });
  const scope = globalThis as typeof globalThis & Record<string, unknown>;
  for (const key of [
    "document",
    "Event",
    "CustomEvent",
    "localStorage",
    "sessionStorage",
    "HTMLElement",
    "Node",
  ] as const) {
    scope[key] = browserWindow[key];
  }
  scope.window = browserWindow;
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: browserWindow.navigator,
  });
  scope.requestAnimationFrame = (run: FrameRequestCallback) =>
    setTimeout(() => run(Date.now()), 0);
  scope.cancelAnimationFrame = (id: number) => clearTimeout(id);
  scope.fetch = async () =>
    new Response(JSON.stringify({ pastDue: false, readOnly: false }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
}

function shopSettings(timezone: string) {
  return { ...DEFAULT_SETTINGS, timezone };
}

function invoice(patch: Partial<Invoice> & { id: string }): Invoice {
  return emptyInvoice({
    customerId: "cus-1",
    status: "sent",
    taxRateBps: 0,
    notes: "",
    memo: "",
    ...patch,
  });
}

function crew(id: string, name: string, memberIds: string[]): Crew {
  const now = "2027-01-01T00:00:00.000Z";
  return {
    id,
    name,
    color: "#333",
    startLocation: "",
    endLocation: "",
    workStart: "08:00",
    workEnd: "17:00",
    workDays: [1, 2, 3, 4, 5],
    memberIds,
    createdAt: now,
    updatedAt: now,
  };
}

async function render(element: unknown) {
  const { createRoot } = await import("react-dom/client");
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  roots.push(root);
  root.render(element as never);
  await new Promise((resolve) => setTimeout(resolve, 40));
  return host;
}

async function until(done: () => boolean, message: string) {
  for (let tries = 0; tries < 80; tries += 1) {
    if (done()) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  assert.fail(message);
}

beforeEach(() => {
  installDom();
  resetWorkspaceSessionForTests();
  mock.timers.reset();
});

afterEach(async () => {
  mock.timers.reset();
  for (const root of roots.splice(0)) root.unmount();
  resetWorkspaceSessionForTests();
  setWorkspaceClientForTests(null);
  await browserWindow?.happyDOM.close();
  browserWindow = null;
});

after(() => {
  setImmediate(() => process.exit(process.exitCode ?? 0));
});

describe("shop time zone", () => {
  it("marks a morning visit late in the shop time zone", () => {
    mock.timers.enable({
      apis: ["Date"],
      now: new Date("2027-01-13T15:00:00.000Z"),
    });
    setWorkspaceStateForTests({
      ready: true,
      settings: shopSettings("America/New_York"),
      jobs: [],
    });
    const today = todayIsoDate();
    const visit = emptyJob({
      id: "job-late",
      date: today,
      startTime: "08:30",
      status: "scheduled",
    });
    assert.equal(today, "2027-01-13");
    assert.equal(minutesNowInScheduleTz(), 10 * 60);
    assert.equal(stopIsLate(visit, today, minutesNowInScheduleTz()), true);
  });

  it("starts Insights on the shop's new week after midnight", () => {
    mock.timers.enable({
      apis: ["Date"],
      now: new Date("2027-01-04T05:30:00.000Z"),
    });
    setWorkspaceStateForTests({
      ready: true,
      settings: shopSettings("America/New_York"),
      jobs: [],
      invoices: [],
      members: [],
      crews: [],
    });
    const snapshot = computeInsightsSnapshot("week");
    assert.equal(snapshot.asOf, "2027-01-04");
    assert.equal(snapshot.period.start, "2027-01-04");
  });

  it("dates Dashboard quotes, finished jobs, and paid invoices in the shop zone", () => {
    setWorkspaceStateForTests({
      ready: true,
      settings: shopSettings("America/New_York"),
    });
    assert.equal(
      quoteIsQuiet(
        {
          id: "q-1",
          status: "sent",
          sentAt: "2027-01-04T05:30:00.000Z",
          validUntil: "",
        } as never,
        "2027-01-10",
      ),
      false,
    );

    setWorkspaceStateForTests({
      ready: true,
      settings: shopSettings("America/New_York"),
      jobs: [
        emptyJob({
          id: "job-done",
          status: "done",
          date: "2027-01-03",
          completedAt: "2027-01-04T05:30:00.000Z",
        }),
      ],
      invoices: [],
      members: [],
      crews: [],
    });
    const snapshot = computeInsightsSnapshot("week", "2027-01-06");
    assert.equal(snapshot.jobsCompleted.value, 1);

    const metrics = paymentListMetrics(
      [
        invoice({
          id: "paid-1",
          status: "paid",
          issueDate: "2027-01-03",
          dueDate: "2027-01-10",
          paidAt: "2027-01-04T05:30:00.000Z",
        }),
      ],
      [],
      "2027-01-11",
    );
    assert.equal(metrics.paidCount, 1);
    assert.equal(metrics.paymentTimeDays, 1);
  });
});

describe("job margin", () => {
  it("adds every live invoice on the job", () => {
    setWorkspaceStateForTests({
      ready: true,
      jobs: [
        emptyJob({
          id: "job-margin",
          status: "done",
          priceCents: 1000,
          invoiceId: "inv-visit-1",
        }),
      ],
      invoices: [
        invoice({
          id: "inv-visit-1",
          jobId: "job-margin",
          visitIndex: 1,
          lineItems: [
            { id: "l1", description: "Visit 1", quantity: 1, unitCents: 20000 },
          ],
        }),
        invoice({
          id: "inv-visit-2",
          jobId: "job-margin",
          visitIndex: 2,
          lineItems: [
            { id: "l2", description: "Visit 2", quantity: 1, unitCents: 15000 },
          ],
        }),
        invoice({
          id: "inv-co",
          jobId: "job-margin",
          changeOrderId: "co-1",
          lineItems: [
            { id: "l3", description: "Change order", quantity: 1, unitCents: 5000 },
          ],
        }),
        invoice({
          id: "inv-void",
          jobId: "job-margin",
          status: "void",
          lineItems: [
            { id: "l4", description: "Voided", quantity: 1, unitCents: 90000 },
          ],
        }),
      ],
    });
    assert.equal(computeJobCosting("job-margin").billableCents, 40000);
  });

  it("keeps the job price when every invoice is void", () => {
    setWorkspaceStateForTests({
      ready: true,
      jobs: [
        emptyJob({
          id: "job-fallback",
          status: "done",
          priceCents: 18000,
        }),
      ],
      invoices: [
        invoice({
          id: "inv-void-only",
          jobId: "job-fallback",
          status: "void",
          lineItems: [
            { id: "lv", description: "Voided", quantity: 1, unitCents: 18000 },
          ],
        }),
      ],
    });
    assert.equal(computeJobCosting("job-fallback").billableCents, 18000);
  });

  it("counts held retention once when the release is billed", () => {
    setWorkspaceStateForTests({
      ready: true,
      jobs: [
        emptyJob({
          id: "job-retain",
          status: "done",
          priceCents: 100000,
        }),
      ],
      invoices: [
        invoice({
          id: "inv-work",
          jobId: "job-retain",
          retentionBps: 1000,
          lineItems: [
            { id: "work", description: "Work", quantity: 1, unitCents: 100000 },
            {
              id: "hold",
              description: "Retention held (10%)",
              quantity: 1,
              unitCents: -10000,
              isRetention: true,
            },
          ],
        }),
        invoice({
          id: "inv-release",
          jobId: "job-retain",
          isRetentionRelease: true,
          lineItems: [
            {
              id: "release",
              description: "Retention release",
              quantity: 1,
              unitCents: 10000,
              isRetentionRelease: true,
            },
          ],
        }),
      ],
    });
    assert.equal(computeJobCosting("job-retain").billableCents, 100000);
  });

  it("keeps job revenue at the work amount before and after retention is released", () => {
    const workInvoice = invoice({
      id: "inv-work-held",
      jobId: "job-held",
      retentionBps: 1000,
      lineItems: [
        { id: "work", description: "Work", quantity: 1, unitCents: 100000 },
        {
          id: "hold",
          description: "Retention held (10%)",
          quantity: 1,
          unitCents: -10000,
          isRetention: true,
        },
      ],
    });
    setWorkspaceStateForTests({
      ready: true,
      jobs: [
        emptyJob({
          id: "job-held",
          status: "done",
          priceCents: 100000,
        }),
      ],
      invoices: [workInvoice],
    });
    assert.equal(computeJobCosting("job-held").billableCents, 100000);

    setWorkspaceStateForTests({
      ready: true,
      jobs: [
        emptyJob({
          id: "job-held",
          status: "done",
          priceCents: 100000,
        }),
      ],
      invoices: [
        workInvoice,
        invoice({
          id: "inv-release-held",
          jobId: "job-held",
          isRetentionRelease: true,
          lineItems: [
            {
              id: "release",
              description: "Retention release",
              quantity: 1,
              unitCents: 10000,
              isRetentionRelease: true,
            },
          ],
        }),
      ],
    });
    assert.equal(computeJobCosting("job-held").billableCents, 100000);
  });
});

describe("Insights links", () => {
  it("opens completed jobs by completion date and crew hours on Timesheets", async () => {
    const doneThisWeek = emptyJob({
      id: "job-completed-this-week",
      title: "Finished this week",
      status: "done",
      date: "2027-01-08",
      completedAt: "2027-01-13T18:00:00.000Z",
      customerId: "cus-1",
    });
    const bookedThisWeek = emptyJob({
      id: "job-booked-this-week",
      title: "Booked this week",
      status: "done",
      date: "2027-01-13",
      completedAt: "2027-01-20T18:00:00.000Z",
      customerId: "cus-1",
    });
    const member = emptyMember({
      id: "mem-a",
      fullName: "Ana Ruiz",
      roleId: "crew_standard",
      status: "active",
    });
    setWorkspaceStateForTests({
      ready: true,
      membershipRole: "office",
      settings: shopSettings("America/Los_Angeles"),
      jobs: [doneThisWeek, bookedThisWeek],
      invoices: [],
      members: [member],
      crews: [crew("crew-1", "Crew One", ["mem-a"])],
      customers: [],
    });
    localStorage.setItem(
      TIMESHEETS_STORAGE_KEY,
      JSON.stringify({
        entries: [
          {
            id: "ts-1",
            memberId: "mem-a",
            jobId: "job-completed-this-week",
            visitIndex: 1,
            workDate: "2027-01-13",
            startedAt: null,
            endedAt: null,
            durationMs: 3_600_000,
            hours: 1,
            source: "manual",
            status: "approved",
            notes: "",
            costRateCents: 4000,
            billRateCents: 12500,
            createdAt: "2027-01-13T18:00:00.000Z",
            updatedAt: "2027-01-13T18:00:00.000Z",
          },
        ],
      }),
    );

    const snapshot = computeInsightsSnapshot("week", "2027-01-13");
    assert.equal(snapshot.jobsCompleted.value, 1);
    assert.match(snapshot.drill.jobsCompleted, /completed=1/);
    assert.equal(snapshot.byCrew[0]?.href, "/timesheets");

    (
      globalThis as typeof globalThis & {
        __jobsflowTestNav?: { pathname: string; search: string };
      }
    ).__jobsflowTestNav = {
      pathname: "/jobs",
      search: snapshot.drill.jobsCompleted.replace("/jobs?", ""),
    };
    const { JobsList } = await import("../components/schedule/JobsList.tsx");
    const React = await import("react");
    const host = await render(React.createElement(JobsList));
    await until(
      () => Boolean(host.textContent?.includes("Finished this week")),
      "completed job missing from the list",
    );
    assert.equal(host.textContent?.includes("Booked this week"), false);
    assert.match(host.textContent ?? "", /complet/i);
  });
});

describe("jobs list assignment", () => {
  it("shows the crew, then the tech, then Unassigned", async () => {
    const member = emptyMember({
      id: "mem-a",
      fullName: "Ana Ruiz",
      roleId: "crew_standard",
      status: "active",
    });
    const jobs: Job[] = [
      emptyJob({
        id: "job-crew",
        title: "Crew visit",
        crewId: "crew-1",
        assigneeId: "mem-a",
        date: "2027-01-13",
      }),
      emptyJob({
        id: "job-tech",
        title: "Tech visit",
        crewId: null,
        assigneeId: "mem-a",
        date: "2027-01-13",
      }),
      emptyJob({
        id: "job-none",
        title: "Open visit",
        crewId: null,
        assigneeId: null,
        date: "2027-01-13",
      }),
    ];
    setWorkspaceStateForTests({
      ready: true,
      membershipRole: "office",
      jobs,
      members: [member],
      crews: [crew("crew-1", "Crew One", ["mem-a"])],
      customers: [],
      invoices: [],
    });
    (
      globalThis as typeof globalThis & {
        __jobsflowTestNav?: { pathname: string; search: string };
      }
    ).__jobsflowTestNav = { pathname: "/jobs", search: "view=list" };
    const { JobsList } = await import("../components/schedule/JobsList.tsx");
    const React = await import("react");
    const host = await render(React.createElement(JobsList));
    await until(
      () => Boolean(host.textContent?.includes("Tech visit")),
      "jobs list did not render",
    );
    const rows = [...host.querySelectorAll("tr")].map((row) => row.textContent ?? "");
    assert.ok(rows.some((row) => row.includes("Crew visit") && row.includes("Crew One")));
    assert.ok(rows.some((row) => row.includes("Tech visit") && row.includes("Ana Ruiz")));
    assert.ok(rows.some((row) => row.includes("Open visit") && row.includes("Unassigned")));
    assert.equal(
      rows.some((row) => row.includes("Tech visit") && row.includes("Unassigned")),
      false,
    );
    assert.equal(canSeeJobListPrice("tech"), false);
  });
});

type Row = Record<string, unknown>;

function shopClient(role: string, timezone: string, requestMs = 0) {
  const calls: Array<{ table: string; action: string; allJobs?: boolean }> = [];
  const tables: Record<string, Row[]> = {
    customers: [],
    sites: [],
    jobs: [],
    invoices: [],
    payments: [],
    quotes: [],
    assessments: [],
    team_members: [],
    team_members_visible: [],
    crews: [],
    requests: [],
    timesheet_entries: [],
  };

  function from(table: string) {
    const call = {
      table,
      action: "select",
      filters: [] as Array<[string, string]>,
      ranged: false,
    };
    const builder: Record<string, unknown> = {};
    const chain = () => builder;
    builder.select = chain;
    builder.eq = (column: string, value: string) => {
      call.filters.push([column, String(value)]);
      if (column === "date") call.ranged = true;
      return builder;
    };
    builder.in = chain;
    builder.gte = () => {
      call.ranged = true;
      return builder;
    };
    builder.lte = () => {
      call.ranged = true;
      return builder;
    };
    builder.or = () => {
      call.ranged = true;
      return builder;
    };
    builder.order = chain;
    builder.limit = chain;
    const execute = () => {
      if (table === "organization_members") {
        return {
          data: { organization_id: "org-review", role },
          error: null,
        };
      }
      if (table === "organizations") {
        return {
          data: {
            id: "org-review",
            name: "Review Shop",
            slug: "review-shop",
            settings: {
              businessName: "Review Shop",
              onboardingComplete: true,
              timezone,
            },
            seeded_at: "2026-12-01T00:00:00.000Z",
          },
          error: null,
        };
      }
      const rows = tables[table] ?? [];
      const found = rows.filter((row) =>
        call.filters.every(([column, value]) => String(row[column] ?? "") === value),
      );
      return { data: found.map((row) => ({ ...row })), error: null };
    };
    const delayedExecute = async () => {
      calls.push({
        table,
        action: call.action,
        allJobs: table === "jobs" && call.action === "select" && !call.ranged,
      });
      if (requestMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, requestMs));
      }
      return execute();
    };
    builder.maybeSingle = delayedExecute;
    builder.then = (
      resolve: (value: { data: unknown; error: null }) => unknown,
      reject?: (reason: unknown) => unknown,
    ) => delayedExecute().then(resolve, reject);
    return builder;
  }

  const client = {
    auth: {
      getSession: async () => ({
        data: {
          session: {
            user: { id: "user-review", email: "office@review.test", user_metadata: {} },
          },
        },
        error: null,
      }),
    },
    rpc: async (name: string) => {
      if (name === "god_active_support_session") return { data: [], error: null };
      if (name === "org_quickbooks_connected") return { data: false, error: null };
      if (name === "get_my_portal_links") return { data: [], error: null };
      return { data: null, error: null };
    },
    from,
    channel: () => {
      const channel = { on: () => channel, subscribe: () => channel };
      return channel;
    },
    removeChannel: async () => undefined,
  };

  return { client, calls };
}

describe("Dashboard left open", () => {
  const previousUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const previousKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  afterEach(() => {
    resetWorkspace();
    if (previousUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = previousUrl;
    if (previousKey === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    else process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = previousKey;
  });

  it("refreshes stale numbers and the shop day when the tab returns", async () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-test-key";
    mock.timers.enable({
      apis: ["Date"],
      now: new Date("2027-01-04T04:30:00.000Z"),
    });
    const shop = shopClient("office", "America/New_York");
    setWorkspaceClientForTests(shop.client as never);
    await ensureWorkspace({ force: true });
    await loadScreenData("/");
    await dashboardInsightsSettled();
    assert.equal(getDashboardInsightsState().status, "ready");
    assert.equal(getWorkspaceState().settings.timezone, "America/New_York");

    (
      globalThis as typeof globalThis & {
        __jobsflowTestNav?: { pathname: string; search: string };
      }
    ).__jobsflowTestNav = { pathname: "/", search: "" };

    const { DashboardPage } = await import("../components/dashboard/DashboardPage.tsx");
    const React = await import("react");
    const host = await render(
      React.createElement(
        (await import("react")).Suspense,
        { fallback: null },
        React.createElement(DashboardPage),
      ),
    );
    await until(
      () => Boolean(host.querySelector(".page-summary")?.textContent),
      "Dashboard date did not render",
    );
    assert.match(host.querySelector(".page-summary")?.textContent ?? "", /January 3/);

    const insightLoads = () =>
      shop.calls.filter((call) => call.table === "jobs" && call.action === "select").length;
    const before = insightLoads();
    setDashboardInsightsLoadedAtForTests(Date.now() - 6 * 60 * 1000);

    mock.timers.setTime(new Date("2027-01-04T05:30:00.000Z").getTime());
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => "visible",
    });
    await until(() => {
      document.dispatchEvent(new Event("visibilitychange"));
      return /January 4/.test(host.querySelector(".page-summary")?.textContent ?? "");
    }, "Dashboard date did not follow the shop day");
    await dashboardInsightsSettled();
    assert.ok(insightLoads() > before, "stale Dashboard numbers were not refreshed");
  });

  it("makes one Dashboard load when the tab returns four times during a refresh", async () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-test-key";
    mock.timers.enable({
      apis: ["Date"],
      now: new Date("2027-01-04T05:30:00.000Z"),
    });
    const shop = shopClient("office", "America/New_York", 80);
    setWorkspaceClientForTests(shop.client as never);
    await ensureWorkspace({ force: true });
    await loadScreenData("/");
    await dashboardInsightsSettled();
    assert.equal(getDashboardInsightsState().status, "ready");

    (
      globalThis as typeof globalThis & {
        __jobsflowTestNav?: { pathname: string; search: string };
      }
    ).__jobsflowTestNav = { pathname: "/", search: "" };

    const { DashboardPage } = await import("../components/dashboard/DashboardPage.tsx");
    const React = await import("react");
    const host = await render(
      React.createElement(
        (await import("react")).Suspense,
        { fallback: null },
        React.createElement(DashboardPage),
      ),
    );
    await until(
      () => Boolean(host.querySelector(".page-summary")?.textContent),
      "Dashboard date did not render",
    );

    const fullJobLoads = () =>
      shop.calls.filter((call) => call.allJobs).length;
    const afterOpen = fullJobLoads();
    setDashboardInsightsLoadedAtForTests(Date.now() - 6 * 60 * 1000);
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => "visible",
    });

    document.dispatchEvent(new Event("visibilitychange"));
    await until(
      () => fullJobLoads() > afterOpen,
      "Dashboard refresh did not start",
    );
    document.dispatchEvent(new Event("visibilitychange"));
    document.dispatchEvent(new Event("visibilitychange"));
    document.dispatchEvent(new Event("visibilitychange"));
    await dashboardInsightsSettled();
    await until(
      () => getDashboardInsightsState().status === "ready",
      "Dashboard refresh did not finish",
    );
    assert.equal(fullJobLoads(), afterOpen + 1);

    const afterRefresh = fullJobLoads();
    setDashboardInsightsLoadedAtForTests(Date.now() - 6 * 60 * 1000);
    document.dispatchEvent(new Event("visibilitychange"));
    await dashboardInsightsSettled();
    await until(
      () => fullJobLoads() > afterRefresh,
      "a later stale return did not load Dashboard numbers again",
    );
    assert.equal(fullJobLoads(), afterRefresh + 1);
  });
});
