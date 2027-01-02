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

const UPLOAD_WAIT_REASON = "A photo is still uploading. Try again in a moment.";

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
  applyRemoteJobRowForTests,
  ensureWorkspace,
  resetWorkspace,
  setWorkspaceClientForTests,
  setWorkspaceStateForTests,
  uploadVisitPhoto,
  workspaceWritesSettled,
} = await import("./workspace/store.ts");

const ORG = "org-photos";
const JOB = "job-1";
const VISIT1_BEFORE: Photo = {
  id: "ph-before-1",
  label: "before-1.jpg",
  createdAt: "2026-12-22T17:00:00.000Z",
  path: `${ORG}/${JOB}/before/ph-before-1.jpg`,
  url: null,
};
const VISIT1_AFTER: Photo = {
  id: "ph-after-1",
  label: "after-1.jpg",
  createdAt: "2026-12-22T17:00:00.000Z",
  path: `${ORG}/${JOB}/after/ph-after-1.jpg`,
  url: null,
};

let browserWindow: (Window & { happyDOM: { close: () => Promise<void> } }) | null =
  null;
let openShopHandle: ReturnType<typeof createShop> | null = null;

function memoryIndexedDb() {
  const databases = new Map<string, Map<string, unknown>>();
  return {
    open(name: string) {
      const request: {
        result: unknown;
        onupgradeneeded: ((event: { target: unknown }) => void) | null;
        onsuccess: ((event: { target: unknown }) => void) | null;
        onerror: ((event: { target: unknown }) => void) | null;
      } = { result: null, onupgradeneeded: null, onsuccess: null, onerror: null };
      queueMicrotask(() => {
        const created = !databases.has(name);
        if (created) databases.set(name, new Map());
        const rows = databases.get(name)!;
        request.result = {
          objectStoreNames: { contains: (store: string) => store === "photos" },
          createObjectStore() {
            return undefined;
          },
          close() {
            return undefined;
          },
          transaction() {
            const tx: {
              oncomplete: (() => void) | null;
              onerror: (() => void) | null;
              error: Error | null;
              objectStore: () => {
                put: (value: unknown, key: string) => void;
                get: (key: string) => {
                  onsuccess: (() => void) | null;
                  onerror: (() => void) | null;
                  result: unknown;
                };
                delete: (key: string) => void;
              };
            } = {
              oncomplete: null,
              onerror: null,
              error: null,
              objectStore: () => ({
                put(value, key) {
                  rows.set(key, value);
                  queueMicrotask(() => tx.oncomplete?.());
                },
                get(key) {
                  const read = {
                    onsuccess: null as (() => void) | null,
                    onerror: null as (() => void) | null,
                    result: undefined as unknown,
                  };
                  queueMicrotask(() => {
                    read.result = rows.get(key);
                    read.onsuccess?.();
                  });
                  return read;
                },
                delete(key) {
                  rows.delete(key);
                  queueMicrotask(() => tx.oncomplete?.());
                },
              }),
            };
            return tx;
          },
        };
        if (created) request.onupgradeneeded?.({ target: request });
        request.onsuccess?.({ target: request });
      });
      return request;
    },
    deleteDatabase(name: string) {
      databases.delete(name);
      const request: {
        onsuccess: (() => void) | null;
        onerror: (() => void) | null;
        onblocked: (() => void) | null;
      } = { onsuccess: null, onerror: null, onblocked: null };
      queueMicrotask(() => request.onsuccess?.());
      return request;
    },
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
  scope.indexedDB = memoryIndexedDb();
  scope.URL = browserWindow.URL;
  if (typeof browserWindow.URL.createObjectURL !== "function") {
    browserWindow.URL.createObjectURL = () => "blob:http://localhost/photo";
    browserWindow.URL.revokeObjectURL = () => undefined;
  }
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

function photoPaths(value: unknown) {
  return ((value as Photo[] | undefined) ?? []).map((item) => item.path);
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
    beforePaths: photoPaths(visit?.beforePhotos),
    afterPaths: photoPaths(visit?.afterPhotos),
  };
}

function createShop(tables: Record<string, Row[]>, loginRole = "owner") {
  const controls = {
    hangPhotoUpload: false,
    failPhotoUpload: false,
    photoUploadWaiters: [] as Array<() => void>,
    releasePhotoUpload: null as null | (() => void),
    hangJobWrite: false,
    jobWriteWaiters: [] as Array<() => void>,
    releaseJobWrite: null as null | (() => void),
    uploadCalls: [] as string[],
    uploadedPhotos: [] as string[],
  };
  const rowsOf = (table: string) =>
    (tables[table.replace(/_no_prices$/, "")] ??= []);

  async function holdIfNeeded(
    kind: "photo" | "job",
  ) {
    if (kind === "photo" && controls.hangPhotoUpload) {
      await new Promise<void>((resolve) => {
        controls.photoUploadWaiters.push(resolve);
        controls.releasePhotoUpload = () => {
          controls.hangPhotoUpload = false;
          for (const waiter of controls.photoUploadWaiters.splice(0)) waiter();
        };
      });
    }
    if (kind === "job" && controls.hangJobWrite) {
      await new Promise<void>((resolve) => {
        controls.jobWriteWaiters.push(resolve);
        controls.releaseJobWrite = () => {
          controls.hangJobWrite = false;
          for (const waiter of controls.jobWriteWaiters.splice(0)) waiter();
        };
      });
    }
  }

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
      if ((write || patch) && table === "jobs") await holdIfNeeded("job");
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
        await holdIfNeeded("job");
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
    storage: {
      from: () => ({
        upload: async (path: string) => {
          controls.uploadCalls.push(path);
          await holdIfNeeded("photo");
          if (controls.failPhotoUpload) {
            return { data: null, error: { message: "connection failed" } };
          }
          controls.uploadedPhotos.push(path);
          return { data: { path }, error: null };
        },
        createSignedUrl: async (path: string) => ({
          data: { signedUrl: `https://example.supabase.co/signed/${path}` },
          error: null,
        }),
      }),
    },
  };

  return { tables, client, controls };
}

