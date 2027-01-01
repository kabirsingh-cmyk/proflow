import assert from "node:assert/strict";
import { register } from "node:module";
import { after, afterEach, beforeEach, describe, it, mock } from "node:test";
import { Window } from "happy-dom";
import {
  consumePartsOnJob,
  createPurchaseOrder,
  discardCount,
  ensureInventoryHydrated,
  getInventorySnapshot,
  postCount,
  reloadInventoryStock,
  saveItem,
  sendQueuedInventoryWrites,
  startCount,
  updateCountLine,
  waitForPartsSave,
} from "./inventory.ts";
import { suggestTransfers } from "./inventory-suggestions.ts";
import { partsCostForJob } from "./timesheets.ts";
import { loadUnbilledPartLines } from "./job-parts-billing.ts";
import {
  ensurePriceBookHydrated,
  getPriceBookSnapshot,
  invalidatePriceBookHydration,
} from "./price-book.ts";
import {
  ensureWorkspace,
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
        price_book_lines: [],
        charges: [],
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
        return { data: null, error: null };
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
      if (patch) for (const row of found) Object.assign(row, patch);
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
    ) => Promise.resolve(execute()).then(resolve, reject);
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
  return { tables, failing, refusing, login, writes, client };
}

type Shop = ReturnType<typeof createShop>;

