import assert from "node:assert/strict";
import { register } from "node:module";
import { after, afterEach, beforeEach, describe, it, mock } from "node:test";
import { Window } from "happy-dom";
import {
  consumePartsOnJob,
  ensureInventoryHydrated,
  getInventorySnapshot,
  getRefusedPartsMessage,
  reloadInventoryStock,
  sendQueuedInventoryWrites,
  startCount,
  updateCountLine,
} from "./inventory.ts";
import {
  ensurePriceBookHydrated,
  invalidatePriceBookHydration,
} from "./price-book.ts";
import {
  ensureWorkspace,
  getWorkspaceState,
  loadScreenData,
  resetWorkspace,
  resetWorkspaceSessionForTests,
  setWorkspaceClientForTests,
  workspaceWritesSettled,
} from "./workspace/store.ts";

register(new URL("../../scripts/test-next-hooks.mjs", import.meta.url));
register(new URL("../../scripts/tsx-hooks.mjs", import.meta.url));

let currentClient: unknown = null;
mock.module("@/lib/supabase/client", {
  namedExports: {
    createClient: () => currentClient,
  },
});

async function partsApi() {
  return import("./parts-requests.ts");
}

type Row = Record<string, unknown>;

let ORG = "";
let shopCount = 0;
const today = new Date().toISOString().slice(0, 10);

let browserWindow: (Window & { happyDOM: { close: () => Promise<void> } }) | null =
  null;
let online = true;

