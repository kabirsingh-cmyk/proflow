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

const { can } = await import("./permissions.ts");
const {
  completeVisit,
  emptyJob,
  getJob,
  scheduleReturnVisitOnJob,
  startVisit,
  todayIsoDate,
  updateVisitFields,
  upsertJob,
} = await import("./schedule.ts");
const { emptyTemplate, upsertTemplate } = await import("./checklists.ts");
const { emptyDefinition, upsertDefinition } = await import("./custom-fields.ts");
const { bindVisitOfflineScope, mergeOfflineVisitWork } = await import(
  "./visit-offline.ts"
);
const { generateUpcomingVisits, jobsInSeries } = await import("./recurring.ts");
const { jobFromRow, jobToRow, quoteToRow } = await import("./workspace/mappers.ts");
const { emptyQuote, emptyService } = await import("./quotes.ts");
const {
  ensureWorkspace,
  getWorkspaceState,
  loadScreenData,
  resetWorkspace,
  setWorkspaceClientForTests,
  setWorkspaceStateForTests,
  workspaceWritesSettled,
} = await import("./workspace/store.ts");
const { readTable } = await import("./workspace/price-free.ts");

const ORG = "org-lists";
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
    "localStorage",
    "sessionStorage",
    "HTMLElement",
    "HTMLInputElement",
    "HTMLTextAreaElement",
    "HTMLSelectElement",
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

function answeredChecklist() {
  return {
    id: "att-1",
    templateId: "tpl-1",
    templateName: "Arrival",
    attachedAt: "2026-12-22T17:00:00.000Z",
    items: [
      {
        id: "item-1",
        label: "Filter size",
        type: "short_text" as const,
        required: false,
        unit: "",
        sortOrder: 0,
        checked: false,
        numberValue: null,
        textValue: "16x25",
      },
    ],
  };
}

function blankChecklistAnswers(att: ReturnType<typeof answeredChecklist>) {
  return att.items.every(
    (item) => !item.checked && item.numberValue == null && item.textValue === "",
  );
}

function createShop(tables: Record<string, Row[]>, loginRole = "owner") {
  const upserts: Array<{ table: string; payload: Row | Row[] }> = [];
  const updates: Array<{ table: string; payload: Row }> = [];
  const reads: string[] = [];
  const failing = new Set<string>();
  let holdWrite: Promise<void> | null = null;
  let releaseWrite: (() => void) | null = null;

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
      const clauses = expression.split(",").map((part) => {
        const [column, op, ...rest] = part.split(".");
        return { column, op, value: rest.join(".") };
      });
      filters.push((row) =>
        clauses.some(
          (clause) =>
            clause.op === "eq" && String(row[clause.column] ?? "") === clause.value,
        ),
      );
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
      if (holdWrite && (write || patch)) await holdWrite;
      const base = table.replace(/_no_prices$/, "");
      if (failing.has(base) && (write || patch)) {
        return { data: null, error: { message: `${base} failed` } };
      }
      if (!write && !patch) reads.push(table);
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
        return { data: incoming.map((row) => ({ ...row })), error: null };
      }
      if (patch) {
        updates.push({ table: base, payload: patch });
        const found = rowsOf(table).filter((row) => filters.every((fn) => fn(row)));
        for (const row of found) Object.assign(row, patch);
        return { data: found.map((row) => ({ ...row })), error: null };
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
            name: "List Shop",
            slug: "list-shop",
            settings: { businessName: "List Shop", onboardingComplete: true },
            seeded_at: "2026-12-01T00:00:00.000Z",
          },
          error: null,
        };
      }
      const found = rowsOf(table).filter((row) => filters.every((fn) => fn(row)));
      const visible = found.map((row) => {
        const copy = { ...row };
        if (table.endsWith("_no_prices")) {
          delete copy.services;
          delete copy.deposit_cents;
          delete copy.unit_cents;
          delete copy.cost_cents;
          delete copy.price_cents;
        }
        return copy;
      });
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
            user: { id: "user-lists", email: "office@lists.test", user_metadata: {} },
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
    reads,
    failing,
    client,
    holdWrites() {
      holdWrite = new Promise((resolve) => {
        releaseWrite = () => resolve();
      });
    },
    releaseWrites() {
      releaseWrite?.();
      holdWrite = null;
      releaseWrite = null;
    },
  };
}

