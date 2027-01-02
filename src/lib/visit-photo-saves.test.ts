import assert from "node:assert/strict";
import { register } from "node:module";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { Window } from "happy-dom";
register(new URL("../../scripts/test-next-hooks.mjs", import.meta.url));
register(new URL("../../scripts/tsx-hooks.mjs", import.meta.url));

type Row = Record<string, unknown>;
type Photo = {
  id: string;
  label: string;
  createdAt: string;
  path: string;
  url: null;
};

let currentClient: unknown = null;
mock.module("@/lib/supabase/client", {
  namedExports: {
    createClient: () => currentClient,
  },
});

const {
  completeVisit,
  emptyJob,
  getJob,
  scheduleReturnVisitOnJob,
  todayIsoDate,
  updateVisitFields,
  upsertJob,
} = await import("./schedule.ts");
const { jobToRow } = await import("./workspace/mappers.ts");
const {
  ensureWorkspace,
  getWorkspaceState,
  loadScreenData,
  resetWorkspace,
  setWorkspaceClientForTests,
  setWorkspaceStateForTests,
  workspaceWritesSettled,
} = await import("./workspace/store.ts");

const ORG = "org-photos";
const JOB = "job-1";
const VISIT1_BEFORE = photo("ph-before-1", "before-1.jpg", "before");
const VISIT1_AFTER = photo("ph-after-1", "after-1.jpg", "after");
const OFFICE_BEFORE = photo("ph-office-before", "office-before.jpg", "before");
const TECH_BEFORE = photo("ph-tech-before", "tech-before.jpg", "before");
const OFFICE_AFTER = photo("ph-office-after", "office-after.jpg", "after");
const TECH_AFTER = photo("ph-tech-after", "tech-after.jpg", "after");
const VISIT2_OFFICE = photo("ph-visit2-office", "visit-2-office.jpg", "before");
const VISIT2_TECH = photo("ph-visit2-tech", "visit-2-tech.jpg", "before");
const LATE_PHOTO = photo("ph-late", "late.jpg", "before");

let browserWindow: (Window & { happyDOM: { close: () => Promise<void> } }) | null =
  null;

function photo(id: string, label: string, kind: "before" | "after"): Photo {
  return {
    id,
    label,
    createdAt: "2026-12-22T17:00:00.000Z",
    path: `${ORG}/${JOB}/${kind}/${id}.jpg`,
    url: null,
  };
}

