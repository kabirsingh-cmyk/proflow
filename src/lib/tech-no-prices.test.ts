import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, afterEach, before, describe, it } from "node:test";
import { loadOrgPriceBookItems } from "./ai/load-org-price-book.ts";
import {
  can,
  capabilityForPath,
  isFieldTech,
  MEMBERSHIP_ROLES,
} from "./permissions.ts";
import {
  createPartsRequest,
  draftQuoteForRequest,
  requestToRow,
} from "./parts-requests.ts";
import { getInventorySnapshot, receivePurchaseOrder } from "./inventory.ts";
import { convertQuoteToJob, emptyQuote, quoteTotalCents } from "./quotes.ts";
import { getJob, upsertJob } from "./schedule.ts";
import { jobFromRow } from "./workspace/mappers.ts";
import { techJobRow } from "./workspace/price-free.ts";
import { readTable } from "./workspace/price-free.ts";
import {
  getWorkspaceState,
  resetWorkspaceSessionForTests,
  setWorkspaceStateForTests,
} from "./workspace/store.ts";

const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), "utf8");
const migration = read(
  "../../supabase/migrations/20270124010000_tech_no_prices.sql",
);

const MONEY_TABLES = [
  "customers",
  "inventory_items",
  "jobs",
  "organizations",
  "price_book_items",
  "quotes",
  "timesheet_entries",
];

describe("which table each role reads", () => {
  it("sends techs to the copy without prices", () => {
    for (const table of MONEY_TABLES) {
      assert.equal(readTable(table, "tech"), `${table}_no_prices`);
      assert.match(
        migration,
        new RegExp(`create (or replace )?view public\\.${table}_no_prices\\b`),
      );
    }
    assert.equal(readTable("sites", "tech"), "sites");
  });

  it("leaves owner, admin and office on the full tables", () => {
    for (const role of MEMBERSHIP_ROLES.filter((r) => !isFieldTech(r))) {
      for (const table of MONEY_TABLES) {
        assert.equal(readTable(table, role), table, `${role} ${table}`);
      }
    }
  });
});

describe("pages that show prices", () => {
  it("are closed to techs and open to everyone else", () => {
    for (const path of [
      "/invoices",
      "/jobs/new",
      "/payments",
      "/price-book",
      "/quotes/new",
      "/sales",
    ]) {
      const capability = capabilityForPath(path);
      assert.ok(capability, path);
      for (const role of MEMBERSHIP_ROLES) {
        assert.equal(can(role, capability), role !== "tech", `${role} ${path}`);
      }
    }
  });
});

describe("visit charges without amounts", () => {
  it("read as 0 for a tech and keep their amount for the office", () => {
    const row = {
      id: "job-1",
      kind: "job",
      charges: [
        { id: "chg-1", label: "Capacitor", kind: "charge", priceBookItemId: "p1" },
        { id: "chg-2", label: "Labor", kind: "charge", amountCents: 12500 },
      ],
    };
    assert.deepEqual(
      jobFromRow(row).charges.map((charge) => charge.amountCents),
      [0, 12500],
    );
  });
});

describe("voice wrap-up price book", () => {
  function fakeClient(row: Record<string, unknown>) {
    const seen: { table: string; columns: string }[] = [];
    const query: Record<string, unknown> = {};
    query.eq = () => query;
    query.order = () => query;
    query.limit = async () => ({ data: [row], error: null });
    return {
      seen,
      from: (table: string) => ({
        select: (columns: string) => {
          seen.push({ table, columns });
          return query;
        },
      }),
    };
  }
  const row = { id: "p1", name: "Capacitor", item_type: "part", archived: false };

  it("never asks for a price for a tech", async () => {
    const sb = fakeClient(row);
    const book = await loadOrgPriceBookItems(sb as never, "org-1", "tech");
    assert.equal(sb.seen[0].table, "price_book_items_no_prices");
    assert.doesNotMatch(sb.seen[0].columns, /cents/);
    assert.ok(book.ok);
    assert.deepEqual(
      book.items.map((item) => [item.name, item.unitCents]),
      [["Capacitor", 0]],
    );
  });

  it("still gives the office real prices", async () => {
    const sb = fakeClient({ ...row, unit_cents: 18900 });
    const book = await loadOrgPriceBookItems(sb as never, "org-1", "office");
    assert.equal(sb.seen[0].table, "price_book_items");
    assert.ok(book.ok);
    assert.equal(book.items[0].unitCents, 18900);
  });
});