function seedTables(opts?: {
  beforePhotos?: Photo[];
  afterPhotos?: Photo[];
  currentVisitIndex?: number;
  visits?: Row[];
}): Record<string, Row[]> {
  const job = emptyJob({
    id: JOB,
    title: "No cooling",
    customerId: "cus-1",
    date: todayIsoDate(),
    startTime: "09:00",
    status: "in_progress",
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

async function openShop(tables = seedTables()) {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-test-key";
  const shop = createShop(tables);
  openShopHandle = shop;
  currentClient = shop.client;
  setWorkspaceClientForTests(shop.client as never);
  await ensureWorkspace({ force: true });
  const { loadScreenData } = await import("./workspace/store.ts");
  await loadScreenData("/team");
  await loadScreenData(`/jobs/${JOB}`);
  return shop;
}

async function waitUntil(done: () => boolean, message: string, timeout = 4000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    if (done()) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  assert.fail(message);
}

function finishVisit() {
  completeVisit(JOB, { visitNotes: "Visit 1 finished" });
}

function bookReturnVisit() {
  return scheduleReturnVisitOnJob({
    jobId: JOB,
    date: todayIsoDate(),
    startTime: "13:00",
  });
}

function jobSnapshot() {
  const job = getJob(JOB);
  assert.ok(job);
  return {
    status: job.status,
    date: job.date,
    startTime: job.startTime,
    currentVisitIndex: job.currentVisitIndex,
    beforePhotos: structuredClone(job.beforePhotos || []),
    afterPhotos: structuredClone(job.afterPhotos || []),
    visits: structuredClone(job.visits || []),
  };
}

async function addUploadingPhoto(
  shop: Awaited<ReturnType<typeof openShop>>,
  kind: "before" | "after",
) {
  shop.controls.hangPhotoUpload = true;
  const file = new File(["photo-bytes"], `${kind}.jpg`, { type: "image/jpeg" });
  const stub = await uploadVisitPhoto({ jobId: JOB, kind, file });
  const job = getJob(JOB);
  assert.ok(job);
  updateVisitFields(JOB, {
    [kind === "before" ? "beforePhotos" : "afterPhotos"]: [
      ...(kind === "before" ? job.beforePhotos || [] : job.afterPhotos || []),
      stub,
    ],
  });
  await waitUntil(
    () => shop.controls.photoUploadWaiters.length >= 1,
    "photo upload did not start",
  );
  assert.equal(stub.path.startsWith("local:"), true);
  return stub;
}

async function finishPhotoUpload(shop: Awaited<ReturnType<typeof openShop>>) {
  shop.controls.releasePhotoUpload?.();
  await waitUntil(
    () => {
      const job = getJob(JOB);
      const photos = [...(job?.beforePhotos || []), ...(job?.afterPhotos || [])];
      return photos.every((photo) => photo.path && !photo.path.startsWith("local:"));
    },
    "photo did not finish uploading",
  );
  await workspaceWritesSettled();
}

describe("photos while a return visit is booked", () => {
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
    openShopHandle?.controls.releasePhotoUpload?.();
    openShopHandle?.controls.releaseJobWrite?.();
    if (openShopHandle) {
      openShopHandle.controls.hangPhotoUpload = false;
      openShopHandle.controls.hangJobWrite = false;
    }
    await waitUntil(
      () => {
        const job = getJob(JOB);
        const photos = [...(job?.beforePhotos || []), ...(job?.afterPhotos || [])];
        return photos.every((photo) => !photo.path?.startsWith("local:"));
      },
      "photo upload did not finish before cleanup",
    ).catch(() => undefined);
    await workspaceWritesSettled().catch(() => undefined);
    openShopHandle = null;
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

  it("refuses booking while a before photo is still uploading", async () => {
    const shop = await openShop();
    finishVisit();
    await workspaceWritesSettled();
    await addUploadingPhoto(shop, "before");
    const before = jobSnapshot();
    const scheduled = bookReturnVisit();
    assert.equal(scheduled.ok, false);
    if (!scheduled.ok) assert.equal(scheduled.reason, UPLOAD_WAIT_REASON);
    assert.deepEqual(jobSnapshot(), before);
  });

  it("refuses booking while an after photo is still uploading", async () => {
    const shop = await openShop();
    finishVisit();
    await workspaceWritesSettled();
    await addUploadingPhoto(shop, "after");
    const before = jobSnapshot();
    const scheduled = bookReturnVisit();
    assert.equal(scheduled.ok, false);
    if (!scheduled.ok) assert.equal(scheduled.reason, UPLOAD_WAIT_REASON);
    assert.deepEqual(jobSnapshot(), before);
  });

  it("books the return visit after a photo finishes uploading", async () => {
    const shop = await openShop();
    finishVisit();
    await workspaceWritesSettled();
    const stub = await addUploadingPhoto(shop, "before");
    const refused = bookReturnVisit();
    assert.equal(refused.ok, false);
    await finishPhotoUpload(shop);
    const scheduled = bookReturnVisit();
    assert.equal(scheduled.ok, true);
    await workspaceWritesSettled();
    const saved = savedJob(shop);
    assert.deepEqual(photoIds(saved.before_photos), []);
    assert.deepEqual(photoIds(saved.after_photos), []);
    assert.deepEqual(visitPhotos(saved, 1).before, [stub.id]);
    assert.equal(
      visitPhotos(saved, 1).beforePaths.every((path) => path && !path.startsWith("local:")),
      true,
    );
    const job = getJob(JOB);
    assert.deepEqual(job?.beforePhotos ?? [], []);
    assert.deepEqual(job?.afterPhotos ?? [], []);
  });

  it("keeps a finished photo on the first visit when booking starts during the photo save", async () => {
    const shop = await openShop();
    finishVisit();
    await workspaceWritesSettled();
    shop.controls.hangPhotoUpload = true;
    shop.controls.hangJobWrite = true;
    const file = new File(["photo-bytes"], "before.jpg", { type: "image/jpeg" });
    const stub = await uploadVisitPhoto({ jobId: JOB, kind: "before", file });
    const job = getJob(JOB);
    assert.ok(job);
    updateVisitFields(JOB, { beforePhotos: [...(job.beforePhotos || []), stub] });
    await waitUntil(
      () => shop.controls.photoUploadWaiters.length >= 1,
      "photo upload did not start",
    );
    shop.controls.releasePhotoUpload?.();
    await waitUntil(
      () =>
        (getJob(JOB)?.beforePhotos || []).some(
          (photo) => photo.id === stub.id && photo.path && !photo.path.startsWith("local:"),
        ),
      "photo upload did not finish",
    );
    await waitUntil(
      () => shop.controls.jobWriteWaiters.length >= 1,
      "photo save did not start",
    );
    const scheduled = bookReturnVisit();
    assert.equal(scheduled.ok, true);
    shop.controls.releaseJobWrite?.();
    await workspaceWritesSettled();
    const saved = savedJob(shop);
    assert.deepEqual(photoIds(saved.before_photos), []);
    assert.deepEqual(photoIds(saved.after_photos), []);
    assert.deepEqual(visitPhotos(saved, 1).before, [stub.id]);
    assert.equal(
      visitPhotos(saved, 1).beforePaths.some((path) => path?.startsWith("local:")),
      false,
    );
  });

  it("books when the job has no photos", async () => {
    const shop = await openShop();
    finishVisit();
    await workspaceWritesSettled();
    const scheduled = bookReturnVisit();
    assert.equal(scheduled.ok, true);
    await workspaceWritesSettled();
    assert.equal(getJob(JOB)?.currentVisitIndex, 2);
    assert.equal(savedJob(shop).current_visit_index, 2);
  });

  it("books when every photo has already been uploaded", async () => {
    const shop = await openShop(
      seedTables({ beforePhotos: [VISIT1_BEFORE], afterPhotos: [VISIT1_AFTER] }),
    );
    finishVisit();
    await workspaceWritesSettled();
    const scheduled = bookReturnVisit();
    assert.equal(scheduled.ok, true);
    await workspaceWritesSettled();
    const saved = savedJob(shop);
    assert.deepEqual(photoIds(saved.before_photos), []);
    assert.deepEqual(photoIds(saved.after_photos), []);
    assert.deepEqual(visitPhotos(saved, 1), {
      before: ["ph-before-1"],
      after: ["ph-after-1"],
      beforePaths: [VISIT1_BEFORE.path],
      afterPaths: [VISIT1_AFTER.path],
    });
  });

  it("retries a failed office upload and books after the photo is saved", async () => {
    const shop = await openShop();
    finishVisit();
    await workspaceWritesSettled();
    shop.controls.failPhotoUpload = true;
    const file = new File(["photo-bytes"], "before.jpg", { type: "image/jpeg" });
    const stub = await uploadVisitPhoto({ jobId: JOB, kind: "before", file });
    const job = getJob(JOB);
    assert.ok(job);
    updateVisitFields(JOB, { beforePhotos: [...(job.beforePhotos || []), stub] });
    await waitUntil(
      () => shop.controls.uploadCalls.length >= 1,
      "photo upload did not start",
    );
    await waitUntil(
      () =>
        (getJob(JOB)?.beforePhotos || []).some(
          (photo) => photo.id === stub.id && photo.path?.startsWith("local:"),
        ),
      "failed photo did not stay on the job",
    );
    await workspaceWritesSettled();
    shop.controls.failPhotoUpload = false;
    const refused = bookReturnVisit();
    assert.equal(refused.ok, false);
    if (!refused.ok) {
      assert.equal(refused.reason, "A photo is still uploading. Try again in a moment.");
    }
    await waitUntil(
      () =>
        (getJob(JOB)?.beforePhotos || []).some(
          (photo) => photo.id === stub.id && photo.path && !photo.path.startsWith("local:"),
        ),
      "retry did not finish the photo upload",
    );
    await workspaceWritesSettled();
    const scheduled = bookReturnVisit();
    assert.equal(scheduled.ok, true);
    await workspaceWritesSettled();
    const saved = savedJob(shop);
    assert.deepEqual(photoIds(saved.before_photos), []);
    assert.deepEqual(visitPhotos(saved, 1).before, [stub.id]);
    assert.equal(
      visitPhotos(saved, 1).beforePaths.every((path) => path && !path.startsWith("local:")),
      true,
    );
  });

  it("starts only one upload when booking is pressed twice", async () => {
    const shop = await openShop();
    finishVisit();
    await workspaceWritesSettled();
    await addUploadingPhoto(shop, "before");
    assert.equal(bookReturnVisit().ok, false);
    assert.equal(bookReturnVisit().ok, false);
    await new Promise((resolve) => setTimeout(resolve, 80));
    assert.equal(shop.controls.uploadCalls.length, 1);
    shop.controls.releasePhotoUpload?.();
    await finishPhotoUpload(shop);
    assert.equal(shop.controls.uploadCalls.length, 1);
  });

  it("keeps an uploaded photo when a live update arrives before the save", async () => {
    const shop = await openShop();
    finishVisit();
    await workspaceWritesSettled();
    shop.controls.hangJobWrite = true;
    const current = getJob(JOB);
    assert.ok(current);
    upsertJob({ ...current, title: "Hold the next save" });
    await waitUntil(
      () => shop.controls.jobWriteWaiters.length >= 1,
      "job save did not start",
    );
    shop.controls.hangPhotoUpload = true;
    const file = new File(["photo-bytes"], "before.jpg", { type: "image/jpeg" });
    const stub = await uploadVisitPhoto({ jobId: JOB, kind: "before", file });
    const job = getJob(JOB);
    assert.ok(job);
    updateVisitFields(JOB, { beforePhotos: [...(job.beforePhotos || []), stub] });
    await waitUntil(
      () => shop.controls.photoUploadWaiters.length >= 1,
      "photo upload did not start",
    );
    shop.controls.releasePhotoUpload?.();
    await waitUntil(
      () =>
        (getJob(JOB)?.beforePhotos || []).some(
          (photo) => photo.id === stub.id && photo.path && !photo.path.startsWith("local:"),
        ),
      "photo upload did not finish",
    );
    const theirs = {
      id: "ph-theirs",
      label: "theirs.jpg",
      createdAt: "2026-12-22T17:05:00.000Z",
      path: `${ORG}/${JOB}/before/ph-theirs.jpg`,
      url: null,
    };
    const row = savedJob(shop);
    row.before_photos = [theirs];
    row.version = Number(row.version ?? 1) + 1;
    applyRemoteJobRowForTests({ ...row });
    shop.controls.releaseJobWrite?.();
    await workspaceWritesSettled();
    assert.deepEqual(photoIds(savedJob(shop).before_photos), [stub.id, "ph-theirs"].sort());
    assert.equal(photoIds(savedJob(shop).before_photos).filter((id) => id === stub.id).length, 1);
  });

  it("keeps visit 1 photos off visit 2 when a live update arrives before the save", async () => {
    const visitOneBefore = {
      id: "ph-before-1",
      label: "before-1.jpg",
      createdAt: "2026-12-22T17:00:00.000Z",
      path: `${ORG}/${JOB}/before/ph-before-1.jpg`,
      url: null,
    };
    const visits = [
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
        beforePhotos: [visitOneBefore],
        afterPhotos: [],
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
    const shop = await openShop(
      seedTables({ beforePhotos: [], afterPhotos: [], currentVisitIndex: 2, visits }),
    );
    shop.controls.hangJobWrite = true;
    const held = getJob(JOB);
    assert.ok(held);
    upsertJob({ ...held, title: "Hold the next save" });
    await waitUntil(
      () => shop.controls.jobWriteWaiters.length >= 1,
      "job save did not start",
    );
    shop.controls.hangPhotoUpload = true;
    const file = new File(["photo-bytes"], "before.jpg", { type: "image/jpeg" });
    const stub = await uploadVisitPhoto({ jobId: JOB, kind: "before", file });
    const job = getJob(JOB);
    assert.ok(job);
    updateVisitFields(JOB, { beforePhotos: [...(job.beforePhotos || []), stub] });
    await waitUntil(
      () => shop.controls.photoUploadWaiters.length >= 1,
      "photo upload did not start",
    );
    shop.controls.releasePhotoUpload?.();
    await waitUntil(
      () =>
        (getJob(JOB)?.beforePhotos || []).some(
          (photo) => photo.id === stub.id && photo.path && !photo.path.startsWith("local:"),
        ),
      "photo upload did not finish",
    );
    const theirs = {
      id: "ph-visit2-theirs",
      label: "visit-2-theirs.jpg",
      createdAt: "2026-12-22T17:05:00.000Z",
      path: `${ORG}/${JOB}/before/ph-visit2-theirs.jpg`,
      url: null,
    };
    const row = savedJob(shop);
    row.before_photos = [theirs];
    row.version = Number(row.version ?? 1) + 1;
    applyRemoteJobRowForTests({ ...row });
    shop.controls.releaseJobWrite?.();
    await workspaceWritesSettled();
    assert.deepEqual(photoIds(savedJob(shop).before_photos), [stub.id, "ph-visit2-theirs"].sort());
    assert.equal(photoIds(savedJob(shop).before_photos).includes("ph-before-1"), false);
    assert.deepEqual(visitPhotos(savedJob(shop), 1).before, ["ph-before-1"]);
  });

  it("books without an organization while a photo is still on the device", () => {
    const localPhoto = {
      id: "ph-local",
      label: "local.jpg",
      createdAt: "2026-12-22T17:00:00.000Z",
      path: "local:ph-local",
      url: null,
    };
    const job = emptyJob({
      id: JOB,
      title: "No cooling",
      customerId: "cus-1",
      date: todayIsoDate(),
      startTime: "09:00",
      status: "done",
      beforePhotos: [localPhoto],
    });
    setWorkspaceStateForTests({
      ready: true,
      orgId: null,
      membershipRole: "owner",
      jobs: [job],
    });
    upsertJob(job, { skipFlow: true });
    const scheduled = bookReturnVisit();
    assert.equal(scheduled.ok, true);
  });
});
