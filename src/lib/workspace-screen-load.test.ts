import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BOOT_DOMAIN_TABLES } from "./workspace/load-scope.ts";
import {
  ensureWorkspace,
  loadJobDetailForTests,
  resetWorkspace,
  setWorkspaceClientForTests,
} from "./workspace/store.ts";

type QueryCall = {
  table: string;
  select: string | null;
  filters: Array<[string, string, string]>;
  maybeSingle: boolean;
};

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    getItem(key: string) {
      return data.has(key) ? data.get(key)! : null;
    },
    setItem(key: string, value: string) {
      data.set(key, String(value));
    },
    removeItem(key: string) {
      data.delete(key);
    },
  };
}

function installBrowserWindow() {
  const listeners = new EventTarget();
  const scope = globalThis as typeof globalThis & {
    window?: {
      addEventListener: EventTarget["addEventListener"];
      removeEventListener: EventTarget["removeEventListener"];
      dispatchEvent: EventTarget["dispatchEvent"];
      localStorage: ReturnType<typeof memoryStorage>;
      sessionStorage: ReturnType<typeof memoryStorage>;
    };
  };
  scope.window = {
    addEventListener: listeners.addEventListener.bind(listeners),
    removeEventListener: listeners.removeEventListener.bind(listeners),
    dispatchEvent: listeners.dispatchEvent.bind(listeners),
    localStorage: memoryStorage(),
    sessionStorage: memoryStorage(),
  };
}

function createRecordingClient(options: {
  job?: Record<string, unknown> | null;
}) {
  const calls: QueryCall[] = [];

  function resultFor(call: QueryCall) {
    if (call.table === "organization_members") {
      if (call.select === "role") return { data: { role: "owner" }, error: null };
      return {
        data: { organization_id: "org-screen-load" },
        error: null,
      };
    }
    if (call.table === "organizations") {
      return {
        data: {
          id: "org-screen-load",
          name: "Screen Load Shop",
          slug: "screen-load-shop",
          settings: { businessName: "Screen Load Shop", onboardingComplete: true },
          seeded_at: "2026-12-01T00:00:00.000Z",
        },
        error: null,
      };
    }
    if (call.table === "jobs" && call.maybeSingle) {
      return { data: options.job ?? null, error: null };
    }
    return { data: call.maybeSingle ? null : [], error: null };
  }

  function from(table: string) {
    const call: QueryCall = {
      table,
      select: null,
      filters: [],
      maybeSingle: false,
    };
    const builder: Record<string, unknown> = {};
    const chain = () => builder;
    builder.select = (columns: string) => {
      call.select = columns;
      return builder;
    };
    builder.eq = (column: string, value: string) => {
      call.filters.push(["eq", column, String(value)]);
      return builder;
    };
    builder.in = (column: string, values: string[]) => {
      call.filters.push(["in", column, values.join(",")]);
      return builder;
    };
    builder.gte = chain;
    builder.lte = chain;
    builder.or = chain;
    builder.order = chain;
    builder.limit = chain;
    builder.maybeSingle = async () => {
      call.maybeSingle = true;
      calls.push(call);
      return resultFor(call);
    };
    builder.then = (
      resolve: (value: { data: unknown; error: null }) => unknown,
      reject?: (reason: unknown) => unknown,
    ) => {
      calls.push(call);
      return Promise.resolve(resultFor(call)).then(resolve, reject);
    };
    return builder;
  }

  const client = {
    auth: {
      getSession: async () => ({
        data: {
          session: {
            user: {
              id: "user-screen-load",
              email: "office@screen-load.test",
              user_metadata: {},
            },
          },
        },
        error: null,
      }),
    },
    rpc: async (name: string) => {
      if (name === "god_active_support_session") return { data: [], error: null };
      if (name === "get_portal_organization") {
        return {
          data: {
            name: "Screen Load Shop",
            slug: "screen-load-shop",
            settings: {},
          },
          error: null,
        };
      }
      if (name === "org_quickbooks_connected") return { data: false, error: null };
      return { data: null, error: null };
    },
    from,
    channel: () => {
      const channel = {
        on: () => channel,
        subscribe: () => channel,
      };
      return channel;
    },
    removeChannel: async () => undefined,
  };

  return { client, calls };
}

describe("workspace boot and detail loads", () => {
  const previousUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const previousKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  beforeEach(() => {
    installBrowserWindow();
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-test-key";
    resetWorkspace();
  });

  afterEach(() => {
    resetWorkspace();
    setWorkspaceClientForTests(null);
    if (previousUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = previousUrl;
    if (previousKey === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    else process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = previousKey;
  });

  it("does not select every domain table at sign-in", async () => {
    const { client, calls } = createRecordingClient({});
    setWorkspaceClientForTests(client as never);
    const workspace = await ensureWorkspace({ force: true });
    assert.equal(workspace.ready, true);
    assert.equal(workspace.orgId, "org-screen-load");
    assert.equal(workspace.membershipRole, "owner");
    assert.equal(workspace.settings.businessName, "Screen Load Shop");
    assert.equal(workspace.customers.length, 0);
    assert.equal(workspace.jobs.length, 0);

    const selected = new Set(
      calls
        .filter((call) => call.select === "*" || call.select === null)
        .map((call) => call.table),
    );
    for (const table of BOOT_DOMAIN_TABLES) {
      assert.equal(
        selected.has(table),
        false,
        `sign-in selected ${table}`,
      );
    }
    assert.equal(
      calls.some((call) => call.table === "organizations"),
      true,
    );
  });

  it("asks for one job record on a detail load", async () => {
    const job = {
      id: "job-detail-1",
      organization_id: "org-screen-load",
      kind: "job",
      title: "Detail visit",
      customer_id: "cus-detail-1",
      date: "2026-12-22",
      status: "scheduled",
    };
    const { client, calls } = createRecordingClient({ job });
    setWorkspaceClientForTests(client as never);
    await ensureWorkspace({ force: true });
    calls.length = 0;
    await loadJobDetailForTests("job-detail-1");

    const jobReads = calls.filter((call) => call.table === "jobs");
    assert.equal(jobReads.length > 0, true);
    assert.equal(
      jobReads.every((call) =>
        call.filters.some(
          ([op, column, value]) =>
            op === "eq" && column === "id" && value === "job-detail-1",
        ),
      ),
      true,
    );
    assert.equal(
      jobReads.some((call) => call.filters.some(([op]) => op === "in")),
      false,
    );
    assert.equal(
      calls.some(
        (call) =>
          call.table === "jobs" &&
          call.select === "*" &&
          !call.filters.some(([, column]) => column === "id"),
      ),
      false,
    );
  });
});
