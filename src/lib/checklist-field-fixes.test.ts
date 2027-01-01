import assert from "node:assert/strict";
import { register } from "node:module";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { Window } from "happy-dom";

register(new URL("../../scripts/test-next-hooks.mjs", import.meta.url));
register(new URL("../../scripts/tsx-hooks.mjs", import.meta.url));

type Row = Record<string, unknown>;

let currentClient: unknown = null;
mock.module("@/lib/supabase/client", {
  namedExports: {
    createClient: () => currentClient,
  },
});

const { emptyJob, getJob, todayIsoDate } = await import("./schedule.ts");
const { jobToRow } = await import("./workspace/mappers.ts");
const {
  ensureWorkspace,
  loadScreenData,
  resetWorkspace,
  setWorkspaceClientForTests,
  setWorkspaceStateForTests,
  workspaceWritesSettled,
} = await import("./workspace/store.ts");

const ORG = "org-fixes";
let browserWindow: (Window & { happyDOM: { close: () => Promise<void> } }) | null =
  null;

function installBrowser(url = "http://localhost/jobs") {
  browserWindow = new Window({ url }) as Window & {
    happyDOM: { close: () => Promise<void> };
  };
  const scope = globalThis as typeof globalThis & Record<string, unknown>;
  for (const key of [
    "document",
    "Event",
    "CustomEvent",
    "MouseEvent",
    "localStorage",
    "sessionStorage",
    "HTMLElement",
    "HTMLInputElement",
    "HTMLTextAreaElement",
    "HTMLSelectElement",
    "HTMLButtonElement",
    "Node",
  ] as const) {
    scope[key] = browserWindow[key];
  }
  scope.window = browserWindow;
  scope.self = browserWindow;
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: browserWindow.navigator,
  });
  Object.defineProperty(browserWindow.navigator, "onLine", {
    configurable: true,
    value: true,
  });
  scope.requestAnimationFrame = (run: FrameRequestCallback) =>
    setTimeout(() => run(Date.now()), 0);
  scope.cancelAnimationFrame = (id: number) => clearTimeout(id);
  browserWindow.confirm = () => true;
  scope.fetch = async () =>
    new Response(JSON.stringify({ pastDue: false, readOnly: false }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
}

function addDays(iso: string, days: number) {
  const date = new Date(`${iso}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function matchesOr(row: Row, expression: string) {
  return expression.split(",").some((part) => {
    const [column, op, ...rest] = part.split(".");
    const raw = rest.join(".");
    if (!column || !op) return false;
    if (op === "eq") return String(row[column] ?? "") === raw;
    if (op === "in") {
      const ids = raw.replace(/^\(/, "").replace(/\)$/, "").split(",").filter(Boolean);
      return ids.includes(String(row[column] ?? ""));
    }
    return false;
  });
}

function createShop(tables: Record<string, Row[]>, loginRole = "owner") {
  const upserts: Array<{ table: string; payload: Row | Row[] }> = [];
  const updates: Array<{ table: string; payload: Row }> = [];
  const failing = new Set<string>();
  let holdRead: Promise<void> | null = null;
  let releaseRead: (() => void) | null = null;

  const rowsOf = (table: string) =>
    (tables[table.replace(/_no_prices$/, "")] ??= []);

  function from(table: string) {
    const filters: Array<(row: Row) => boolean> = [];
    let single = false;
    let write: Row | Row[] | null = null;
    let patch: Row | null = null;
    const builder: Record<string, unknown> = {};
    const chain = () => builder;
    for (const name of ["select", "gte", "lte", "order", "limit", "neq", "is", "not"]) {
      builder[name] = chain;
    }
    builder.or = (expression: string) => {
      filters.push((row) => matchesOr(row, expression));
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
    const execute = async () => {
      const base = table.replace(/_no_prices$/, "");
      if (failing.has(base) && (write || patch)) {
        return { data: null, error: { message: `${base} failed` } };
      }
      if (holdRead && !write && !patch) await holdRead;
      if (write) {
        upserts.push({ table: base, payload: write });
        const incoming = Array.isArray(write) ? write : [write];
        for (const row of incoming) {
          const found = rowsOf(table).find((old) =>
            row.id
              ? old.id === row.id
              : old.job_id === row.job_id || old.quote_id === row.quote_id,
          );
          if (found) Object.assign(found, row);
          else rowsOf(table).push({ version: 1, ...row });
        }
        const data = incoming.map((row) => ({ ...row }));
        return { data: single ? data[0] ?? null : data, error: null };
      }
      if (patch) {
        updates.push({ table: base, payload: patch });
        const found = rowsOf(table).filter((row) => filters.every((fn) => fn(row)));
        for (const row of found) Object.assign(row, patch);
        const data = found.map((row) => ({ ...row }));
        return { data: single ? data[0] ?? null : data, error: null };
      }
      if (table === "organization_members") {
        return {
          data: single
            ? { organization_id: ORG, role: loginRole }
            : [{ organization_id: ORG, role: loginRole }],
          error: null,
        };
      }
      if (table === "organizations" || table === "organizations_no_prices") {
        return {
          data: {
            id: ORG,
            name: "Fix Shop",
            slug: "fix-shop",
            settings: { businessName: "Fix Shop", onboardingComplete: true },
            seeded_at: "2026-12-01T00:00:00.000Z",
          },
          error: null,
        };
      }
      const found = rowsOf(table).filter((row) => filters.every((fn) => fn(row)));
      const visible = found.map((row) => ({ ...row }));
      if (single) return { data: visible[0] ? { ...visible[0] } : null, error: null };
      return { data: visible, error: null };
    };
    builder.maybeSingle = async () => ((single = true), execute());
    builder.single = builder.maybeSingle;
    builder.then = (
      resolve: (value: unknown) => unknown,
      reject?: (reason: unknown) => unknown,
    ) => execute().then(resolve, reject);
    return builder;
  }

  const client = {
    auth: {
      getSession: async () => ({
        data: {
          session: {
            user: { id: "user-fixes", email: "office@fixes.test", user_metadata: {} },
          },
        },
        error: null,
      }),
    },
    rpc: async (name: string, args?: { p_job?: Row }) => {
      if (name === "god_active_support_session") return { data: [], error: null };
      if (name === "org_quickbooks_connected") return { data: false, error: null };
      if (name === "save_tech_visit") {
        const job = rowsOf("jobs").find((row) => row.id === args?.p_job?.id);
        if (job && args?.p_job) Object.assign(job, args.p_job);
        return { data: null, error: null };
      }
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
    upserts,
    updates,
    failing,
    client,
    holdReads() {
      holdRead = new Promise((resolve) => {
        releaseRead = () => resolve();
      });
    },
    releaseReads() {
      releaseRead?.();
      holdRead = null;
      releaseRead = null;
    },
  };
}

function templateRow(id: string, name: string, itemId: string, label: string): Row {
  return {
    id,
    organization_id: ORG,
    name,
    description: "",
    items: [
      {
        id: itemId,
        label,
        type: "checkbox",
        required: false,
        unit: "",
        sortOrder: 0,
      },
    ],
    is_seed: false,
    archived: false,
    created_at: "2026-12-01T00:00:00.000Z",
    updated_at: "2026-12-01T00:00:00.000Z",
  };
}

function fieldRow(
  id: string,
  name: string,
  sortOrder: number,
): Row {
  return {
    id,
    organization_id: ORG,
    name,
    field_type: "text",
    applies_to: ["job"],
    options: [],
    required: false,
    sort_order: sortOrder,
    archived: false,
    created_at: "2026-12-01T00:00:00.000Z",
    updated_at: "2026-12-01T00:00:00.000Z",
  };
}

async function openShop(
  extra: Record<string, Row[]>,
  path: string,
  jobs?: Row[],
) {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-test-key";
  const today = todayIsoDate();
  const first = emptyJob({
    id: "job-1",
    title: "Filter change",
    customerId: "cus-1",
    date: today,
    startTime: "09:00",
    status: "scheduled",
    recurrence: "weekly",
    seriesId: "job-1",
  });
  const later = emptyJob({
    id: "job-2",
    title: "Filter change",
    customerId: "cus-1",
    date: addDays(today, 7),
    startTime: "09:00",
    status: "scheduled",
    recurrence: "weekly",
    seriesId: "job-1",
  });
  const tables: Record<string, Row[]> = {
    customers: [
      {
        id: "cus-1",
        organization_id: ORG,
        company_name: "Chen HVAC",
        customer_type: "commercial",
        version: 1,
      },
    ],
    jobs: jobs ?? [
      { ...jobToRow(first, ORG), version: 1 },
      { ...jobToRow(later, ORG), version: 1 },
    ],
    job_staff: [
      {
        job_id: "job-1",
        organization_id: ORG,
        internal_notes: "",
        visit_notes: "",
        diagnose_notes: "",
        access_notes: "",
        activity: [],
        custom_field_values: {},
        visit_slot_notes: {},
        version: 1,
      },
      {
        job_id: "job-2",
        organization_id: ORG,
        internal_notes: "",
        visit_notes: "",
        diagnose_notes: "",
        access_notes: "",
        activity: [],
        custom_field_values: {},
        visit_slot_notes: {},
        version: 1,
      },
    ],
    quotes: [],
    quote_staff: [],
    parts_requests: [],
    parts_request_lines: [],
    checklist_templates: [],
    custom_field_definitions: [],
    ...extra,
  };
  const shop = createShop(tables, "owner");
  currentClient = shop.client;
  setWorkspaceClientForTests(shop.client as never);
  await ensureWorkspace({ force: true });
  await loadScreenData(path);
  return shop;
}

function pause(ms = 30) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitFor(check: () => boolean, ms = 800) {
  const start = Date.now();
  while (Date.now() - start < ms) {
    if (check()) return;
    await pause(20);
  }
}

describe("checklist and field save follow-ups", () => {
  const previousUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const previousKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  beforeEach(() => {
    installBrowser();
    resetWorkspace();
    setWorkspaceStateForTests({
      ready: true,
      orgId: null,
      membershipRole: "owner",
      jobs: [],
      quotes: [],
    });
  });

  afterEach(async () => {
    await workspaceWritesSettled().catch(() => undefined);
    resetWorkspace();
    const { invalidateChecklistsHydration } = await import("./checklists.ts");
    const { invalidateCustomFieldsHydration } = await import("./custom-fields.ts");
    invalidateChecklistsHydration();
    invalidateCustomFieldsHydration();
    setWorkspaceClientForTests(null);
    currentClient = null;
    await browserWindow?.happyDOM.close();
    browserWindow = null;
    if (previousUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = previousUrl;
    if (previousKey === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    else process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = previousKey;
  });

  it("saves this visit before a slow series load finishes", async () => {
    const React = await import("react");
    const { createRoot } = await import("react-dom/client");
    const { VisitChecklistsPanel } = await import(
      "../components/checklists/VisitChecklistsPanel.tsx"
    );
    const { subscribeSchedule } = await import("./schedule.ts");
    const checklists = await import("./checklists.ts");
    const shop = await openShop(
      {
        checklist_templates: [
          templateRow("tpl-arrival", "Arrival", "item-arrival", "Filter seated"),
          templateRow("tpl-closeout", "Closeout", "item-closeout", "Area clear"),
        ],
      },
      "/jobs/job-1",
    );
    await checklists.ensureChecklistsHydrated();
    assert.equal(getJob("job-2") ?? null, null);

    function Host() {
      const job = React.useSyncExternalStore(
        subscribeSchedule,
        () => getJob("job-1"),
        () => getJob("job-1"),
      );
      return React.createElement(VisitChecklistsPanel, {
        jobId: "job-1",
        attachments: job?.attachedChecklists || [],
      });
    }

    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    root.render(React.createElement(Host));
    await pause(80);

    const clickText = async (label: string) => {
      const button = [...host.querySelectorAll("button")].find((node) =>
        node.textContent?.includes(label),
      ) as HTMLButtonElement | undefined;
      assert.ok(button, `missing button ${label}`);
      button.click();
      await pause(40);
    };

    shop.holdReads();
    await clickText("+ Attach template");
    await clickText("Arrival");
    await waitFor(() => (getJob("job-1")?.attachedChecklists.length ?? 0) === 1, 250);
    assert.equal(getJob("job-1")?.attachedChecklists.length, 1);
    assert.equal(getJob("job-1")?.attachedChecklists[0]?.templateId, "tpl-arrival");

    await waitFor(() => Boolean(host.querySelector('input[type="checkbox"]')), 250);
    const box = host.querySelector('input[type="checkbox"]') as HTMLInputElement | null;
    assert.ok(box);
    box.click();
    await pause(40);
    assert.equal(getJob("job-1")?.attachedChecklists[0]?.items[0]?.checked, true);

    await clickText("+ Attach template");
    await clickText("Closeout");
    await waitFor(() => (getJob("job-1")?.attachedChecklists.length ?? 0) === 2, 250);
    assert.deepEqual(
      getJob("job-1")?.attachedChecklists.map((row) => row.templateId),
      ["tpl-arrival", "tpl-closeout"],
    );
    assert.equal(getJob("job-1")?.attachedChecklists[0]?.items[0]?.checked, true);

    shop.releaseReads();
    await waitFor(() => Boolean(getJob("job-2")), 1200);
    await workspaceWritesSettled().catch(() => undefined);
    await pause(80);
    assert.equal(getJob("job-1")?.attachedChecklists[0]?.items[0]?.checked, true);
    assert.deepEqual(
      getJob("job-1")?.attachedChecklists.map((row) => row.templateId),
      ["tpl-arrival", "tpl-closeout"],
    );
    const laterIds = getJob("job-2")?.attachedChecklists.map((row) => row.templateId) ?? [];
    assert.equal(laterIds.includes("tpl-arrival"), true);
    assert.equal(laterIds.includes("tpl-closeout"), true);
    root.unmount();
  });

  it("moves a field when earlier rows share the same order", async () => {
    const shop = await openShop(
      {
        custom_field_definitions: [
          fieldRow("cfd-a", "Alpha", 0),
          fieldRow("cfd-b", "Bravo", 0),
          fieldRow("cfd-c", "Charlie", 0),
          fieldRow("cfd-d", "Delta", 1),
        ],
      },
      "/custom-fields",
    );
    const fields = await import("./custom-fields.ts");
    await fields.ensureCustomFieldsHydrated();
    assert.deepEqual(
      fields.activeDefinitions(fields.getCustomFieldsSnapshot()).map((row) => row.name),
      ["Alpha", "Bravo", "Charlie", "Delta"],
    );
    const moved = await fields.moveDefinition("cfd-c", -1);
    assert.equal(moved.ok, true);
    assert.deepEqual(
      fields.activeDefinitions(fields.getCustomFieldsSnapshot()).map((row) => row.name),
      ["Alpha", "Charlie", "Bravo", "Delta"],
    );
    await fields.reloadCustomFields();
    assert.deepEqual(
      fields.activeDefinitions(fields.getCustomFieldsSnapshot()).map((row) => row.name),
      ["Alpha", "Charlie", "Bravo", "Delta"],
    );
    void shop;
  });

  it("shows a failed archive on the page and keeps the field", async () => {
    const React = await import("react");
    const { createRoot } = await import("react-dom/client");
    const { CustomFieldsPage } = await import(
      "../components/custom-fields/CustomFieldsPage.tsx"
    );
    const shop = await openShop(
      {
        custom_field_definitions: [fieldRow("cfd-gate", "Gate code", 0)],
      },
      "/custom-fields",
    );
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    root.render(React.createElement(CustomFieldsPage));
    await waitFor(() => host.textContent?.includes("Gate code") === true, 800);
    assert.match(host.textContent || "", /Gate code/);

    shop.failing.add("custom_field_definitions");
    const archive = [...host.querySelectorAll("button")].find(
      (node) => node.textContent === "Archive",
    ) as HTMLButtonElement | undefined;
    assert.ok(archive);
    archive.click();
    await waitFor(
      () =>
        Boolean(host.querySelector('[role="alert"]')) ||
        (host.textContent || "").includes("failed") ||
        (host.textContent || "").includes("didn't save"),
      800,
    );
    const alert = host.querySelector('[role="alert"]');
    assert.ok(alert, "archive error should be visible on the page");
    assert.match(host.textContent || "", /Gate code/);
    assert.equal(
      shop.tables.custom_field_definitions.find((row) => row.id === "cfd-gate")?.archived,
      false,
    );
    root.unmount();
  });
});