describe("parts requests", () => {
  before(() => {
    const saved = new Map<string, string>();
    const storage = {
      getItem: (key: string) => saved.get(key) ?? null,
      setItem: (key: string, value: string) => void saved.set(key, value),
      removeItem: (key: string) => void saved.delete(key),
    };
    Object.assign(globalThis, {
      window: Object.assign(new EventTarget(), {
        localStorage: storage,
        sessionStorage: storage,
      }),
    });
  });
  after(() => {
    Reflect.deleteProperty(globalThis, "window");
  });
  afterEach(() => resetWorkspaceSessionForTests());

  function requestAs(role: "tech" | "office", jobId: string) {
    setWorkspaceStateForTests({ ready: true, membershipRole: role });
    upsertJob(jobFromRow({ id: jobId, kind: "job", title: "No cooling", customer_id: "cus-chen" }), {
      skipFlow: true,
    });
    const result = createPartsRequest({
      jobId,
      problemNotes: "Bad capacitor",
      lines: [{ itemId: "item-capacitor", freeTextName: "", qty: 1 }],
    });
    assert.ok(result.ok, result.ok ? "" : result.reason);
    return result.request!;
  }

  it("from a tech carry no quote until the office drafts it", () => {
    const request = requestAs("tech", "job-tech-request");
    assert.equal(request.quoteId, null);
    assert.equal(getJob("job-tech-request")?.partsRequestId, request.id);

    setWorkspaceStateForTests({ membershipRole: "office" });
    const quoted = draftQuoteForRequest(request.id);
    assert.ok(quoted.ok);
    const quote = getWorkspaceState().quotes.find(
      (row) => row.id === quoted.request?.quoteId,
    );
    assert.ok(quote);
    assert.ok(quoteTotalCents(quote) > 0);
  });

  it("saved by a tech leave the office's quote link alone", () => {
    const request = requestAs("tech", "job-tech-stale");
    assert.ok(!("quote_id" in requestToRow(request, "org-1", "tech")));
    assert.ok("quote_id" in requestToRow(request, "org-1", "office"));
    const row = { id: "job-1", status: "done", parts_quote_id: null };
    assert.deepEqual(techJobRow(row), { id: "job-1", status: "done" });
  });

  it("from the office are quoted straight away", () => {
    assert.ok(requestAs("office", "job-office-request").quoteId);
  });
});

describe("text techs can read", () => {
  before(() => {
    const saved = new Map<string, string>();
    const storage = {
      getItem: (key: string) => saved.get(key) ?? null,
      setItem: (key: string, value: string) => void saved.set(key, value),
      removeItem: (key: string) => void saved.delete(key),
    };
    Object.assign(globalThis, {
      window: Object.assign(new EventTarget(), {
        localStorage: storage,
        sessionStorage: storage,
      }),
    });
  });
  after(() => {
    Reflect.deleteProperty(globalThis, "window");
  });
  afterEach(() => resetWorkspaceSessionForTests());

  it("has no price or private quote note on a job made from a quote", () => {
    setWorkspaceStateForTests({ ready: true, membershipRole: "office" });
    const quote = emptyQuote({ privateNotes: "Thin margin, hold at 4,123" });
    quote.services = [
      {
        ...quote.services[0],
        id: "s1",
        name: "New condenser",
        quantity: 1,
        unitCents: 412300,
        scheduleNote: "Two techs",
      },
    ];
    const { internalNotes } = convertQuoteToJob(quote).job;
    assert.match(internalNotes, /New condenser · Two techs/);
    assert.doesNotMatch(internalNotes, /\$|4,123|margin/);
  });

  it("has no supplier cost on stock received from a purchase order", () => {
    setWorkspaceStateForTests({ ready: true, membershipRole: "office" });
    const po = getInventorySnapshot().purchaseOrders.find(
      (row) => row.status === "ordered" || row.status === "partial",
    );
    assert.ok(po);
    const line = po.lines.find((row) => row.qtyReceived < row.qtyOrdered);
    assert.ok(line);
    const result = receivePurchaseOrder({
      poId: po.id,
      lines: [{ itemId: line.itemId, qty: 1, unitCostCents: 9100 }],
    });
    assert.ok(result.ok);
    assert.equal(getInventorySnapshot().movements[0].note, `PO ${po.poNumber} received`);
  });
});

describe("server routes techs can call", () => {
  it("read no prices for the job texts, emails and service report", () => {
    for (const path of [
      "../app/api/jobs/[id]/service-report/send/route.ts",
      "../app/api/notify/sms/route.ts",
      "./notify/email-trusted.ts",
    ]) {
      const source = read(path);
      assert.match(source, /organizations_no_prices/, path);
      assert.match(source, /jobs_no_prices/, path);
      assert.doesNotMatch(source, /\.from\("(organizations|jobs)"\)/, path);
    }
  });

  it("turn techs away from Ask before anything is read", () => {
    const source = read("../app/api/ai/ask/route.ts");
    const gate = source.indexOf("if (!isOfficeOrAbove(pick.role))");
    assert.ok(gate > 0);
    assert.ok(gate < source.indexOf('.from("organizations")'));
  });

  it("keep the customer summary for techs apart from the office one", () => {
    const source = read("./ai/customer-memory.ts");
    assert.match(source, /isFieldTech\(role\) \? "customer_memory_tech"/);
    assert.doesNotMatch(source, /\.from\("(customer_memory|customers|jobs)"\)/);
    assert.match(migration, /create table (if not exists )?public\.customer_memory_tech/);
  });
});

it("the office keeps permission to run the lock that create_invoice needs", () => {
  const sql = readFileSync(
    new URL("../../supabase/migrations/20270124010000_tech_no_prices.sql", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(sql, /revoke all on function public\.lock_job_retention/);
  const lock = sql.slice(sql.indexOf("function public.lock_job_retention"));
  assert.match(lock.slice(0, lock.indexOf("$$;")), /current_user_price_org_ids/);
});
