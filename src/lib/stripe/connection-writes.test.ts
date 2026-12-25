import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { register } from "node:module";
import { beforeEach, describe, it } from "node:test";
import { NextRequest } from "next/server.js";

// Swap the three server clients for the fakes below, so the real routes run.
const fakes = {
  "@/lib/supabase/server": "export const createClient = async () => globalThis.__stripeTest.user;",
  "@/lib/supabase/admin": "export const createAdminClient = () => globalThis.__stripeTest.admin;",
  "@/lib/stripe/client": "export const getStripe = () => globalThis.__stripeTest.stripe;",
};
register(
  `data:text/javascript,${encodeURIComponent(`
    const fakes = ${JSON.stringify(fakes)};
    export async function resolve(specifier, context, next) {
      if (fakes[specifier]) {
        return { url: "data:text/javascript," + encodeURIComponent(fakes[specifier]), shortCircuit: true };
      }
      return next(specifier, context);
    }`)}`,
);

process.env.NEXT_PUBLIC_SUPABASE_URL = "https://db.test";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon";
process.env.STRIPE_SECRET_KEY = "sk_test_fake";

const ORG = "aaaaaaaa-0000-4000-8000-000000000001";
const OTHER_ORG = "bbbbbbbb-0000-4000-8000-000000000002";

type Row = Record<string, unknown>;
type Account = { id: string; charges_enabled: boolean; metadata: Record<string, string> };

let role: "owner" | "admin" | "office" | "tech";
let billingOpen: boolean;
let connection: Row | null;
let accounts: Record<string, Account>;
let writes: { client: string; op: string; filters: Row }[];

function client(name: "user" | "admin") {
  return {
    auth: { getUser: async () => ({ data: { user: { id: "user-1" } } }) },
    rpc: async (fn: string) => {
      if (fn === "current_user_is_office_or_above") return { data: role !== "tech", error: null };
      if (fn === "current_user_is_org_admin") {
        return { data: role === "owner" || role === "admin", error: null };
      }
      if (fn === "workspace_billing_allows_access") return { data: billingOpen, error: null };
      return { data: null, error: { message: `no fake for ${fn}` } };
    },
    from(table: string) {
      const filters: Row = {};
      let op = "select";
      let payload: Row = {};
      const run = () => {
        if (table !== "stripe_connections") return { data: { settings: {} }, error: null };
        if (op !== "select") writes.push({ client: name, op, filters: { ...filters } });
        const matches =
          connection !== null &&
          Object.entries(filters).every(([key, value]) => connection?.[key] === value);
        if (op === "upsert") connection = { ...connection, ...payload };
        else if (!matches) return { data: null, error: null };
        else if (op === "update") connection = { ...connection, ...payload };
        else if (op === "delete") connection = null;
        return { data: connection, error: null };
      };
      const start = (next: string) => (value?: Row) => {
        op = next;
        payload = value ?? {};
        return query;
      };
      const query = {
        select: () => query,
        upsert: start("upsert"),
        update: start("update"),
        delete: start("delete"),
        eq(key: string, value: unknown) {
          filters[key] = value;
          return query;
        },
        single: async () => run(),
        maybeSingle: async () => run(),
        then: (done: (value: unknown) => unknown) => Promise.resolve(run()).then(done),
      };
      return query;
    },
  };
}

const state = {
  user: client("user"),
  admin: client("admin") as ReturnType<typeof client> | null,
  stripe: {
    accounts: {
      create: async (params: { metadata: Record<string, string> }) => {
        accounts.acct_new = { id: "acct_new", charges_enabled: false, metadata: params.metadata };
        return accounts.acct_new;
      },
      retrieve: async (id: string) => accounts[id],
    },
    accountLinks: { create: async () => ({ url: "https://connect.stripe.test/onboard" }) },
  },
};
(globalThis as Record<string, unknown>).__stripeTest = state;

const url = (path: string) => `https://app.test/api/integrations/stripe/${path}?org=${ORG}`;
const post = (path: string) =>
  new NextRequest(url(path), { method: "POST", body: JSON.stringify({ orgId: ORG }) });
const get = (path: string) => new NextRequest(url(path));

const connect = await import("../../app/api/integrations/stripe/connect/route.ts");
const callback = await import("../../app/api/integrations/stripe/callback/route.ts");
const refresh = await import("../../app/api/integrations/stripe/refresh/route.ts");
const status = await import("../../app/api/integrations/stripe/status/route.ts");
const disconnect = await import("../../app/api/integrations/stripe/disconnect/route.ts");
const { resolveBillingScope } = await import("../billing/scope.ts");