function installBrowser() {
  browserWindow = new Window({ url: "http://localhost/inventory" }) as Window & {
    happyDOM: { close: () => Promise<void> };
  };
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
  online = true;
  Object.defineProperty(browserWindow.navigator, "onLine", {
    configurable: true,
    get: () => online,
  });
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

function member(id: string, name: string, extra: Row = {}): Row {
  return {
    id,
    organization_id: ORG,
    full_name: name,
    role_id: "crew_standard",
    status: "active",
    auth_user_id: extra.auth_user_id ?? null,
    ...extra,
  };
}

function createShop(opts?: {
  emptyLocations?: boolean;
  existingTruck?: boolean;
}) {
  const tables: Record<string, Row[]> = {
    customers: [
      {
        id: "cus-1",
        organization_id: ORG,
        company_name: "Chen HVAC",
        customer_type: "commercial",
        first_name: "Li",
        last_name: "Chen",
      },
    ],
    jobs: [
      {
        id: "job-1",
        organization_id: ORG,
        kind: "job",
        title: "No cooling",
        customer_id: "cus-1",
        date: today,
        status: "in_progress",
        assignee_id: "mem-tech",
        current_visit_index: 1,
        parts_request_id: "req-1",
        work_order_phase: "open",
        price_book_lines: [],
        charges: [],
        version: 1,
      },
    ],
    job_staff: [
      {
        job_id: "job-1",
        organization_id: ORG,
        visit_notes: "",
        internal_notes: "",
        diagnose_notes: "",
        access_notes: "",
      },
    ],
    team_members_visible: [
      member("mem-owner", "Olive Owner", {
        role_id: "owner",
        auth_user_id: "user-review",
      }),
      member("mem-tech", "Terry Tech", { auth_user_id: "user-tech" }),
      member("mem-other", "Alex Other"),
    ],
    inventory_locations: opts?.emptyLocations
      ? []
      : [
          {
            id: "wh",
            organization_id: ORG,
            location_type: "warehouse",
            name: "Shop",
            active: true,
          },
          {
            id: opts?.existingTruck ? "loc-truck-kept" : "truck",
            organization_id: ORG,
            location_type: "truck",
            name: "Truck 1",
            tech_member_id: "mem-tech",
            active: true,
          },
        ],
    inventory_items: [
      {
        id: "cap",
        organization_id: ORG,
        sku: "CAP-45",
        name: "Capacitor",
        category: "HVAC",
        cost_cents: 1400,
        last_cost_cents: 1400,
        reorder_at: 4,
        supplier_sku: "JOH-CAP45",
        supplier_id: "sup-1",
        active: true,
      },
      {
        id: "flt",
        organization_id: ORG,
        sku: "FLT-16",
        name: "Filter",
        category: "HVAC",
        cost_cents: 450,
        last_cost_cents: 450,
        reorder_at: 18,
        supplier_sku: "SUP-F1625",
        active: true,
      },
    ],
    inventory_balances: opts?.emptyLocations
      ? []
      : [
          {
            organization_id: ORG,
            location_id: opts?.existingTruck ? "loc-truck-kept" : "truck",
            item_id: "cap",
            qty: 2,
          },
          { organization_id: ORG, location_id: "wh", item_id: "cap", qty: 20 },
          { organization_id: ORG, location_id: "wh", item_id: "flt", qty: 8 },
          {
            organization_id: ORG,
            location_id: opts?.existingTruck ? "loc-truck-kept" : "truck",
            item_id: "flt",
            qty: 1,
          },
        ],
    inventory_movements: [],
    inventory_transfers: [],
    inventory_counts: [],
    inventory_suppliers: [
      { id: "sup-1", organization_id: ORG, name: "Johnstone", active: true },
    ],
    price_book_items: [
      {
        id: "pbi-cap",
        organization_id: ORG,
        name: "Capacitor",
        unit_cents: 3800,
        item_type: "material",
        inventory_item_id: "cap",
        archived: false,
      },
    ],
    inventory_purchase_orders: [],
    parts_requests: [
      {
        id: "req-1",
        organization_id: ORG,
        job_id: "job-1",
        status: "submitted",
        problem_notes: "Need a capacitor",
        requested_by_name: "Terry Tech",
        requested_by_role: "tech",
      },
    ],
    parts_request_lines: [
      {
        id: "line-1",
        organization_id: ORG,
        request_id: "req-1",
        item_id: "cap",
        free_text_name: "",
        sku_snapshot: "CAP-45",
        qty: 2,
        status: "needed",
        fulfill_mode: "none",
        partner_name: "",
        partner_order_note: "",
        staged_location_id: null,
        sort_order: 0,
      },
    ],
    invoices: [],
    invoice_line_items: [],
  };
  const failing = new Set<string>();
  const refusing = new Set<string>();
  const login = { role: "owner" as string };
  const writes: Array<{ table: string; rows: Row[] }> = [];
  let insertMode = false;
  let hangPartsRequests: Promise<void> | null = null;
  let releasePartsRequests: (() => void) | null = null;
  const rowsOf = (table: string) =>
    (tables[table.replace(/_no_prices$/, "")] ??= []);

  function put(table: string, payload: Row | Row[]) {
    const incoming = Array.isArray(payload) ? payload : [payload];
    writes.push({ table, rows: incoming });
    if (table === "inventory_purchase_orders") {
      for (const row of incoming) {
        const clash = rowsOf(table).find(
          (old) =>
            old.id !== row.id &&
            String(old.po_number) === String(row.po_number) &&
            String(old.organization_id) === String(row.organization_id),
        );
        if (clash) {
          throw {
            code: "23505",
            message: "duplicate key value violates unique constraint",
          };
        }
        if (
          row.supplier_id &&
          !rowsOf("inventory_suppliers").some((sup) => sup.id === row.supplier_id)
        ) {
          throw {
            code: "23503",
            message: "insert or update on table inventory_purchase_orders violates foreign key",
          };
        }
      }
    }
    for (const row of incoming) {
      const found = rowsOf(table).find((old) =>
        row.id
          ? old.id === row.id
          : old.item_id === row.item_id && old.location_id === row.location_id,
      );
      if (found) {
        if (insertMode && table === "inventory_locations") {
          throw {
            code: "23505",
            message: "duplicate key value violates unique constraint",
          };
        }
        Object.assign(found, row);
      } else rowsOf(table).push({ ...row });
    }
  }

  function changeQty(locationId: string, itemId: string, delta: number) {
    const found = rowsOf("inventory_balances").find(
      (row) => row.location_id === locationId && row.item_id === itemId,
    );
    if (found) found.qty = Number(found.qty) + delta;
    else {
      rowsOf("inventory_balances").push({
        organization_id: ORG,
        location_id: locationId,
        item_id: itemId,
        qty: delta,
      });
    }
  }

  function applyMovement(row: Row) {
    const qty = Number(row.qty) || 0;
    const itemId = String(row.item_id);
    if (row.from_location_id) changeQty(String(row.from_location_id), itemId, -qty);
    if (row.to_location_id) changeQty(String(row.to_location_id), itemId, qty);
  }

  function saveStockChange(args: Row) {
    if (refusing.has("save_inventory_stock") || refusing.has("inventory_balances")) {
      return {
        data: null,
        error: { code: "42501", message: "row-level security" },
      };
    }
    if (failing.has("save_inventory_stock")) {
      return { data: null, error: { message: "save_inventory_stock failed" } };
    }
    const movements = Array.isArray(args.p_movements)
      ? (args.p_movements as Row[])
      : [];
    const changed = new Set<string>();
    const count = args.p_count as Row | null | undefined;
    const allIds = movements.map((row) => String(row.id));
    const alreadySaved =
      allIds.length > 0 &&
      allIds.every((id) =>
        rowsOf("inventory_movements").some((row) => row.id === id),
      );
    if (count?.id) {
      const saved = rowsOf("inventory_counts").find((row) => row.id === count.id);
      if (!saved) return { data: null, error: { message: "Count not found" } };
      if (saved.status !== "draft") {
        return { data: null, error: { message: "Count already posted" } };
      }
    } else if (alreadySaved) {
      const balances = rowsOf("inventory_balances")
        .filter((row) =>
          movements.some(
            (movement) =>
              String(movement.item_id) === String(row.item_id) &&
              (String(movement.from_location_id ?? "") === String(row.location_id) ||
                String(movement.to_location_id ?? "") === String(row.location_id)),
          ),
        )
        .map((row) => ({
          location_id: row.location_id,
          item_id: row.item_id,
          qty: row.qty,
          updated_at: row.updated_at ?? new Date().toISOString(),
        }));
      return { data: balances, error: null };
    }
    if (!(count?.id)) {
      for (const movement of movements) {
        const id = String(movement.id);
        if (rowsOf("inventory_movements").some((row) => row.id === id)) continue;
        rowsOf("inventory_movements").push({ ...movement, organization_id: ORG });
        applyMovement(movement);
        if (movement.from_location_id) {
          changed.add(`${movement.from_location_id}:${movement.item_id}`);
        }
        if (movement.to_location_id) {
          changed.add(`${movement.to_location_id}:${movement.item_id}`);
        }
      }
    }
    if (count?.id) {
      const saved = rowsOf("inventory_counts").find((row) => row.id === count.id);
      if (!saved || saved.status !== "draft") {
        return { data: null, error: { message: "Count is not a draft" } };
      }
      const lines = Array.isArray(count.lines) ? (count.lines as Row[]) : [];
      for (const line of lines) {
        const typed =
          line.typed === true ||
          Number(line.countedQty ?? line.counted_qty) !==
            Number(line.systemQty ?? line.system_qty);
        if (!typed) continue;
        const itemId = String(line.itemId ?? line.item_id);
        const counted = Number(line.countedQty ?? line.counted_qty);
        const locationId = String(count.location_id ?? count.locationId);
        const found = rowsOf("inventory_balances").find(
          (row) => row.location_id === locationId && row.item_id === itemId,
        );
        const current = Number(found?.qty ?? 0);
        const delta = counted - current;
        if (found) found.qty = counted;
        else {
          rowsOf("inventory_balances").push({
            organization_id: ORG,
            location_id: locationId,
            item_id: itemId,
            qty: counted,
          });
        }
        if (delta !== 0) {
          rowsOf("inventory_movements").push({
            id: `cnt-${count.id}-${itemId}`,
            organization_id: ORG,
            movement_type: "count_variance",
            item_id: itemId,
            from_location_id: delta < 0 ? locationId : null,
            to_location_id: delta > 0 ? locationId : null,
            qty: Math.abs(delta),
            count_id: count.id,
          });
        }
        changed.add(`${locationId}:${itemId}`);
      }
      Object.assign(saved, count, { status: "posted" });
    }
    const balances = rowsOf("inventory_balances")
      .filter((row) => changed.has(`${row.location_id}:${row.item_id}`))
      .map((row) => ({
        location_id: row.location_id,
        item_id: row.item_id,
        qty: row.qty,
        updated_at: row.updated_at ?? new Date().toISOString(),
      }));
    return { data: balances, error: null };
  }

  function from(table: string) {
    const filters: Array<(row: Row) => boolean> = [];
    let single = false;
    let write: Row | Row[] | null = null;
    let patch: Row | null = null;
    let removing = false;
    const builder: Record<string, unknown> = {};
    const chain = () => builder;
    let orderBy: { column: string; ascending: boolean } | null = null;
    let limitCount = 0;
    for (const name of ["select", "gte", "lte", "or", "is", "not", "range"]) {
      builder[name] = chain;
    }
    builder.order = (column: string, opts?: { ascending?: boolean }) => {
      orderBy = { column, ascending: opts?.ascending !== false };
      return builder;
    };
    builder.limit = (count: number) => {
      limitCount = count;
      return builder;
    };
    builder.eq = (column: string, value: unknown) => {
      filters.push((row) => String(row[column] ?? "") === String(value));
      return builder;
    };
    builder.neq = (column: string, value: unknown) => {
      filters.push((row) => String(row[column] ?? "") !== String(value));
      return builder;
    };
    builder.in = (column: string, values: unknown[]) => {
      filters.push((row) => values.map(String).includes(String(row[column] ?? "")));
      return builder;
    };
    builder.like = (column: string, pattern: string) => {
      filters.push((row) =>
        String(row[column] ?? "").startsWith(pattern.replace(/%$/, "")),
      );
      return builder;
    };
    builder.upsert = (payload: Row | Row[]) => {
      insertMode = false;
      write = payload;
      return builder;
    };
    builder.insert = (payload: Row | Row[]) => {
      insertMode = true;
      write = payload;
      return builder;
    };
    builder.update = (payload: Row) => ((patch = payload), builder);
    builder.delete = () => ((removing = true), builder);
    const execute = () => {
      if (failing.has(table)) return { data: null, error: { message: `${table} failed` } };
      if ((write || patch || removing) && refusing.has(table)) {
        return { data: null, error: { code: "42501", message: "row-level security" } };
      }
      if (write) {
        try {
          put(table, write);
        } catch (error) {
          return { data: null, error };
        }
        const incoming = Array.isArray(write) ? write : [write];
        if (single) return { data: incoming[0] ?? null, error: null };
        return { data: incoming.map((row) => ({ ...row })), error: null };
      }
      if (table === "organization_members") {
        return { data: { organization_id: ORG, role: login.role }, error: null };
      }
      if (table === "organizations" || table === "organizations_no_prices") {
        return {
          data: {
            id: ORG,
            name: "Review Shop",
            slug: "review-shop",
            settings: { businessName: "Review Shop" },
            seeded_at: "2026-12-01T00:00:00.000Z",
          },
          error: null,
        };
      }
      let found = rowsOf(table).filter((row) => filters.every((match) => match(row)));
      if (removing) {
        tables[table.replace(/_no_prices$/, "")] = rowsOf(table).filter(
          (row) => !filters.every((match) => match(row)),
        );
        return { data: null, error: null };
      }
      if (patch) {
        for (const row of found) {
          Object.assign(row, patch);
          if (table === "jobs" || table === "jobs_no_prices") {
            row.version = Number(row.version ?? 1) + 1;
          }
        }
      }
      if (orderBy) {
        const { column, ascending } = orderBy;
        found = [...found].sort((left, right) => {
          const a = String(left[column] ?? "");
          const b = String(right[column] ?? "");
          return ascending ? a.localeCompare(b) : b.localeCompare(a);
        });
      }
      if (limitCount > 0) found = found.slice(0, limitCount);
      if (single) return { data: found[0] ?? null, error: null };
      return { data: found.map((row) => ({ ...row })), error: null };
    };
    builder.maybeSingle = async () => ((single = true), execute());
    builder.single = builder.maybeSingle;
    builder.then = (
      resolve: (value: unknown) => unknown,
      reject?: (reason: unknown) => unknown,
    ) => {
      const run = async () => {
        if (
          hangPartsRequests &&
          table === "parts_requests" &&
          !write &&
          !patch &&
          !removing
        ) {
          await hangPartsRequests;
        }
        return execute();
      };
      return run().then(resolve, reject);
    };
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
    rpc: async (name: string, args: Row = {}) => {
      if (name === "save_inventory_stock") return saveStockChange(args);
      if (name === "create_invoice") {
        const invoice = {
          ...(args.p_invoice as Row),
          organization_id: ORG,
          number: 101,
          version: 1,
        };
        if (rowsOf("invoices").some((row) => row.id === invoice.id)) {
          return { data: null, error: { message: "duplicate key" } };
        }
        rowsOf("invoices").push(invoice);
        const lines = Array.isArray(invoice.line_items)
          ? (invoice.line_items as Row[])
          : [];
        for (const line of lines) {
          rowsOf("invoice_line_items").push({ ...line, invoice_id: invoice.id });
        }
        return { data: { invoice, created: true }, error: null };
      }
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
  };
  return {
    tables,
    failing,
    refusing,
    login,
    writes,
    client,
    hangPartsRequestReads() {
      hangPartsRequests = new Promise((resolve) => {
        releasePartsRequests = resolve;
      });
    },
    releasePartsRequestReads() {
      releasePartsRequests?.();
      hangPartsRequests = null;
      releasePartsRequests = null;
    },
  };
}

type Shop = ReturnType<typeof createShop>;

async function until(done: () => boolean, message: string) {
  for (let tries = 0; tries < 250; tries += 1) {
    if (done()) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.fail(message);
}

function qty(shop: Shop, locationId: string, itemId: string) {
  return Number(
    shop.tables.inventory_balances.find(
      (row) => row.location_id === locationId && row.item_id === itemId,
    )?.qty ?? 0,
  );
}

async function settled() {
  await workspaceWritesSettled();
  await sendQueuedInventoryWrites().catch(() => undefined);
  await new Promise((resolve) => setTimeout(resolve, 40));
}

after(() => {
  setImmediate(() => process.exit(process.exitCode ?? 0));
});

describe("stock review", () => {
  const env = { ...process.env };
  let shop: Shop;

  async function boot(opts?: { emptyLocations?: boolean; existingTruck?: boolean }) {
    installBrowser();
    ORG = `org-${(shopCount += 1)}`;
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-test-key";
    resetWorkspace();
    shop = createShop(opts);
    currentClient = shop.client;
    setWorkspaceClientForTests(shop.client as never);
    await ensureWorkspace({ force: true });
    await loadScreenData("/inventory");
    await ensureInventoryHydrated();
    await (await partsApi()).ensurePartsRequestsHydrated();
    await ensurePriceBookHydrated();
  }

  beforeEach(async () => {
    await boot();
  });

  afterEach(async () => {
    await workspaceWritesSettled();
    resetWorkspace();
    resetWorkspaceSessionForTests();
    invalidatePriceBookHydration();
    currentClient = null;
    setWorkspaceClientForTests(null);
    await browserWindow?.happyDOM.close();
    browserWindow = null;
    for (const key of ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY"]) {
      if (env[key] === undefined) delete process.env[key];
      else process.env[key] = env[key];
    }
  });

  async function openInventory(search = "") {
    const scope = globalThis as typeof globalThis & Record<string, unknown>;
    scope.__jobsflowTestNav = { pathname: "/inventory", search };
    const [React, { createRoot }, { InventoryPage }] = await Promise.all([
      import("react"),
      import("react-dom/client"),
      import("../components/inventory/InventoryPage.tsx"),
    ]);
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    root.render(React.createElement(InventoryPage));
    return { host, root };
  }

  it("reloads the job parts request before Complete fills pulled parts", async () => {
    shop.tables.jobs[0].status = "in_progress";
    await loadScreenData("/schedule");
    const scope = globalThis as typeof globalThis & Record<string, unknown>;
    scope.requestAnimationFrame = (run: FrameRequestCallback) =>
      setTimeout(() => run(Date.now()), 0);
    scope.cancelAnimationFrame = (id: number) => clearTimeout(id);
    const [React, { createRoot }, { JobDetail }] = await Promise.all([
      import("react"),
      import("react-dom/client"),
      import("../components/schedule/JobDetail.tsx"),
    ]);
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    root.render(React.createElement(JobDetail, { jobId: "job-1" }));
    await until(
      () => (host.textContent ?? "").includes("Complete visit"),
      "job page missing",
    );

    const line = shop.tables.parts_request_lines.find((row) => row.id === "line-1")!;
    line.status = "pulled";
    line.staged_location_id = "truck";
    shop.tables.inventory_balances.find(
      (row) => row.location_id === "truck" && row.item_id === "cap",
    )!.qty = 4;

    [...host.querySelectorAll("button")]
      .find((row) => row.textContent?.includes("Complete visit"))!
      .click();
    await until(
      () =>
        [...host.querySelectorAll(".job-parts-line")].some((row) =>
          (row.textContent ?? "").includes("Capacitor"),
        ),
      "Complete did not fill the pulled part",
    );
    root.unmount();

    shop.tables.parts_request_lines.push({
      id: "line-2",
      organization_id: ORG,
      request_id: "req-1",
      item_id: "flt",
      free_text_name: "",
      sku_snapshot: "FLT-16",
      qty: 1,
      status: "needed",
      fulfill_mode: "none",
      partner_name: "",
      partner_order_note: "",
      staged_location_id: null,
      sort_order: 1,
    });
    (await partsApi()).invalidatePartsRequestsHydration();
    await (await partsApi()).ensurePartsRequestsHydrated();
    line.status = "pulled";
    const used = consumePartsOnJob({
      jobId: "job-1",
      locationId: "truck",
      lines: [{ itemId: "cap", qty: 2, movementId: "use-line-1" }],
    });
    assert.equal(used.ok, true);
    await settled();
    shop.tables.parts_request_lines.find((row) => row.id === "line-2")!.qty = 3;
    (await partsApi()).markUsedRequestLinesConsumed("job-1");
    await settled();
    assert.equal(
      shop.tables.parts_request_lines.find((row) => row.id === "line-1")?.status,
      "consumed",
    );
    assert.equal(
      shop.tables.parts_request_lines.find((row) => row.id === "line-2")?.qty,
      3,
      "marking used lines wrote another line from the page copy",
    );
  });

  it("keeps unsaved count numbers after a reload until they save", async () => {
    const started = startCount({ locationId: "wh", itemIds: ["cap"] });
    assert.equal(started.ok, true);
    const countId = started.ok ? started.state.counts[0].id : "";
    await until(
      () => shop.tables.inventory_counts.some((row) => row.id === countId),
      "draft count not saved",
    );
    shop.tables.inventory_counts = shop.tables.inventory_counts.filter(
      (row) => row.id !== countId,
    );
    assert.equal(updateCountLine(countId, "cap", 7).ok, true);
    await new Promise((resolve) => setTimeout(resolve, 400));
    await settled();
    await reloadInventoryStock();
    assert.equal(
      getInventorySnapshot()
        .counts.find((row) => row.id === countId)
        ?.lines.find((line) => line.itemId === "cap")?.countedQty,
      7,
      "count numbers lost after a save that matched no row",
    );

    const page = await openInventory("tab=counts");
    await until(
      () => (page.host.textContent ?? "").includes("Count"),
      "counts tab missing",
    );
    [...page.host.querySelectorAll("button")]
      .find((row) => row.textContent?.includes("Continue"))
      ?.click();
    await until(
      () => (page.host.textContent ?? "").includes("Count not saved yet"),
      "unsaved count message missing",
    );
    page.root.unmount();

    shop.tables.inventory_counts.push({
      id: countId,
      organization_id: ORG,
      location_id: "wh",
      status: "draft",
      lines: [{ itemId: "cap", systemQty: 20, countedQty: 20, typed: false }],
    });
    online = false;
    window.dispatchEvent(new Event("offline"));
    assert.equal(updateCountLine(countId, "cap", 8).ok, true);
    await settled();
    online = true;
    window.dispatchEvent(new Event("online"));
    await until(() => {
      const saved = shop.tables.inventory_counts.find((row) => row.id === countId);
      const lines = Array.isArray(saved?.lines) ? (saved?.lines as Row[]) : [];
      return lines.some(
        (line) =>
          String(line.itemId ?? line.item_id) === "cap" &&
          Number(line.countedQty ?? line.counted_qty) === 8,
      );
    }, "count did not retry when back online");

    shop.tables.inventory_counts.find((row) => row.id === countId)!.status = "posted";
    await reloadInventoryStock();
    assert.equal(
      getInventorySnapshot().counts.find((row) => row.id === countId)?.status,
      "posted",
      "posted count came back as a draft",
    );
  });

  it("shows the person's name when Inventory opens directly", async () => {
    const page = await openInventory();
    await until(
      () => (page.host.textContent ?? "").includes("Capacitor"),
      "inventory page missing",
    );
    assert.match(page.host.textContent ?? "", /Terry Tech/);
    assert.equal(
      (page.host.textContent ?? "").includes("Truck 1"),
      false,
      "Inventory showed the saved location name",
    );
    page.root.unmount();
  });

  it("names the part and quantity beside each put-back button", async () => {
    const used = consumePartsOnJob({
      jobId: "job-1",
      locationId: "truck",
      lines: [{ itemId: "cap", qty: 2 }],
    });
    assert.equal(used.ok, true);
    await settled();
    const [React, { createRoot }, { UnbilledPartsNotice }] = await Promise.all([
      import("react"),
      import("react-dom/client"),
      import("../components/invoices/UnbilledPartsNotice.tsx"),
    ]);
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    root.render(
      React.createElement(UnbilledPartsNotice, {
        jobId: "job-1",
        onFlash: () => undefined,
      }),
    );
    await until(
      () => (host.textContent ?? "").includes("Not used, put back"),
      "put back button missing",
    );
    const button = [...host.querySelectorAll("button")].find((row) =>
      row.textContent?.includes("Not used, put back"),
    );
    const around = `${button?.previousSibling?.textContent ?? ""} ${button?.parentElement?.textContent ?? ""}`;
    assert.match(around, /Capacitor/);
    assert.match(around, /2/);
    root.unmount();
  });

  it("saves only the part fields changed since the form opened", async () => {
    await ensurePriceBookHydrated();
    const [React, { createRoot }, { InventoryItemDetail }] = await Promise.all([
      import("react"),
      import("react-dom/client"),
      import("../components/inventory/InventoryItemDetail.tsx"),
    ]);
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    root.render(React.createElement(InventoryItemDetail, { itemId: "cap" }));
    await until(
      () =>
        [...host.querySelectorAll("button")].some(
          (row) => row.textContent?.trim() === "Edit",
        ),
      "edit missing",
    );
    [...host.querySelectorAll("button")]
      .find((row) => row.textContent?.trim() === "Edit")!
      .click();
    await until(
      () =>
        [...host.querySelectorAll("label")].some((row) =>
          row.textContent?.includes("Name"),
        ),
      "edit form missing",
    );
    const name = [...host.querySelectorAll("label")]
      .find((row) => row.textContent?.includes("Name"))!
      .querySelector("input") as HTMLInputElement;
    const setValue = Object.getOwnPropertyDescriptor(
      browserWindow!.HTMLInputElement.prototype,
      "value",
    )?.set;
    setValue?.call(name, "Run capacitor");
    name.dispatchEvent(new Event("input", { bubbles: true }));
    const item = shop.tables.inventory_items.find((row) => row.id === "cap")!;
    item.cost_cents = 2200;
    item.last_cost_cents = 2200;
    item.barcode = "NEW-BAR";
    await reloadInventoryStock();
    [...host.querySelectorAll("button")]
      .find((row) => row.textContent?.trim() === "Save part")!
      .click();
    await until(() => item.name === "Run capacitor", "name not saved");
    await settled();
    assert.equal(item.cost_cents, 2200, "old cost wrote back");
    assert.equal(item.barcode, "NEW-BAR", "old barcode wrote back");
    root.unmount();
  });

  it("leaves the warehouse rename box empty when it is cleared", async () => {
    const page = await openInventory();
    await until(() => {
      const input = [...page.host.querySelectorAll("label")]
        .find((row) => row.textContent?.includes("Warehouse"))
        ?.querySelector("input") as HTMLInputElement | undefined;
      return Boolean(input?.value);
    }, "warehouse box missing");
    const input = [...page.host.querySelectorAll("label")]
      .find((row) => row.textContent?.includes("Warehouse"))!
      .querySelector("input") as HTMLInputElement;
    const setValue = Object.getOwnPropertyDescriptor(
      browserWindow!.HTMLInputElement.prototype,
      "value",
    )?.set;
    setValue?.call(input, "");
    input.dispatchEvent(new Event("input", { bubbles: true }));
    await until(() => input.value === "", "cleared warehouse box filled itself");
    page.root.unmount();
  });

  it("fills request lines that were staged at the warehouse on a return visit", async () => {
    const line = shop.tables.parts_request_lines.find((row) => row.id === "line-1")!;
    line.status = "pulled";
    line.staged_location_id = "wh";
    (await partsApi()).invalidatePartsRequestsHydration();
    await (await partsApi()).ensurePartsRequestsHydrated();
    const draft = (await partsApi()).completePartsDraft({
      jobId: "job-1",
      locationId: "truck",
      visitIndex: 2,
    });
    assert.equal(draft[0]?.qty, 2, "return visit skipped the earlier pull");
  });

  it("marks used request lines consumed when an offline finish syncs", async () => {
    await Promise.resolve(
      (await partsApi()).pullLineFromWarehouse({
        requestId: "req-1",
        lineId: "line-1",
      }),
    );
    await settled();
    online = false;
    shop.failing.add("save_inventory_stock");
    const used = consumePartsOnJob({
      jobId: "job-1",
      locationId: "truck",
      lines: [{ itemId: "cap", qty: 2, movementId: "use-line-1" }],
    });
    assert.equal(used.ok, true);
    const { getJob } = await import("./schedule.ts");
    (await partsApi()).closePartsRequestOnReturn(getJob("job-1")!);
    await new Promise((resolve) => setTimeout(resolve, 40));
    shop.failing.delete("save_inventory_stock");
    shop.tables.parts_request_lines.find((row) => row.id === "line-1")!.status =
      "pulled";
    shop.tables.parts_requests.find((row) => row.id === "req-1")!.status =
      "submitted";
    online = true;
    window.dispatchEvent(new Event("online"));
    await sendQueuedInventoryWrites();
    await until(
      () =>
        shop.tables.parts_request_lines.find((row) => row.id === "line-1")
          ?.status === "consumed",
      "used line not marked consumed after sync",
    );
    assert.equal(
      shop.tables.parts_requests.find((row) => row.id === "req-1")?.status,
      "fulfilled_on_return",
    );
  });

  it("clears the not-saved part message after the retry saves", async () => {
    shop.refusing.add("save_inventory_stock");
    const refused = consumePartsOnJob({
      jobId: "job-1",
      locationId: "truck",
      lines: [{ itemId: "cap", qty: 1, movementId: "use-retry" }],
    });
    assert.equal(refused.ok, true);
    await until(
      () => Boolean(getRefusedPartsMessage("job-1")),
      "refusal not reported",
    );
    shop.refusing.clear();
    const retry = consumePartsOnJob({
      jobId: "job-1",
      locationId: "truck",
      lines: [{ itemId: "cap", qty: 1, movementId: "use-retry" }],
    });
    assert.equal(retry.ok, true);
    await settled();
    assert.equal(
      getRefusedPartsMessage("job-1"),
      null,
      "not-saved message stayed after the retry",
    );
  });

  it("opens Complete with the phone copy when the parts request read never answers", async () => {
    await Promise.resolve(
      (await partsApi()).pullLineFromWarehouse({
        requestId: "req-1",
        lineId: "line-1",
      }),
    );
    await settled();
    shop.tables.jobs[0].status = "in_progress";
    await loadScreenData("/schedule");
    const scope = globalThis as typeof globalThis & Record<string, unknown>;
    scope.requestAnimationFrame = (run: FrameRequestCallback) =>
      setTimeout(() => run(Date.now()), 0);
    scope.cancelAnimationFrame = (id: number) => clearTimeout(id);
    const [React, { createRoot }, { JobDetail }] = await Promise.all([
      import("react"),
      import("react-dom/client"),
      import("../components/schedule/JobDetail.tsx"),
    ]);
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    root.render(React.createElement(JobDetail, { jobId: "job-1" }));
    await until(
      () => (host.textContent ?? "").includes("Complete visit"),
      "job page missing",
    );

    shop.hangPartsRequestReads();
    const complete = [...host.querySelectorAll("button")].find((row) =>
      row.textContent?.includes("Complete visit"),
    )!;
    const started = Date.now();
    complete.click();
    complete.click();
    await until(
      () =>
        [...host.querySelectorAll(".job-parts-line")].some((row) =>
          (row.textContent ?? "").includes("Capacitor"),
        ),
      "Complete did not open with the parts already on the phone",
    );
    const elapsed = Date.now() - started;
    assert.ok(
      elapsed < 4500,
      `Complete waited ${elapsed}ms for a parts request read that never answered`,
    );
    const sheetQty = [...host.querySelectorAll(".job-parts-line")]
      .find((row) => (row.textContent ?? "").includes("Capacitor"))
      ?.querySelector("input") as HTMLInputElement | undefined;
    assert.equal(sheetQty?.value, "2");

    shop.tables.parts_request_lines.find((row) => row.id === "line-1")!.qty = 9;
    shop.releasePartsRequestReads();
    await new Promise((resolve) => setTimeout(resolve, 80));
    const afterLate = [...host.querySelectorAll(".job-parts-line")]
      .find((row) => (row.textContent ?? "").includes("Capacitor"))
      ?.querySelector("input") as HTMLInputElement | undefined;
    assert.equal(
      afterLate?.value,
      "2",
      "a late parts request reply changed the open sheet",
    );
    assert.equal(
      (await partsApi())
        .getPartsRequestsSnapshot()
        .lines.find((line) => line.id === "line-1")?.qty,
      2,
      "a late parts request reply overwrote the phone copy",
    );
    root.unmount();
  });

  it("finishes a job after another person pulled the part without a false conflict", async () => {
    shop.tables.jobs[0].status = "in_progress";
    shop.tables.jobs[0].version = 1;
    shop.tables.jobs[0].work_order_phase = "open";
    await loadScreenData("/schedule");
    const scope = globalThis as typeof globalThis & Record<string, unknown>;
    scope.requestAnimationFrame = (run: FrameRequestCallback) =>
      setTimeout(() => run(Date.now()), 0);
    scope.cancelAnimationFrame = (id: number) => clearTimeout(id);
    const [React, { createRoot }, { JobDetail }] = await Promise.all([
      import("react"),
      import("react-dom/client"),
      import("../components/schedule/JobDetail.tsx"),
    ]);
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    root.render(React.createElement(JobDetail, { jobId: "job-1" }));
    await until(
      () => (host.textContent ?? "").includes("Complete visit"),
      "job page missing",
    );

    const line = shop.tables.parts_request_lines.find((row) => row.id === "line-1")!;
    line.status = "pulled";
    line.staged_location_id = "truck";
    shop.tables.inventory_balances.find(
      (row) => row.location_id === "wh" && row.item_id === "cap",
    )!.qty = 18;
    shop.tables.inventory_balances.find(
      (row) => row.location_id === "truck" && row.item_id === "cap",
    )!.qty = 4;
    shop.tables.jobs[0].work_order_phase = "parts_ready";
    shop.tables.jobs[0].version = 2;

    [...host.querySelectorAll("button")]
      .find((row) => row.textContent?.includes("Complete visit"))!
      .click();
    await until(
      () =>
        [...host.querySelectorAll(".job-parts-line")].some((row) =>
          (row.textContent ?? "").includes("Capacitor"),
        ),
      "Complete did not fill the pulled part",
    );
    [...host.querySelectorAll("button")]
      .find((row) => row.textContent?.includes("Complete & open invoice"))!
      .click();
    await until(
      () => shop.tables.jobs[0].status === "done",
      "visit was not finished",
    );
    await until(
      () =>
        shop.tables.jobs[0].work_order_phase === "completed" ||
        Boolean(getWorkspaceState().saveNotice),
      "phase was not saved and no conflict message appeared",
    );
    await settled();
    assert.equal(
      getWorkspaceState().saveNotice,
      null,
      getWorkspaceState().saveNotice ?? "",
    );
    await until(
      () => shop.tables.invoice_line_items.length > 0 || shop.tables.invoices.length > 0,
      "invoice was not drafted",
    );
    assert.equal(shop.tables.jobs[0].status, "done");
    assert.equal(shop.tables.jobs[0].work_order_phase, "completed");
    const uses = shop.tables.inventory_movements.filter(
      (row) => row.job_id === "job-1" && row.movement_type === "consume",
    );
    assert.equal(uses.length, 1, "part was not used once");
    const billed = shop.tables.invoice_line_items.filter((row) =>
      String(row.description ?? row.name ?? "").includes("Capacitor"),
    );
    assert.equal(billed.length, 1, "part was not billed once");
    root.unmount();
  });

  it("puts a part back when the use is outside the loaded movements", async () => {
    const used = consumePartsOnJob({
      jobId: "job-1",
      locationId: "truck",
      lines: [{ itemId: "cap", qty: 2 }],
    });
    assert.equal(used.ok, true);
    await settled();
    const movementId = used.ok ? used.movementIds[0] : "";
    const later = Date.now() + 60_000;
    for (let i = 0; i < 500; i += 1) {
      shop.tables.inventory_movements.push({
        id: `later-${i}`,
        organization_id: ORG,
        movement_type: "adjust",
        item_id: "flt",
        to_location_id: "wh",
        qty: 0,
        created_at: new Date(later + i).toISOString(),
      });
    }
    await reloadInventoryStock();
    assert.equal(
      getInventorySnapshot().movements.some((row) => row.id === movementId),
      false,
      "use was still in the loaded movements",
    );
    const inventory = await import("./inventory.ts");
    const result = await inventory.putBackJobPart({
      jobId: "job-1",
      movementId,
    });
    assert.equal(result.ok, true, result.ok ? "" : result.reason);
    await settled();
    assert.equal(qty(shop, "truck", "cap"), 2, "put back did not restore stock");
  });
});
