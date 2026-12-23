import assert from "node:assert/strict";
import { register } from "node:module";
import { afterEach, beforeEach, describe, it } from "node:test";
import { Window } from "happy-dom";
import { buildCustomerBookCsv } from "./customer-book-export.ts";
import { getCustomersSnapshot } from "./customers.ts";
import {
  ensureWorkspace,
  loadCustomerBookJobs,
  loadScreenData,
  resetWorkspace,
  setWorkspaceClientForTests,
} from "./workspace/store.ts";

register(new URL("../../scripts/test-next-hooks.mjs", import.meta.url));

type Row = Record<string, unknown>;

let browserWindow: (Window & { happyDOM: { close: () => Promise<void> } }) | null =
  null;

function installBrowser() {
  browserWindow = new Window({ url: "http://localhost/settings" });
  const scope = globalThis as typeof globalThis & Record<string, unknown>;
  scope.window = browserWindow;
  scope.document = browserWindow.document;
  scope.Event = browserWindow.Event;
  scope.CustomEvent = browserWindow.CustomEvent;
  scope.localStorage = browserWindow.localStorage;
  scope.sessionStorage = browserWindow.sessionStorage;
  scope.HTMLElement = browserWindow.HTMLElement;
  scope.Node = browserWindow.Node;
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: browserWindow.navigator,
  });
  scope.fetch = async () =>
    new Response(JSON.stringify({ pastDue: false, readOnly: false }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
}

function createShop(options: { failJobs?: boolean; jobs: Row[] }) {
  const tables: Record<string, Row[]> = {
    customers: [
      {
        id: "cus-1",
        organization_id: "org-review",
        company_name: "Chen HVAC",
        customer_type: "commercial",
        first_name: "Li",
        last_name: "Chen",
        phone: "",
        email: "li@chen.test",
        has_job: false,
        unpaid_cents: 0,
        created_at: "2026-01-01T00:00:00.000Z",
        updated_at: "2026-01-01T00:00:00.000Z",
      },
    ],
    sites: [
      {
        id: "site-1",
        organization_id: "org-review",
        customer_id: "cus-1",
        name: "Shop",
        kind: "commercial",
        line1: "1 Old St",
        city: "Oakland",
        state: "CA",
        zip: "94607",
        country: "US",
        is_primary: true,
        is_billing: true,
        sort_index: 0,
      },
    ],
    jobs: options.jobs,
  };

  function from(table: string) {
    const filters: Array<[string, string]> = [];
    let maybeSingle = false;
    const builder: Record<string, unknown> = {};
    const chain = () => builder;
    builder.select = chain;
    builder.eq = (column: string, value: string) => {
      filters.push([column, String(value)]);
      return builder;
    };
    builder.in = chain;
    builder.gte = chain;
    builder.lte = chain;
    builder.or = chain;
    builder.order = chain;
    builder.limit = chain;
    const execute = () => {
      if (table === "organization_members") {
        return {
          data: { organization_id: "org-review", role: "owner" },
          error: null,
        };
      }
      if (table === "organizations") {
        return {
          data: {
            id: "org-review",
            name: "Review Shop",
            slug: "review-shop",
            settings: { businessName: "Review Shop", onboardingComplete: false },
            seeded_at: "2026-12-01T00:00:00.000Z",
          },
          error: null,
        };
      }
      if (options.failJobs && table === "jobs") {
        return { data: null, error: { message: "jobs load failed" } };
      }
      const rows = tables[table] ?? [];
      const found = rows.filter((row) =>
        filters.every(([column, value]) => String(row[column] ?? "") === value),
      );
      if (maybeSingle) return { data: found[0] ?? null, error: null };
      return { data: found.map((row) => ({ ...row })), error: null };
    };
    builder.maybeSingle = async () => {
      maybeSingle = true;
      return execute();
    };
    builder.then = (
      resolve: (value: { data: unknown; error: unknown }) => unknown,
      reject?: (reason: unknown) => unknown,
    ) => Promise.resolve(execute()).then(resolve, reject);
    return builder;
  }

  return {
    client: {
      auth: {
        getSession: async () => ({
          data: {
            session: {
              user: {
                id: "user-review",
                email: "office@review.test",
                user_metadata: {},
              },
            },
          },
          error: null,
        }),
      },
      rpc: async (name: string) => {
        if (name === "god_active_support_session") return { data: [], error: null };
        if (name === "org_quickbooks_connected") return { data: false, error: null };
        return { data: null, error: null };
      },
      from,
      channel: () => {
        const channel = { on: () => channel, subscribe: () => channel };
        return channel;
      },
      removeChannel: async () => undefined,
    },
  };
}

function csvStatus(csv: string): string {
  const row = csv.trim().split("\n")[1] ?? "";
  return row.split(",")[6] ?? "";
}

describe("customer book export job status", () => {
  const previousUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const previousKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  beforeEach(() => {
    installBrowser();
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-test-key";
    resetWorkspace();
  });

  afterEach(async () => {
    resetWorkspace();
    setWorkspaceClientForTests(null);
    await browserWindow?.happyDOM.close();
    browserWindow = null;
    if (previousUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = previousUrl;
    if (previousKey === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    else process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = previousKey;
  });

  it("marks a customer Active from shop jobs before the CSV is built", async () => {
    const shop = createShop({
      jobs: [
        {
          id: "job-1",
          organization_id: "org-review",
          kind: "job",
          title: "Tune-up",
          customer_id: "cus-1",
          date: "2026-12-22",
          status: "scheduled",
          updated_at: "2026-12-01T00:00:00.000Z",
        },
      ],
    });
    setWorkspaceClientForTests(shop.client as never);
    await ensureWorkspace({ force: true });
    await loadScreenData("/settings");

    const before = getCustomersSnapshot().customers.find((row) => row.id === "cus-1");
    assert.equal(before?.hasJob, false);
    assert.equal(csvStatus(buildCustomerBookCsv(getCustomersSnapshot().customers)), "lead");

    await loadCustomerBookJobs();

    const after = getCustomersSnapshot().customers.find((row) => row.id === "cus-1");
    assert.equal(after?.hasJob, true);
    assert.equal(csvStatus(buildCustomerBookCsv(getCustomersSnapshot().customers)), "active");
  });

  it("throws when the shop job load fails", async () => {
    const shop = createShop({ failJobs: true, jobs: [] });
    setWorkspaceClientForTests(shop.client as never);
    await ensureWorkspace({ force: true });
    await loadScreenData("/settings");

    await assert.rejects(
      () => loadCustomerBookJobs(),
      (error: unknown) =>
        Boolean(
          error &&
            typeof error === "object" &&
            "message" in error &&
            error.message === "jobs load failed",
        ),
    );
    const customer = getCustomersSnapshot().customers.find((row) => row.id === "cus-1");
    assert.equal(customer?.hasJob, false);
    assert.equal(csvStatus(buildCustomerBookCsv(getCustomersSnapshot().customers)), "lead");
  });
});
