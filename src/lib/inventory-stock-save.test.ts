import assert from "node:assert/strict";
import { register } from "node:module";
import { after, afterEach, beforeEach, describe, it } from "node:test";
import { Window } from "happy-dom";
import {
  adjustStock,
  consumePartsOnJob,
  createPurchaseOrder,
  ensureInventoryHydrated,
  fulfillTransfer,
  getInventoryRefusalMessage,
  getInventorySnapshot,
  getInventorySyncError,
  postCount,
  qtyAt,
  receivePurchaseOrder,
  receiveStock,
  reloadInventoryStock,
  requestTransfer,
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
  loadScreenData,
  resetWorkspace,
  resetWorkspaceSessionForTests,
  setWorkspaceClientForTests,
  workspaceWritesSettled,
} from "./workspace/store.ts";

register(new URL("../../scripts/test-next-hooks.mjs", import.meta.url));
register(new URL("../../scripts/tsx-hooks.mjs", import.meta.url));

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

function createShop() {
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
        price_book_lines: [],
        charges: [],
      },
    ],
    team_members_visible: [
      {
        id: "mem-tech",
        organization_id: ORG,
        full_name: "Terry Tech",
        auth_user_id: "user-review",
      },
    ],
    inventory_locations: [
      {
        id: "wh",
        organization_id: ORG,
        location_type: "warehouse",
        name: "Shop",
        active: true,
      },
      {
        id: "truck",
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
        cost_cents: 1400,
        last_cost_cents: 1400,
        supplier_sku: "JOH-CAP45",
        supplier_id: "sup-1",
        active: true,
      },
      {
        id: "flt",
        organization_id: ORG,
        sku: "FLT-16",
        name: "Filter",
        cost_cents: 450,
        last_cost_cents: 450,
        supplier_sku: "SUP-F1625",
        active: true,
      },
    ],
    inventory_balances: [
      { organization_id: ORG, location_id: "truck", item_id: "cap", qty: 5 },
      { organization_id: ORG, location_id: "truck", item_id: "flt", qty: 0 },
      { organization_id: ORG, location_id: "wh", item_id: "cap", qty: 10 },
      { organization_id: ORG, location_id: "wh", item_id: "flt", qty: 8 },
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
    inventory_purchase_orders: [
      {
        id: "po-1",
        organization_id: ORG,
        po_number: "PO-1041",
        supplier_id: "sup-1",
        status: "ordered",
        location_id: "wh",
        lines: [
          {
            itemId: "cap",
            qtyOrdered: 5,
            qtyReceived: 0,
            unitCostCents: 1400,
            supplierSku: "JOH-CAP45",
          },
        ],
        note: "",
        created_by_name: "Ops",
        received_by_name: "",
      },
    ],
  };
  const failing = new Set<string>();
  const refusing = new Set<string>();
  const login = { role: "owner" };
  const writes: Array<{ table: string; rows: Row[] }> = [];
  let holdOrders: Promise<void> | null = null;
  let releaseOrders: (() => void) | null = null;
  let holdMovements: Promise<void> | null = null;
  let releaseMovements: (() => void) | null = null;
  let movementReadsHeld = 0;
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
          const error = {
            code: "23505",
            message: "duplicate key value violates unique constraint",
          };
          throw error;
        }
      }
    }
    for (const row of incoming) {
      const found = rowsOf(table).find((old) =>
        row.id
          ? old.id === row.id
          : old.item_id === row.item_id && old.location_id === row.location_id,
      );
      if (found) Object.assign(found, row);
      else rowsOf(table).push({ ...row });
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
    const transfer = args.p_transfer as Row | null | undefined;
    const po = args.p_purchase_order as Row | null | undefined;
    const allIds = movements.map((row) => String(row.id));
    const alreadySaved =
      allIds.length > 0 &&
      allIds.every((id) =>
        rowsOf("inventory_movements").some((row) => row.id === id),
      );
    if (count?.id) {
      const saved = rowsOf("inventory_counts").find((row) => row.id === count.id);
      if (!saved) return { data: null, error: { message: "Count not found" } };
      if (saved.status === "posted") {
        const asked = Array.isArray(count.lines) ? (count.lines as Row[]) : [];
        const posted = Array.isArray(saved.lines) ? (saved.lines as Row[]) : [];
        const linesMatch = asked.every((line) =>
          posted.some(
            (row) =>
              String(row.itemId ?? row.item_id) === String(line.itemId ?? line.item_id) &&
              Number(row.countedQty ?? row.counted_qty) ===
                Number(line.countedQty ?? line.counted_qty),
          ),
        );
        const countMoves = rowsOf("inventory_movements").some(
          (row) => row.count_id === count.id,
        );
        if (linesMatch && (countMoves || asked.length > 0)) {
          const balances = rowsOf("inventory_balances").map((row) => ({
            location_id: row.location_id,
            item_id: row.item_id,
            qty: row.qty,
            updated_at: row.updated_at ?? new Date().toISOString(),
          }));
          return { data: balances, error: null };
        }
        return { data: null, error: { message: "Count already posted" } };
      }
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
    if (transfer?.id) {
      const saved = rowsOf("inventory_transfers").find((row) => row.id === transfer.id);
      if (!saved) return { data: null, error: { message: "Transfer not found" } };
      if (saved.status !== "requested") {
        return { data: null, error: { message: "Transfer is not open" } };
      }
    }
    if (po?.id) {
      const order = rowsOf("inventory_purchase_orders").find((row) => row.id === po.id);
      if (!order) {
        return { data: null, error: { message: "Order not found" } };
      }
      if (order.status !== "ordered" && order.status !== "partial") {
        return { data: null, error: { message: "Order is not open for receive" } };
      }
      const current = Array.isArray(order.lines) ? (order.lines as Row[]) : [];
      const asked = Array.isArray(po.lines) ? (po.lines as Row[]) : [];
      if (!alreadySaved) {
        for (const movement of movements) {
          if (String(movement.purchase_order_id ?? "") !== String(po.id)) continue;
          const itemId = String(movement.item_id);
          const saved = current.find(
            (row) => String(row.itemId ?? row.item_id) === itemId,
          );
          const requestLine = asked.find(
            (row) => String(row.itemId ?? row.item_id) === itemId,
          );
          const already = Number(saved?.qtyReceived ?? saved?.qty_received ?? 0);
          const ordered = Number(saved?.qtyOrdered ?? saved?.qty_ordered ?? 0);
          const add = Number(movement.qty) || 0;
          if (add > ordered - already) {
            return {
              data: null,
              error: {
                message: `Cannot receive ${add} — ${ordered - already} remaining`,
              },
            };
          }
          if (saved) {
            saved.qtyReceived = already + add;
            if (requestLine?.unitCostCents != null || requestLine?.unit_cost_cents != null) {
              saved.unitCostCents = Number(
                requestLine.unitCostCents ?? requestLine.unit_cost_cents,
              );
            }
            const sku = String(
              requestLine?.supplierSku ?? requestLine?.supplier_sku ?? "",
            ).trim();
            if (sku) saved.supplierSku = sku;
          }
        }
        const lines = current;
        const allReceived = lines.every(
          (line) =>
            Number(line.qtyReceived ?? 0) >= Number(line.qtyOrdered ?? 0),
        );
        order.lines = lines;
        order.status = allReceived ? "received" : "partial";
      }
    }
    if (!(count?.id)) for (const movement of movements) {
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
        if (delta !== 0) {
          if (found) found.qty = counted;
          else {
            rowsOf("inventory_balances").push({
              organization_id: ORG,
              location_id: locationId,
              item_id: itemId,
              qty: counted,
            });
          }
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
    if (transfer?.id) {
      const saved = rowsOf("inventory_transfers").find((row) => row.id === transfer.id);
      if (saved) Object.assign(saved, transfer, { status: "fulfilled" });
    }
    const costs = Array.isArray(args.p_item_costs)
      ? (args.p_item_costs as Row[])
      : [];
    for (const cost of costs) {
      const item = rowsOf("inventory_items").find((row) => row.id === cost.item_id);
      if (!item) continue;
      if (cost.cost_cents != null) item.cost_cents = cost.cost_cents;
      if (cost.last_cost_cents != null) item.last_cost_cents = cost.last_cost_cents;
      if (cost.last_received_at != null) item.last_received_at = cost.last_received_at;
      if (cost.supplier_id != null) item.supplier_id = cost.supplier_id;
      if (cost.supplier_sku != null) item.supplier_sku = cost.supplier_sku;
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
    const builder: Record<string, unknown> = {};
    const chain = () => builder;
    let orderBy: { column: string; ascending: boolean } | null = null;
    let limitCount = 0;
    for (const name of ["select", "gte", "lte", "or", "neq", "is", "not", "range"]) {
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
    builder.in = (column: string, values: unknown[]) => {
      filters.push((row) => values.map(String).includes(String(row[column] ?? "")));
      return builder;
    };
    builder.upsert = (payload: Row | Row[]) => ((write = payload), builder);
    builder.insert = (payload: Row | Row[]) => ((write = payload), builder);
    builder.update = (payload: Row) => ((patch = payload), builder);
    const execute = () => {
      if (failing.has(table)) return { data: null, error: { message: `${table} failed` } };
      if (write && refusing.has(table)) {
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
    ) => {
      const run = async () => {
        if (write && table === "inventory_purchase_orders" && holdOrders) {
          await holdOrders;
        }
        if (!write && table === "inventory_movements" && holdMovements) {
          movementReadsHeld += 1;
          try {
            await holdMovements;
          } finally {
            movementReadsHeld -= 1;
          }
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
    holdOrderWrites() {
      holdOrders = new Promise((resolve) => {
        releaseOrders = resolve;
      });
    },
    releaseOrderWrites() {
      releaseOrders?.();
      holdOrders = null;
      releaseOrders = null;
    },
    holdMovementReads() {
      holdMovements = new Promise((resolve) => {
        releaseMovements = resolve;
      });
    },
    releaseMovementReads() {
      releaseMovements?.();
      holdMovements = null;
      releaseMovements = null;
    },
    movementReadsWaiting() {
      return movementReadsHeld > 0;
    },
  };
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

function storageKey() {
  return `proflow.inventory.v2:${ORG}`;
}

function snapshotLocal() {
  return window.localStorage.getItem(storageKey());
}

function restoreLocal(raw: string | null) {
  if (raw) window.localStorage.setItem(storageKey(), raw);
}

async function settled() {
  await workspaceWritesSettled();
  await sendQueuedInventoryWrites().catch(() => undefined);
  await new Promise((resolve) => setTimeout(resolve, 40));
}

after(() => {
  setImmediate(() => process.exit(process.exitCode ?? 0));
});

describe("stock save", () => {
  const env = { ...process.env };
  let shop: Shop;

  beforeEach(async () => {
    installBrowser();
    ORG = `org-${(shopCount += 1)}`;
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-test-key";
    resetWorkspace();
    shop = createShop();
    setWorkspaceClientForTests(shop.client as never);
    await ensureWorkspace({ force: true });
    await loadScreenData("/inventory");
    await ensureInventoryHydrated();
  });

  afterEach(async () => {
    await workspaceWritesSettled();
    resetWorkspace();
    invalidatePriceBookHydration();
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
    ORG = `org-${(shopCount += 1)}`;
    shop = createShop();
    shop.login.role = "tech";
    setWorkspaceClientForTests(shop.client as never);
    await ensureWorkspace({ force: true });
    await loadScreenData("/inventory");
    await ensureInventoryHydrated();
  }

  it("keeps both a part use and an older page add", async () => {
    await signInAsTech();
    assert.equal(
      consumePartsOnJob({
        jobId: "job-1",
        locationId: "truck",
        lines: [{ itemId: "cap", qty: 1 }],
      }).ok,
      true,
    );
    await until(() => qty(shop, "truck", "cap") === 4, "use not saved");
    const older = snapshotLocal();
    shop.login.role = "owner";
    restoreLocal(
      JSON.stringify({
        ...JSON.parse(older || "{}"),
        balances: [
          { locationId: "truck", itemId: "cap", qty: 5, updatedAt: today },
          { locationId: "truck", itemId: "flt", qty: 0, updatedAt: today },
          { locationId: "wh", itemId: "cap", qty: 10, updatedAt: today },
          { locationId: "wh", itemId: "flt", qty: 8, updatedAt: today },
        ],
      }),
    );
    shop.login.role = "owner";
    resetWorkspace();
    setWorkspaceClientForTests(shop.client as never);
    await ensureWorkspace({ force: true });
    restoreLocal(
      JSON.stringify({
        ...getInventorySnapshot(),
        balances: getInventorySnapshot().balances.map((row) =>
          row.locationId === "truck" && row.itemId === "cap"
            ? { ...row, qty: 5 }
            : row,
        ),
      }),
    );
    assert.equal(
      adjustStock({
        itemId: "cap",
        locationId: "truck",
        delta: 5,
        note: "Restock",
      }).ok,
      true,
    );
    await settled();
    assert.equal(qty(shop, "truck", "cap"), 9);
  });

  it("keeps a later load when another page uses a different part", async () => {
    const older = snapshotLocal();
    shop.tables.inventory_balances.find(
      (row) => row.location_id === "truck" && row.item_id === "flt",
    )!.qty = 6;
    restoreLocal(older);
    await signInAsTechKeepShop();
    restoreLocal(older);
    assert.equal(
      consumePartsOnJob({
        jobId: "job-1",
        locationId: "truck",
        lines: [{ itemId: "cap", qty: 1 }],
      }).ok,
      true,
    );
    await settled();
    assert.equal(qty(shop, "truck", "flt"), 6);
    assert.equal(qty(shop, "truck", "cap"), 4);
  });

  it("adds two older page receives onto the same starting stock", async () => {
    const older = snapshotLocal();
    assert.equal(
      receiveStock({ itemId: "cap", toLocationId: "wh", qty: 5 }).ok,
      true,
    );
    await until(() => qty(shop, "wh", "cap") === 15, "first receive not saved");
    restoreLocal(older);
    assert.equal(
      receiveStock({ itemId: "cap", toLocationId: "wh", qty: 3 }).ok,
      true,
    );
    await settled();
    assert.equal(qty(shop, "wh", "cap"), 18);
  });

  it("applies an offline use on top of stock added while away", async () => {
    await signInAsTech();
    online = false;
    assert.equal(
      consumePartsOnJob({
        jobId: "job-1",
        locationId: "truck",
        lines: [{ itemId: "cap", qty: 1 }],
      }).ok,
      true,
    );
    shop.tables.inventory_balances.find(
      (row) => row.location_id === "truck" && row.item_id === "cap",
    )!.qty = 10;
    online = true;
    window.dispatchEvent(new Event("online"));
    await until(() => qty(shop, "truck", "cap") === 9, "offline use not applied on reconnect");
  });

  it("changes stock once when the same movement is sent twice", async () => {
    assert.equal(
      receiveStock({ itemId: "cap", toLocationId: "wh", qty: 5 }).ok,
      true,
    );
    await until(() => qty(shop, "wh", "cap") === 15, "receive not saved");
    const movement = shop.tables.inventory_movements[0];
    assert.ok(movement);
    // A later save already moved the stored total. Sending this movement
    // again must not write the page total back over that later number.
    shop.tables.inventory_balances.find(
      (row) => row.location_id === "wh" && row.item_id === "cap",
    )!.qty = 20;
    window.localStorage.setItem(
      `jobsflow.inventory-pending-patches.v2.${ORG}.user-review`,
      JSON.stringify([{ movements: [movementFromShop(movement)] }]),
    );
    await sendQueuedInventoryWrites();
    await settled();
    assert.equal(qty(shop, "wh", "cap"), 20);
    assert.equal(
      shop.tables.inventory_movements.filter((row) => row.id === movement.id).length,
      1,
    );
  });

  it("receives an order once when two devices send it", async () => {
    const older = snapshotLocal();
    assert.equal(
      receivePurchaseOrder({
        poId: "po-1",
        lines: [{ itemId: "cap", qty: 5, unitCostCents: 1500 }],
      }).ok,
      true,
    );
    await until(
      () =>
        Number(
          (shop.tables.inventory_purchase_orders[0].lines as Row[])[0].qtyReceived,
        ) === 5,
      "first receive not saved",
    );
    const afterFirst = qty(shop, "wh", "cap");
    const history = shop.tables.inventory_movements.length;
    restoreLocal(older);
    const second = receivePurchaseOrder({
      poId: "po-1",
      lines: [{ itemId: "cap", qty: 5, unitCostCents: 1500 }],
    });
    await settled();
    assert.equal(qty(shop, "wh", "cap"), afterFirst);
    assert.equal(shop.tables.inventory_movements.length, history);
    const message =
      second.ok === false
        ? second.reason
        : getInventoryRefusalMessage() || "";
    assert.match(message, /refus|remain|already|received|open/i);
  });

  it("keeps a newer cost and supplier SKU after a stock move from an older page", async () => {
    const older = snapshotLocal();
    const item = shop.tables.inventory_items.find((row) => row.id === "cap")!;
    item.cost_cents = 2200;
    item.last_cost_cents = 2200;
    item.supplier_sku = "NEW-SKU";
    restoreLocal(older);
    assert.equal(
      adjustStock({
        itemId: "cap",
        locationId: "wh",
        delta: 1,
        note: "Found one",
      }).ok,
      true,
    );
    await settled();
    assert.equal(item.cost_cents, 2200);
    assert.equal(item.supplier_sku, "NEW-SKU");
  });

  it("posts typed count lines and leaves the others alone", async () => {
    const started = startCount({ locationId: "wh", itemIds: ["cap", "flt"] });
    assert.equal(started.ok, true);
    const countId = started.ok ? started.state.counts[0].id : "";
    await settled();
    assert.equal(updateCountLine(countId, "cap", 7).ok, true);
    shop.tables.inventory_balances.find(
      (row) => row.location_id === "wh" && row.item_id === "flt",
    )!.qty = 12;
    shop.tables.inventory_balances.find(
      (row) => row.location_id === "wh" && row.item_id === "cap",
    )!.qty = 9;
    assert.equal((await postCount(countId)).ok, true);
    await settled();
    assert.equal(qty(shop, "wh", "cap"), 7);
    assert.equal(qty(shop, "wh", "flt"), 12);
  });

  it("saves two orders created at once with different numbers", async () => {
    const older = snapshotLocal();
    const first = await Promise.resolve(
      createPurchaseOrder({
        supplierId: "sup-1",
        locationId: "wh",
        lines: [
          {
            itemId: "flt",
            qtyOrdered: 2,
            unitCostCents: 450,
            supplierSku: "SUP-F1625",
          },
        ],
      }),
    );
    assert.equal(first.ok, true);
    await until(
      () => shop.tables.inventory_purchase_orders.length === 2,
      "first order not saved",
    );
    restoreLocal(older);
    const second = await Promise.resolve(
      createPurchaseOrder({
        supplierId: "sup-1",
        locationId: "wh",
        lines: [
          {
            itemId: "cap",
            qtyOrdered: 1,
            unitCostCents: 1400,
            supplierSku: "JOH-CAP45",
          },
        ],
      }),
    );
    assert.equal(second.ok, true);
    await until(
      () => shop.tables.inventory_purchase_orders.length === 3,
      "second order not saved",
    );
    const numbers = shop.tables.inventory_purchase_orders.map((row) => row.po_number);
    assert.equal(new Set(numbers).size, numbers.length);
  });

  it("sends the next change after one is refused and reloads stock", async () => {
    shop.refusing.add("inventory_balances");
    shop.refusing.add("save_inventory_stock");
    assert.equal(
      adjustStock({
        itemId: "cap",
        locationId: "wh",
        delta: 1,
        note: "First",
      }).ok,
      true,
    );
    await until(
      () => Boolean(getInventoryRefusalMessage()),
      "refusal not reported",
    );
    shop.refusing.clear();
    assert.equal(
      adjustStock({
        itemId: "flt",
        locationId: "wh",
        delta: 2,
        note: "Second",
      }).ok,
      true,
    );
    await until(() => qty(shop, "wh", "flt") === 10, "next change not saved");
    await until(
      () => qtyAt(getInventorySnapshot(), "wh", "cap") === 10,
      "stock not reloaded after refusal",
    );
  });

  async function signInAsTechKeepShop() {
    shop.login.role = "tech";
    resetWorkspace();
    setWorkspaceClientForTests(shop.client as never);
    await ensureWorkspace({ force: true });
    await loadScreenData("/inventory");
  }

  function rememberMovements(count: number, prefix: string, startQty: number) {
    const rows = [];
    for (let index = 0; index < count; index += 1) {
      const created = new Date(Date.UTC(2026, 0, 1, 0, 0, index)).toISOString();
      const row = {
        id: `${prefix}-${index}`,
        organization_id: ORG,
        movement_type: "receive",
        item_id: "cap",
        from_location_id: null,
        to_location_id: "wh",
        qty: 1,
        actor_name: "Ops",
        note: "",
        shortage_reason: "",
        created_at: created,
      };
      shop.tables.inventory_movements.push(row);
      rows.push(movementFromShop(row));
    }
    const balance = shop.tables.inventory_balances.find(
      (row) => row.location_id === "wh" && row.item_id === "cap",
    )!;
    balance.qty = startQty;
    const raw = snapshotLocal();
    const local = raw ? JSON.parse(raw) : getInventorySnapshot();
    local.movements = [...rows].reverse().concat(local.movements ?? []);
    local.balances = (local.balances ?? []).map((row: { locationId: string; itemId: string; qty: number }) =>
      row.locationId === "wh" && row.itemId === "cap" ? { ...row, qty: startQty } : row,
    );
    restoreLocal(JSON.stringify(local));
  }

  it("keeps on-hand stock equal to the database after a long history reload", async () => {
    rememberMovements(600, "old", 610);
    await reloadInventoryStock();
    for (let step = 0; step < 3; step += 1) {
      assert.equal(
        receiveStock({ itemId: "cap", toLocationId: "wh", qty: 1 }).ok,
        true,
      );
    }
    await settled();
    await reloadInventoryStock();
    assert.equal(qty(shop, "wh", "cap"), 613);
    assert.equal(qtyAt(getInventorySnapshot(), "wh", "cap"), 613);
  });

  it("keeps on-hand stock equal after newer movements arrive", async () => {
    rememberMovements(600, "old", 610);
    rememberMovements(300, "new", 910);
    await reloadInventoryStock();
    assert.equal(qty(shop, "wh", "cap"), 910);
    assert.equal(qtyAt(getInventorySnapshot(), "wh", "cap"), 910);
  });

  it("keeps a draft count and its typed numbers after a reload", async () => {
    const started = startCount({ locationId: "wh", itemIds: ["cap"] });
    assert.equal(started.ok, true);
    const countId = started.ok ? started.state.counts[0].id : "";
    await until(
      () => shop.tables.inventory_counts.some((row) => row.id === countId),
      "draft count not saved",
    );
    assert.equal(updateCountLine(countId, "cap", 4).ok, true);
    await reloadInventoryStock();
    const draft = getInventorySnapshot().counts.find((row) => row.id === countId);
    assert.equal(draft?.status, "draft");
    assert.equal(draft?.lines[0]?.countedQty, 4);
  });

  it("keeps a newer cost and supplier SKU after a plain receive from an older page", async () => {
    await loadScreenData("/inventory");
    await ensurePriceBookHydrated();
    const scope = globalThis as typeof globalThis & Record<string, unknown>;
    scope.__jobsflowTestNav = { pathname: "/inventory", search: "tab=catalog" };
    const [React, { createRoot }, { InventoryPage }] = await Promise.all([
      import("react"),
      import("react-dom/client"),
      import("../components/inventory/InventoryPage.tsx"),
    ]);
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    root.render(React.createElement(InventoryPage));
    await until(
      () => (host.textContent ?? "").includes("Capacitor"),
      "inventory page missing",
    );
    await settled();
    const item = shop.tables.inventory_items.find((row) => row.id === "cap")!;
    item.cost_cents = 2200;
    item.last_cost_cents = 2200;
    item.supplier_sku = "NEW-SKU";
    await until(
      () =>
        [...host.querySelectorAll("button")].some((row) =>
          row.textContent?.includes("More"),
        ),
      "more menu missing",
    );
    [...host.querySelectorAll("button")]
      .find((row) => row.textContent?.includes("More"))!
      .click();
    await until(
      () =>
        [...host.querySelectorAll("button")].some((row) =>
          row.textContent?.includes("Receive without an order"),
        ),
      "receive action missing",
    );
    [...host.querySelectorAll("button")]
      .find((row) => row.textContent?.includes("Receive without an order"))!
      .click();
    await until(() => Boolean(host.querySelector("[role=dialog]")), "receive sheet missing");
    const dialog = host.querySelector("[role=dialog]")!;
    const part = dialog.querySelector("select") as HTMLSelectElement;
    part.value = "cap";
    part.dispatchEvent(new Event("change", { bubbles: true }));
    [...dialog.querySelectorAll("button")]
      .find((row) => row.textContent?.trim() === "Receive")!
      .click();
    await until(() => qty(shop, "wh", "cap") === 11, "receive not saved");
    await settled();
    assert.equal(item.cost_cents, 2200);
    assert.equal(item.last_cost_cents, 2200);
    assert.equal(item.supplier_sku, "NEW-SKU");
    root.unmount();
  });

  it("uses the shop's next free order number when this page is behind", async () => {
    for (const number of ["PO-1042", "PO-1043", "PO-1044"]) {
      shop.tables.inventory_purchase_orders.push({
        id: `po-${number}`,
        organization_id: ORG,
        po_number: number,
        supplier_id: "sup-1",
        status: "ordered",
        location_id: "wh",
        lines: [],
        note: "",
      });
    }
    const created = await createPurchaseOrder({
      supplierId: "sup-1",
      locationId: "wh",
      lines: [
        {
          itemId: "flt",
          qtyOrdered: 1,
          unitCostCents: 450,
          supplierSku: "SUP-F1625",
        },
      ],
    });
    assert.equal(created.ok, true);
    const saved = shop.tables.inventory_purchase_orders.find(
      (row) => row.id !== "po-1" && !String(row.id).startsWith("po-PO-"),
    );
    assert.equal(saved?.po_number, "PO-1045");
  });

  it("adds an order to this page only after it saves", async () => {
    shop.holdOrderWrites();
    const pending = createPurchaseOrder({
      supplierId: "sup-1",
      locationId: "wh",
      lines: [
        {
          itemId: "flt",
          qtyOrdered: 1,
          unitCostCents: 450,
          supplierSku: "SUP-F1625",
        },
      ],
    });
    await new Promise((resolve) => setTimeout(resolve, 30));
    assert.equal(
      getInventorySnapshot().purchaseOrders.some((row) => row.poNumber === "PO-1042"),
      false,
    );
    shop.releaseOrderWrites();
    const created = await pending;
    assert.equal(created.ok, true);
    assert.equal(
      getInventorySnapshot().purchaseOrders.some((row) => row.poNumber === "PO-1042"),
      true,
    );
  });

  it("keeps a plain message when an order number cannot be saved", async () => {
    const original = shop.client.from;
    shop.client.from = (table: string) => {
      const builder = original(table) as Record<string, unknown>;
      if (table !== "inventory_purchase_orders") return builder;
      const upsert = builder.upsert as (payload: unknown) => unknown;
      builder.upsert = (payload: unknown) => {
        upsert(payload);
        builder.then = (
          resolve: (value: unknown) => unknown,
          reject?: (reason: unknown) => unknown,
        ) =>
          Promise.resolve({
            data: null,
            error: {
              code: "23505",
              message: "duplicate key value violates unique constraint inventory_purchase_orders_org_number",
            },
          }).then(resolve, reject);
        return builder;
      };
      return builder;
    };
    const created = await createPurchaseOrder({
      supplierId: "sup-1",
      locationId: "wh",
      lines: [
        {
          itemId: "flt",
          qtyOrdered: 1,
          unitCostCents: 450,
          supplierSku: "SUP-F1625",
        },
      ],
    });
    assert.equal(created.ok, false);
    const reason = created.ok ? "" : created.reason;
    assert.doesNotMatch(reason, /duplicate key|unique constraint|23505/i);
    assert.match(reason, /order/i);
    assert.equal(
      getInventorySnapshot().purchaseOrders.some((row) => row.id !== "po-1"),
      false,
    );
  });

  it("creates one order when save is clicked twice", async () => {
    await ensurePriceBookHydrated();
    const scope = globalThis as typeof globalThis & Record<string, unknown>;
    scope.__jobsflowTestNav = { pathname: "/inventory", search: "tab=orders" };
    const [React, { createRoot }, { InventoryPage }] = await Promise.all([
      import("react"),
      import("react-dom/client"),
      import("../components/inventory/InventoryPage.tsx"),
    ]);
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    root.render(React.createElement(InventoryPage));
    await until(
      () =>
        [...host.querySelectorAll("button")].some((row) =>
          row.textContent?.includes("New order"),
        ),
      "new order missing",
    );
    [...host.querySelectorAll("button")]
      .find((row) => row.textContent?.includes("New order"))!
      .click();
    await until(() => Boolean(host.querySelector("[role=dialog]")), "order sheet missing");
    const search = host.querySelector(
      '[role=dialog] input[placeholder="Scan or search catalog…"]',
    ) as HTMLInputElement;
    Object.getOwnPropertyDescriptor(
      browserWindow!.HTMLInputElement.prototype,
      "value",
    )?.set?.call(search, "FLT-16");
    search.dispatchEvent(new Event("input", { bubbles: true }));
    await until(
      () =>
        [...host.querySelectorAll("[role=dialog] button")].some((row) =>
          row.textContent?.includes("FLT-16"),
        ),
      "part choice missing",
    );
    [...host.querySelectorAll("[role=dialog] button")]
      .find((row) => row.textContent?.includes("FLT-16"))!
      .click();
    await until(
      () =>
        !(host.querySelector("[role=dialog]")?.textContent ?? "").includes(
          "Add lines from search",
        ),
      "order line missing",
    );
    shop.holdOrderWrites();
    const create = [...host.querySelectorAll("[role=dialog] button")].find(
      (row) => row.textContent?.trim() === "Create PO",
    ) as HTMLButtonElement | undefined;
    assert.ok(create);
    assert.equal(create.disabled, false);
    create.click();
    create.click();
    shop.releaseOrderWrites();
    await until(
      () => shop.tables.inventory_purchase_orders.length >= 2,
      "order not saved",
    );
    await settled();
    assert.equal(shop.tables.inventory_purchase_orders.length, 2);
    root.unmount();
  });

  it("accepts the same order receive, transfer, and count when sent twice", async () => {
    assert.equal(
      receivePurchaseOrder({
        poId: "po-1",
        lines: [{ itemId: "cap", qty: 5, unitCostCents: 1400, supplierSku: "JOH-CAP45" }],
      }).ok,
      true,
    );
    await settled();
    const order = shop.tables.inventory_purchase_orders.find((row) => row.id === "po-1")!;
    const orderMoves = shop.tables.inventory_movements.filter(
      (row) => row.purchase_order_id === "po-1",
    );
    const orderAgain = await shop.client.rpc("save_inventory_stock", {
      p_movements: orderMoves,
      p_purchase_order: order,
      p_item_costs: [],
    });
    assert.equal(orderAgain.error, null);
    assert.equal(qty(shop, "wh", "cap"), 15);

    assert.equal(
      requestTransfer({
        fromLocationId: "wh",
        toLocationId: "truck",
        lines: [{ itemId: "flt", qty: 1 }],
      }).ok,
      true,
    );
    await settled();
    const transferId = String(shop.tables.inventory_transfers[0]?.id ?? "");
    assert.equal(fulfillTransfer(transferId).ok, true);
    await settled();
    const transfer = shop.tables.inventory_transfers.find((row) => row.id === transferId)!;
    const transferMoves = shop.tables.inventory_movements.filter(
      (row) => row.transfer_id === transferId,
    );
    const transferAgain = await shop.client.rpc("save_inventory_stock", {
      p_movements: transferMoves,
      p_transfer: transfer,
      p_item_costs: [],
    });
    assert.equal(transferAgain.error, null);
    assert.equal(qty(shop, "truck", "flt"), 1);

    const started = startCount({ locationId: "wh", itemIds: ["flt"] });
    assert.equal(started.ok, true);
    const countId = started.ok ? started.state.counts[0].id : "";
    await until(
      () => shop.tables.inventory_counts.some((row) => row.id === countId),
      "count not saved",
    );
    assert.equal(updateCountLine(countId, "flt", 3).ok, true);
    assert.equal((await postCount(countId)).ok, true);
    await settled();
    const count = shop.tables.inventory_counts.find((row) => row.id === countId)!;
    const countMoves = shop.tables.inventory_movements.filter(
      (row) => row.count_id === countId,
    );
    const countAgain = await shop.client.rpc("save_inventory_stock", {
      p_movements: countMoves,
      p_count: count,
      p_item_costs: [],
    });
    assert.equal(countAgain.error, null);
    assert.equal(qty(shop, "wh", "flt"), 3);

    const otherReceive = await shop.client.rpc("save_inventory_stock", {
      p_movements: [
        {
          id: "other-receive",
          organization_id: ORG,
          movement_type: "receive",
          item_id: "cap",
          to_location_id: "wh",
          qty: 1,
          purchase_order_id: "po-1",
        },
      ],
      p_purchase_order: order,
      p_item_costs: [],
    });
    assert.ok(otherReceive.error);
    assert.equal(qty(shop, "wh", "cap"), 15);
  });

  it("saves the received cost on the order line", async () => {
    const order = shop.tables.inventory_purchase_orders.find((row) => row.id === "po-1")!;
    (order.lines as Array<Record<string, unknown>>)[0].unitCostCents = 4000;
    await reloadInventoryStock();
    assert.equal(
      receivePurchaseOrder({
        poId: "po-1",
        lines: [{ itemId: "cap", qty: 2, unitCostCents: 5500, supplierSku: "NEW-LINE" }],
      }).ok,
      true,
    );
    await settled();
    await reloadInventoryStock();
    const line = (
      shop.tables.inventory_purchase_orders.find((row) => row.id === "po-1")!
        .lines as Array<Record<string, unknown>>
    )[0];
    assert.equal(Number(line.qtyReceived ?? line.qty_received), 2);
    assert.equal(Number(line.qtyOrdered ?? line.qty_ordered), 5);
    assert.equal(Number(line.unitCostCents ?? line.unit_cost_cents), 5500);
    const shown = getInventorySnapshot().purchaseOrders.find((row) => row.id === "po-1");
    assert.equal(shown?.lines[0]?.qtyReceived, 2);
    assert.equal(shown?.lines[0]?.qtyOrdered, 5);
    assert.equal(shown?.lines[0]?.unitCostCents, 5500);
  });

  it("keeps a typed cost and supplier SKU when the window is focused", async () => {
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
        [...host.querySelectorAll("button")].some((row) => row.textContent?.trim() === "Edit"),
      "edit missing",
    );
    [...host.querySelectorAll("button")]
      .find((row) => row.textContent?.trim() === "Edit")!
      .click();
    await until(
      () =>
        [...host.querySelectorAll("label")].some((row) =>
          row.textContent?.includes("Supplier SKU"),
        ),
      "edit form missing",
    );
    const sku = [...host.querySelectorAll("label")]
      .find((row) => row.textContent?.includes("Supplier SKU"))!
      .querySelector("input") as HTMLInputElement;
    const cost = [...host.querySelectorAll("label")]
      .find((row) => row.textContent?.includes("Cost (USD)"))!
      .querySelector("input") as HTMLInputElement;
    const setValue = Object.getOwnPropertyDescriptor(
      browserWindow!.HTMLInputElement.prototype,
      "value",
    )?.set;
    setValue?.call(sku, "TYPED-SKU");
    sku.dispatchEvent(new Event("input", { bubbles: true }));
    setValue?.call(cost, "19.50");
    cost.dispatchEvent(new Event("input", { bubbles: true }));
    await until(() => sku.value === "TYPED-SKU" && cost.value === "19.50", "typed values missing");
    window.dispatchEvent(new Event("focus"));
    await settled();
    await reloadInventoryStock();
    assert.equal(sku.value, "TYPED-SKU");
    assert.equal(cost.value, "19.50");
    root.unmount();
  });

  it("keeps a refused message after a later save until it is dismissed", async () => {
    await ensurePriceBookHydrated();
    const scope = globalThis as typeof globalThis & Record<string, unknown>;
    scope.__jobsflowTestNav = { pathname: "/inventory", search: "tab=catalog" };
    const [React, { createRoot }, { InventoryPage }] = await Promise.all([
      import("react"),
      import("react-dom/client"),
      import("../components/inventory/InventoryPage.tsx"),
    ]);
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    root.render(React.createElement(InventoryPage));
    await until(() => Boolean(host.querySelector(".inventory-page")), "inventory page missing");
    shop.refusing.add("save_inventory_stock");
    shop.refusing.add("inventory_balances");
    assert.equal(
      adjustStock({ itemId: "cap", locationId: "wh", delta: 1, note: "First" }).ok,
      true,
    );
    await until(() => Boolean(getInventoryRefusalMessage()), "refusal not reported");
    shop.refusing.clear();
    assert.equal(
      adjustStock({ itemId: "flt", locationId: "wh", delta: 1, note: "Second" }).ok,
      true,
    );
    await until(() => qty(shop, "wh", "flt") === 9, "later save missing");
    await until(
      () => (host.textContent ?? "").includes("A stock change was refused"),
      "refusal hidden after a later save",
    );
    assert.doesNotMatch(host.textContent ?? "", /row-level security/);
    [...host.querySelectorAll("button")]
      .find((row) => row.textContent?.trim() === "Dismiss")!
      .click();
    await until(
      () => !(host.textContent ?? "").includes("A stock change was refused"),
      "refusal still shown after dismiss",
    );
    root.unmount();
  });

  it("clears a reload error after the next good reload", async () => {
    shop.failing.add("inventory_balances");
    await reloadInventoryStock();
    assert.ok(getInventorySyncError());
    shop.failing.clear();
    await reloadInventoryStock();
    assert.equal(getInventorySyncError(), null);
  });

  it("keeps the new stock after a slow reload", async () => {
    shop.holdMovementReads();
    const pending = reloadInventoryStock();
    try {
      await until(() => shop.movementReadsWaiting(), "reload did not start");
      assert.equal(
        receiveStock({ itemId: "cap", toLocationId: "wh", qty: 5 }).ok,
        true,
      );
      await until(() => qty(shop, "wh", "cap") === 15, "receive not saved");
      shop.releaseMovementReads();
      await pending;
      assert.equal(qtyAt(getInventorySnapshot(), "wh", "cap"), 15);
    } finally {
      shop.releaseMovementReads();
    }
  });

  it("keeps the new stock when queued work is sent as the page opens", async () => {
    resetWorkspaceSessionForTests();
    ORG = `org-${(shopCount += 1)}`;
    shop = createShop();
    shop.holdMovementReads();
    setWorkspaceClientForTests(shop.client as never);
    await ensureWorkspace({ force: true });
    await new Promise((resolve) => setTimeout(resolve, 30));
    window.localStorage.setItem(
      `jobsflow.inventory-pending-patches.v2.${ORG}.user-review`,
      JSON.stringify([
        {
          movements: [
            {
              id: "mov-queued-receive",
              movementType: "receive",
              itemId: "cap",
              fromLocationId: null,
              toLocationId: "wh",
              qty: 5,
              jobId: null,
              transferId: null,
              countId: null,
              purchaseOrderId: null,
              actorName: "Ops",
              note: "",
              shortageReason: "",
              createdAt: new Date().toISOString(),
            },
          ],
        },
      ]),
    );
    window.localStorage.setItem(
      `jobsflow.inventory-dirty.v2.${ORG}.user-review`,
      "1",
    );
    const opening = ensureInventoryHydrated();
    try {
      await until(() => shop.movementReadsWaiting(), "page open did not start");
      await sendQueuedInventoryWrites();
      await until(() => qty(shop, "wh", "cap") === 15, "queued receive not saved");
      shop.releaseMovementReads();
      await opening;
      assert.equal(qtyAt(getInventorySnapshot(), "wh", "cap"), 15);
    } finally {
      shop.releaseMovementReads();
    }
  });

  it("reloads stock when a part page opens", async () => {
    await ensurePriceBookHydrated();
    const balance = shop.tables.inventory_balances.find(
      (row) => row.location_id === "wh" && row.item_id === "cap",
    )!;
    balance.qty = 18;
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
      () => (host.textContent ?? "").includes("18 ea"),
      "part page did not reload stock",
    );
    root.unmount();
  });
});

function movementFromShop(row: Row) {
  return {
    id: String(row.id),
    movementType: row.movement_type ?? "receive",
    itemId: String(row.item_id),
    fromLocationId: row.from_location_id ? String(row.from_location_id) : null,
    toLocationId: row.to_location_id ? String(row.to_location_id) : null,
    qty: Number(row.qty),
    jobId: row.job_id ? String(row.job_id) : null,
    transferId: row.transfer_id ? String(row.transfer_id) : null,
    countId: row.count_id ? String(row.count_id) : null,
    purchaseOrderId: row.purchase_order_id ? String(row.purchase_order_id) : null,
    actorName: String(row.actor_name ?? ""),
    note: String(row.note ?? ""),
    shortageReason: String(row.shortage_reason ?? ""),
    createdAt: String(row.created_at ?? new Date().toISOString()),
  };
}