function installBrowser() {
  browserWindow = new Window({ url: "http://localhost/jobs/job-1" }) as Window & {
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

function photoIds(value: unknown) {
  return ((value as Photo[] | undefined) ?? []).map((item) => item.id).sort();
}

function savedJob(shop: { tables: Record<string, Row[]> }) {
  return shop.tables.jobs.find((row) => row.id === JOB)!;
}

function visitPhotos(job: Row, index: number) {
  const visits = (job.visits as Array<Record<string, unknown>>) ?? [];
  const visit = visits.find((item) => item.index === index);
  return {
    before: photoIds(visit?.beforePhotos),
    after: photoIds(visit?.afterPhotos),
  };
}

function notice() {
  return getWorkspaceState().saveNotice ?? "";
}

function createShop(tables: Record<string, Row[]>, loginRole = "owner") {
  const rowsOf = (table: string) =>
    (tables[table.replace(/_no_prices$/, "")] ??= []);

  function from(table: string) {
    const filters: Array<(row: Row) => boolean> = [];
    let single = false;
    let write: Row | Row[] | null = null;
    let patch: Row | null = null;
    const builder: Record<string, unknown> = {};
    const chain = () => builder;
    for (const name of [
      "select",
      "gte",
      "gt",
      "lte",
      "order",
      "limit",
      "neq",
      "is",
      "not",
    ]) {
      builder[name] = chain;
    }
    builder.or = () => builder;
    builder.in = () => builder;
    builder.eq = (column: string, value: unknown) => {
      filters.push((row) => String(row[column] ?? "") === String(value));
      return builder;
    };
    builder.upsert = (payload: Row | Row[]) => ((write = payload), builder);
    builder.insert = (payload: Row | Row[]) => ((write = payload), builder);
    builder.update = (payload: Row) => ((patch = payload), builder);
    const execute = async () => {
      if (write) {
        const incoming = Array.isArray(write) ? write : [write];
        for (const row of incoming) {
          const found = rowsOf(table).find((old) =>
            row.id ? old.id === row.id : old.job_id === row.job_id,
          );
          if (found) Object.assign(found, row);
          else rowsOf(table).push({ version: 1, ...row });
        }
        return { data: incoming.map((row) => ({ ...row })), error: null };
      }
      if (patch) {
        const found = rowsOf(table).filter((row) => filters.every((fn) => fn(row)));
        if (!found.length) return { data: [], error: null };
        for (const row of found) {
          Object.assign(row, patch, {
            version: Number(row.version ?? 1) + 1,
          });
        }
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
            name: "Photo Shop",
            slug: "photo-shop",
            settings: { businessName: "Photo Shop", onboardingComplete: true },
            seeded_at: "2026-12-01T00:00:00.000Z",
          },
          error: null,
        };
      }
      const found = rowsOf(table).filter((row) => filters.every((fn) => fn(row)));
      if (single) return { data: found[0] ? { ...found[0] } : null, error: null };
      return { data: found.map((row) => ({ ...row })), error: null };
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
            user: { id: "user-photos", email: "office@photos.test", user_metadata: {} },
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
        if (job && args?.p_job) {
          Object.assign(job, args.p_job, {
            version: Number(job.version ?? 1) + 1,
          });
        }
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

  return { tables, client };
}

function visitTwoRows(): Row[] {
  return [
    {
      index: 1,
      kind: "diagnose",
      status: "done",
      date: todayIsoDate(),
      startTime: "09:00",
      durationMinutes: 60,
      completedAt: "2026-12-22T17:00:00.000Z",
      outcome: "parts_needed",
      invoiceId: null,
      stretches: [],
      beforePhotos: [VISIT1_BEFORE],
      afterPhotos: [VISIT1_AFTER],
    },
    {
      index: 2,
      kind: "repair",
      status: "in_progress",
      date: todayIsoDate(),
      startTime: "13:00",
      durationMinutes: 90,
      completedAt: null,
      outcome: null,
      invoiceId: null,
      stretches: [],
    },
  ];
}

function seedTables(opts?: {
  beforePhotos?: Photo[];
  afterPhotos?: Photo[];
  currentVisitIndex?: number;
  visits?: Row[];
  status?: string;
}): Record<string, Row[]> {
  const job = emptyJob({
    id: JOB,
    title: "No cooling",
    customerId: "cus-1",
    date: todayIsoDate(),
    startTime: "09:00",
    status: (opts?.status as "in_progress") ?? "in_progress",
    assigneeId: "mem-1",
    beforePhotos: opts?.beforePhotos ?? [],
    afterPhotos: opts?.afterPhotos ?? [],
    currentVisitIndex: opts?.currentVisitIndex ?? 1,
  });
  const row = {
    ...jobToRow(job, ORG),
    version: 1,
    updated_at: "2026-12-22T18:00:00.000Z",
  };
  if (opts?.visits) row.visits = opts.visits;
  return {
    customers: [
      {
        id: "cus-1",
        organization_id: ORG,
        company_name: "Chen HVAC",
        customer_type: "commercial",
        version: 1,
      },
    ],
    jobs: [row],
    job_staff: [
      {
        job_id: JOB,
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
    team_members: [
      {
        id: "mem-1",
        organization_id: ORG,
        full_name: "Alex Tech",
        title: "Tech",
        email: "alex@shop.test",
        phone: "",
        status: "active",
        role_id: "crew_standard",
        auth_user_id: "user-photos",
        version: 1,
      },
    ],
    quotes: [],
    quote_staff: [],
    parts_requests: [],
    parts_request_lines: [],
  };
}

async function openShop(role: "owner" | "tech", tables = seedTables()) {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-test-key";
  const shop = createShop(tables, role);
  currentClient = shop.client;
  setWorkspaceClientForTests(shop.client as never);
  await ensureWorkspace({ force: true });
  await loadScreenData("/team");
  await loadScreenData(`/jobs/${JOB}`);
  return shop;
}

function otherPersonSaved(
  shop: { tables: Record<string, Row[]> },
  patch: Row,
) {
  const job = savedJob(shop);
  Object.assign(job, patch, { version: Number(job.version ?? 1) + 1 });
}

function addPhoto(kind: "before" | "after", next: Photo) {
  const job = getJob(JOB);
  assert.ok(job);
  const key = kind === "before" ? "beforePhotos" : "afterPhotos";
  updateVisitFields(JOB, {
    [key]: [...(job[key] || []), next],
  });
}

describe("saving photos from two copies of a job", () => {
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
    setWorkspaceClientForTests(null);
    currentClient = null;
    await browserWindow?.happyDOM.close();
    browserWindow = null;
    if (previousUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = previousUrl;
    if (previousKey === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    else process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = previousKey;
  });

  for (const saver of ["owner", "tech"] as const) {
    for (const kind of ["before", "after"] as const) {
      it(`keeps both ${kind} photos when the ${saver === "owner" ? "office" : "tech"} saves second`, async () => {
        const shop = await openShop(saver);
        const first = saver === "owner" ? (kind === "before" ? TECH_BEFORE : TECH_AFTER) : kind === "before" ? OFFICE_BEFORE : OFFICE_AFTER;
        const second = saver === "owner" ? (kind === "before" ? OFFICE_BEFORE : OFFICE_AFTER) : kind === "before" ? TECH_BEFORE : TECH_AFTER;
        const field = kind === "before" ? "before_photos" : "after_photos";
        otherPersonSaved(shop, { [field]: [first] });
        addPhoto(kind, second);
        await workspaceWritesSettled();
        assert.deepEqual(photoIds(savedJob(shop)[field]), [first.id, second.id].sort());
        assert.doesNotMatch(notice(), /changed by someone else/);
      });
    }
  }

  for (const saver of ["owner", "tech"] as const) {
    it(`keeps both visit 2 photos when the ${saver === "owner" ? "office" : "tech"} saves second`, async () => {
      const shop = await openShop(
        saver,
        seedTables({
          beforePhotos: [],
          afterPhotos: [],
          currentVisitIndex: 2,
          visits: visitTwoRows(),
          status: "in_progress",
        }),
      );
      const first = saver === "owner" ? VISIT2_TECH : VISIT2_OFFICE;
      const second = saver === "owner" ? VISIT2_OFFICE : VISIT2_TECH;
      otherPersonSaved(shop, { before_photos: [first] });
      addPhoto("before", second);
      await workspaceWritesSettled();
      assert.deepEqual(photoIds(savedJob(shop).before_photos), [first.id, second.id].sort());
      assert.deepEqual(photoIds(savedJob(shop).after_photos), []);
      assert.deepEqual(visitPhotos(savedJob(shop), 1), {
        before: ["ph-before-1"],
        after: ["ph-after-1"],
      });
      assert.equal(photoIds(savedJob(shop).before_photos).includes("ph-before-1"), false);
      assert.doesNotMatch(notice(), /changed by someone else/);
    });
  }

  it("keeps visit 1 photos and a photo added while the return visit is booked", async () => {
    const shop = await openShop(
      "owner",
      seedTables({
        beforePhotos: [VISIT1_BEFORE],
        afterPhotos: [VISIT1_AFTER],
        status: "done",
      }),
    );
    completeVisit(JOB, { visitNotes: "Visit 1 finished" });
    await workspaceWritesSettled();
    otherPersonSaved(shop, {
      before_photos: [VISIT1_BEFORE, LATE_PHOTO],
      after_photos: [VISIT1_AFTER],
    });
    const scheduled = scheduleReturnVisitOnJob({
      jobId: JOB,
      date: todayIsoDate(),
      startTime: "13:00",
    });
    assert.equal(scheduled.ok, true);
    await workspaceWritesSettled();
    const saved = savedJob(shop);
    assert.deepEqual(visitPhotos(saved, 1), {
      before: ["ph-before-1"],
      after: ["ph-after-1"],
    });
    assert.equal(photoIds(saved.before_photos).includes("ph-before-1"), false);
    assert.equal(photoIds(saved.after_photos).includes("ph-after-1"), false);
    const onJob = [
      ...photoIds(saved.before_photos),
      ...photoIds(saved.after_photos),
      ...visitPhotos(saved, 1).before,
      ...visitPhotos(saved, 2).before,
    ];
    assert.equal(onJob.includes("ph-late"), true);
    assert.doesNotMatch(notice(), /changed by someone else/);
  });

  it("refuses two different job titles and shows the notice", async () => {
    const shop = await openShop("owner");
    otherPersonSaved(shop, { title: "No heat" });
    const job = getJob(JOB);
    assert.ok(job);
    upsertJob({ ...job, title: "No airflow" });
    await workspaceWritesSettled();
    assert.equal(savedJob(shop).title, "No heat");
    assert.match(notice(), /changed by someone else/);
    assert.equal(getJob(JOB)?.title, "No heat");
  });

  it("saves a photo and a title change from two copies", async () => {
    const shop = await openShop("owner");
    otherPersonSaved(shop, { title: "No heat" });
    addPhoto("before", OFFICE_BEFORE);
    await workspaceWritesSettled();
    assert.equal(savedJob(shop).title, "No heat");
    assert.deepEqual(photoIds(savedJob(shop).before_photos), ["ph-office-before"]);
    assert.doesNotMatch(notice(), /changed by someone else/);

    resetWorkspace();
    setWorkspaceClientForTests(null);
    currentClient = null;
    const second = await openShop("owner");
    otherPersonSaved(second, { before_photos: [TECH_BEFORE] });
    const job = getJob(JOB);
    assert.ok(job);
    upsertJob({ ...job, title: "No airflow" });
    await workspaceWritesSettled();
    assert.equal(savedJob(second).title, "No airflow");
    assert.deepEqual(photoIds(savedJob(second).before_photos), ["ph-tech-before"]);
    assert.doesNotMatch(notice(), /changed by someone else/);
  });
});