async function openShop(
  extra: Record<string, Row[]> = {},
  role = "owner",
  path = "/jobs/job-1",
) {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-test-key";
  const job = emptyJob({
    id: "job-1",
    title: "No cooling",
    customerId: "cus-1",
    date: todayIsoDate(),
    startTime: "09:00",
    status: "scheduled",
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
    jobs: [{ ...jobToRow(job, ORG), version: 1 }],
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
    ],
    quotes: [],
    quote_staff: [],
    parts_requests: [],
    parts_request_lines: [],
    checklist_templates: [],
    custom_field_definitions: [],
    ...extra,
  };
  const shop = createShop(tables, role);
  currentClient = shop.client;
  setWorkspaceClientForTests(shop.client as never);
  await ensureWorkspace({ force: true });
  await loadScreenData(path);
  return shop;
}

describe("checklists, custom fields, and return visits", () => {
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

  it("keeps answered checklists on the finished visit", () => {
    const job = emptyJob({
      id: "job-return",
      title: "No cooling",
      customerId: "cus-1",
      date: todayIsoDate(),
      startTime: "09:00",
      status: "done",
      attachedChecklists: [answeredChecklist()],
    });
    upsertJob(job, { skipFlow: true });
    const scheduled = scheduleReturnVisitOnJob({
      jobId: "job-return",
      date: todayIsoDate(),
      startTime: "13:00",
    });
    assert.equal(scheduled.ok, true);
    const next = getJob("job-return")!;
    const finished = next.visits.find((visit) => visit.index === 1);
    assert.equal(finished?.attachedChecklists?.[0]?.items[0]?.textValue, "16x25");
    assert.equal(next.attachedChecklists[0]?.items[0]?.textValue, "");
    const roundTrip = jobFromRow(jobToRow(next, ORG));
    assert.equal(
      roundTrip.visits.find((visit) => visit.index === 1)?.attachedChecklists?.[0]
        ?.items[0]?.textValue,
      "16x25",
    );
  });

  it("saves custom fields filled in offline", async () => {
    const started = emptyJob({
      id: "job-1",
      title: "No cooling",
      customerId: "cus-1",
      customFieldValues: { gate: "1111", po: "" },
    });
    const tech = {
      ...started,
      customFieldValues: { gate: "2222", po: "PO-9" },
      status: "done" as const,
    };
    const office = {
      ...started,
      customFieldValues: { gate: "1111", po: "", color: "blue" },
    };
    const merged = mergeOfflineVisitWork(started, tech, office);
    assert.equal(merged.customFieldValues?.gate, "2222");
    assert.equal(merged.customFieldValues?.po, "PO-9");
    assert.equal(merged.customFieldValues?.color, "blue");

    const shop = await openShop({
      custom_field_definitions: [
        {
          id: "cfd-gate",
          organization_id: ORG,
          name: "Gate",
          field_type: "text",
          applies_to: ["job"],
          options: [],
          required: false,
          sort_order: 0,
          archived: false,
          created_at: "2026-12-01T00:00:00.000Z",
          updated_at: "2026-12-01T00:00:00.000Z",
        },
        {
          id: "cfd-po",
          organization_id: ORG,
          name: "PO",
          field_type: "text",
          applies_to: ["job"],
          options: [],
          required: false,
          sort_order: 1,
          archived: false,
          created_at: "2026-12-01T00:00:00.000Z",
          updated_at: "2026-12-01T00:00:00.000Z",
        },
      ],
    });
    setWorkspaceStateForTests({ membershipRole: "tech" });
    bindVisitOfflineScope({ orgId: ORG, userId: "user-lists", cacheJobs: true });
    Object.defineProperty(browserWindow!.navigator, "onLine", {
      configurable: true,
      value: false,
    });
    startVisit("job-1");
    updateVisitFields("job-1", {
      customFieldValues: { "cfd-gate": "2222", "cfd-po": "PO-9" },
    });
    completeVisit("job-1", { visitNotes: "Done" });
    Object.defineProperty(browserWindow!.navigator, "onLine", {
      configurable: true,
      value: true,
    });
    browserWindow!.dispatchEvent(new browserWindow!.Event("online"));
    const startedAt = Date.now();
    while (Date.now() - startedAt < 1500) {
      const saved = shop.tables.job_staff[0]?.custom_field_values as Row | undefined;
      if (saved?.["cfd-gate"] === "2222" && saved?.["cfd-po"] === "PO-9") break;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    const saved = shop.tables.job_staff[0]?.custom_field_values as Row | undefined;
    assert.equal(saved?.["cfd-gate"], "2222");
    assert.equal(saved?.["cfd-po"], "PO-9");
  });

  it("loads the parts quote when the job page opens", async () => {
    const quote = emptyQuote({
      id: "quo-parts",
      number: 1202,
      customerId: "cus-1",
      status: "accepted",
      title: "Parts",
      convertedJobId: null,
      services: [
        emptyService({
          id: "svc-parts",
          name: "Capacitor",
          quantity: 1,
          unitCents: 8000,
        }),
      ],
    });
    const job = emptyJob({
      id: "job-1",
      title: "No cooling",
      customerId: "cus-1",
      date: todayIsoDate(),
      status: "done",
      workOrderPhase: "parts_ready",
      partsRequestId: "req-1",
      partsQuoteId: null,
      visits: [
        {
          index: 1,
          kind: "diagnose",
          status: "done",
          date: todayIsoDate(),
          startTime: "09:00",
          durationMinutes: 60,
          completedAt: "2026-12-22T18:00:00.000Z",
          outcome: "parts_needed",
          notes: "",
          invoiceId: null,
        },
      ],
    });
    const shop = await openShop({
      jobs: [{ ...jobToRow(job, ORG), version: 1 }],
      quotes: [{ ...quoteToRow(quote, ORG), version: 1 }],
      quote_staff: [
        {
          quote_id: "quo-parts",
          organization_id: ORG,
          private_notes: "",
          activity: [],
          custom_field_values: {},
          version: 1,
        },
      ],
      parts_requests: [
        {
          id: "req-1",
          organization_id: ORG,
          job_id: "job-1",
          status: "ready",
          problem_notes: "Capacitor",
          quote_id: "quo-parts",
          requested_by_name: "Alex",
          requested_by_role: "tech",
          submitted_at: "2026-12-22T17:00:00.000Z",
          ready_at: "2026-12-22T18:00:00.000Z",
          fulfilled_at: null,
          created_at: "2026-12-22T17:00:00.000Z",
          updated_at: "2026-12-22T18:00:00.000Z",
        },
      ],
    });
    const { ensurePartsRequestsHydrated, returnVisitGate } = await import(
      "./parts-requests.ts"
    );
    await ensurePartsRequestsHydrated();
    const gate = returnVisitGate("job-1");
    assert.equal(gate.checks.quoteApproved, true);
    const loaded = getWorkspaceState().quotes.find((row) => row.id === "quo-parts");
    assert.ok(loaded);
    assert.equal(shop.reads.includes("quotes") || shop.reads.includes("quotes_no_prices"), true);

    setWorkspaceStateForTests({ membershipRole: "tech", quotes: [] });
    await loadScreenData("/jobs/job-1");
    const techQuote = getWorkspaceState().quotes.find((row) => row.id === "quo-parts");
    assert.ok(techQuote);
    assert.equal(techQuote.status, "accepted");
    assert.equal(
      (techQuote.services || []).some((service) => (service.unitCents ?? 0) > 0),
      false,
    );
    assert.equal(readTable("quotes", "tech"), "quotes_no_prices");
    void shop;
  });

  it("saves only the checklist or field that changed", async () => {
    const shop = await openShop(
      {
        checklist_templates: [
          {
            id: "tpl-a",
            organization_id: ORG,
            name: "Arrival",
            description: "",
            items: [
              {
                id: "cq-1",
                label: "Ready",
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
          },
          {
            id: "tpl-b",
            organization_id: ORG,
            name: "Closeout",
            description: "",
            items: [
              {
                id: "cq-2",
                label: "Done",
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
          },
        ],
        custom_field_definitions: [
          {
            id: "cfd-a",
            organization_id: ORG,
            name: "Gate",
            field_type: "text",
            applies_to: ["job"],
            options: [],
            required: false,
            sort_order: 0,
            archived: false,
            created_at: "2026-12-01T00:00:00.000Z",
            updated_at: "2026-12-01T00:00:00.000Z",
          },
          {
            id: "cfd-b",
            organization_id: ORG,
            name: "PO",
            field_type: "text",
            applies_to: ["job"],
            options: [],
            required: false,
            sort_order: 1,
            archived: false,
            created_at: "2026-12-01T00:00:00.000Z",
            updated_at: "2026-12-01T00:00:00.000Z",
          },
        ],
      },
      "owner",
      "/checklists",
    );
    const checklists = await import("./checklists.ts");
    const fields = await import("./custom-fields.ts");
    await checklists.ensureChecklistsHydrated();
    await fields.ensureCustomFieldsHydrated();
    shop.tables.checklist_templates[1]!.name = "Closeout from office";
    shop.tables.custom_field_definitions[1]!.name = "PO from office";
    const edited = checklists.getChecklistsSnapshot().templates.find((row) => row.id === "tpl-a")!;
    const saved = await Promise.resolve(
      checklists.upsertTemplate({ ...edited, name: "Arrival edited" }),
    );
    assert.equal(saved.ok, true);
    const checklistWrites = shop.upserts.filter((row) => row.table === "checklist_templates");
    const lastChecklist = checklistWrites.at(-1)?.payload;
    const checklistRows = Array.isArray(lastChecklist) ? lastChecklist : [lastChecklist];
    assert.equal(checklistRows.length, 1);
    assert.equal(
      shop.tables.checklist_templates.find((row) => row.id === "tpl-b")?.name,
      "Closeout from office",
    );

    const field = fields.getCustomFieldsSnapshot().definitions.find((row) => row.id === "cfd-a")!;
    const fieldSaved = await Promise.resolve(
      fields.upsertDefinition({ ...field, name: "Gate code" }),
    );
    assert.equal(fieldSaved.ok, true);
    assert.equal(
      shop.tables.custom_field_definitions.find((row) => row.id === "cfd-b")?.name,
      "PO from office",
    );
    void shop;
  });

  it("waits for the database before showing a save", async () => {
    const shop = await openShop(
      {
        checklist_templates: [
          {
            id: "tpl-a",
            organization_id: ORG,
            name: "Arrival",
            description: "",
            items: [
              {
                id: "cq-1",
                label: "Ready",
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
          },
        ],
      },
      "owner",
      "/checklists",
    );
    const checklists = await import("./checklists.ts");
    await checklists.ensureChecklistsHydrated();
    const edited = checklists.getChecklistsSnapshot().templates.find((row) => row.id === "tpl-a")!;
    shop.holdWrites();
    let settled = false;
    const pending = Promise.resolve(
      checklists.upsertTemplate({ ...edited, name: "Arrival later" }),
    ).then((result) => {
      settled = true;
      return result;
    });
    await new Promise((resolve) => setTimeout(resolve, 40));
    assert.equal(settled, false);
    assert.equal(
      checklists.getChecklistsSnapshot().templates.find((row) => row.id === "tpl-a")?.name,
      "Arrival",
    );
    shop.releaseWrites();
    const result = await pending;
    assert.equal(result.ok, true);
    assert.equal(
      checklists.getChecklistsSnapshot().templates.find((row) => row.id === "tpl-a")?.name,
      "Arrival later",
    );

    shop.failing.add("checklist_templates");
    const failed = await Promise.resolve(
      checklists.upsertTemplate({
        ...checklists.getChecklistsSnapshot().templates.find((row) => row.id === "tpl-a")!,
        name: "Arrival failed",
      }),
    );
    assert.equal(failed.ok, false);
    assert.equal(
      checklists.getChecklistsSnapshot().templates.find((row) => row.id === "tpl-a")?.name,
      "Arrival later",
    );
  });

  it("keeps the checklists page closed to field techs", () => {
    assert.equal(can("tech", "nav.checklists"), false);
    assert.equal(can("office", "nav.checklists"), true);
    assert.equal(can("tech", "settings.business"), false);
  });

  it("keeps a dropdown value that is no longer an option", async () => {
    const React = await import("react");
    const { createRoot } = await import("react-dom/client");
    const { EntityCustomFieldsPanel } = await import(
      "../components/custom-fields/EntityCustomFieldsPanel.tsx"
    );
    const fields = await import("./custom-fields.ts");
    const shop = await openShop(
      {
        custom_field_definitions: [
          {
            id: "cfd-tier",
            organization_id: ORG,
            name: "Tier",
            field_type: "select",
            applies_to: ["job"],
            options: ["Standard", "Preferred"],
            required: false,
            sort_order: 0,
            archived: false,
            created_at: "2026-12-01T00:00:00.000Z",
            updated_at: "2026-12-01T00:00:00.000Z",
          },
        ],
      },
      "owner",
      "/jobs/job-1",
    );
    await fields.ensureCustomFieldsHydrated();
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    root.render(
      React.createElement(EntityCustomFieldsPanel, {
        appliesTo: "job",
        values: { "cfd-tier": "VIP" },
        onChange: () => undefined,
      }),
    );
    await new Promise((resolve) => setTimeout(resolve, 120));
    const select = host.querySelector("select") as HTMLSelectElement | null;
    assert.ok(select);
    assert.equal(select.value, "VIP");
    assert.equal(
      [...select.options].some((option) => option.value === "VIP"),
      true,
    );
    root.unmount();
    void shop;
  });

  it("adds new custom fields last and can move them", async () => {
    const shop = await openShop(
      {
        custom_field_definitions: [
          {
            id: "cfd-a",
            organization_id: ORG,
            name: "Gate",
            field_type: "text",
            applies_to: ["job"],
            options: [],
            required: false,
            sort_order: 0,
            archived: false,
            created_at: "2026-12-01T00:00:00.000Z",
            updated_at: "2026-12-01T00:00:00.000Z",
          },
          {
            id: "cfd-b",
            organization_id: ORG,
            name: "PO",
            field_type: "text",
            applies_to: ["job"],
            options: [],
            required: false,
            sort_order: 1,
            archived: false,
            created_at: "2026-12-01T00:00:00.000Z",
            updated_at: "2026-12-01T00:00:00.000Z",
          },
        ],
      },
      "owner",
      "/custom-fields",
    );
    const fields = await import("./custom-fields.ts");
    await fields.ensureCustomFieldsHydrated();
    const created = fields.emptyDefinition();
    assert.deepEqual(created.appliesTo, []);
    const saved = await Promise.resolve(
      fields.upsertDefinition({
        ...created,
        name: "Account",
        appliesTo: ["customer"],
      }),
    );
    assert.equal(saved.ok, true);
    const ordered = fields
      .activeDefinitions(fields.getCustomFieldsSnapshot())
      .map((row) => row.name);
    assert.deepEqual(ordered, ["Gate", "PO", "Account"]);
    const createdId = fields
      .getCustomFieldsSnapshot()
      .definitions.find((row) => row.name === "Account")!.id;
    const moved = await fields.moveDefinition(createdId, -1);
    assert.equal(moved.ok, true);
    assert.deepEqual(
      fields.activeDefinitions(fields.getCustomFieldsSnapshot()).map((row) => row.name),
      ["Gate", "Account", "PO"],
    );
    void shop;
  });

  it("asks for missing checklist wording and field placement", async () => {
    const template = emptyTemplate();
    template.name = "Arrival";
    template.items[0]!.label = "";
    const checklist = await upsertTemplate(template);
    assert.equal(checklist.ok, false);
    if (!checklist.ok) assert.match(checklist.reason, /wording|question/i);

    const field = emptyDefinition();
    const saved = await upsertDefinition({
      ...field,
      name: "Account",
      appliesTo: [],
    });
    assert.equal(saved.ok, false);
    if (!saved.ok) assert.match(saved.reason, /appl/i);
  });

  it("copies blank checklists onto later repeat visits", () => {
    const today = todayIsoDate();
    const first = emptyJob({
      id: "series-1",
      title: "Filter change",
      customerId: "cus-1",
      date: today,
      startTime: "09:00",
      recurrence: "weekly",
      seriesId: "series-1",
    });
    upsertJob(first, { skipFlow: true });
    const generated = generateUpcomingVisits("series-1", { max: 3 });
    assert.equal(generated.ok, true);
    updateVisitFields("series-1", { attachedChecklists: [answeredChecklist()] });
    const later = jobsInSeries("series-1").filter((job) => job.id !== "series-1");
    assert.equal(later.length > 0, true);
    for (const visit of later) {
      assert.equal(visit.attachedChecklists.length, 1);
      assert.equal(visit.attachedChecklists[0]?.templateId, "tpl-1");
      assert.equal(blankChecklistAnswers(visit.attachedChecklists[0] as ReturnType<typeof answeredChecklist>), true);
      assert.notEqual(visit.attachedChecklists[0]?.id, "att-1");
    }
    const again = generateUpcomingVisits("series-1", { afterLastVisit: true, max: 1 });
    assert.equal(again.ok, true);
    const newest = again.created[0];
    assert.ok(newest);
    assert.equal(newest.attachedChecklists.length, 1);
    assert.equal(
      blankChecklistAnswers(newest.attachedChecklists[0] as ReturnType<typeof answeredChecklist>),
      true,
    );
  });
});

