import assert from "node:assert/strict";
import { register } from "node:module";
import { afterEach, beforeEach, describe, it } from "node:test";
import { Window } from "happy-dom";
import { deleteAssessment } from "./assessments.ts";
import {
  ensureWorkspace,
  getWorkspaceState,
  loadScreenData,
  resetWorkspace,
  setWorkspaceClientForTests,
  workspaceWritesSettled,
} from "./workspace/store.ts";

register(new URL("../../scripts/test-next-hooks.mjs", import.meta.url));

type Row = Record<string, unknown>;

let browserWindow: (Window & { happyDOM: { close: () => Promise<void> } }) | null =
  null;

function installBrowser() {
  browserWindow = new Window({ url: "http://localhost/assessments/asm-1" });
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

function createShop(tables: Record<string, Row[]>) {
  function rowsFor(table: string) {
    if (!tables[table]) tables[table] = [];
    return tables[table];
  }

  function from(table: string) {
    const filters: Array<[string, string]> = [];
    let action: "select" | "delete" | "upsert" | "update" = "select";
    let payload: Row | Row[] | null = null;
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
    builder.delete = () => {
      action = "delete";
      return builder;
    };
    builder.update = (next: Row) => {
      action = "update";
      payload = next;
      return builder;
    };
    builder.upsert = (next: Row | Row[]) => {
      action = "upsert";
      payload = next;
      return builder;
    };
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
            settings: { businessName: "Review Shop", onboardingComplete: true },
            seeded_at: "2026-12-01T00:00:00.000Z",
          },
          error: null,
        };
      }
      const rows = rowsFor(table);
      const found = rows.filter((row) =>
        filters.every(([column, value]) => String(row[column] ?? "") === value),
      );
      if (action === "select") {
        if (maybeSingle) return { data: found[0] ?? null, error: null };
        return { data: found.map((row) => ({ ...row })), error: null };
      }
      if (action === "delete") {
        tables[table] = rows.filter(
          (row) =>
            !filters.every(([column, value]) => String(row[column] ?? "") === value),
        );
        return { data: null, error: null };
      }
      const incoming = Array.isArray(payload) ? payload : [payload as Row];
      if (action === "update") {
        for (const row of found) Object.assign(row, payload);
        return { data: found, error: null };
      }
      for (const row of incoming) {
        const index = rows.findIndex((item) => item.id === row.id);
        if (index >= 0) rows[index] = { ...rows[index], ...row };
        else rows.push({ ...row });
      }
      return { data: incoming, error: null };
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
    tables,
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
        if (name === "get_my_portal_links") return { data: [], error: null };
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

describe("assessment screen delete", () => {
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

  it("loads the linked request on a fresh assessment screen and deletes it with the assessment", async () => {
    const shop = createShop({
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
      assessments: [
        {
          id: "asm-1",
          organization_id: "org-review",
          customer_id: "cus-1",
          site_id: "site-1",
          status: "draft",
          method: null,
          photo_question: "",
          notes: "Look at the roof",
          customer_photos: [],
          customer_reply: "",
          created_at: "2026-12-20T18:00:00.000Z",
          updated_at: "2026-12-20T18:00:00.000Z",
        },
      ],
      requests: [
        {
          id: "req-asm-1",
          organization_id: "org-review",
          customer_id: "cus-1",
          site_id: "site-1",
          title: "Look at the roof",
          details: "Look at the roof",
          availability: "Any time",
          referral_source: "Phone",
          requested_on: "2026-12-20",
          lifecycle: "open",
          kind: "assessment",
          assessment_id: "asm-1",
          quote_id: null,
          job_id: null,
          converted_at: null,
          archived_at: null,
          source: "manual",
          history: [{ at: "2026-12-20", text: "Assessment" }],
          created_at: "2026-12-20T18:00:00.000Z",
          updated_at: "2026-12-20T18:00:00.000Z",
        },
      ],
    });
    setWorkspaceClientForTests(shop.client as never);
    await ensureWorkspace({ force: true });
    await loadScreenData("/assessments/asm-1");

    assert.equal(
      getWorkspaceState().assessments.some((row) => row.id === "asm-1"),
      true,
    );
    assert.equal(
      getWorkspaceState().requests.some((row) => row.id === "req-asm-1"),
      true,
    );

    deleteAssessment("asm-1");
    await workspaceWritesSettled();

    assert.equal(
      shop.tables.assessments.some((row) => row.id === "asm-1"),
      false,
    );
    assert.equal(
      shop.tables.requests.some((row) => row.id === "req-asm-1"),
      false,
    );
  });
});