function saved(metadata: Record<string, string> = { jobsflow_org_id: ORG }) {
  connection = { organization_id: ORG, stripe_account_id: "acct_saved", charges_enabled: false };
  accounts.acct_saved = { id: "acct_saved", charges_enabled: true, metadata };
}

beforeEach(() => {
  role = "owner";
  billingOpen = true;
  connection = null;
  accounts = {};
  writes = [];
  state.admin = client("admin");
});

describe("Stripe connection writes", () => {
  it("lets an owner or admin connect, and saves with the server client", async () => {
    for (const who of ["owner", "admin"] as const) {
      role = who;
      connection = null;
      writes = [];
      const res = await connect.POST(post("connect"));
      assert.equal(res.status, 200);
      assert.equal(connection!["stripe_account_id"], "acct_new");
      assert.equal(connection!["organization_id"], ORG);
      assert.deepEqual(writes.map((w) => [w.client, w.op]), [["admin", "upsert"]]);
    }
  });

  it("refuses office on connect, callback, refresh and disconnect", async () => {
    role = "office";
    saved();
    assert.equal((await connect.POST(post("connect"))).status, 403);
    assert.equal((await disconnect.POST(post("disconnect"))).status, 403);
    for (const res of [await callback.GET(get("callback")), await refresh.GET(get("refresh"))]) {
      assert.match(res.headers.get("location") ?? "", /stripe=error&reason=forbidden/);
    }
    assert.deepEqual(writes, []);
    assert.equal(connection?.["stripe_account_id"], "acct_saved");
  });

  it("still shows office the status, and only refreshes the flags", async () => {
    role = "office";
    saved();
    const res = await status.GET(get("status"));
    assert.equal(res.status, 200);
    assert.equal((await res.json()).chargesEnabled, true);
    assert.equal(connection?.["stripe_account_id"], "acct_saved");
    assert.deepEqual(writes, [
      {
        client: "admin",
        op: "update",
        filters: { organization_id: ORG, stripe_account_id: "acct_saved" },
      },
    ]);
  });

  it("refuses a tech the status", async () => {
    role = "tech";
    assert.equal((await status.GET(get("status"))).status, 403);
  });

  it("disconnects with the server client, for this workspace only", async () => {
    saved();
    assert.equal((await disconnect.POST(post("disconnect"))).status, 200);
    assert.equal(connection, null);
    assert.deepEqual(writes, [
      { client: "admin", op: "delete", filters: { organization_id: ORG } },
    ]);
  });

  it("blocks changes while the workspace is read only", async () => {
    billingOpen = false;
    saved();
    assert.equal((await connect.POST(post("connect"))).status, 403);
    assert.equal((await disconnect.POST(post("disconnect"))).status, 403);
    assert.deepEqual(writes, []);
  });

  it("keeps the subscription pages open while the workspace is read only", async () => {
    billingOpen = false;
    assert.equal((await resolveBillingScope(ORG)).ok, true);
  });

  it("refuses an account that names another workspace", async () => {
    saved({ jobsflow_org_id: OTHER_ORG });
    assert.equal((await connect.POST(post("connect"))).status, 500);
    assert.match(
      (await callback.GET(get("callback"))).headers.get("location") ?? "",
      /stripe=error/,
    );
    assert.equal((await (await status.GET(get("status"))).json()).chargesEnabled, false);
    assert.deepEqual(writes, []);
  });

  it("resumes an older saved account that names no workspace", async () => {
    saved({});
    assert.equal((await connect.POST(post("connect"))).status, 200);
    assert.match(
      (await callback.GET(get("callback"))).headers.get("location") ?? "",
      /stripe=connected/,
    );
  });

  it("fails before creating a Stripe account when the server client is missing", async () => {
    state.admin = null;
    const res = await connect.POST(post("connect"));
    assert.equal(res.status, 500);
    assert.match((await res.json()).error, /service role/);
    assert.deepEqual(accounts, {});
  });
});

describe("stripe_connections migration", () => {
  const sql = readFileSync(
    new URL(
      "../../../supabase/migrations/20270127010000_stripe_connections_server_writes.sql",
      import.meta.url,
    ),
    "utf8",
  );
  it("removes client writes and keeps the billing policies", () => {
    assert.match(sql, /revoke insert, update, delete, truncate on public\.stripe_connections\s+from anon, authenticated/);
    assert.doesNotMatch(sql, /drop policy[^;]*billing_write_/);
    assert.doesNotMatch(sql, /drop policy[^;]*stripe_connections_select/);
  });
});