async function until(done: () => boolean, message: string) {
  for (let tries = 0; tries < 120; tries += 1) {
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

describe("shop stock", () => {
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

  async function signInAsTech() {
    resetWorkspace();
    shop.login.role = "tech";
    shop.tables.team_members_visible = [
      member("mem-owner", "Olive Owner", { role_id: "owner" }),
      member("mem-tech", "Terry Tech", { auth_user_id: "user-review" }),
    ];
    currentClient = shop.client;
    setWorkspaceClientForTests(shop.client as never);
    await ensureWorkspace({ force: true });
    await loadScreenData("/inventory");
    await ensureInventoryHydrated();
  }

  it("gives a new shop a warehouse and stock for every tech", async () => {
    await boot({ emptyLocations: true });
    const inventory = await import("./inventory.ts");
    const ensureTech = (
      inventory as { ensureTechStockLocations?: () => Promise<unknown> }
    ).ensureTechStockLocations;
    const saveWarehouse = (
      inventory as {
        saveWarehouseLocation?: (name: string) => Promise<{ ok: boolean }>;
      }
    ).saveWarehouseLocation;
    assert.equal(typeof ensureTech, "function", "office helper missing");
    assert.equal(typeof saveWarehouse, "function", "warehouse save missing");
    await ensureTech!();
    const warehouse = await saveWarehouse!("Main warehouse");
    assert.equal(warehouse.ok, true);
    await settled();
    const locations = shop.tables.inventory_locations;
    assert.ok(
      locations.some((row) => row.location_type === "warehouse"),
      "warehouse not saved",
    );
    for (const id of ["mem-owner", "mem-tech", "mem-other"]) {
      const rows = locations.filter(
        (row) => row.location_type === "truck" && row.tech_member_id === id && row.active,
      );
      assert.equal(rows.length, 1, `${id} missing stock`);
    }
    shop.tables.team_members_visible.push(member("mem-new", "New Tech"));
    await ensureTech!();
    await settled();
    assert.equal(
      shop.tables.inventory_locations.filter(
        (row) => row.tech_member_id === "mem-new" && row.active,
      ).length,
      1,
      "later tech missing stock",
    );
    await Promise.all([ensureTech!(), ensureTech!()]);
    assert.equal(
      shop.tables.inventory_locations.filter(
        (row) => row.tech_member_id === "mem-tech" && row.active,
      ).length,
      1,
      "two browsers made two rows",
    );

    await boot({ existingTruck: true });
    const kept = shop.tables.inventory_locations.find(
      (row) => row.id === "loc-truck-kept",
    );
    assert.ok(kept, "existing truck replaced");
    assert.equal(qty(shop, "loc-truck-kept", "cap"), 2);
    const again = await import("./inventory.ts");
    await (
      again as { ensureTechStockLocations?: () => Promise<unknown> }
    ).ensureTechStockLocations?.();
    assert.equal(
      shop.tables.inventory_locations.filter(
        (row) => row.tech_member_id === "mem-tech" && row.active,
      ).length,
      1,
      "existing tech got a second row",
    );

    await boot({ emptyLocations: true });
    const before = shop.tables.inventory_locations.length;
    await signInAsTech();
    const techInv = await import("./inventory.ts");
    await (
      techInv as { ensureTechStockLocations?: () => Promise<unknown> }
    ).ensureTechStockLocations?.();
    assert.equal(
      shop.tables.inventory_locations.length,
      before,
      "tech browser created a location",
    );
  });

  it("saves only the part fields that changed", async () => {
    shop.tables.inventory_items[0].cost_cents = 2200;
    const saved = await saveItem({ id: "cap", name: "Run capacitor" });
    assert.equal(saved.ok, true);
    await settled();
    const row = shop.tables.inventory_items.find((item) => item.id === "cap");
    assert.equal(row?.name, "Run capacitor");
    assert.equal(row?.cost_cents, 2200, "whole row rewrite lost the newer cost");
    const book = getPriceBookSnapshot().items.find(
      (item) => item.inventoryItemId === "cap",
    );
    assert.equal(book?.name, "Run capacitor", "price book name not updated");
    const inventory = await import("./inventory.ts");
    const archive = (
      inventory as {
        archiveInventoryItem?: (
          id: string,
        ) => Promise<{ ok: boolean; reason?: string }>;
      }
    ).archiveInventoryItem;
    assert.equal(typeof archive, "function", "archive missing");
    const refused = await archive!("cap");
    assert.equal(refused.ok, false, "archived a part that still has stock");
  });

  it("keeps a typed cost of 52.75 on both order sheets", async () => {
    await ensurePriceBookHydrated();
    const created = await createPurchaseOrder({
      supplierId: "sup-1",
      locationId: "wh",
      lines: [
        {
          itemId: "cap",
          qtyOrdered: 2,
          unitCostCents: 1400,
          supplierSku: "",
        },
      ],
    });
    assert.equal(created.ok, true, created.ok ? "" : created.reason);
    const po = getInventorySnapshot().purchaseOrders[0];
    assert.ok(po);
    const [React, { createRoot }, { InventoryPoSheet }, { InventoryPoReceiveSheet }] =
      await Promise.all([
        import("react"),
        import("react-dom/client"),
        import("../components/inventory/InventoryPoSheet.tsx"),
        import("../components/inventory/InventoryPoReceiveSheet.tsx"),
      ]);
    const warehouse = getInventorySnapshot().locations.find(
      (row) => row.locationType === "warehouse",
    );
    assert.ok(warehouse);
    const typeCost = (input: HTMLInputElement) => {
      const setValue = Object.getOwnPropertyDescriptor(
        browserWindow!.HTMLInputElement.prototype,
        "value",
      )?.set;
      setValue?.call(input, "");
      input.dispatchEvent(new Event("input", { bubbles: true }));
      for (const ch of "52.75") {
        setValue?.call(input, `${input.value}${ch}`);
        input.dispatchEvent(new Event("input", { bubbles: true }));
      }
    };

    const orderHost = document.createElement("div");
    document.body.appendChild(orderHost);
    const orderRoot = createRoot(orderHost);
    orderRoot.render(
      React.createElement(InventoryPoSheet, {
        suppliers: getInventorySnapshot().suppliers,
        items: getInventorySnapshot().items,
        warehouse: warehouse!,
        onClose: () => undefined,
        onSubmit: () => undefined,
      }),
    );
    await until(
      () => Boolean(orderHost.querySelector("input")),
      "order sheet missing",
    );
    const search = orderHost.querySelector(
      'input[placeholder="Scan or search catalog…"]',
    ) as HTMLInputElement;
    const setValue = Object.getOwnPropertyDescriptor(
      browserWindow!.HTMLInputElement.prototype,
      "value",
    )?.set;
    setValue?.call(search, "CAP-45");
    search.dispatchEvent(new Event("input", { bubbles: true }));
    await until(
      () =>
        [...orderHost.querySelectorAll("button")].some((row) =>
          row.textContent?.includes("CAP-45"),
        ),
      "part choice missing",
    );
    [...orderHost.querySelectorAll("button")]
      .find((row) => row.textContent?.includes("CAP-45"))!
      .click();
    await until(
      () => Boolean(orderHost.querySelector('[aria-label="Unit cost"]')),
      "order cost box missing",
    );
    const orderCost = orderHost.querySelector(
      '[aria-label="Unit cost"]',
    ) as HTMLInputElement;
    typeCost(orderCost);
    await until(() => orderCost.value === "52.75", "order sheet reformatted 52.75");
    orderRoot.unmount();

    const receiveHost = document.createElement("div");
    document.body.appendChild(receiveHost);
    const receiveRoot = createRoot(receiveHost);
    receiveRoot.render(
      React.createElement(InventoryPoReceiveSheet, {
        state: getInventorySnapshot(),
        po: po!,
        onClose: () => undefined,
        onSubmit: () => undefined,
      }),
    );
    await until(
      () => Boolean(receiveHost.querySelector('[aria-label="Unit cost"]')),
      "receive cost box missing",
    );
    const receiveCost = receiveHost.querySelector(
      '[aria-label="Unit cost"]',
    ) as HTMLInputElement;
    typeCost(receiveCost);
    await until(
      () => receiveCost.value === "52.75",
      "receive sheet reformatted 52.75",
    );
    receiveRoot.unmount();
  });

  it("keeps count numbers after a reload and a discard", async () => {
    const started = startCount({ locationId: "wh", itemIds: ["cap"] });
    assert.equal(started.ok, true);
    const countId = started.ok ? started.state.counts[0].id : "";
    await settled();
    assert.equal(updateCountLine(countId, "cap", 7).ok, true);
    await until(
      () => {
        const saved = shop.tables.inventory_counts.find((row) => row.id === countId);
        const lines = Array.isArray(saved?.lines) ? (saved?.lines as Row[]) : [];
        return lines.some(
          (line) =>
            String(line.itemId ?? line.item_id) === "cap" &&
            Number(line.countedQty ?? line.counted_qty) === 7,
        );
      },
      "count numbers not saved",
    );
    await reloadInventoryStock();
    const local = getInventorySnapshot().counts.find((row) => row.id === countId);
    assert.equal(
      local?.lines.find((line) => line.itemId === "cap")?.countedQty,
      7,
    );
    assert.equal((await discardCount(countId)).ok, true);
    await settled();
    assert.equal(
      shop.tables.inventory_counts.some((row) => row.id === countId),
      false,
      "discarded count still in the database",
    );
    const startedAgain = startCount({ locationId: "wh", itemIds: ["cap"] });
    const postedId = startedAgain.ok ? startedAgain.state.counts[0].id : "";
    await settled();
    updateCountLine(postedId, "cap", 4);
    await settled();
    assert.equal((await postCount(postedId)).ok, true);
    await settled();
    const late = shop.tables.inventory_counts.find((row) => row.id === postedId);
    assert.equal(late?.status, "posted");
    await shop.client
      .from("inventory_counts")
      .update({ status: "draft", lines: [{ itemId: "cap", countedQty: 1 }] })
      .eq("id", postedId)
      .eq("status", "draft");
    assert.equal(
      shop.tables.inventory_counts.find((row) => row.id === postedId)?.status,
      "posted",
      "late draft save reopened a posted count",
    );
  });

  it("lets a new supplier be used on an order right away", async () => {
    const inventory = await import("./inventory.ts");
    const saveSupplier = (
      inventory as {
        saveSupplier?: (
          partial: { name: string },
        ) => Promise<{ ok: boolean; supplier?: { id: string }; reason?: string }>;
      }
    ).saveSupplier;
    assert.equal(typeof saveSupplier, "function", "supplier save missing");
    const added = await saveSupplier!({ name: "Local supply" });
    assert.equal(added.ok, true);
    const supplierId = added.supplier?.id;
    assert.ok(supplierId);
    const created = await createPurchaseOrder({
      supplierId: supplierId!,
      locationId: "wh",
      lines: [
        {
          itemId: "cap",
          qtyOrdered: 2,
          unitCostCents: 1400,
          supplierSku: "",
        },
      ],
    });
    assert.equal(created.ok, true, created.ok ? "" : created.reason);
    assert.ok(
      shop.tables.inventory_suppliers.some((row) => row.id === supplierId),
      "supplier not saved before the order",
    );
  });

  it("moves pulled and received parts to the assigned tech once", async () => {
    const { pullLineFromWarehouse, markLineReceived } = await partsApi();
    const first = await Promise.resolve(
      pullLineFromWarehouse({
        requestId: "req-1",
        lineId: "line-1",
      }),
    );
    assert.equal(first.ok, true, first.ok ? "" : first.reason);
    const second = await Promise.resolve(
      pullLineFromWarehouse({
        requestId: "req-1",
        lineId: "line-1",
      }),
    );
    await settled();
    assert.equal(qty(shop, "wh", "cap"), 18, "warehouse not reduced");
    assert.equal(qty(shop, "truck", "cap"), 4, "tech stock not increased");
    const line = shop.tables.parts_request_lines.find((row) => row.id === "line-1");
    assert.equal(line?.status, "pulled");
    assert.equal(line?.staged_location_id, "truck");
    void second;

    shop.tables.parts_request_lines[0].status = "ordered";
    shop.tables.parts_request_lines[0].item_id = "flt";
    shop.tables.parts_request_lines[0].qty = 2;
    (await partsApi()).invalidatePartsRequestsHydration();
    await (await partsApi()).ensurePartsRequestsHydrated();
    const received = await Promise.resolve(
      markLineReceived({ requestId: "req-1", lineId: "line-1" }),
    );
    assert.equal(received.ok, true, received.ok ? "" : received.reason);
    await Promise.resolve(
      markLineReceived({ requestId: "req-1", lineId: "line-1" }),
    );
    await settled();
    assert.equal(qty(shop, "truck", "flt"), 3, "received line not added once");

    shop.tables.jobs[0].assignee_id = null;
    shop.tables.parts_request_lines[0].status = "needed";
    shop.tables.parts_request_lines[0].item_id = "cap";
    shop.tables.parts_request_lines[0].qty = 2;
    await loadScreenData("/inventory");
    (await partsApi()).invalidatePartsRequestsHydration();
    await (await partsApi()).ensurePartsRequestsHydrated();
    const warehouseBefore = qty(shop, "wh", "cap");
    const blocked = await Promise.resolve(
      pullLineFromWarehouse({
        requestId: "req-1",
        lineId: "line-1",
      }),
    );
    assert.equal(blocked.ok, false);
    assert.equal(blocked.ok ? "" : blocked.reason, "Assign a tech first.");
    assert.equal(qty(shop, "wh", "cap"), warehouseBefore);
    assert.equal(
      shop.tables.parts_request_lines.find((row) => row.id === "line-1")?.status,
      "needed",
    );
  });

  it("fills pulled parts on a first visit and keeps unused stock", async () => {
    const { pullLineFromWarehouse } = await partsApi();
    const pulled = await Promise.resolve(
      pullLineFromWarehouse({
        requestId: "req-1",
        lineId: "line-1",
      }),
    );
    assert.equal(pulled.ok, true, pulled.ok ? "" : pulled.reason);
    await settled();
    const requests = await import("./parts-requests.ts");
    const draftFor = (
      requests as {
        completePartsDraft?: (opts: {
          jobId: string;
          locationId: string;
          visitIndex: number;
        }) => Array<{ itemId: string; qty: number; lineId?: string }>;
      }
    ).completePartsDraft;
    assert.equal(typeof draftFor, "function", "complete fill missing");
    const draft = draftFor!({
      jobId: "job-1",
      locationId: "truck",
      visitIndex: 1,
    });
    assert.equal(draft[0]?.qty, 2, "first visit did not fill pulled parts");
    const used = consumePartsOnJob({
      jobId: "job-1",
      locationId: "truck",
      lines: [{ itemId: "cap", qty: 2, movementId: "use-line-1" }],
    });
    assert.equal(used.ok, true);
    await waitForPartsSave("job-1", used.ok ? used.movementIds : []);
    assert.equal(qty(shop, "truck", "cap"), 2);
    const extra = consumePartsOnJob({
      jobId: "job-1",
      locationId: "truck",
      lines: [{ itemId: "cap", qty: 1 }],
    });
    assert.equal(extra.ok, true);
    await waitForPartsSave("job-1", extra.ok ? extra.movementIds : []);
    assert.equal(qty(shop, "truck", "cap"), 1, "raising the number did not take the extra part");

    await boot();
    await Promise.resolve(
      (await partsApi()).pullLineFromWarehouse({
        requestId: "req-1",
        lineId: "line-1",
      }),
    );
    await settled();
    consumePartsOnJob({
      jobId: "job-1",
      locationId: "truck",
      lines: [{ itemId: "cap", qty: 1, movementId: "use-line-1" }],
    });
    await settled();
    assert.equal(qty(shop, "truck", "cap"), 3, "unused part did not stay");

    await boot();
    await Promise.resolve(
      (await partsApi()).pullLineFromWarehouse({
        requestId: "req-1",
        lineId: "line-1",
      }),
    );
    await settled();
    shop.refusing.add("save_inventory_stock");
    const refused = consumePartsOnJob({
      jobId: "job-1",
      locationId: "truck",
      lines: [{ itemId: "cap", qty: 2, movementId: "use-line-1" }],
    });
    const refusedWait = await waitForPartsSave(
      "job-1",
      refused.ok ? refused.movementIds : [],
    );
    assert.equal(refusedWait.ok, false);
    shop.refusing.delete("save_inventory_stock");
    const retry = consumePartsOnJob({
      jobId: "job-1",
      locationId: "truck",
      lines: [{ itemId: "cap", qty: 2, movementId: "use-line-1" }],
    });
    const retryWait = await waitForPartsSave(
      "job-1",
      retry.ok ? retry.movementIds : [],
    );
    assert.equal(retryWait.ok, true, "second tap could not finish after a refusal");
  });

  it("does not fill parts already used on the first visit", async () => {
    await Promise.resolve(
      (await partsApi()).pullLineFromWarehouse({
        requestId: "req-1",
        lineId: "line-1",
      }),
    );
    await settled();
    const used = consumePartsOnJob({
      jobId: "job-1",
      locationId: "truck",
      lines: [{ itemId: "cap", qty: 2, movementId: "use-line-1" }],
    });
    assert.equal(used.ok, true);
    await settled();
    const requests = await import("./parts-requests.ts");
    const markUsed = (
      requests as {
        markUsedRequestLinesConsumed?: (jobId: string) => void;
      }
    ).markUsedRequestLinesConsumed;
    markUsed?.("job-1");
    const draftFor = (
      requests as {
        completePartsDraft?: (opts: {
          jobId: string;
          locationId: string;
          visitIndex: number;
        }) => Array<{ itemId: string; qty: number }>;
      }
    ).completePartsDraft;
    assert.equal(typeof draftFor, "function", "complete fill missing");
    const later = draftFor!({
      jobId: "job-1",
      locationId: "truck",
      visitIndex: 2,
    });
    assert.equal(later.length, 0, "used parts filled in on visit 2");

    await boot();
    await Promise.resolve(
      (await partsApi()).pullLineFromWarehouse({
        requestId: "req-1",
        lineId: "line-1",
      }),
    );
    await settled();
    online = false;
    consumePartsOnJob({
      jobId: "job-1",
      locationId: "truck",
      lines: [{ itemId: "cap", qty: 2, movementId: "use-line-1" }],
    });
    online = true;
    const offlineLater = draftFor!({
      jobId: "job-1",
      locationId: "truck",
      visitIndex: 2,
    });
    assert.equal(offlineLater.length, 0, "offline first visit filled in on visit 2");
  });

  it("does not fill another tech's parts after the job moves", async () => {
    await Promise.resolve(
      (await partsApi()).pullLineFromWarehouse({
        requestId: "req-1",
        lineId: "line-1",
      }),
    );
    await settled();
    shop.tables.jobs[0].assignee_id = "mem-other";
    await loadScreenData("/inventory");
    await ensureInventoryHydrated();
    const requests = await import("./parts-requests.ts");
    const draftFor = (
      requests as {
        completePartsDraft?: (opts: {
          jobId: string;
          locationId: string;
          visitIndex: number;
        }) => Array<{ itemId: string; qty: number }>;
      }
    ).completePartsDraft;
    const otherTruck = getInventorySnapshot().locations.find(
      (row) => row.techMemberId === "mem-other",
    );
    assert.equal(typeof draftFor, "function", "complete fill missing");
    const draft = draftFor!({
      jobId: "job-1",
      locationId: otherTruck?.id || "truck-other",
      visitIndex: 1,
    });
    assert.equal(draft.length, 0, "first tech parts filled for the new tech");
  });

  it("suggests a restock only for a part the tech already has", async () => {
    shop.tables.inventory_balances = shop.tables.inventory_balances.map((row) => {
      if (row.location_id === "truck" && row.item_id === "flt") {
        return { ...row, qty: 0 };
      }
      if (row.location_id === "wh" && row.item_id === "flt") {
        return { ...row, qty: 4 };
      }
      return row;
    });
    await reloadInventoryStock();
    const none = suggestTransfers(getInventorySnapshot(), { limit: 20 }).filter(
      (row) => row.toLocationId === "truck" && row.itemId === "flt",
    );
    assert.equal(none.length, 0, "suggested a part the tech has none of");
    shop.tables.inventory_balances = shop.tables.inventory_balances.map((row) =>
      row.location_id === "truck" && row.item_id === "flt"
        ? { ...row, qty: 1 }
        : row,
    );
    await reloadInventoryStock();
    const low = suggestTransfers(getInventorySnapshot(), { limit: 20 }).filter(
      (row) => row.toLocationId === "truck" && row.itemId === "flt",
    );
    assert.ok(low.length > 0, "stopped suggesting a part the tech is low on");
  });

  it("puts a mistaken part back once and clears the job cost", async () => {
    const used = consumePartsOnJob({
      jobId: "job-1",
      locationId: "truck",
      lines: [{ itemId: "cap", qty: 2 }],
    });
    assert.equal(used.ok, true);
    await settled();
    assert.equal(qty(shop, "truck", "cap"), 0);
    const inventory = await import("./inventory.ts");
    const putBack = (
      inventory as {
        putBackJobPart?: (opts: {
          jobId: string;
          movementId: string;
        }) => Promise<{ ok: boolean; reason?: string }>;
      }
    ).putBackJobPart;
    assert.equal(typeof putBack, "function", "put back missing");
    const first = await putBack!({
      jobId: "job-1",
      movementId: used.ok ? used.movementIds[0] : "",
    });
    assert.equal(first.ok, true, first.ok ? "" : first.reason);
    await putBack!({
      jobId: "job-1",
      movementId: used.ok ? used.movementIds[0] : "",
    });
    await settled();
    assert.equal(qty(shop, "truck", "cap"), 2, "put back did not restore once");
    const unbilled = await loadUnbilledPartLines("job-1");
    assert.equal(unbilled.length, 0, "notice still shows the part");
    assert.equal(partsCostForJob("job-1"), 0, "parts cost still counted");
  });
});
