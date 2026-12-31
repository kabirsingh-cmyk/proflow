import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { register } from "node:module";
import { after, afterEach, beforeEach, describe, it } from "node:test";
import { Window } from "happy-dom";

register(new URL("../../scripts/test-next-hooks.mjs", import.meta.url));
import { addCustomersBulk, displayName, emptyCustomer, emptySite, upsertCustomer } from "./customers.ts";
import {
  completeVisit,
  emptyJob,
  getJob,
  rescheduleJobToSlot,
  startVisit,
  updateVisitFields,
  upsertJob,
} from "./schedule.ts";
import {
  ensureTimesheetsHydrated,
  getTimesheetsSnapshot,
  setTimesheetRemoteForTests,
} from "./timesheets.ts";
import { saveSettings } from "./settings.ts";
import { emptyQuote, upsertQuote } from "./quotes.ts";
import { emptyRequest, upsertRequest } from "./requests.ts";
import { emptyCrew, emptyMember, upsertCrew, upsertMember } from "./team.ts";
import {
  bindVisitOfflineScope,
  clearVisitOfflineCache,
  listCachedVisitJobs,
  readVisitOfflineRecord,
  readVisitOfflineWorkspace,
} from "./visit-offline.ts";
import {
  applyRemoteJobRowForTests,
  dismissFailedSaves,
  dismissSaveNotice,
  ensureWorkspace,
  getWorkspaceState,
  loadScreenData,
  resetWorkspace,
  resetWorkspaceSessionForTests,
  retryFailedSaves,
  setWorkspaceClientForTests,
  setWorkspaceStateForTests,
  workspaceDeleteCustomer,
  workspaceHasUnsavedSaves,
  workspaceMarkCustomerHasJob,
  workspaceSaveSettings,
  workspaceWritesSettled,
} from "./workspace/store.ts";
import { fetchWithRestTimeout, setRestTimeoutMsForTests } from "./supabase/client.ts";

type Row = Record<string, unknown>;

type QueryCall = {
  table: string;
  action: "select" | "insert" | "update" | "upsert" | "delete";
  filters: Array<[string, string]>;
  payload: unknown;
};

let browserWindow: (Window & { happyDOM: { close: () => Promise<void> } }) | null =
  null;
const mountedRoots: Array<{ unmount: () => void }> = [];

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
                get: (key: string) => { onsuccess: (() => void) | null; onerror: (() => void) | null; result: unknown };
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
  browserWindow = new Window({ url: "http://localhost/customers" });
  const scope = globalThis as typeof globalThis & Record<string, unknown>;
  scope.window = browserWindow;
  scope.document = browserWindow.document;
  scope.Event = browserWindow.Event;
  scope.CustomEvent = browserWindow.CustomEvent;
  Object.defineProperty(browserWindow.navigator, "onLine", {
    configurable: true,
    value: true,
  });
  scope.localStorage = browserWindow.localStorage;
  scope.sessionStorage = browserWindow.sessionStorage;
  scope.indexedDB = memoryIndexedDb();
  scope.URL = browserWindow.URL;
  if (typeof browserWindow.URL.createObjectURL !== "function") {
    browserWindow.URL.createObjectURL = () => "blob:http://localhost/photo";
    browserWindow.URL.revokeObjectURL = () => undefined;
  }
  scope.HTMLElement = browserWindow.HTMLElement;
  scope.Node = browserWindow.Node;
  scope.MutationObserver = browserWindow.MutationObserver;
  scope.getComputedStyle = browserWindow.getComputedStyle.bind(browserWindow);
  scope.requestAnimationFrame = (callback: FrameRequestCallback) =>
    setTimeout(() => callback(Date.now()), 0) as unknown as number;
  scope.cancelAnimationFrame = (id: number) => clearTimeout(id);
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

function matches(row: Row, filters: Array<[string, string]>) {
  return filters.every(([column, value]) => {
    if (column === "version") return String(row.version ?? 1) === value;
    return String(row[column] ?? "") === value;
  });
}

/** Postgres returns the keys of a saved object by length, then by name. */
function asPostgres<T>(value: T): T {
  if (Array.isArray(value)) return value.map(asPostgres) as T;
  if (!value || typeof value !== "object") return value;
  const entries = Object.entries(value).sort(
    ([a], [b]) => a.length - b.length || (a < b ? -1 : 1),
  );
  return Object.fromEntries(entries.map(([key, nested]) => [key, asPostgres(nested)])) as T;
}

function createShop() {
  const calls: QueryCall[] = [];
  const tables: Record<string, Row[]> = {
    customers: [
      {
        id: "cus-1",
        organization_id: "org-review",
        company_name: "Chen HVAC",
        customer_type: "commercial",
        first_name: "Li",
        last_name: "Chen",
        phone: "555-0100",
        email: "li@chen.test",
        has_job: false,
        unpaid_cents: 0,
        version: 1,
        created_at: "2026-01-01T00:00:00.000Z",
        updated_at: "2026-01-01T00:00:00.000Z",
      },
    ],
    sites: [],
    customer_notes: [],
    customer_staff: [
      {
        customer_id: "cus-1",
        organization_id: "org-review",
        tags: [],
        custom_field_values: {},
        profile: {},
        version: 1,
      },
    ],
    site_staff: [],
    jobs: [
      {
        id: "job-1",
        organization_id: "org-review",
        kind: "job",
        title: "Tune-up",
        customer_id: "cus-1",
        date: "2026-12-22",
        start_time: "09:00",
        duration_minutes: 60,
        status: "scheduled",
        visits: [
          {
            index: 1,
            kind: "diagnose",
            status: "scheduled",
            date: "2026-12-22",
            startTime: "09:00",
            durationMinutes: 60,
            completedAt: null,
            outcome: null,
            invoiceId: null,
            stretches: [],
          },
        ],
        version: 1,
        updated_at: "2026-01-01T00:00:00.000Z",
      },
    ],
    job_staff: [
      {
        job_id: "job-1",
        organization_id: "org-review",
        visit_notes: "",
        internal_notes: "",
        diagnose_notes: "",
        access_notes: "",
      },
    ],
    quotes: [
      {
        id: "quo-1",
        organization_id: "org-review",
        number: 1040,
        customer_id: "cus-1",
        site_id: "",
        status: "draft",
        title: "Spring service",
        version: 1,
        updated_at: "2026-01-01T00:00:00.000Z",
      },
    ],
    quote_staff: [
      {
        quote_id: "quo-1",
        organization_id: "org-review",
        private_notes: "",
        activity: [],
        custom_field_values: {},
        version: 1,
      },
    ],
    requests: [
      {
        id: "req-1",
        organization_id: "org-review",
        customer_id: "cus-1",
        site_id: "",
        title: "No heat",
        details: "",
        lifecycle: "open",
        version: 1,
        updated_at: "2026-01-01T00:00:00.000Z",
      },
    ],
    team_members: [
      {
        id: "mem-1",
        organization_id: "org-review",
        full_name: "Alex Tech",
        title: "Tech",
        email: "alex@shop.test",
        phone: "",
        status: "active",
        role_id: "crew_standard",
        version: 1,
        created_at: "2026-01-01T00:00:00.000Z",
        updated_at: "2026-01-01T00:00:00.000Z",
      },
    ],
    crews: [
      {
        id: "crew-1",
        organization_id: "org-review",
        name: "North",
        color: "#111111",
        start_location: "",
        end_location: "",
        work_start: "08:00",
        work_end: "17:00",
        work_days: [1, 2, 3, 4, 5],
        member_ids: [],
        version: 1,
        created_at: "2026-01-01T00:00:00.000Z",
        updated_at: "2026-01-01T00:00:00.000Z",
      },
    ],
    organizations: [
      {
        id: "org-review",
        name: "Review Shop",
        slug: "review-shop",
        settings: {
          businessName: "Review Shop",
          phone: "OLD",
          onboardingComplete: true,
        },
        seeded_at: "2026-12-01T00:00:00.000Z",
        version: 1,
      },
    ],
  };

  const controls = {
    failInsert: new Set<string>(),
    loseInsert: new Set<string>(),
    loseUpdate: new Set<string>(),
    /** Fail the next insert or update on this table, before it saves. */
    failWriteOnce: new Set<string>(),
    /** Save the next write on this table or function, then lose the reply. */
    dropReplyOnce: new Set<string>(),
    /** Fail every read and save until this is turned off. */
    offline: false,
    /** Runs once, right after the next saved update. Used for another person's save. */
    afterNextUpdate: null as null | (() => void),
    loseCustomerUpdate: false,
    settingsRefusal: "null" as "null" | "empty",
    failNextSettings: false,
    loseSettingsReply: false,
    /** Leave the next write unanswered until the request is aborted. */
    hangOnce: false,
    /** Fail the next tech visit save. */
    failTechVisitOnce: false,
    /** Fail every tech visit save. */
    failTechVisit: false,
    /** Refuse every tech visit save. */
    refuseTechVisit: false,
    refuseTechVisitMessage: "You are not assigned to this job",
    /** Leave the next tech visit save unanswered until the test releases it. */
    hangTechVisit: false,
    holdTechVisitOnce: false,
    hangTechVisitWaiters: [] as Array<() => void>,
    holdTechVisitWaiters: [] as Array<() => void>,
    releaseTechVisitHang: null as null | (() => void),
    releaseTechVisitHold: null as null | (() => void),
    /** Refuse a customer delete with the keep-with-records error. */
    refuseCustomerDelete: false,
    /** After this many successful customer inserts, later customer inserts fail. */
    failCustomerInsertAfter: null as number | null,
    customerInserts: 0,
    membershipRole: "owner" as string,
    failPhotoUpload: false,
    hangPhotoUpload: false,
    photoUploadWaiters: [] as Array<() => void>,
    releasePhotoUpload: null as null | (() => void),
    uploadedPhotos: [] as string[],
  };

  function rowsFor(table: string) {
    if (table === "team_members_visible") return tables.team_members;
    if (table.endsWith("_no_prices")) return rowsFor(table.replace(/_no_prices$/, ""));
    if (!tables[table]) tables[table] = [];
    return tables[table];
  }

  function from(table: string) {
    const call: QueryCall = {
      table,
      action: "select",
      filters: [],
      payload: null,
    };
    let maybeSingle = false;
    let selected = false;
    const builder: Record<string, unknown> = {};
    let selectedColumns = "*";
    builder.select = (columns?: string) => {
      selected = true;
      selectedColumns = columns ?? "*";
      return builder;
    };
    builder.eq = (column: string, value: string | number) => {
      call.filters.push([column, String(value)]);
      return builder;
    };
    builder.in = () => builder;
    builder.gte = () => builder;
    builder.gt = () => builder;
    builder.lte = () => builder;
    builder.or = () => builder;
    builder.order = () => builder;
    builder.limit = () => builder;
    builder.delete = () => {
      call.action = "delete";
      return builder;
    };
    builder.update = (payload: Row) => {
      call.action = "update";
      call.payload = payload;
      return builder;
    };
    builder.upsert = (payload: Row | Row[]) => {
      call.action = "upsert";
      call.payload = payload;
      return builder;
    };
    builder.insert = (payload: Row | Row[]) => {
      call.action = "insert";
      call.payload = payload;
      return builder;
    };
    const execute = () => {
      calls.push({ ...call, filters: [...call.filters] });
      if (controls.hangOnce && (call.action === "insert" || call.action === "update" || call.action === "upsert")) {
        controls.hangOnce = false;
        return fetchWithRestTimeout("https://example.supabase.co/rest/v1/hang").then(
          () => ({ data: null, error: { message: "hung request finished" } }),
          (error: unknown) => {
            throw error;
          },
        );
      }
      if (controls.offline) return { data: null, error: { message: "connection failed" } };
      if (table === "organization_members") {
        return {
          data: maybeSingle
            ? { organization_id: "org-review", role: controls.membershipRole }
            : [{ organization_id: "org-review", role: controls.membershipRole }],
          error: null,
        };
      }
      const rows = rowsFor(table === "team_members_visible" ? "team_members" : table);
      if (
        (call.action === "insert" || call.action === "update") &&
        controls.failWriteOnce.delete(table)
      ) {
        return { data: null, error: { message: "connection failed" } };
      }
      if (call.action === "select") {
        if (table === "team_members" && selectedColumns.split(",").some((column) => column.trim() === "*")) {
          return {
            data: null,
            error: { message: "permission denied for table team_members" },
          };
        }
        const found = rows.filter((row) => matches(row, call.filters));
        if (maybeSingle) return { data: found[0] ? asPostgres(found[0]) : null, error: null };
        return { data: found.map(asPostgres), error: null };
      }
      if (call.action === "delete") {
        if (table === "customers" && controls.refuseCustomerDelete) {
          return { data: null, error: { message: "customer_has_records" } };
        }
        const keep = rows.filter((row) => !matches(row, call.filters));
        if (table === "team_members_visible") tables.team_members = keep;
        else tables[table] = keep;
        return { data: null, error: null };
      }
      if (call.action === "update") {
        const patch = call.payload as Row;
        let updated = rows.filter((row) => matches(row, call.filters));
        const idFilters = call.filters.filter(([column]) => column !== "version");
        const existing = rows.filter((row) => matches(row, idFilters));
        if (!updated.length && !existing.length && table.endsWith("_staff")) {
          const idFilter = call.filters.find(([column]) => column.endsWith("_id"));
          const created = {
            ...(idFilter ? { [idFilter[0]]: idFilter[1] } : {}),
            organization_id: "org-review",
            version: 1,
            ...patch,
          };
          rows.push(created);
          updated = [created];
        } else if (!updated.length) {
          return { data: selected ? [] : null, error: null };
        } else {
          for (const row of updated) {
            const nextVersion = Number(row.version ?? 1) + 1;
            Object.assign(row, patch, { version: nextVersion });
          }
        }
        const lost =
          controls.loseUpdate.has(table) ||
          (table === "customers" && controls.loseCustomerUpdate);
        if (lost && updated.length) {
          controls.loseUpdate.delete(table);
          controls.loseCustomerUpdate = false;
          return { data: [], error: null };
        }
        if (controls.dropReplyOnce.delete(table)) {
          return { data: null, error: { message: "connection lost" } };
        }
        const reply = selected ? updated.map((row) => ({ ...row })) : null;
        const after = controls.afterNextUpdate;
        controls.afterNextUpdate = null;
        after?.();
        return { data: reply, error: null };
      }
      if (call.action === "insert" && controls.failInsert.has(table)) {
        return { data: null, error: { message: "insert failed" } };
      }
      if (
        call.action === "insert" &&
        table === "customers" &&
        controls.failCustomerInsertAfter != null &&
        controls.customerInserts >= controls.failCustomerInsertAfter
      ) {
        return { data: null, error: { message: "insert failed" } };
      }
      if (call.action === "insert") {
        if (table === "customers") controls.customerInserts += 1;
        const incomingRows = Array.isArray(call.payload)
          ? call.payload
          : [call.payload as Row];
        const duplicate = incomingRows.some((row) =>
          rows.some((item) => item.id === row.id),
        );
        if (duplicate) {
          return {
            data: null,
            error: { code: "23505", message: "duplicate key value" },
          };
        }
        for (const row of incomingRows) {
          rows.push({ version: 1, ...row });
        }
        if (controls.loseInsert.has(table)) {
          controls.loseInsert.delete(table);
          return { data: null, error: { message: "reply lost" } };
        }
        return { data: incomingRows, error: null };
      }
      const incoming = Array.isArray(call.payload)
        ? call.payload
        : [call.payload as Row];
      for (const row of incoming) {
        const stored = { version: 1, ...row };
        const index = rows.findIndex((item) => item.id === stored.id);
        if (index >= 0) rows[index] = { ...rows[index], ...stored };
        else rows.push(stored);
      }
      return { data: incoming, error: null };
    };
    builder.maybeSingle = async () => {
      maybeSingle = true;
      return execute();
    };
    builder.then = (
      resolve: (value: { data: unknown; error: null }) => unknown,
      reject?: (reason: unknown) => unknown,
    ) => Promise.resolve(execute()).then(resolve, reject);
    return builder;
  }

  const client = {
    auth: {
      getSession: async () => ({
        data: {
          session: {
            user: {
              id: "user-review",
              email: "office@review.test",
              user_metadata: {},
            },
          },
        },
        error: null,
      }),
    },
    rpc: async (name: string, args?: Record<string, unknown>) => {
      if (controls.hangOnce && (name === "save_organization_settings" || name === "save_tech_visit")) {
        controls.hangOnce = false;
        return fetchWithRestTimeout("https://example.supabase.co/rest/v1/rpc/hang").then(
          () => ({ data: null, error: { message: "hung request finished" } }),
          (error: unknown) => {
            throw error;
          },
        );
      }
      if (controls.offline) return { data: null, error: { message: "connection failed" } };
      if (name === "god_active_support_session") return { data: [], error: null };
      if (name === "org_quickbooks_connected") return { data: false, error: null };
      if (name === "get_portal_organization") {
        return {
          data: { name: "Review Shop", slug: "review-shop", settings: {} },
          error: null,
        };
      }
      if (name === "get_my_portal_links") return { data: [], error: null };
      if (name === "save_organization_settings") {
        const org = tables.organizations[0]!;
        const patch = (args?.p_patch ?? {}) as Row;
        calls.push({
          table: "organizations",
          action: "update",
          filters: [["rpc", "save_organization_settings"]],
          payload: { patch, name: args?.p_name ?? null },
        });
        if (controls.failNextSettings) {
          controls.failNextSettings = false;
          return { data: null, error: { message: "settings save failed" } };
        }
        if (Number(args?.p_expected_version) !== Number(org.version ?? 1)) {
          if (controls.settingsRefusal === "empty") {
            return {
              data: {
                id: null,
                version: null,
                name: null,
                settings: null,
              },
              error: null,
            };
          }
          return { data: null, error: null };
        }
        org.settings = { ...(org.settings as Row), ...patch };
        if (typeof args?.p_name === "string" && args.p_name) org.name = args.p_name;
        org.version = Number(org.version ?? 1) + 1;
        if (controls.dropReplyOnce.delete("organizations")) {
          return { data: null, error: { message: "connection lost" } };
        }
        if (controls.loseSettingsReply) {
          controls.loseSettingsReply = false;
          return { data: null, error: null };
        }
        return {
          data: {
            id: org.id,
            version: org.version,
            name: org.name,
            settings: org.settings,
          },
          error: null,
        };
      }
      if (name === "save_tech_visit") {
        if (controls.holdTechVisitOnce) {
          controls.holdTechVisitOnce = false;
          await new Promise<void>((resolve) => {
            controls.holdTechVisitWaiters.push(resolve);
            controls.releaseTechVisitHold = () => {
              for (const waiter of controls.holdTechVisitWaiters.splice(0)) waiter();
            };
          });
        }
        if (controls.hangTechVisit) {
          return new Promise((resolve) => {
            const finish = () =>
              resolve({ data: null, error: { message: "connection failed" } });
            controls.hangTechVisitWaiters.push(finish);
            controls.releaseTechVisitHang = () => {
              controls.hangTechVisit = false;
              for (const waiter of controls.hangTechVisitWaiters.splice(0)) waiter();
            };
          });
        }
        if (controls.refuseTechVisit) {
          return {
            data: null,
            error: { code: "42501", message: controls.refuseTechVisitMessage },
          };
        }
        if (controls.failTechVisit || controls.failTechVisitOnce) {
          controls.failTechVisitOnce = false;
          return { data: null, error: { message: "connection failed" } };
        }
        const job = tables.jobs.find((row) => row.id === (args?.p_job as Row)?.id);
        if (job) {
          Object.assign(job, args?.p_job as Row, {
            version: Number(job.version ?? 1) + 1,
          });
        }
        if (controls.dropReplyOnce.delete("jobs")) {
          return { data: null, error: { message: "connection lost" } };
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
          if (controls.hangPhotoUpload) {
            await new Promise<void>((resolve) => {
              controls.photoUploadWaiters.push(resolve);
              controls.releasePhotoUpload = () => {
                controls.hangPhotoUpload = false;
                for (const waiter of controls.photoUploadWaiters.splice(0)) waiter();
              };
            });
          }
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

  return { client, calls, tables, controls };
}

let openShopHandle: ReturnType<typeof createShop> | null = null;

async function openShop() {
  const shop = createShop();
  openShopHandle = shop;
  setWorkspaceClientForTests(shop.client as never);
  await ensureWorkspace({ force: true });
  await loadScreenData("/customers/cus-1");
  await loadScreenData("/team");
  await loadScreenData("/schedule");
  await loadScreenData("/quotes");
  await loadScreenData("/requests");
  await loadScreenData("/settings");
  return shop;
}

after(() => {
  setImmediate(() => process.exit(process.exitCode ?? 0));
});

describe("saves from an old copy", () => {
  const previousUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const previousKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  beforeEach(() => {
    installBrowser();
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-test-key";
    resetWorkspace();
  });

  afterEach(async () => {
    for (const mounted of mountedRoots.splice(0)) mounted.unmount();
    openShopHandle?.controls.releaseTechVisitHang?.();
    openShopHandle?.controls.releaseTechVisitHold?.();
    openShopHandle?.controls.releasePhotoUpload?.();
    if (openShopHandle) {
      openShopHandle.controls.hangTechVisit = false;
      openShopHandle.controls.holdTechVisitOnce = false;
      openShopHandle.controls.hangPhotoUpload = false;
    }
    setTimesheetRemoteForTests(null);
    openShopHandle = null;
    await workspaceWritesSettled();
    await clearVisitOfflineCache();
    resetWorkspace();
    setWorkspaceClientForTests(null);
    setRestTimeoutMsForTests(null);
    await browserWindow?.happyDOM.close();
    browserWindow = null;
    if (previousUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = previousUrl;
    if (previousKey === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    else process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = previousKey;
  });

  it("refuses a customer save from an old copy and shows a notice", async () => {
    const shop = await openShop();
    const loaded = getWorkspaceState().customers.find((row) => row.id === "cus-1");
    assert.ok(loaded);
    shop.tables.customers[0]!.phone = "555-0199";
    shop.tables.customers[0]!.version = 2;
    upsertCustomer({ ...loaded, phone: "555-0111", updatedAt: new Date().toISOString() });
    await workspaceWritesSettled();
    assert.equal(shop.tables.customers[0]!.phone, "555-0199");
    assert.match(getWorkspaceState().saveNotice ?? "", /changed by someone else/);
    assert.equal(
      getWorkspaceState().customers.find((row) => row.id === "cus-1")?.phone,
      "555-0199",
    );
  });

  it("refuses a team save from an old copy and shows a notice", async () => {
    const shop = await openShop();
    const loaded = getWorkspaceState().members.find((row) => row.id === "mem-1");
    assert.ok(loaded);
    shop.tables.team_members[0]!.title = "Lead";
    shop.tables.team_members[0]!.version = 2;
    upsertMember({ ...loaded, title: "Helper" });
    await workspaceWritesSettled();
    assert.equal(shop.tables.team_members[0]!.title, "Lead");
    assert.match(getWorkspaceState().saveNotice ?? "", /changed by someone else/);
  });

  it("refuses a job save from an old copy and shows a notice", async () => {
    const shop = await openShop();
    const loaded = getWorkspaceState().jobs.find((row) => row.id === "job-1");
    assert.ok(loaded);
    shop.tables.jobs[0]!.title = "Office edit";
    shop.tables.jobs[0]!.version = 2;
    upsertJob({ ...loaded, title: "Old copy" });
    await workspaceWritesSettled();
    assert.equal(shop.tables.jobs[0]!.title, "Office edit");
    assert.match(getWorkspaceState().saveNotice ?? "", /changed by someone else/);
  });

  it("refuses a quote save from an old copy and shows a notice", async () => {
    const shop = await openShop();
    const loaded = getWorkspaceState().quotes.find((row) => row.id === "quo-1");
    assert.ok(loaded);
    shop.tables.quotes[0]!.title = "Office quote";
    shop.tables.quotes[0]!.version = 2;
    upsertQuote({ ...loaded, title: "Old quote" });
    await workspaceWritesSettled();
    assert.equal(shop.tables.quotes[0]!.title, "Office quote");
    assert.match(getWorkspaceState().saveNotice ?? "", /changed by someone else/);
  });

  it("refuses a request save from an old copy and shows a notice", async () => {
    const shop = await openShop();
    const loaded = getWorkspaceState().requests.find((row) => row.id === "req-1");
    assert.ok(loaded);
    shop.tables.requests[0]!.title = "Office request";
    shop.tables.requests[0]!.version = 2;
    upsertRequest({ ...loaded, title: "Old request" });
    await workspaceWritesSettled();
    assert.equal(shop.tables.requests[0]!.title, "Office request");
    assert.match(getWorkspaceState().saveNotice ?? "", /changed by someone else/);
  });

  it("refuses a settings save from an old copy and shows a notice", async () => {
    const shop = await openShop();
    const org = shop.tables.organizations[0]!;
    org.settings = { ...(org.settings as Row), phone: "OTHER" };
    org.version = 2;
    saveSettings({ phone: "MINE" });
    await workspaceWritesSettled();
    assert.equal((org.settings as Row).phone, "OTHER");
    assert.match(getWorkspaceState().saveNotice ?? "", /changed by someone else/);
  });

  it("sends only the settings fields that changed", async () => {
    const shop = await openShop();
    saveSettings({ phone: "NEW" });
    await workspaceWritesSettled();
    const save = shop.calls.find(
      (call) =>
        call.table === "organizations" &&
        call.filters.some(([column]) => column === "rpc"),
    );
    assert.ok(save);
    const payload = save.payload as { patch: Row; name: string | null };
    assert.equal(payload.patch.phone, "NEW");
    assert.equal(payload.name, null);
    assert.equal("businessName" in payload.patch, false);
    assert.equal((shop.tables.organizations[0]!.settings as Row).businessName, "Review Shop");
    assert.equal((shop.tables.organizations[0]!.settings as Row).phone, "NEW");
  });

  it("adding a job updates only the customer's has_job", async () => {
    const shop = await openShop();
    shop.tables.jobs = [];
    const customer = getWorkspaceState().customers.find((row) => row.id === "cus-1");
    assert.ok(customer);
    // Loading the existing job marks the customer active in memory only.
    customer.hasJob = false;
    const before = { ...shop.tables.customers[0]! };
    upsertJob(
      emptyJob({
        title: "New visit",
        customerId: "cus-1",
        date: "2026-12-23",
      }),
    );
    await workspaceWritesSettled();
    const customerUpdates = shop.calls.filter(
      (call) => call.table === "customers" && call.action === "update",
    );
    assert.equal(customerUpdates.length, 1);
    assert.deepEqual(customerUpdates[0]!.payload, { has_job: true });
    assert.equal(shop.tables.customers[0]!.has_job, true);
    assert.equal(shop.tables.customers[0]!.phone, before.phone);
    assert.equal(shop.tables.customers[0]!.company_name, before.company_name);

    const latest = getWorkspaceState().customers.find((row) => row.id === "cus-1");
    assert.ok(latest);
    upsertCustomer({
      ...latest,
      phone: "555-0144",
      updatedAt: new Date().toISOString(),
    });
    await workspaceWritesSettled();
    assert.equal(shop.tables.customers[0]!.phone, "555-0144");
    assert.equal(getWorkspaceState().saveNotice, null);
  });

  it("says a deleted customer was deleted and does not recreate it", async () => {
    const shop = await openShop();
    const loaded = getWorkspaceState().customers.find((row) => row.id === "cus-1");
    assert.ok(loaded);
    shop.tables.customers = [];
    upsertCustomer({
      ...loaded,
      phone: "555-0111",
      updatedAt: new Date().toISOString(),
    });
    await workspaceWritesSettled();
    assert.equal(shop.tables.customers.length, 0);
    assert.match(getWorkspaceState().saveNotice ?? "", /was deleted/);
    assert.equal(
      getWorkspaceState().customers.some((row) => row.id === "cus-1"),
      false,
    );
  });

  it("refuses a settings save when the reply has no id or version", async () => {
    const shop = await openShop();
    const org = shop.tables.organizations[0]!;
    shop.controls.settingsRefusal = "empty";
    org.settings = { ...(org.settings as Row), phone: "OTHER" };
    org.version = 2;
    saveSettings({ phone: "MINE" });
    await workspaceWritesSettled();
    assert.equal((org.settings as Row).phone, "OTHER");
    assert.equal(getWorkspaceState().settings.phone, "OTHER");
    assert.match(getWorkspaceState().saveNotice ?? "", /changed by someone else|permission/);
  });

  it("does not treat an old customer copy as current after a side write", async () => {
    const shop = await openShop();
    shop.tables.jobs = [];
    const customer = getWorkspaceState().customers.find((row) => row.id === "cus-1");
    assert.ok(customer);
    customer.hasJob = false;
    shop.tables.customers[0]!.phone = "555-0199";
    shop.tables.customers[0]!.version = 2;
    workspaceMarkCustomerHasJob("cus-1");
    await workspaceWritesSettled();
    const local = getWorkspaceState().customers.find((row) => row.id === "cus-1");
    assert.ok(local);
    assert.equal(
      local.phone === customer.phone && local.version === shop.tables.customers[0]!.version,
      false,
    );
    if (local.phone !== "555-0199") {
      upsertCustomer({
        ...local,
        phone: "555-0111",
        updatedAt: new Date().toISOString(),
      });
      await workspaceWritesSettled();
    }
    assert.equal(shop.tables.customers[0]!.phone, "555-0199");
  });

  it("inserts a record again when its first save never landed", async () => {
    const shop = await openShop();
    shop.controls.failInsert.add("customers");
    const customer = emptyCustomer();
    customer.id = "cus-new";
    customer.companyName = "New Shop";
    customer.phone = "555-0102";
    upsertCustomer(customer);
    await workspaceWritesSettled();
    assert.equal(
      shop.tables.customers.some((row) => row.id === "cus-new"),
      false,
    );
    assert.equal(
      getWorkspaceState().customers.some((row) => row.id === "cus-new"),
      true,
    );
    assert.doesNotMatch(getWorkspaceState().saveNotice ?? "", /was deleted/);

    shop.controls.failInsert.delete("customers");
    const held = getWorkspaceState().customers.find((row) => row.id === "cus-new");
    assert.ok(held);
    upsertCustomer({ ...held, phone: "555-0103" });
    await workspaceWritesSettled();
    assert.equal(
      shop.tables.customers.find((row) => row.id === "cus-new")?.phone,
      "555-0103",
    );

    shop.controls.failInsert.add("customers");
    const waiting = emptyCustomer();
    waiting.id = "cus-job";
    waiting.companyName = "Job First";
    upsertCustomer(waiting);
    await workspaceWritesSettled();
    shop.controls.failInsert.delete("customers");
    upsertJob(
      emptyJob({
        title: "First visit",
        customerId: "cus-job",
        date: "2026-12-24",
      }),
    );
    await workspaceWritesSettled();
    assert.equal(
      shop.tables.customers.some((row) => row.id === "cus-job"),
      true,
    );
    assert.equal(
      shop.tables.jobs.some((row) => row.customer_id === "cus-job"),
      true,
    );

    shop.controls.failInsert.add("quotes");
    upsertQuote({
      ...getWorkspaceState().quotes[0]!,
      id: "quo-new",
      title: "New quote",
      version: undefined,
    });
    await workspaceWritesSettled();
    shop.controls.failInsert.delete("quotes");
    const quote = getWorkspaceState().quotes.find((row) => row.id === "quo-new");
    assert.ok(quote);
    upsertQuote({ ...quote, title: "Saved quote" });
    await workspaceWritesSettled();
    assert.equal(
      shop.tables.quotes.find((row) => row.id === "quo-new")?.title,
      "Saved quote",
    );
  });

  it("resends a settings change that did not save", async () => {
    const shop = await openShop();
    shop.controls.failNextSettings = true;
    saveSettings({ phone: "FAILED" });
    await workspaceWritesSettled();
    assert.equal((shop.tables.organizations[0]!.settings as Row).phone, "OLD");
    saveSettings({ timezone: "America/Chicago" });
    await workspaceWritesSettled();
    const saves = shop.calls.filter(
      (call) =>
        call.table === "organizations" &&
        call.filters.some(([column]) => column === "rpc"),
    );
    const last = saves.at(-1)?.payload as { patch: Row };
    assert.equal(last.patch.phone, "FAILED");
    assert.equal((shop.tables.organizations[0]!.settings as Row).phone, "FAILED");
  });

  it("keeps a save whose reply was lost, and a QuickBooks link does not block the next edit", async () => {
    const shop = await openShop();
    const loaded = getWorkspaceState().customers.find((row) => row.id === "cus-1");
    assert.ok(loaded);
    shop.controls.loseCustomerUpdate = true;
    upsertCustomer({
      ...loaded,
      phone: "555-0122",
      updatedAt: new Date().toISOString(),
    });
    await workspaceWritesSettled();
    assert.equal(shop.tables.customers[0]!.phone, "555-0122");
    assert.doesNotMatch(getWorkspaceState().saveNotice ?? "", /changed by someone else/);

    const afterLost = getWorkspaceState().customers.find((row) => row.id === "cus-1");
    assert.ok(afterLost);
    upsertCustomer({
      ...afterLost,
      phone: "555-0133",
      updatedAt: new Date().toISOString(),
    });
    await workspaceWritesSettled();
    assert.equal(shop.tables.customers[0]!.phone, "555-0133");

    const current = getWorkspaceState().customers.find((row) => row.id === "cus-1");
    assert.ok(current);
    shop.tables.customers[0]!.qbo_customer_id = "qb-9";
    shop.tables.customers[0]!.version = Number(shop.tables.customers[0]!.version ?? 1) + 1;
    upsertCustomer({
      ...current,
      phone: "555-0144",
      updatedAt: new Date().toISOString(),
    });
    await workspaceWritesSettled();
    assert.equal(shop.tables.customers[0]!.phone, "555-0144");
    assert.equal(shop.tables.customers[0]!.qbo_customer_id, "qb-9");
    assert.equal(getWorkspaceState().saveNotice, null);
  });

  it("keeps a tech visit on screen when the server copy moved", async () => {
    const shop = await openShop();
    setWorkspaceStateForTests({ membershipRole: "tech" });
    const loaded = getWorkspaceState().jobs.find((row) => row.id === "job-1");
    assert.ok(loaded);
    shop.tables.jobs[0]!.title = "Office edit";
    shop.tables.jobs[0]!.version = 2;
    upsertJob({ ...loaded, title: "Tech notes" });
    await workspaceWritesSettled();
    assert.equal(
      getWorkspaceState().jobs.find((row) => row.id === "job-1")?.title,
      "Tech notes",
    );
    assert.equal(shop.tables.jobs[0]!.title, "Office edit");
    assert.doesNotMatch(getWorkspaceState().saveNotice ?? "", /wasn't saved|was deleted/);
  });

  it("saves each record type after a lost create reply", async () => {
    const shop = await openShop();

    shop.controls.loseInsert.add("customers");
    const customer = emptyCustomer();
    customer.id = "cus-lost";
    customer.companyName = "Lost create";
    upsertCustomer(customer);
    await workspaceWritesSettled();
    upsertCustomer({
      ...getWorkspaceState().customers.find((row) => row.id === "cus-lost")!,
      phone: "555-0188",
    });
    await workspaceWritesSettled();
    assert.equal(shop.tables.customers.find((row) => row.id === "cus-lost")?.phone, "555-0188");

    shop.controls.loseInsert.add("team_members");
    const member = emptyMember({ id: "mem-lost", fullName: "Lost Member" });
    upsertMember(member);
    await workspaceWritesSettled();
    upsertMember({
      ...getWorkspaceState().members.find((row) => row.id === "mem-lost")!,
      title: "Lead",
    });
    await workspaceWritesSettled();
    assert.equal(shop.tables.team_members.find((row) => row.id === "mem-lost")?.title, "Lead");

    shop.controls.loseInsert.add("crews");
    const crew = emptyCrew();
    crew.id = "crew-lost";
    crew.name = "Lost crew";
    upsertCrew(crew);
    await workspaceWritesSettled();
    upsertCrew({
      ...getWorkspaceState().crews.find((row) => row.id === "crew-lost")!,
      name: "Saved crew",
    });
    await workspaceWritesSettled();
    assert.equal(shop.tables.crews.find((row) => row.id === "crew-lost")?.name, "Saved crew");

    shop.controls.loseInsert.add("jobs");
    const job = emptyJob({ id: "job-lost", title: "Lost job", customerId: "cus-1" });
    upsertJob(job);
    await workspaceWritesSettled();
    upsertJob({
      ...getWorkspaceState().jobs.find((row) => row.id === "job-lost")!,
      title: "Saved job",
    });
    await workspaceWritesSettled();
    assert.equal(shop.tables.jobs.find((row) => row.id === "job-lost")?.title, "Saved job");

    shop.controls.loseInsert.add("quotes");
    const quote = emptyQuote({ id: "quo-lost", title: "Lost quote", customerId: "cus-1" });
    upsertQuote(quote);
    await workspaceWritesSettled();
    upsertQuote({
      ...getWorkspaceState().quotes.find((row) => row.id === "quo-lost")!,
      title: "Saved quote",
    });
    await workspaceWritesSettled();
    assert.equal(shop.tables.quotes.find((row) => row.id === "quo-lost")?.title, "Saved quote");

    shop.controls.loseInsert.add("requests");
    const request = emptyRequest({ id: "req-lost", title: "Lost request", customerId: "cus-1" });
    upsertRequest(request);
    await workspaceWritesSettled();
    upsertRequest({
      ...getWorkspaceState().requests.find((row) => row.id === "req-lost")!,
      title: "Saved request",
    });
    await workspaceWritesSettled();
    assert.equal(
      shop.tables.requests.find((row) => row.id === "req-lost")?.title,
      "Saved request",
    );
  });

  it("saves a different field after a lost update reply", async () => {
    const shop = await openShop();
    const customer = getWorkspaceState().customers.find((row) => row.id === "cus-1")!;
    shop.controls.loseUpdate.add("customers");
    upsertCustomer({ ...customer, phone: "555-0122" });
    await workspaceWritesSettled();
    upsertCustomer({
      ...getWorkspaceState().customers.find((row) => row.id === "cus-1")!,
      email: "new@chen.test",
    });
    await workspaceWritesSettled();
    assert.equal(shop.tables.customers[0]!.phone, "555-0122");
    assert.equal(shop.tables.customers[0]!.email, "new@chen.test");

    const member = getWorkspaceState().members.find((row) => row.id === "mem-1")!;
    shop.controls.loseUpdate.add("team_members");
    upsertMember({ ...member, title: "Lead" });
    await workspaceWritesSettled();
    upsertMember({
      ...getWorkspaceState().members.find((row) => row.id === "mem-1")!,
      phone: "555-0190",
    });
    await workspaceWritesSettled();
    assert.equal(shop.tables.team_members[0]!.title, "Lead");
    assert.equal(shop.tables.team_members[0]!.phone, "555-0190");

    const crew = getWorkspaceState().crews.find((row) => row.id === "crew-1")!;
    shop.controls.loseUpdate.add("crews");
    upsertCrew({ ...crew, name: "South" });
    await workspaceWritesSettled();
    upsertCrew({
      ...getWorkspaceState().crews.find((row) => row.id === "crew-1")!,
      startLocation: "Yard",
    });
    await workspaceWritesSettled();
    assert.equal(shop.tables.crews[0]!.name, "South");
    assert.equal(shop.tables.crews[0]!.start_location, "Yard");

    const job = getWorkspaceState().jobs.find((row) => row.id === "job-1")!;
    shop.controls.loseUpdate.add("jobs");
    upsertJob({ ...job, title: "Lost title" });
    await workspaceWritesSettled();
    upsertJob({
      ...getWorkspaceState().jobs.find((row) => row.id === "job-1")!,
      address: "9 Pine",
    });
    await workspaceWritesSettled();
    assert.equal(shop.tables.jobs[0]!.title, "Lost title");
    assert.equal(shop.tables.jobs[0]!.address, "9 Pine");

    const quote = getWorkspaceState().quotes.find((row) => row.id === "quo-1")!;
    shop.controls.loseUpdate.add("quotes");
    upsertQuote({ ...quote, title: "Lost quote title" });
    await workspaceWritesSettled();
    upsertQuote({
      ...getWorkspaceState().quotes.find((row) => row.id === "quo-1")!,
      status: "sent",
    });
    await workspaceWritesSettled();
    assert.equal(shop.tables.quotes[0]!.title, "Lost quote title");
    assert.equal(shop.tables.quotes[0]!.status, "sent");

    const request = getWorkspaceState().requests.find((row) => row.id === "req-1")!;
    shop.controls.loseUpdate.add("requests");
    upsertRequest({ ...request, title: "Lost request title" });
    await workspaceWritesSettled();
    upsertRequest({
      ...getWorkspaceState().requests.find((row) => row.id === "req-1")!,
      details: "Gate code",
    });
    await workspaceWritesSettled();
    assert.equal(shop.tables.requests[0]!.title, "Lost request title");
    assert.equal(shop.tables.requests[0]!.details, "Gate code");

    const heldSettings = getWorkspaceState().settings;
    shop.controls.loseSettingsReply = true;
    workspaceSaveSettings({ ...heldSettings, phone: "LOST" });
    await workspaceWritesSettled();
    workspaceSaveSettings({ ...getWorkspaceState().settings, timezone: "America/Chicago" });
    await workspaceWritesSettled();
    assert.equal((shop.tables.organizations[0]!.settings as Row).phone, "LOST");
    assert.equal(
      (shop.tables.organizations[0]!.settings as Row).timezone,
      "America/Chicago",
    );
  });

  it("saves a held form after records reload", async () => {
    const shop = await openShop();
    const customer = { ...getWorkspaceState().customers.find((row) => row.id === "cus-1")! };
    const member = { ...getWorkspaceState().members.find((row) => row.id === "mem-1")! };
    const crew = { ...getWorkspaceState().crews.find((row) => row.id === "crew-1")! };
    const job = { ...getWorkspaceState().jobs.find((row) => row.id === "job-1")! };
    const quote = { ...getWorkspaceState().quotes.find((row) => row.id === "quo-1")! };
    const request = { ...getWorkspaceState().requests.find((row) => row.id === "req-1")! };
    const settings = { ...getWorkspaceState().settings };

    shop.tables.customers[0]!.email = "reload@chen.test";
    shop.tables.customers[0]!.version = 2;
    shop.tables.team_members[0]!.phone = "555-0177";
    shop.tables.team_members[0]!.version = 2;
    shop.tables.crews[0]!.color = "#222222";
    shop.tables.crews[0]!.version = 2;
    shop.tables.jobs[0]!.address = "Reload St";
    shop.tables.jobs[0]!.version = 2;
    shop.tables.quotes[0]!.status = "sent";
    shop.tables.quotes[0]!.version = 2;
    shop.tables.requests[0]!.details = "Reloaded";
    shop.tables.requests[0]!.version = 2;
    shop.tables.organizations[0]!.settings = {
      ...(shop.tables.organizations[0]!.settings as Row),
      timezone: "America/Denver",
    };
    shop.tables.organizations[0]!.version = 2;
    await loadScreenData("/customers/cus-1");
    await loadScreenData("/team");
    await loadScreenData("/schedule");
    await loadScreenData("/quotes");
    await loadScreenData("/requests");
    await loadScreenData("/settings");

    upsertCustomer({ ...customer, phone: "555-0118" });
    upsertMember({ ...member, title: "Held" });
    upsertCrew({ ...crew, name: "Held crew" });
    upsertJob({ ...job, title: "Held job" });
    upsertQuote({ ...quote, title: "Held quote" });
    upsertRequest({ ...request, title: "Held request" });
    workspaceSaveSettings({ ...settings, phone: "HELD" });
    await workspaceWritesSettled();

    assert.equal(shop.tables.customers[0]!.phone, "555-0118");
    assert.equal(shop.tables.customers[0]!.email, "reload@chen.test");
    assert.equal(shop.tables.team_members[0]!.title, "Held");
    assert.equal(shop.tables.team_members[0]!.phone, "555-0177");
    assert.equal(shop.tables.crews[0]!.name, "Held crew");
    assert.equal(shop.tables.crews[0]!.color, "#222222");
    assert.equal(shop.tables.jobs[0]!.title, "Held job");
    assert.equal(shop.tables.jobs[0]!.address, "Reload St");
    assert.equal(shop.tables.quotes[0]!.title, "Held quote");
    assert.equal(shop.tables.quotes[0]!.status, "sent");
    assert.equal(shop.tables.requests[0]!.title, "Held request");
    assert.equal(shop.tables.requests[0]!.details, "Reloaded");
    assert.equal((shop.tables.organizations[0]!.settings as Row).phone, "HELD");
    assert.equal((shop.tables.organizations[0]!.settings as Row).timezone, "America/Denver");
  });

  it("keeps a server-only change and saves the next edit", async () => {
    const shop = await openShop();
    shop.tables.customers[0]!.qbo_customer_id = "qb-1";
    shop.tables.customers[0]!.version = 2;
    shop.tables.team_members[0]!.version = 2;
    shop.tables.crews[0]!.version = 2;
    shop.tables.jobs[0]!.version = 2;
    shop.tables.quotes[0]!.version = 2;
    shop.tables.requests[0]!.version = 2;
    shop.tables.organizations[0]!.version = 2;

    upsertCustomer({
      ...getWorkspaceState().customers.find((row) => row.id === "cus-1")!,
      phone: "555-0166",
    });
    upsertMember({
      ...getWorkspaceState().members.find((row) => row.id === "mem-1")!,
      title: "Server only",
    });
    upsertCrew({
      ...getWorkspaceState().crews.find((row) => row.id === "crew-1")!,
      name: "Server crew",
    });
    upsertJob({
      ...getWorkspaceState().jobs.find((row) => row.id === "job-1")!,
      title: "Server job",
    });
    upsertQuote({
      ...getWorkspaceState().quotes.find((row) => row.id === "quo-1")!,
      title: "Server quote",
    });
    upsertRequest({
      ...getWorkspaceState().requests.find((row) => row.id === "req-1")!,
      title: "Server request",
    });
    saveSettings({ phone: "SERVER" });
    await workspaceWritesSettled();

    assert.equal(shop.tables.customers[0]!.phone, "555-0166");
    assert.equal(shop.tables.customers[0]!.qbo_customer_id, "qb-1");
    assert.equal(shop.tables.team_members[0]!.title, "Server only");
    assert.equal(shop.tables.crews[0]!.name, "Server crew");
    assert.equal(shop.tables.jobs[0]!.title, "Server job");
    assert.equal(shop.tables.quotes[0]!.title, "Server quote");
    assert.equal(shop.tables.requests[0]!.title, "Server request");
    assert.equal((shop.tables.organizations[0]!.settings as Row).phone, "SERVER");
  });

  it("keeps both edits when two people change different fields, and refuses the same field", async () => {
    const shop = await openShop();
    const customer = getWorkspaceState().customers.find((row) => row.id === "cus-1")!;
    shop.tables.customers[0]!.email = "other@chen.test";
    shop.tables.customers[0]!.version = 2;
    upsertCustomer({ ...customer, phone: "555-0155" });
    await workspaceWritesSettled();
    assert.equal(shop.tables.customers[0]!.phone, "555-0155");
    assert.equal(shop.tables.customers[0]!.email, "other@chen.test");

    const latest = getWorkspaceState().customers.find((row) => row.id === "cus-1")!;
    shop.tables.customers[0]!.phone = "555-0000";
    shop.tables.customers[0]!.version = Number(shop.tables.customers[0]!.version) + 1;
    upsertCustomer({ ...latest, phone: "555-0140" });
    await workspaceWritesSettled();
    assert.equal(shop.tables.customers[0]!.phone, "555-0000");
    assert.match(getWorkspaceState().saveNotice ?? "", /changed by someone else/);

    const member = getWorkspaceState().members.find((row) => row.id === "mem-1")!;
    shop.tables.team_members[0]!.phone = "555-0181";
    shop.tables.team_members[0]!.version = 2;
    upsertMember({ ...member, title: "Other field" });
    await workspaceWritesSettled();
    assert.equal(shop.tables.team_members[0]!.title, "Other field");
    assert.equal(shop.tables.team_members[0]!.phone, "555-0181");
    const memberNow = getWorkspaceState().members.find((row) => row.id === "mem-1")!;
    shop.tables.team_members[0]!.title = "Theirs";
    shop.tables.team_members[0]!.version = Number(shop.tables.team_members[0]!.version) + 1;
    upsertMember({ ...memberNow, title: "Mine" });
    await workspaceWritesSettled();
    assert.equal(shop.tables.team_members[0]!.title, "Theirs");

    const crew = getWorkspaceState().crews.find((row) => row.id === "crew-1")!;
    shop.tables.crews[0]!.color = "#333333";
    shop.tables.crews[0]!.version = 2;
    upsertCrew({ ...crew, name: "Both crew" });
    await workspaceWritesSettled();
    assert.equal(shop.tables.crews[0]!.name, "Both crew");
    assert.equal(shop.tables.crews[0]!.color, "#333333");
    const crewNow = getWorkspaceState().crews.find((row) => row.id === "crew-1")!;
    shop.tables.crews[0]!.name = "Their crew";
    shop.tables.crews[0]!.version = Number(shop.tables.crews[0]!.version) + 1;
    upsertCrew({ ...crewNow, name: "My crew" });
    await workspaceWritesSettled();
    assert.equal(shop.tables.crews[0]!.name, "Their crew");

    const job = getWorkspaceState().jobs.find((row) => row.id === "job-1")!;
    shop.tables.jobs[0]!.address = "Other address";
    shop.tables.jobs[0]!.version = 2;
    upsertJob({ ...job, title: "Both job" });
    await workspaceWritesSettled();
    assert.equal(shop.tables.jobs[0]!.title, "Both job");
    assert.equal(shop.tables.jobs[0]!.address, "Other address");
    const jobNow = getWorkspaceState().jobs.find((row) => row.id === "job-1")!;
    shop.tables.jobs[0]!.title = "Their job";
    shop.tables.jobs[0]!.version = Number(shop.tables.jobs[0]!.version) + 1;
    upsertJob({ ...jobNow, title: "My job" });
    await workspaceWritesSettled();
    assert.equal(shop.tables.jobs[0]!.title, "Their job");

    const quote = getWorkspaceState().quotes.find((row) => row.id === "quo-1")!;
    shop.tables.quotes[0]!.status = "sent";
    shop.tables.quotes[0]!.version = 2;
    upsertQuote({ ...quote, title: "Both quote" });
    await workspaceWritesSettled();
    assert.equal(shop.tables.quotes[0]!.title, "Both quote");
    assert.equal(shop.tables.quotes[0]!.status, "sent");
    const quoteNow = getWorkspaceState().quotes.find((row) => row.id === "quo-1")!;
    shop.tables.quotes[0]!.title = "Their quote";
    shop.tables.quotes[0]!.version = Number(shop.tables.quotes[0]!.version) + 1;
    upsertQuote({ ...quoteNow, title: "My quote" });
    await workspaceWritesSettled();
    assert.equal(shop.tables.quotes[0]!.title, "Their quote");

    const request = getWorkspaceState().requests.find((row) => row.id === "req-1")!;
    shop.tables.requests[0]!.details = "Other details";
    shop.tables.requests[0]!.version = 2;
    upsertRequest({ ...request, title: "Both request" });
    await workspaceWritesSettled();
    assert.equal(shop.tables.requests[0]!.title, "Both request");
    assert.equal(shop.tables.requests[0]!.details, "Other details");
    const requestNow = getWorkspaceState().requests.find((row) => row.id === "req-1")!;
    shop.tables.requests[0]!.title = "Their request";
    shop.tables.requests[0]!.version = Number(shop.tables.requests[0]!.version) + 1;
    upsertRequest({ ...requestNow, title: "My request" });
    await workspaceWritesSettled();
    assert.equal(shop.tables.requests[0]!.title, "Their request");

    const settings = getWorkspaceState().settings;
    shop.tables.organizations[0]!.settings = {
      ...(shop.tables.organizations[0]!.settings as Row),
      timezone: "America/Denver",
    };
    shop.tables.organizations[0]!.version = 2;
    saveSettings({ phone: "BOTH" });
    await workspaceWritesSettled();
    assert.equal((shop.tables.organizations[0]!.settings as Row).phone, "BOTH");
    assert.equal((shop.tables.organizations[0]!.settings as Row).timezone, "America/Denver");
    shop.tables.organizations[0]!.settings = {
      ...(shop.tables.organizations[0]!.settings as Row),
      phone: "THEIRS",
    };
    shop.tables.organizations[0]!.version = Number(shop.tables.organizations[0]!.version) + 1;
    saveSettings({ phone: "MINE" });
    await workspaceWritesSettled();
    assert.equal((shop.tables.organizations[0]!.settings as Row).phone, "THEIRS");
    assert.equal(settings.phone, "OLD");
  });

  it("saves a live-update job after someone else changed it", async () => {
    const shop = await openShop();
    shop.tables.jobs[0]!.title = "Live title";
    shop.tables.jobs[0]!.version = 2;
    shop.tables.jobs[0]!.updated_at = "2026-12-27T00:00:00.000Z";
    applyRemoteJobRowForTests({ ...shop.tables.jobs[0]! });
    const live = getWorkspaceState().jobs.find((row) => row.id === "job-1")!;
    assert.equal(live.title, "Live title");
    upsertJob({ ...live, address: "Live address" });
    await workspaceWritesSettled();
    assert.equal(shop.tables.jobs[0]!.title, "Live title");
    assert.equal(shop.tables.jobs[0]!.address, "Live address");
  });

  it("edits a server-made change order straight away", async () => {
    const shop = await openShop();
    const created = emptyQuote({
      id: "quo-co",
      title: "Change order",
      customerId: "cus-1",
      kind: "change_order",
    });
    shop.tables.quotes.push({
      id: created.id,
      organization_id: "org-review",
      number: created.number,
      customer_id: "cus-1",
      site_id: "",
      status: "draft",
      title: created.title,
      kind: "change_order",
      version: 1,
    });
    upsertQuote({ ...created, version: 1 });
    await workspaceWritesSettled();
    const saved = getWorkspaceState().quotes.find((row) => row.id === "quo-co")!;
    upsertQuote({ ...saved, title: "Edited change order" });
    await workspaceWritesSettled();
    assert.equal(
      shop.tables.quotes.find((row) => row.id === "quo-co")?.title,
      "Edited change order",
    );
  });

  it("lets an online tech complete a visit after an office change", async () => {
    const shop = await openShop();
    setWorkspaceStateForTests({ membershipRole: "tech" });
    const loaded = getWorkspaceState().jobs.find((row) => row.id === "job-1")!;
    shop.tables.jobs[0]!.title = "Office title";
    shop.tables.jobs[0]!.version = 2;
    upsertJob({
      ...loaded,
      status: "done",
      completedAt: "2026-12-27T18:00:00.000Z",
    });
    await workspaceWritesSettled();
    assert.equal(shop.tables.jobs[0]!.title, "Office title");
    assert.equal(shop.tables.jobs[0]!.status, "done");
  });

  it("runs visit conflict handling when an online tech clashes", async () => {
    const shop = await openShop();
    setWorkspaceStateForTests({ membershipRole: "tech" });
    const loaded = getWorkspaceState().jobs.find((row) => row.id === "job-1")!;
    shop.tables.jobs[0]!.version = 2;
    shop.tables.jobs[0]!.updated_at = "2026-12-27T19:00:00.000Z";
    shop.tables.job_staff[0]!.visit_notes = "Office notes";
    upsertJob({ ...loaded, visitNotes: "Tech notes" });
    await workspaceWritesSettled();
    assert.equal(
      getWorkspaceState().jobs.find((row) => row.id === "job-1")?.visitNotes,
      "Tech notes",
    );
    assert.equal(readVisitOfflineRecord("job-1")?.conflict?.techVisitNotes, "Tech notes");
  });

  it("keeps a contact-form lead count when settings change afterward", async () => {
    const shop = await openShop();
    shop.tables.organizations[0]!.settings = {
      ...(shop.tables.organizations[0]!.settings as Row),
      contactFormLeadsReceived: 4,
    };
    shop.tables.organizations[0]!.version = 2;
    saveSettings({ phone: "AFTER LEAD" });
    await workspaceWritesSettled();
    assert.equal((shop.tables.organizations[0]!.settings as Row).phone, "AFTER LEAD");
    assert.equal(
      (shop.tables.organizations[0]!.settings as Row).contactFormLeadsReceived,
      4,
    );
  });

  it("does not save a job when the new customer save fails", async () => {
    const shop = await openShop();
    shop.controls.failInsert.add("customers");
    const customer = emptyCustomer();
    customer.id = "cus-fail";
    customer.companyName = "Unsaved";
    upsertCustomer(customer);
    await workspaceWritesSettled();
    upsertJob(
      emptyJob({
        id: "job-fail",
        title: "Depends",
        customerId: "cus-fail",
      }),
    );
    await workspaceWritesSettled();
    assert.equal(
      shop.tables.jobs.some((row) => row.id === "job-fail"),
      false,
    );
  });

  it("keeps a renamed business in settings and in the customer email name", async () => {
    const shop = await openShop();
    saveSettings({ businessName: "Northwind Service" });
    await workspaceWritesSettled();
    assert.equal(shop.tables.organizations[0]!.name, "Northwind Service");
    assert.equal(
      (shop.tables.organizations[0]!.settings as Row).businessName,
      "Northwind Service",
    );
    resetWorkspace();
    await ensureWorkspace({ force: true });
    await loadScreenData("/settings");
    const settings = getWorkspaceState().settings;
    assert.equal(settings.businessName, "Northwind Service");
    const emailName =
      settings.businessName?.trim() || String(shop.tables.organizations[0]!.name ?? "");
    assert.equal(emailName, "Northwind Service");
  });

  it("keeps both team edits, and a later edit after a lost reply", async () => {
    const shop = await openShop();
    const member = getWorkspaceState().members.find((row) => row.id === "mem-1")!;
    shop.tables.team_members[0]!.phone = "555-0166";
    shop.tables.team_members[0]!.version = 2;
    upsertMember({ ...member, title: "Dispatcher" });
    await workspaceWritesSettled();
    assert.equal(shop.tables.team_members[0]!.title, "Dispatcher");
    assert.equal(shop.tables.team_members[0]!.phone, "555-0166");
    assert.equal(getWorkspaceState().saveNotice ?? "", "");

    const latest = getWorkspaceState().members.find((row) => row.id === "mem-1")!;
    shop.controls.loseUpdate.add("team_members");
    upsertMember({ ...latest, title: "Lead" });
    await workspaceWritesSettled();
    upsertMember({
      ...getWorkspaceState().members.find((row) => row.id === "mem-1")!,
      phone: "555-0194",
    });
    await workspaceWritesSettled();
    assert.equal(shop.tables.team_members[0]!.title, "Lead");
    assert.equal(shop.tables.team_members[0]!.phone, "555-0194");
  });

  it("refuses two different pay rates", async () => {
    const shop = await openShop();
    shop.tables.team_members[0]!.pay_type = "hourly";
    shop.tables.team_members[0]!.pay_rate_cents = 4200;
    shop.tables.team_members[0]!.pay_notes = "";
    resetWorkspace();
    await ensureWorkspace({ force: true });
    await loadScreenData("/team");
    const member = getWorkspaceState().members.find((row) => row.id === "mem-1")!;
    shop.tables.team_members[0]!.pay_rate_cents = 5000;
    shop.tables.team_members[0]!.version = Number(shop.tables.team_members[0]!.version ?? 1) + 1;
    upsertMember({ ...member, payRateCents: 4800 });
    await workspaceWritesSettled();
    assert.equal(shop.tables.team_members[0]!.pay_rate_cents, 5000);
    assert.match(getWorkspaceState().saveNotice ?? "", /changed by someone else/);
  });

  it("keeps an office reschedule and a tech start and finish", async () => {
    const shop = await openShop();
    const stale = structuredClone(
      getWorkspaceState().jobs.find((row) => row.id === "job-1")!,
    );
    const moved = rescheduleJobToSlot("job-1", "2026-12-23", "10:00");
    assert.equal(moved.ok, true);
    await workspaceWritesSettled();
    const serverVisits = shop.tables.jobs[0]!.visits as Row[];
    if (serverVisits[0]?.date !== "2026-12-23" || serverVisits[0]?.startTime !== "10:00") {
      shop.tables.jobs[0]!.visits = serverVisits.map((visit, index) =>
        index === 0 ? { ...visit, date: "2026-12-23", startTime: "10:00" } : visit,
      );
      shop.tables.jobs[0]!.version = Number(shop.tables.jobs[0]!.version ?? 1) + 1;
    }
    setWorkspaceStateForTests({
      membershipRole: "tech",
      jobs: getWorkspaceState().jobs.map((job) => (job.id === "job-1" ? stale : job)),
    });
    startVisit("job-1");
    completeVisit("job-1", { visitNotes: "Filter changed" });
    await workspaceWritesSettled();
    assert.equal(shop.tables.jobs[0]!.date, "2026-12-23");
    assert.equal(shop.tables.jobs[0]!.start_time, "10:00");
    assert.equal(shop.tables.jobs[0]!.status, "done");
    const visits = shop.tables.jobs[0]!.visits as Row[];
    assert.equal(visits[0]?.date, "2026-12-23");
    assert.equal(visits[0]?.startTime, "10:00");
    assert.equal(visits[0]?.status, "done");
    assert.ok(Array.isArray(visits[0]?.stretches) && (visits[0]!.stretches as unknown[]).length > 0);
    const slotNotes = shop.tables.job_staff[0]!.visit_slot_notes as Row | undefined;
    assert.equal(slotNotes?.["1"] ?? visits[0]?.notes, "Filter changed");
  });

  it("keeps customer and quote child edits and does not restore a removed address", async () => {
    const shop = await openShop();
    const customer = getWorkspaceState().customers.find((row) => row.id === "cus-1")!;
    const site = {
      ...emptySite({ isBilling: true, isPrimary: true, kind: "commercial" }),
      id: "site-1",
      line1: "10 Main",
      city: "Salem",
    };
    upsertCustomer({
      ...customer,
      sites: [site],
      tags: ["commercial"],
      extraPhones: [],
      updatedAt: new Date().toISOString(),
    });
    await workspaceWritesSettled();
    const loaded = getWorkspaceState().customers.find((row) => row.id === "cus-1")!;
    shop.tables.sites[0]!.city = "Albany";
    shop.tables.sites[0]!.version = Number(shop.tables.sites[0]!.version ?? 1) + 1;
    shop.tables.customer_staff[0]!.tags = ["commercial", "vip"];
    shop.tables.customer_staff[0]!.version =
      Number(shop.tables.customer_staff[0]!.version ?? 1) + 1;
    upsertCustomer({
      ...loaded,
      sites: loaded.sites.map((item) =>
        item.id === "site-1" ? { ...item, line1: "12 Main" } : item,
      ),
      tags: ["Commercial", "Priority"],
      extraPhones: ["555-0112"],
      updatedAt: new Date().toISOString(),
    });
    await workspaceWritesSettled();
    assert.equal(shop.tables.sites[0]!.line1, "12 Main");
    assert.equal(shop.tables.sites[0]!.city, "Albany");
    assert.deepEqual(shop.tables.customer_staff[0]!.tags, ["commercial", "vip", "Priority"]);
    assert.deepEqual(
      (shop.tables.customer_staff[0]!.profile as Row).extraPhones,
      ["555-0112"],
    );

    const after = getWorkspaceState().customers.find((row) => row.id === "cus-1")!;
    shop.tables.sites = [];
    shop.tables.site_staff = [];
    upsertCustomer({
      ...after,
      notes: [
        {
          id: "note-1",
          body: "Gate code",
          createdAt: "2026-12-27T00:00:00.000Z",
          scope: "customer",
          siteId: null,
        },
      ],
      updatedAt: new Date().toISOString(),
    });
    await workspaceWritesSettled();
    assert.equal(shop.tables.sites.length, 0);

    const quote = getWorkspaceState().quotes.find((row) => row.id === "quo-1")!;
    shop.tables.quote_staff[0]!.private_notes = "Their note";
    shop.tables.quote_staff[0]!.activity = [
      { id: "act-theirs", kind: "note", message: "Theirs", createdAt: "2026-12-27T00:00:00.000Z" },
    ];
    shop.tables.quote_staff[0]!.version =
      Number(shop.tables.quote_staff[0]!.version ?? 1) + 1;
    upsertQuote({
      ...quote,
      customFieldValues: { color: "blue" },
      activity: [
        ...(quote.activity ?? []),
        { id: "act-mine", kind: "note", message: "Mine", createdAt: "2026-12-27T01:00:00.000Z" },
      ],
    });
    await workspaceWritesSettled();
    assert.equal(shop.tables.quote_staff[0]!.private_notes, "Their note");
    assert.equal(
      (shop.tables.quote_staff[0]!.custom_field_values as Row).color,
      "blue",
    );
    const activity = shop.tables.quote_staff[0]!.activity as Row[];
    assert.equal(activity.some((entry) => entry.id === "act-theirs"), true);
    assert.equal(activity.some((entry) => entry.id === "act-mine"), true);
  });

  it("does not reload a customer after a plain import insert", async () => {
    const shop = await openShop();
    const customer = emptyCustomer();
    customer.id = "cus-import";
    customer.companyName = "Imported";
    customer.fromImport = true;
    customer.sites = [
      {
        ...emptySite({ isBilling: true, isPrimary: true }),
        line1: "9 Oak",
        city: "Bend",
      },
    ];
    const before = shop.calls.length;
    addCustomersBulk([customer]);
    await workspaceWritesSettled();
    assert.equal(
      shop.tables.customers.some((row) => row.id === "cus-import"),
      true,
    );
    const reloads = shop.calls.slice(before).filter(
      (call) =>
        call.table === "customers" &&
        call.action === "select" &&
        call.filters.some(([column, value]) => column === "id" && value === "cus-import"),
    );
    assert.equal(reloads.length, 0);
  });

  const now = () => new Date().toISOString();
  const customerNow = () => getWorkspaceState().customers.find((row) => row.id === "cus-1")!;
  const newNote = (id: string, body: string) => ({
    id,
    body,
    createdAt: "2026-12-27T00:00:00.000Z",
    scope: "customer" as const,
    siteId: null,
  });
  const newSite = (id: string, line1: string) => ({
    ...emptySite({ isPrimary: id === "site-1" }),
    id,
    line1,
  });

  async function openShopWithChildren() {
    const shop = await openShop();
    upsertCustomer({
      ...customerNow(),
      tags: ["Commercial", "Old"],
      sites: [newSite("site-1", "1 Old"), newSite("site-2", "2 Old")],
      notes: [newNote("note-1", "Old")],
      updatedAt: now(),
    });
    await workspaceWritesSettled();
    return shop;
  }

  const childEdits: Array<{
    name: string;
    table: string;
    edit: (customer: ReturnType<typeof customerNow>) => Partial<ReturnType<typeof customerNow>>;
    saved: (tables: Record<string, Row[]>) => boolean;
  }> = [
    {
      name: "an address",
      table: "sites",
      edit: (customer) => ({
        sites: customer.sites.map((site) => (site.id === "site-1" ? { ...site, line1: "NEW" } : site)),
      }),
      saved: (tables) => tables.sites.some((row) => row.id === "site-1" && row.line1 === "NEW"),
    },
    {
      name: "an address's access note",
      table: "site_staff",
      edit: (customer) => ({
        sites: customer.sites.map((site) =>
          site.id === "site-1" ? { ...site, accessNotes: "NEW" } : site,
        ),
      }),
      saved: (tables) =>
        tables.site_staff.some((row) => row.site_id === "site-1" && row.access_notes === "NEW"),
    },
    {
      name: "a customer note",
      table: "customer_notes",
      edit: (customer) => ({ notes: customer.notes.map((note) => ({ ...note, body: "NEW" })) }),
      saved: (tables) => tables.customer_notes[0]?.body === "NEW",
    },
    {
      name: "tags",
      table: "customer_staff",
      edit: () => ({ tags: ["Commercial", "New"] }),
      saved: (tables) => (tables.customer_staff[0]!.tags as string[]).includes("New"),
    },
    {
      name: "a new address",
      table: "sites",
      edit: (customer) => ({ sites: [...customer.sites, newSite("site-9", "9 New")] }),
      saved: (tables) => tables.sites.some((row) => row.id === "site-9"),
    },
    {
      name: "a new note",
      table: "customer_notes",
      edit: (customer) => ({ notes: [...customer.notes, newNote("note-9", "New")] }),
      saved: (tables) => tables.customer_notes.some((row) => row.id === "note-9"),
    },
  ];
  for (const child of childEdits) {
    it(`saves ${child.name} with the next edit after its own save failed`, async () => {
      const shop = await openShopWithChildren();
      shop.controls.failWriteOnce.add(child.table);
      const customer = customerNow();
      upsertCustomer({ ...customer, ...child.edit(customer), updatedAt: now() });
      await workspaceWritesSettled();
      assert.equal(child.saved(shop.tables), false);
      upsertCustomer({ ...customerNow(), phone: "555-0111", updatedAt: now() });
      await workspaceWritesSettled();
      assert.equal(shop.tables.customers[0]!.phone, "555-0111");
      assert.equal(child.saved(shop.tables), true);
      assert.equal(getWorkspaceState().saveNotice, null);
    });
  }

  it("saves a quote's private notes with the next edit after their own save failed", async () => {
    const shop = await openShop();
    const quoteNow = () => getWorkspaceState().quotes.find((row) => row.id === "quo-1")!;
    shop.controls.failWriteOnce.add("quote_staff");
    upsertQuote({ ...quoteNow(), privateNotes: "NEW" });
    await workspaceWritesSettled();
    upsertQuote({ ...quoteNow(), title: "New title" });
    await workspaceWritesSettled();
    assert.equal(shop.tables.quotes[0]!.title, "New title");
    assert.equal(shop.tables.quote_staff[0]!.private_notes, "NEW");
  });

  it("finishes a new customer whose address did not save, and keeps the next edit", async () => {
    const shop = await openShop();
    const customer = emptyCustomer();
    customer.id = "cus-new";
    customer.companyName = "New";
    customer.phone = "old";
    customer.sites = [newSite("site-1", "1 Main")];
    customer.notes = [newNote("note-1", "Hello")];
    shop.controls.failWriteOnce.add("sites");
    upsertCustomer(customer);
    await workspaceWritesSettled();
    const shown = getWorkspaceState().customers.find((row) => row.id === "cus-new")!;
    upsertCustomer({ ...shown, phone: "new", updatedAt: now() });
    await workspaceWritesSettled();
    assert.equal(shop.tables.customers.find((row) => row.id === "cus-new")?.phone, "new");
    assert.equal(shop.tables.sites[0]?.line1, "1 Main");
    assert.equal(shop.tables.customer_notes[0]?.body, "Hello");
  });

  it("leaves a removed address removed, and warns only the person who edited it", async () => {
    const shop = await openShopWithChildren();
    const old = customerNow();
    shop.tables.sites = shop.tables.sites.filter((row) => row.id !== "site-2");
    upsertCustomer({
      ...old,
      phone: "555-0111",
      notes: [...old.notes, newNote("note-9", "New")],
      updatedAt: now(),
    });
    await workspaceWritesSettled();
    assert.equal(getWorkspaceState().saveNotice, null);
    assert.equal(shop.tables.customers[0]!.phone, "555-0111");
    assert.equal(shop.tables.customer_notes.length, 2);
    assert.deepEqual(shop.tables.sites.map((row) => row.id), ["site-1"]);

    const shown = customerNow();
    shop.tables.sites = [];
    upsertCustomer({
      ...shown,
      sites: shown.sites.map((site) => ({ ...site, line1: "NEW" })),
      updatedAt: now(),
    });
    await workspaceWritesSettled();
    assert.match(getWorkspaceState().saveNotice ?? "", /changed by someone else/);
    assert.equal(shop.tables.sites.length, 0);
  });

  const quickEdits: Array<{
    name: string;
    change: (value: string) => void;
    saved: (tables: Record<string, Row[]>) => unknown;
  }> = [
    {
      name: "customer",
      change: (phone) => upsertCustomer({ ...customerNow(), phone, updatedAt: now() }),
      saved: (tables) => tables.customers[0]!.phone,
    },
    {
      name: "address",
      change: (line1) =>
        upsertCustomer({
          ...customerNow(),
          sites: customerNow().sites.map((site) =>
            site.id === "site-1" ? { ...site, line1 } : site,
          ),
          updatedAt: now(),
        }),
      saved: (tables) => tables.sites[0]!.line1,
    },
    {
      name: "team member",
      change: (title) => upsertMember({ ...getWorkspaceState().members[0]!, title }),
      saved: (tables) => tables.team_members[0]!.title,
    },
    {
      name: "crew",
      change: (name) => upsertCrew({ ...getWorkspaceState().crews[0]!, name }),
      saved: (tables) => tables.crews[0]!.name,
    },
    {
      name: "job",
      change: (title) => upsertJob({ ...getWorkspaceState().jobs[0]!, title }, { skipFlow: true }),
      saved: (tables) => tables.jobs[0]!.title,
    },
    {
      name: "quote",
      change: (title) => upsertQuote({ ...getWorkspaceState().quotes[0]!, title }),
      saved: (tables) => tables.quotes[0]!.title,
    },
    {
      name: "request",
      change: (title) => upsertRequest({ ...getWorkspaceState().requests[0]!, title }),
      saved: (tables) => tables.requests[0]!.title,
    },
    {
      name: "settings",
      change: (phone) => saveSettings({ phone }),
      saved: (tables) => (tables.organizations[0]!.settings as Row).phone,
    },
  ];
  for (const record of quickEdits) {
    it(`keeps the last of several quick edits to one ${record.name} field`, async () => {
      const shop = await openShopWithChildren();
      record.change("First");
      await workspaceWritesSettled();
      record.change("Second");
      record.change("Third");
      await workspaceWritesSettled();
      assert.equal(record.saved(shop.tables), "Third");
      record.change("Fourth");
      record.change("Third");
      await workspaceWritesSettled();
      assert.equal(record.saved(shop.tables), "Third");
      assert.equal(getWorkspaceState().saveNotice, null);
    });
  }

  it("still refuses a quick second edit when someone else saved that field in between", async () => {
    const shop = await openShop();
    shop.controls.afterNextUpdate = () => {
      shop.tables.customers[0]!.phone = "THEIRS";
      shop.tables.customers[0]!.version = Number(shop.tables.customers[0]!.version) + 1;
    };
    upsertCustomer({ ...customerNow(), phone: "First", updatedAt: now() });
    upsertCustomer({ ...customerNow(), phone: "Second", updatedAt: now() });
    await workspaceWritesSettled();
    assert.equal(shop.tables.customers[0]!.phone, "THEIRS");
    assert.match(getWorkspaceState().saveNotice ?? "", /changed by someone else/);
  });

  it("does not let a form held open undo an address someone else changed", async () => {
    const shop = await openShopWithChildren();
    const held = customerNow();
    shop.tables.sites[0]!.line1 = "THEIRS";
    shop.tables.sites[0]!.version = Number(shop.tables.sites[0]!.version ?? 1) + 1;
    await loadScreenData("/customers/cus-1");
    upsertCustomer({ ...held, phone: "555-0111", updatedAt: now() });
    await workspaceWritesSettled();
    assert.equal(shop.tables.customers[0]!.phone, "555-0111");
    assert.equal(shop.tables.sites[0]!.line1, "THEIRS");
  });

  const sendTechOut = () => setWorkspaceStateForTests({ membershipRole: "tech" });

  it("keeps a visit started and finished before the first save lands", async () => {
    for (const role of ["owner", "tech"]) {
      const shop = await openShop();
      if (role === "tech") sendTechOut();
      startVisit("job-1");
      completeVisit("job-1", { visitNotes: "Filter changed" });
      await workspaceWritesSettled();
      assert.equal(shop.tables.jobs[0]!.status, "done");
      assert.equal(shop.tables.job_staff[0]!.visit_notes, "Filter changed");
      assert.equal(getWorkspaceState().saveNotice, null);
      resetWorkspace();
    }
  });

  it("leaves the office a note when it cancels a visit the tech is finishing", async () => {
    const shop = await openShop();
    sendTechOut();
    const job = shop.tables.jobs[0]!;
    startVisit("job-1");
    completeVisit("job-1", { visitNotes: "Filter changed" });
    job.status = "cancelled";
    job.visits = (job.visits as Row[]).map((visit) => ({ ...visit, status: "cancelled" }));
    job.version = Number(job.version ?? 1) + 1;
    await workspaceWritesSettled();
    assert.equal(shop.tables.jobs[0]!.status, "cancelled");
    assert.match(String(shop.tables.job_staff[0]!.internal_notes), /Filter changed/);
  });

  it("resends a value I set back after someone else changed it and my save failed", async () => {
    const shop = await openShop();
    upsertCustomer({ ...customerNow(), phone: "Mine", updatedAt: now() });
    await workspaceWritesSettled();
    shop.tables.customers[0]!.phone = "THEIRS";
    shop.tables.customers[0]!.version = Number(shop.tables.customers[0]!.version) + 1;
    await loadScreenData("/customers/cus-1");
    assert.equal(customerNow().phone, "THEIRS");
    shop.controls.failWriteOnce.add("customers");
    upsertCustomer({ ...customerNow(), phone: "Mine", updatedAt: now() });
    await workspaceWritesSettled();
    upsertCustomer({ ...customerNow(), email: "new@chen.test", updatedAt: now() });
    await workspaceWritesSettled();
    assert.equal(shop.tables.customers[0]!.phone, "Mine");
    assert.equal(shop.tables.customers[0]!.email, "new@chen.test");
  });

  it("keeps someone else's address fix after my later step failed", async () => {
    const shop = await openShop();
    shop.controls.failWriteOnce.add("site_staff");
    upsertCustomer({
      ...customerNow(),
      sites: [{ ...newSite("site-1", "1 Main"), city: "Salem", accessNotes: "Gate" }],
      updatedAt: now(),
    });
    await workspaceWritesSettled();
    shop.tables.sites[0]!.city = "THEIRS";
    shop.tables.sites[0]!.version = Number(shop.tables.sites[0]!.version) + 1;
    upsertCustomer({ ...customerNow(), phone: "555-0111", updatedAt: now() });
    await workspaceWritesSettled();
    assert.equal(shop.tables.customers[0]!.phone, "555-0111");
    assert.equal(shop.tables.sites[0]!.city, "THEIRS");
    assert.equal(shop.tables.site_staff[0]!.access_notes, "Gate");
  });

  it("does not remove an address someone else changed between my edit and my removal", async () => {
    const shop = await openShopWithChildren();
    shop.controls.afterNextUpdate = () => {
      shop.tables.sites[0]!.city = "THEIRS";
      shop.tables.sites[0]!.version = Number(shop.tables.sites[0]!.version) + 1;
    };
    upsertCustomer({
      ...customerNow(),
      sites: customerNow().sites.map((site) =>
        site.id === "site-1" ? { ...site, line1: "NEW" } : site,
      ),
      updatedAt: now(),
    });
    upsertCustomer({
      ...customerNow(),
      sites: customerNow().sites.filter((site) => site.id !== "site-1"),
      updatedAt: now(),
    });
    await workspaceWritesSettled();
    assert.equal(shop.tables.sites.some((row) => row.id === "site-1"), true);
    assert.match(getWorkspaceState().saveNotice ?? "", /changed by someone else/);
  });

  it("keeps a third quick edit after someone else saved another field", async () => {
    const shop = await openShop();
    shop.controls.afterNextUpdate = () => {
      shop.tables.customers[0]!.last_name = "THEIRS";
      shop.tables.customers[0]!.version = Number(shop.tables.customers[0]!.version) + 1;
    };
    upsertCustomer({ ...customerNow(), phone: "First", updatedAt: now() });
    upsertCustomer({ ...customerNow(), email: "new@chen.test", updatedAt: now() });
    upsertCustomer({ ...customerNow(), phone: "Third", updatedAt: now() });
    await workspaceWritesSettled();
    assert.equal(shop.tables.customers[0]!.phone, "Third");
    assert.equal(shop.tables.customers[0]!.last_name, "THEIRS");
    assert.equal(getWorkspaceState().saveNotice, null);
  });

  const lostReplyTables: Record<string, string> = {
    customer: "customers",
    address: "sites",
    "team member": "team_members",
    crew: "crews",
    job: "jobs",
    quote: "quotes",
    request: "requests",
    settings: "organizations",
  };
  for (const record of quickEdits) {
    it(`keeps the next edit to one ${record.name} field after a save lost its reply`, async () => {
      for (const next of ["Second", "Third"]) {
        const shop = await openShopWithChildren();
        if (next === "Third") {
          record.change("Original");
          await workspaceWritesSettled();
        }
        shop.controls.dropReplyOnce.add(lostReplyTables[record.name]!);
        record.change("First");
        await workspaceWritesSettled();
        assert.equal(record.saved(shop.tables), "First");
        const last = next === "Third" ? "Original" : next;
        record.change(last);
        await workspaceWritesSettled();
        assert.equal(record.saved(shop.tables), last);
        assert.equal(getWorkspaceState().saveNotice, null);
        resetWorkspace();
      }
    });
  }

  for (const record of quickEdits) {
    it(`keeps a ${record.name} edit made after a lost reply and a failed save`, async () => {
      for (const [second, third] of [["Second", "Third"], ["Original", "Third"], ["Second", "First"]]) {
        const shop = await openShopWithChildren();
        record.change("Original");
        await workspaceWritesSettled();
        shop.controls.dropReplyOnce.add(lostReplyTables[record.name]!);
        record.change("First");
        await workspaceWritesSettled();
        shop.controls.offline = true;
        record.change(second!);
        await workspaceWritesSettled();
        shop.controls.offline = false;
        assert.equal(record.saved(shop.tables), "First");
        dismissSaveNotice();
        record.change(third!);
        await workspaceWritesSettled();
        assert.equal(record.saved(shop.tables), third);
        assert.equal(getWorkspaceState().saveNotice, null);
        resetWorkspace();
      }
    });
  }

  const otherField: Record<string, [table: string, field: string]> = {
    customer: ["customers", "last_name"],
    address: ["sites", "city"],
    "team member": ["team_members", "full_name"],
    crew: ["crews", "color"],
    job: ["jobs", "address"],
    quote: ["quotes", "customer_message"],
    request: ["requests", "details"],
  };
  const changeOther = (shop: Awaited<ReturnType<typeof openShop>>, name: string, value: string) => {
    const [table, field] = otherField[name]!;
    const row = shop.tables[table]![0]!;
    row[field] = value;
    row.version = Number(row.version ?? 1) + 1;
  };
  for (const record of quickEdits.filter((item) => item.name in otherField)) {
    it(`keeps later ${record.name} edits after a save showed someone else's change`, async () => {
      const shop = await openShopWithChildren();
      record.change("First");
      await workspaceWritesSettled();
      for (const value of ["Second", "Third"]) {
        changeOther(shop, record.name, `THEIRS ${value}`);
        // Saves with nothing changed, then shows their version.
        record.change(String(record.saved(shop.tables)));
        await workspaceWritesSettled();
        record.change(value);
        await workspaceWritesSettled();
        assert.equal(record.saved(shop.tables), value);
        assert.equal(getWorkspaceState().saveNotice, null);
        const [table, field] = otherField[record.name]!;
        assert.equal(shop.tables[table]![0]![field], `THEIRS ${value}`);
      }
    });
  }

  it("lets me edit a crew or teammate that changed while I saved another one", async () => {
    const shop = await openShopWithChildren();
    const rename = (name: string) => upsertCrew({ ...getWorkspaceState().crews[0]!, name });
    const retitle = (title: string) => upsertMember({ ...getWorkspaceState().members[0]!, title });
    Object.assign(shop.tables.crews[0]!, { name: "THEIRS", version: Number(shop.tables.crews[0]!.version) + 1 });
    retitle("Lead");
    await workspaceWritesSettled();
    assert.equal(getWorkspaceState().crews[0]!.name, "THEIRS");
    rename("Mine");
    await workspaceWritesSettled();
    Object.assign(shop.tables.team_members[0]!, {
      title: "THEIRS",
      version: Number(shop.tables.team_members[0]!.version) + 1,
    });
    rename("Mine again");
    await workspaceWritesSettled();
    assert.equal(getWorkspaceState().members[0]!.title, "THEIRS");
    retitle("Boss");
    await workspaceWritesSettled();
    assert.equal(shop.tables.crews[0]!.name, "Mine again");
    assert.equal(shop.tables.team_members[0]!.title, "Boss");
    assert.equal(getWorkspaceState().saveNotice, null);
  });

  const clashes: Record<string, { both: () => void; next: () => void }> = {
    "team member": {
      both: () => upsertMember({ ...getWorkspaceState().members[0]!, fullName: "Mine" }),
      next: () => upsertMember({ ...getWorkspaceState().members[0]!, title: "Second" }),
    },
    crew: {
      both: () => upsertCrew({ ...getWorkspaceState().crews[0]!, color: "Mine" }),
      next: () => upsertCrew({ ...getWorkspaceState().crews[0]!, name: "Second" }),
    },
    request: {
      both: () => upsertRequest({ ...getWorkspaceState().requests[0]!, details: "Mine" }),
      next: () => upsertRequest({ ...getWorkspaceState().requests[0]!, title: "Second" }),
    },
  };
  for (const record of quickEdits.filter((item) => item.name in clashes)) {
    it(`does not replace someone else's ${record.name} change with my edit that never saved`, async () => {
      const shop = await openShopWithChildren();
      const [table, field] = otherField[record.name]!;
      shop.controls.afterNextUpdate = () => {
        changeOther(shop, record.name, "THEIRS");
        shop.controls.failWriteOnce.add(table);
      };
      record.change("First");
      clashes[record.name]!.both();
      await workspaceWritesSettled();
      clashes[record.name]!.next();
      await workspaceWritesSettled();
      assert.equal(shop.tables[table]![0]![field], "THEIRS");
      assert.match(getWorkspaceState().saveNotice ?? "", /changed by someone else/);
    });
  }

  // One save can cover several records. When an early one fails, the rest are never sent.
  const editSeveral = (customer: Partial<ReturnType<typeof customerNow>>, line1: string) =>
    upsertCustomer({
      ...customerNow(),
      ...customer,
      sites: customerNow().sites.map((site) => (site.id === "site-1" ? { ...site, line1 } : site)),
      updatedAt: now(),
    });
  const severalRecords: Array<{
    name: string;
    table: string;
    first: () => void;
    second: () => void;
    third: () => void;
    saved: (tables: Record<string, Row[]>) => unknown[];
    expected: unknown[];
  }> = [
    {
      name: "a customer and an address",
      table: "sites",
      first: () => editSeveral({}, "First"),
      second: () => editSeveral({ phone: "555-0109" }, "Second"),
      third: () => editSeveral({}, "Third"),
      saved: (tables) => [tables.customers[0]!.phone, tables.sites[0]!.line1],
      expected: ["555-0109", "Third"],
    },
    {
      name: "a quote and its private notes",
      table: "quote_staff",
      first: () => upsertQuote({ ...getWorkspaceState().quotes[0]!, privateNotes: "First" }),
      second: () =>
        upsertQuote({ ...getWorkspaceState().quotes[0]!, title: "Fall", privateNotes: "Second" }),
      third: () => upsertQuote({ ...getWorkspaceState().quotes[0]!, privateNotes: "Third" }),
      saved: (tables) => [tables.quotes[0]!.title, tables.quote_staff[0]!.private_notes],
      expected: ["Fall", "Third"],
    },
    {
      name: "a new team member and a crew",
      table: "crews",
      first: () => upsertCrew({ ...getWorkspaceState().crews[0]!, name: "First" }),
      second: () => {
        upsertMember({ ...emptyMember(), id: "mem-new", fullName: "Sam New" });
        upsertCrew({ ...getWorkspaceState().crews[0]!, name: "Second" });
      },
      third: () => upsertCrew({ ...getWorkspaceState().crews[0]!, name: "Third" }),
      saved: (tables) => [
        tables.team_members.some((row) => row.id === "mem-new"),
        tables.crews[0]!.name,
      ],
      expected: [true, "Third"],
    },
    {
      name: "two team members",
      table: "team_members",
      first: () => memberTitle("mem-1", "First"),
      second: () => {
        upsertMember({ ...emptyMember(), id: "mem-new", fullName: "Sam New" });
        memberTitle("mem-1", "Second");
      },
      third: () => memberTitle("mem-1", "Third"),
      saved: (tables) => [
        tables.team_members.some((row) => row.id === "mem-new"),
        tables.team_members.find((row) => row.id === "mem-1")!.title,
      ],
      expected: [true, "Third"],
    },
  ];
  const memberTitle = (id: string, title: string) =>
    upsertMember({ ...getWorkspaceState().members.find((member) => member.id === id)!, title });
  for (const record of severalRecords) {
    it(`keeps the next edit to ${record.name} after a save stopped partway`, async () => {
      for (const lostReply of [true, false]) {
        const shop = await openShopWithChildren();
        if (lostReply) {
          shop.controls.dropReplyOnce.add(record.table);
          record.first();
          await workspaceWritesSettled();
          shop.controls.offline = true;
        } else {
          shop.controls.afterNextUpdate = () => void (shop.controls.offline = true);
          record.first();
        }
        record.second();
        await workspaceWritesSettled();
        shop.controls.offline = false;
        dismissSaveNotice();
        record.third();
        await workspaceWritesSettled();
        assert.deepEqual(record.saved(shop.tables), record.expected);
        assert.equal(getWorkspaceState().saveNotice, null);
        resetWorkspace();
      }
    });
  }

  for (const record of quickEdits) {
    it(`keeps the saved ${record.name} value on screen when I save again after a lost reply`, async () => {
      const shop = await openShopWithChildren();
      shop.controls.dropReplyOnce.add(lostReplyTables[record.name]!);
      record.change("First");
      await workspaceWritesSettled();
      record.change("First");
      await workspaceWritesSettled();
      if (record.name === "settings") assert.equal(getWorkspaceState().settings.phone, "First");
      record.change("Second");
      await workspaceWritesSettled();
      assert.equal(record.saved(shop.tables), "Second");
      assert.equal(getWorkspaceState().saveNotice, null);
    });
  }

  it("still refuses an edit when someone else changed the field after a lost reply", async () => {
    const shop = await openShop();
    shop.controls.dropReplyOnce.add("customers");
    upsertCustomer({ ...customerNow(), phone: "First", updatedAt: now() });
    await workspaceWritesSettled();
    shop.tables.customers[0]!.phone = "THEIRS";
    shop.tables.customers[0]!.version = Number(shop.tables.customers[0]!.version) + 1;
    upsertCustomer({ ...customerNow(), phone: "Second", updatedAt: now() });
    await workspaceWritesSettled();
    assert.equal(shop.tables.customers[0]!.phone, "THEIRS");
    assert.match(getWorkspaceState().saveNotice ?? "", /changed by someone else/);
  });

  it("keeps an edit after a failed one was put back to the saved value", async () => {
    const shop = await openShop();
    upsertCustomer({ ...customerNow(), phone: "First", updatedAt: now() });
    shop.controls.afterNextUpdate = () => void shop.controls.failWriteOnce.add("customers");
    upsertCustomer({ ...customerNow(), phone: "Second", updatedAt: now() });
    upsertCustomer({ ...customerNow(), phone: "First", updatedAt: now() });
    upsertCustomer({ ...customerNow(), phone: "Third", updatedAt: now() });
    await workspaceWritesSettled();
    assert.equal(shop.tables.customers[0]!.phone, "Third");
    assert.equal(getWorkspaceState().saveNotice, null);
  });

  it("removes an address after its last save lost the reply", async () => {
    const shop = await openShopWithChildren();
    shop.controls.dropReplyOnce.add("sites");
    quickEdits.find((record) => record.name === "address")!.change("NEW");
    await workspaceWritesSettled();
    upsertCustomer({
      ...customerNow(),
      sites: customerNow().sites.filter((site) => site.id !== "site-1"),
      updatedAt: now(),
    });
    await workspaceWritesSettled();
    assert.equal(shop.tables.sites.some((row) => row.id === "site-1"), false);
    assert.equal(getWorkspaceState().saveNotice, null);
  });

  it("finishes a visit after the start lost its reply", async () => {
    for (const officeChange of [false, true]) {
      const shop = await openShop();
      sendTechOut();
      shop.controls.dropReplyOnce.add("jobs");
      startVisit("job-1");
      await workspaceWritesSettled();
      const job = shop.tables.jobs[0]!;
      assert.equal(job.status, "in_progress");
      if (officeChange) {
        job.address = "THEIRS";
        job.version = Number(job.version) + 1;
      }
      completeVisit("job-1", { visitNotes: "Filter changed" });
      await workspaceWritesSettled();
      assert.equal(job.status, "done");
      if (officeChange) assert.equal(job.address, "THEIRS");
      assert.equal(shop.tables.job_staff[0]!.visit_notes, "Filter changed");
      assert.equal(String(shop.tables.job_staff[0]!.internal_notes ?? ""), "");
      resetWorkspace();
    }
  });

  it("finishes a visit after an offline start clashed with an office change", async () => {
    const shop = await openShop();
    sendTechOut();
    bindVisitOfflineScope({ orgId: "org-review", userId: "user-review", cacheJobs: true });
    const goOnline = (value: boolean) => {
      Object.defineProperty(browserWindow!.navigator, "onLine", { configurable: true, value });
      if (value) browserWindow!.dispatchEvent(new browserWindow!.Event("online"));
    };
    goOnline(false);
    startVisit("job-1");
    const job = shop.tables.jobs[0]!;
    Object.assign(job, { address: "THEIRS", version: 2, updated_at: now() });
    goOnline(true);
    await new Promise((resolve) => setTimeout(resolve, 50));
    completeVisit("job-1", { visitNotes: "Filter changed" });
    await workspaceWritesSettled();
    assert.equal(job.status, "done");
    assert.equal(job.address, "THEIRS");
    assert.equal(shop.tables.job_staff[0]!.visit_notes, "Filter changed");
    assert.equal(getWorkspaceState().saveNotice, null);
  });

  const failTables: Record<string, string> = {
    customer: "customers",
    address: "sites",
    "team member": "team_members",
    crew: "crews",
    job: "jobs",
    quote: "quotes",
    request: "requests",
  };
  const recordLabels: Record<string, RegExp> = {
    customer: /Customer Chen HVAC/,
    address: /Customer Chen HVAC/,
    "team member": /^Team changes$/,
    crew: /^Team changes$/,
    job: /Job /,
    quote: /Quote #1040/,
    request: /Request /,
    settings: /Settings/,
  };
  const failNext = (shop: Awaited<ReturnType<typeof openShop>>, name: string) => {
    if (name === "settings") shop.controls.failNextSettings = true;
    else shop.controls.failWriteOnce.add(failTables[name]!);
  };
  const failedLabels = () => getWorkspaceState().failedSaveLabels ?? [];
  const clashSameField = (shop: Awaited<ReturnType<typeof openShop>>, name: string) => {
    if (name === "settings") {
      const org = shop.tables.organizations[0]!;
      (org.settings as Row).phone = "THEIRS";
      org.version = Number(org.version ?? 1) + 1;
      return;
    }
    const table = failTables[name]!;
    const field =
      name === "customer" ? "phone"
      : name === "address" ? "line1"
      : name === "team member" ? "title"
      : name === "crew" ? "name"
      : "title";
    const row = shop.tables[table]![0]!;
    row[field] = "THEIRS";
    row.version = Number(row.version ?? 1) + 1;
  };

  for (const record of quickEdits) {
    it(`shows a failed ${record.name} save, retries it, and saves the next edit`, async () => {
      const shop = await openShopWithChildren();
      failNext(shop, record.name);
      record.change("First");
      await workspaceWritesSettled();
      assert.equal(record.saved(shop.tables) === "First", false);
      assert.match(failedLabels().join(" "), recordLabels[record.name]!);
      retryFailedSaves();
      await workspaceWritesSettled();
      assert.equal(record.saved(shop.tables), "First");
      assert.deepEqual(failedLabels(), []);
      record.change("Second");
      await workspaceWritesSettled();
      assert.equal(record.saved(shop.tables), "Second");
      assert.deepEqual(failedLabels(), []);
    });
  }

  for (const record of quickEdits) {
    it(`retries a ${record.name} save whose reply was lost without a clash notice`, async () => {
      const shop = await openShopWithChildren();
      shop.controls.dropReplyOnce.add(lostReplyTables[record.name]!);
      record.change("First");
      await workspaceWritesSettled();
      assert.equal(record.saved(shop.tables), "First");
      assert.match(failedLabels().join(" "), recordLabels[record.name]!);
      retryFailedSaves();
      await workspaceWritesSettled();
      assert.equal(record.saved(shop.tables), "First");
      assert.doesNotMatch(getWorkspaceState().saveNotice ?? "", /changed by someone else/);
      assert.deepEqual(failedLabels(), []);
    });
  }

  for (const record of quickEdits) {
    it(`retries the second of two failed ${record.name} edits`, async () => {
      const shop = await openShopWithChildren();
      failNext(shop, record.name);
      record.change("First");
      await workspaceWritesSettled();
      failNext(shop, record.name);
      record.change("Second");
      await workspaceWritesSettled();
      assert.equal(record.saved(shop.tables) === "Second", false);
      retryFailedSaves();
      await workspaceWritesSettled();
      assert.equal(record.saved(shop.tables), "Second");
      assert.deepEqual(failedLabels(), []);
    });
  }

  for (const record of quickEdits) {
    it(`clears a failed ${record.name} save when a newer edit lands`, async () => {
      const shop = await openShopWithChildren();
      failNext(shop, record.name);
      record.change("First");
      await workspaceWritesSettled();
      assert.match(failedLabels().join(" "), recordLabels[record.name]!);
      record.change("Second");
      await workspaceWritesSettled();
      assert.equal(record.saved(shop.tables), "Second");
      assert.deepEqual(failedLabels(), []);
      retryFailedSaves();
      await workspaceWritesSettled();
      assert.equal(record.saved(shop.tables), "Second");
    });
  }

  for (const record of quickEdits) {
    it(`keeps someone else's ${record.name} value when Retry runs after their change`, async () => {
      const shop = await openShopWithChildren();
      failNext(shop, record.name);
      record.change("First");
      await workspaceWritesSettled();
      clashSameField(shop, record.name);
      retryFailedSaves();
      await workspaceWritesSettled();
      assert.equal(record.saved(shop.tables), "THEIRS");
      assert.match(getWorkspaceState().saveNotice ?? "", /changed by someone else/);
    });
  }

  it("shows a failed office job edit made while the browser is offline, and Retry saves it", async () => {
    const shop = await openShopWithChildren();
    Object.defineProperty(browserWindow!.navigator, "onLine", { configurable: true, value: false });
    shop.controls.offline = true;
    upsertJob({ ...getWorkspaceState().jobs[0]!, title: "Offline office" }, { skipFlow: true });
    await workspaceWritesSettled();
    assert.equal(shop.tables.jobs[0]!.title, "Tune-up");
    assert.match(failedLabels().join(" "), /Job /);
    shop.controls.offline = false;
    Object.defineProperty(browserWindow!.navigator, "onLine", { configurable: true, value: true });
    retryFailedSaves();
    await workspaceWritesSettled();
    assert.equal(shop.tables.jobs[0]!.title, "Offline office");
    assert.deepEqual(failedLabels(), []);
  });

  it("keeps a tech job edit on the phone while offline and shows no failed-save bar", async () => {
    const shop = await openShopWithChildren();
    sendTechOut();
    bindVisitOfflineScope({ orgId: "org-review", userId: "user-review", cacheJobs: true });
    Object.defineProperty(browserWindow!.navigator, "onLine", { configurable: true, value: false });
    shop.controls.offline = true;
    upsertJob({ ...getWorkspaceState().jobs[0]!, title: "Offline tech" }, { skipFlow: true });
    await workspaceWritesSettled();
    assert.equal(shop.tables.jobs[0]!.title, "Tune-up");
    assert.equal(readVisitOfflineRecord("job-1")?.job.title, "Offline tech");
    assert.equal(readVisitOfflineRecord("job-1")?.pending, true);
    assert.deepEqual(failedLabels(), []);
  });

  it("fails a request that never answers and lets the next save through", async () => {
    const shop = await openShopWithChildren();
    setRestTimeoutMsForTests(40);
    const previousFetch = globalThis.fetch;
    globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (url.includes("/rest/v1/")) {
        return new Promise((_, reject) => {
          const abort = () => reject(init?.signal?.reason ?? new Error("aborted"));
          if (init?.signal?.aborted) abort();
          else init?.signal?.addEventListener("abort", abort, { once: true });
        });
      }
      return previousFetch(input, init);
    }) as typeof fetch;
    shop.controls.hangOnce = true;
    upsertCustomer({ ...customerNow(), phone: "Stuck", updatedAt: now() });
    const started = Date.now();
    await Promise.race([
      workspaceWritesSettled(),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error("save did not fail")), 800),
      ),
    ]);
    assert.ok(Date.now() - started < 1000);
    assert.equal(shop.tables.customers[0]!.phone, "555-0100");
    assert.match(failedLabels().join(" "), /Customer Chen HVAC/);
    setRestTimeoutMsForTests(null);
    globalThis.fetch = previousFetch;
    upsertCustomer({ ...customerNow(), phone: "After hang", updatedAt: now() });
    await workspaceWritesSettled();
    assert.equal(shop.tables.customers[0]!.phone, "After hang");
  });

  it("warns before leaving only while a save is running or waiting", async () => {
    const shop = await openShopWithChildren();
    assert.equal(workspaceHasUnsavedSaves(), false);
    shop.controls.offline = true;
    upsertCustomer({ ...customerNow(), phone: "Unsaved", updatedAt: now() });
    assert.equal(workspaceHasUnsavedSaves(), true);
    await workspaceWritesSettled();
    assert.equal(workspaceHasUnsavedSaves(), true);
    const shell = readFileSync(new URL("../components/AppShell.tsx", import.meta.url), "utf8");
    assert.match(shell, /beforeunload/);
    assert.match(shell, /Some changes haven't saved\. Sign out anyway\?/);
    assert.match(shell, /Didn't save:/);
    dismissFailedSaves();
    assert.equal(workspaceHasUnsavedSaves(), false);
    shop.controls.offline = false;
  });

  it("names a failed team save Team changes even when several people and a crew are on the team", async () => {
    const shop = await openShopWithChildren();
    upsertMember({ ...emptyMember(), id: "mem-2", fullName: "Blair Tech", email: "blair@shop.test" });
    upsertMember({ ...emptyMember(), id: "mem-3", fullName: "Casey Tech", email: "casey@shop.test" });
    await workspaceWritesSettled();
    assert.equal(getWorkspaceState().members.length >= 3, true);
    assert.equal(getWorkspaceState().crews.length >= 1, true);
    shop.controls.failWriteOnce.add("team_members");
    upsertMember({ ...getWorkspaceState().members.find((member) => member.id === "mem-1")!, title: "Lead" });
    await workspaceWritesSettled();
    assert.deepEqual(getWorkspaceState().failedSaveLabels, ["Team changes"]);
  });

  it("shows Team changes once when a member edit and a crew edit both fail, and one Retry saves both", async () => {
    const shop = await openShopWithChildren();
    shop.controls.failWriteOnce.add("team_members");
    upsertMember({ ...getWorkspaceState().members[0]!, title: "Lead" });
    await workspaceWritesSettled();
    shop.controls.failWriteOnce.add("crews");
    upsertCrew({ ...getWorkspaceState().crews[0]!, name: "South" });
    await workspaceWritesSettled();
    assert.deepEqual(getWorkspaceState().failedSaveLabels, ["Team changes"]);
    retryFailedSaves();
    await workspaceWritesSettled();
    assert.equal(shop.tables.team_members.find((row) => row.id === "mem-1")!.title, "Lead");
    assert.equal(shop.tables.crews[0]!.name, "South");
    assert.deepEqual(getWorkspaceState().failedSaveLabels, []);
  });

  it("saves a job custom field for an owner and for a tech, including the next edits", async () => {
    for (const role of ["owner", "tech"]) {
      const shop = await openShop();
      if (role === "tech") setWorkspaceStateForTests({ membershipRole: "tech" });
      const jobNow = () => getWorkspaceState().jobs.find((row) => row.id === "job-1")!;
      upsertJob({ ...jobNow(), customFieldValues: { color: "blue" } }, { skipFlow: true });
      await workspaceWritesSettled();
      assert.equal((shop.tables.job_staff[0]!.custom_field_values as Row | undefined)?.color, "blue");
      upsertJob(
        {
          ...jobNow(),
          customFieldValues: { ...jobNow().customFieldValues, color: "green" },
        },
        { skipFlow: true },
      );
      await workspaceWritesSettled();
      upsertJob(
        {
          ...jobNow(),
          customFieldValues: { ...jobNow().customFieldValues, size: "small" },
        },
        { skipFlow: true },
      );
      upsertJob(
        {
          ...jobNow(),
          customFieldValues: { ...jobNow().customFieldValues, size: "large" },
        },
        { skipFlow: true },
      );
      await workspaceWritesSettled();
      const saved = shop.tables.job_staff[0]!.custom_field_values as Row | undefined;
      assert.equal(saved?.color, "green");
      assert.equal(saved?.size, "large");
      assert.equal(getWorkspaceState().saveNotice, null);
      resetWorkspace();
    }
  });

  it("keeps a job custom field and activity when someone else added different ones", async () => {
    const shop = await openShop();
    const job = getWorkspaceState().jobs.find((row) => row.id === "job-1")!;
    shop.tables.job_staff[0]!.custom_field_values = { size: "large" };
    shop.tables.job_staff[0]!.activity = [
      { id: "act-theirs", at: "2026-12-27T00:00:00.000Z", label: "Theirs" },
    ];
    shop.tables.job_staff[0]!.version = Number(shop.tables.job_staff[0]!.version ?? 1) + 1;
    upsertJob(
      {
        ...job,
        customFieldValues: { color: "blue" },
        activity: [
          ...(job.activity ?? []),
          { id: "act-mine", at: "2026-12-27T01:00:00.000Z", label: "Mine" },
        ],
      },
      { skipFlow: true },
    );
    await workspaceWritesSettled();
    const fields = shop.tables.job_staff[0]!.custom_field_values as Row | undefined;
    assert.equal(fields?.color, "blue");
    assert.equal(fields?.size, "large");
    const activity = (shop.tables.job_staff[0]!.activity as Row[] | undefined) ?? [];
    assert.equal(activity.some((entry) => entry.id === "act-theirs"), true);
    assert.equal(activity.some((entry) => entry.id === "act-mine"), true);
    assert.equal(getWorkspaceState().saveNotice, null);
  });

  it("retries a job title and custom field after the staff write fails", async () => {
    const shop = await openShop();
    shop.controls.failWriteOnce.add("job_staff");
    upsertJob(
      {
        ...getWorkspaceState().jobs[0]!,
        title: "New title",
        customFieldValues: { color: "blue" },
      },
      { skipFlow: true },
    );
    await workspaceWritesSettled();
    assert.match((getWorkspaceState().failedSaveLabels ?? []).join(" "), /Job /);
    retryFailedSaves();
    await workspaceWritesSettled();
    assert.equal(shop.tables.jobs[0]!.title, "New title");
    assert.equal((shop.tables.job_staff[0]!.custom_field_values as Row | undefined)?.color, "blue");
    assert.deepEqual(getWorkspaceState().failedSaveLabels ?? [], []);
  });

  it("puts a customer back and explains a refused delete, with no Retry", async () => {
    const shop = await openShop();
    const customer = getWorkspaceState().customers.find((row) => row.id === "cus-1");
    assert.ok(customer);
    const name = displayName(customer);
    shop.controls.refuseCustomerDelete = true;
    workspaceDeleteCustomer("cus-1");
    assert.equal(
      getWorkspaceState().customers.some((row) => row.id === "cus-1"),
      false,
    );
    await workspaceWritesSettled();
    assert.equal(
      getWorkspaceState().customers.some((row) => row.id === "cus-1"),
      true,
    );
    assert.equal(shop.tables.customers.some((row) => row.id === "cus-1"), true);
    assert.equal(
      getWorkspaceState().saveNotice,
      `${name} wasn't deleted because they have jobs, quotes, invoices, assessments or linked customers. You can archive them instead.`,
    );
    assert.deepEqual(getWorkspaceState().failedSaveLabels ?? [], []);
  });

  it("retries a new customer whose address failed, leaving one customer and one address", async () => {
    const shop = await openShop();
    const customer = emptyCustomer();
    customer.id = "cus-retry-address";
    customer.companyName = "Address Retry";
    customer.sites = [
      {
        ...emptySite({ isBilling: true, isPrimary: true }),
        id: "site-retry-address",
        line1: "4 Pine",
      },
    ];
    shop.controls.failWriteOnce.add("sites");
    upsertCustomer(customer);
    await workspaceWritesSettled();
    assert.equal(
      shop.tables.customers.filter((row) => row.id === "cus-retry-address").length,
      1,
    );
    assert.equal(
      shop.tables.sites.filter((row) => row.id === "site-retry-address").length,
      0,
    );
    retryFailedSaves();
    await workspaceWritesSettled();
    assert.equal(
      shop.tables.customers.filter((row) => row.id === "cus-retry-address").length,
      1,
    );
    assert.equal(
      shop.tables.sites.filter((row) => row.id === "site-retry-address").length,
      1,
    );
    assert.equal(shop.tables.sites.find((row) => row.id === "site-retry-address")?.line1, "4 Pine");
    assert.deepEqual(getWorkspaceState().failedSaveLabels ?? [], []);
  });

  it("retries an import of 20 customers that stopped partway and leaves exactly 20", async () => {
    const shop = await openShop();
    const imported = Array.from({ length: 20 }, (_, index) => {
      const customer = emptyCustomer();
      customer.id = `cus-import-${index + 1}`;
      customer.companyName = `Import ${index + 1}`;
      customer.fromImport = true;
      return customer;
    });
    shop.controls.failCustomerInsertAfter = 7;
    addCustomersBulk(imported);
    await workspaceWritesSettled();
    const savedAfterStop = shop.tables.customers.filter((row) =>
      String(row.id).startsWith("cus-import-"),
    ).length;
    assert.equal(savedAfterStop > 0 && savedAfterStop < 20, true);
    shop.controls.failCustomerInsertAfter = null;
    retryFailedSaves();
    await workspaceWritesSettled();
    assert.equal(
      shop.tables.customers.filter((row) => String(row.id).startsWith("cus-import-")).length,
      20,
    );
    assert.equal(
      getWorkspaceState().customers.filter((row) => row.id.startsWith("cus-import-")).length,
      20,
    );
    assert.deepEqual(getWorkspaceState().failedSaveLabels ?? [], []);
  });

  const goOnline = (value: boolean) => {
    Object.defineProperty(browserWindow!.navigator, "onLine", { configurable: true, value });
    if (value) browserWindow!.dispatchEvent(new browserWindow!.Event("online"));
  };

  async function waitUntil(done: () => boolean, message: string, timeout = 1000) {
    const started = Date.now();
    while (Date.now() - started < timeout) {
      if (done()) return;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    assert.fail(message);
  }

  function sendTechWithCache() {
    sendTechOut();
    bindVisitOfflineScope({ orgId: "org-review", userId: "user-review", cacheJobs: true });
  }

  it("keeps office schedule fields and the finished visit after both change", async () => {
    const shop = await openShop();
    sendTechWithCache();
    goOnline(false);
    startVisit("job-1");
    completeVisit("job-1", { visitNotes: "Coil cleaned" });
    const job = shop.tables.jobs[0]!;
    Object.assign(job, {
      title: "Office title",
      date: "2026-12-24",
      start_time: "11:30",
      version: 2,
      updated_at: now(),
    });
    shop.tables.job_staff[0]!.internal_notes = "Office crew note";
    goOnline(true);
    await waitUntil(
      () => shop.tables.jobs[0]!.status === "done",
      "finished visit did not land",
    );
    assert.equal(shop.tables.jobs[0]!.title, "Office title");
    assert.equal(shop.tables.jobs[0]!.date, "2026-12-24");
    assert.equal(shop.tables.jobs[0]!.start_time, "11:30");
    assert.match(String(shop.tables.job_staff[0]!.internal_notes), /Office crew note/);
    assert.equal(shop.tables.job_staff[0]!.visit_notes, "Coil cleaned");
  });

  it("keeps a cancelled visit and includes checklist answers in the note", async () => {
    const shop = await openShop();
    sendTechWithCache();
    goOnline(false);
    startVisit("job-1");
    updateVisitFields("job-1", {
      visitNotes: "On site",
      attachedChecklists: [
        {
          id: "att-1",
          templateId: "tpl-1",
          templateName: "Arrival",
          attachedAt: "2026-12-22T17:00:00.000Z",
          items: [
            {
              id: "item-1",
              label: "Filter size",
              type: "short_text",
              required: false,
              unit: "",
              sortOrder: 0,
              checked: false,
              numberValue: null,
              textValue: "16x25",
            },
          ],
        },
      ],
    });
    completeVisit("job-1", { visitNotes: "On site" });
    const job = shop.tables.jobs[0]!;
    job.status = "cancelled";
    job.visits = (job.visits as Row[]).map((visit) => ({ ...visit, status: "cancelled" }));
    job.version = 2;
    job.updated_at = now();
    goOnline(true);
    await waitUntil(
      () => String(shop.tables.job_staff[0]!.internal_notes ?? "").length > 0,
      "cancelled visit note did not land",
    );
    assert.equal(shop.tables.jobs[0]!.status, "cancelled");
    assert.match(String(shop.tables.job_staff[0]!.internal_notes), /16x25/);
  });

  it("keeps an unsent visit note after a refresh and Complete", async () => {
    const shop = await openShop();
    sendTechWithCache();
    shop.controls.failTechVisitOnce = true;
    updateVisitFields("job-1", { visitNotes: "Unsent note" });
    await workspaceWritesSettled();
    assert.equal(String(shop.tables.job_staff[0]!.visit_notes ?? ""), "");
    applyRemoteJobRowForTests({
      ...shop.tables.jobs[0]!,
      version: Number(shop.tables.jobs[0]!.version ?? 1),
    });
    assert.equal(
      getWorkspaceState().jobs.find((row) => row.id === "job-1")?.visitNotes,
      "Unsent note",
    );
    completeVisit("job-1", { visitNotes: "Unsent note" });
    await workspaceWritesSettled();
    assert.equal(shop.tables.job_staff[0]!.visit_notes, "Unsent note");
    assert.equal(shop.tables.jobs[0]!.status, "done");
  });

  it("keeps an unsent visit note after a refresh and Retry", async () => {
    const shop = await openShop();
    sendTechWithCache();
    shop.controls.failTechVisitOnce = true;
    updateVisitFields("job-1", { visitNotes: "Unsent note" });
    await workspaceWritesSettled();
    assert.equal(String(shop.tables.job_staff[0]!.visit_notes ?? ""), "");
    applyRemoteJobRowForTests({
      ...shop.tables.jobs[0]!,
      version: Number(shop.tables.jobs[0]!.version ?? 1),
    });
    assert.equal(
      getWorkspaceState().jobs.find((row) => row.id === "job-1")?.visitNotes,
      "Unsent note",
    );
    retryFailedSaves();
    await workspaceWritesSettled();
    assert.equal(shop.tables.job_staff[0]!.visit_notes, "Unsent note");
  });

  it("counts waiting visits, parts, and hours as unsaved work", async () => {
    await openShop();
    sendTechWithCache();
    goOnline(false);
    startVisit("job-1");
    assert.equal(workspaceHasUnsavedSaves(), true);
    goOnline(true);
    await waitUntil(() => shopJobStarted(), "visit start did not land");

    window.localStorage.setItem(
      "jobsflow.inventory-pending-patches.v2.org-review.user-review",
      JSON.stringify([{ movements: [{ id: "mov-1" }] }]),
    );
    assert.equal(workspaceHasUnsavedSaves(), true);
    window.localStorage.removeItem(
      "jobsflow.inventory-pending-patches.v2.org-review.user-review",
    );

    window.localStorage.setItem(
      "proflow.timesheets.pending.v1:org-review",
      JSON.stringify(["ts-1"]),
    );
    assert.equal(workspaceHasUnsavedSaves(), true);
  });

  function shopJobStarted() {
    return getWorkspaceState().jobs.find((row) => row.id === "job-1")?.status === "in_progress";
  }

  async function renderShell() {
    (globalThis as { __jobsflowTestNav?: unknown }).__jobsflowTestNav = {
      pathname: "/",
      search: "",
      params: {},
    };
    const React = await import("react");
    const { createRoot } = await import("react-dom/client");
    const { AppShell } = await import("../components/AppShell.tsx");
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    mountedRoots.push(root);
    root.render(
      React.createElement(AppShell, null, React.createElement("div", null, "home-page")),
    );
    await waitUntil(
      () =>
        [...host.querySelectorAll("button")].some(
          (button) => (button.getAttribute("title") ?? "") === "Settings",
        ),
      "shell did not show Settings",
      4000,
    );
    const settings = [...host.querySelectorAll("button")].find(
      (button) => (button.getAttribute("title") ?? "") === "Settings",
    );
    assert.ok(settings);
    settings.click();
    await waitUntil(
      () =>
        [...host.querySelectorAll("button")].some(
          (button) => (button.getAttribute("title") ?? "") === "Log out",
        ),
      "shell did not show Log out",
      4000,
    );
    return host;
  }

  function clickLogOut(host: HTMLElement) {
    const button = [...host.querySelectorAll("button")].find(
      (item) => (item.getAttribute("title") ?? "") === "Log out",
    );
    assert.ok(button);
    button.click();
  }

  it("leaves crew notes unchanged after an offline visit with no office change", async () => {
    const shop = await openShop();
    sendTechWithCache();
    const notesBefore = String(shop.tables.job_staff[0]!.internal_notes ?? "");
    goOnline(false);
    startVisit("job-1");
    completeVisit("job-1", { visitNotes: "Coil cleaned" });
    goOnline(true);
    await waitUntil(
      () => shop.tables.jobs[0]!.status === "done",
      "finished visit did not land",
    );
    assert.equal(String(shop.tables.job_staff[0]!.internal_notes ?? ""), notesBefore);
    assert.doesNotMatch(String(shop.tables.job_staff[0]!.internal_notes ?? ""), /Office visits:/);
    assert.doesNotMatch(String(shop.tables.job_staff[0]!.internal_notes ?? ""), /\[/);
  });

  it("keeps a tech title edited offline when the office did not change it", async () => {
    const shop = await openShop();
    sendTechWithCache();
    goOnline(false);
    const loaded = getWorkspaceState().jobs.find((row) => row.id === "job-1");
    assert.ok(loaded);
    upsertJob({
      ...loaded,
      title: "Tech title",
      date: "2026-12-23",
      startTime: "10:15",
    });
    goOnline(true);
    await waitUntil(
      () => shop.tables.jobs[0]!.title === "Tech title",
      "offline title did not land",
    );
    assert.equal(shop.tables.jobs[0]!.date, "2026-12-23");
    assert.equal(shop.tables.jobs[0]!.start_time, "10:15");
  });

  it("keeps a visit pending when the save is refused for another reason", async () => {
    const shop = await openShop();
    sendTechWithCache();
    shop.controls.refuseTechVisit = true;
    shop.controls.refuseTechVisitMessage =
      "This workspace is read only until billing is fixed";
    startVisit("job-1");
    updateVisitFields("job-1", { visitNotes: "Still waiting" });
    await workspaceWritesSettled();
    assert.equal(readVisitOfflineRecord("job-1")?.pending, true);
    assert.equal(readVisitOfflineRecord("job-1")?.refused, false);
    assert.equal(
      getWorkspaceState().jobs.find((row) => row.id === "job-1")?.visitNotes,
      "Still waiting",
    );
  });

  it("asks on log out for a refused visit and sends it after assignment returns", async () => {
    const shop = await openShop();
    shop.tables.team_members[0]!.auth_user_id = "user-review";
    shop.tables.jobs[0]!.assignee_id = "mem-1";
    await loadScreenData("/team");
    await loadScreenData("/schedule");
    sendTechWithCache();
    shop.controls.refuseTechVisit = true;
    shop.controls.refuseTechVisitMessage = "You are not assigned to this job";
    startVisit("job-1");
    updateVisitFields("job-1", { visitNotes: "Keep this copy" });
    await workspaceWritesSettled();
    assert.equal(readVisitOfflineRecord("job-1")?.refused, true);
    window.localStorage.removeItem("proflow.timesheets.pending.v1:org-review");
    window.localStorage.removeItem("proflow.timesheets.pending.v1");
    assert.equal(workspaceHasUnsavedSaves(), true);

    shop.controls.refuseTechVisit = false;
    shop.tables.jobs[0]!.assignee_id = "mem-1";
    shop.tables.jobs[0]!.version = Number(shop.tables.jobs[0]!.version ?? 1) + 1;
    shop.tables.jobs[0]!.updated_at = now();
    applyRemoteJobRowForTests({ ...shop.tables.jobs[0]! });
    await waitUntil(
      () => shop.tables.jobs[0]!.status === "in_progress",
      "reassigned visit did not send",
    );
    assert.equal(readVisitOfflineRecord("job-1")?.refused, false);
    assert.equal(shop.tables.job_staff[0]!.visit_notes, "Keep this copy");
  });

  it("refuses log out while offline and leaves the phone copy", async () => {
    await openShop();
    sendTechWithCache();
    goOnline(false);
    startVisit("job-1");
    updateVisitFields("job-1", { visitNotes: "Keep this note" });
    const alerts: string[] = [];
    window.alert = (message?: string) => {
      alerts.push(String(message ?? ""));
    };
    const host = await renderShell();
    clickLogOut(host);
    await waitUntil(() => alerts.length > 0, "offline log out did not alert");
    assert.match(
      alerts[0]!,
      /You're offline\. Connect to the internet to log out, so your work isn't lost\./,
    );
    assert.equal(readVisitOfflineRecord("job-1")?.job.visitNotes, "Keep this note");
    assert.equal(getWorkspaceState().jobs.find((row) => row.id === "job-1")?.visitNotes, "Keep this note");
    assert.equal(getWorkspaceState().ready, true);
  });

  it("asks before log out when work is still waiting", async () => {
    const shop = await openShop();
    sendTechWithCache();
    goOnline(false);
    startVisit("job-1");
    shop.controls.failTechVisit = true;
    goOnline(true);
    await workspaceWritesSettled();
    assert.equal(workspaceHasUnsavedSaves(), true);
    const confirms: string[] = [];
    window.confirm = (message?: string) => {
      confirms.push(String(message ?? ""));
      return false;
    };
    const host = await renderShell();
    clickLogOut(host);
    await waitUntil(() => confirms.length > 0, "log out did not ask");
    assert.match(confirms[0]!, /Some changes haven't saved\. Sign out anyway\?/);
    assert.equal(readVisitOfflineRecord("job-1")?.pending, true);
    assert.equal(getWorkspaceState().ready, true);
  });

  it("asks before log out when sending waiting work takes too long", async () => {
    const shop = await openShop();
    sendTechWithCache();
    goOnline(false);
    startVisit("job-1");
    shop.controls.hangTechVisit = true;
    goOnline(true);
    const confirms: string[] = [];
    window.confirm = (message?: string) => {
      confirms.push(String(message ?? ""));
      return false;
    };
    const host = await renderShell();
    const started = Date.now();
    clickLogOut(host);
    await waitUntil(() => confirms.length > 0, "slow log out did not ask", 8000);
    const waited = Date.now() - started;
    assert.ok(waited >= 4500, `log out asked too soon: ${waited}`);
    assert.ok(waited < 7500, `log out waited too long: ${waited}`);
    assert.match(confirms[0]!, /Some changes haven't saved\. Sign out anyway\?/);
    assert.equal(getWorkspaceState().ready, true);
    shop.controls.releaseTechVisitHang?.();
  });

  it("stops retrying a visit the tech can no longer save and shows the message", async () => {
    const shop = await openShop();
    sendTechWithCache();
    shop.controls.refuseTechVisit = true;
    startVisit("job-1");
    updateVisitFields("job-1", { visitNotes: "Still readable" });
    await workspaceWritesSettled();
    const firstCalls = shop.calls.length;
    retryFailedSaves();
    await workspaceWritesSettled();
    await new Promise((resolve) => setTimeout(resolve, 40));
    assert.equal(readVisitOfflineRecord("job-1")?.pending, false);
    assert.equal(
      getWorkspaceState().jobs.find((row) => row.id === "job-1")?.visitNotes,
      "Still readable",
    );
    const banner = readFileSync(
      new URL("../components/schedule/VisitOfflineBanner.tsx", import.meta.url),
      "utf8",
    );
    assert.match(banner, /This visit is assigned to someone else now\. Call the office\./);
    const laterCalls = shop.calls.length;
    retryFailedSaves();
    await workspaceWritesSettled();
    assert.equal(shop.calls.length, laterCalls);
    assert.ok(firstCalls >= 0);
  });

  it("syncs a crew visit finished offline with that tech's hours", async () => {
    const shop = await openShop();
    shop.tables.team_members[0]!.auth_user_id = "user-review";
    shop.tables.team_members[0]!.crew_ids = ["crew-1"];
    shop.tables.jobs[0]!.crew_id = "crew-1";
    shop.tables.jobs[0]!.assignee_id = null;
    await loadScreenData("/team");
    await loadScreenData("/schedule");
    sendTechWithCache();
    goOnline(false);
    startVisit("job-1");
    const startedAt = Date.now();
    while (Date.now() <= startedAt) {
      await new Promise((resolve) => setTimeout(resolve, 1));
    }
    completeVisit("job-1", { visitNotes: "Crew finished" });
    goOnline(true);
    await waitUntil(
      () => shop.tables.jobs[0]!.status === "done",
      "offline crew visit did not sync",
    );
    assert.equal(readVisitOfflineRecord("job-1")?.refused, false);
    assert.equal(readVisitOfflineRecord("job-1")?.pending, false);
    assert.equal(shop.tables.jobs[0]!.crew_id, "crew-1");
    assert.equal(shop.tables.jobs[0]!.assignee_id ?? null, null);
    await waitUntil(
      () =>
        getTimesheetsSnapshot().entries.some(
          (entry) => entry.source === "visit" && entry.jobId === "job-1",
        ),
      "offline crew visit did not write hours",
    );
    const rows = getTimesheetsSnapshot().entries.filter(
      (entry) => entry.source === "visit" && entry.jobId === "job-1",
    );
    assert.equal(rows.length, 1);
    assert.equal(rows[0]?.memberId, "mem-1");
    retryFailedSaves();
    await workspaceWritesSettled();
    assert.equal(shop.tables.jobs[0]!.status, "done");
    assert.equal(readVisitOfflineRecord("job-1")?.refused ?? false, false);
  });

  async function prepareCrewVisit(shop: Awaited<ReturnType<typeof openShop>>) {
    shop.tables.team_members[0]!.auth_user_id = "user-review";
    shop.tables.team_members[0]!.crew_ids = ["crew-1"];
    shop.tables.team_members.push({
      id: "mem-2",
      organization_id: "org-review",
      full_name: "Blair Tech",
      title: "Tech",
      email: "blair@shop.test",
      phone: "",
      status: "active",
      role_id: "crew_standard",
      crew_ids: ["crew-1"],
      auth_user_id: "user-blair",
      version: 1,
      created_at: "2026-01-01T00:00:00.000Z",
      updated_at: "2026-01-01T00:00:00.000Z",
    });
    shop.tables.jobs[0]!.crew_id = "crew-1";
    shop.tables.jobs[0]!.assignee_id = null;
    await loadScreenData("/team");
    await loadScreenData("/schedule");
  }

  function visitHours(memberId: string) {
    return getTimesheetsSnapshot().entries.filter(
      (entry) =>
        entry.source === "visit" &&
        entry.jobId === "job-1" &&
        entry.memberId === memberId,
    );
  }

  function finishCrewVisitOnServer(shop: Awaited<ReturnType<typeof openShop>>, durationMs: number) {
    const job = shop.tables.jobs[0]!;
    const visits = (job.visits as Row[]).map((visit) => ({
      ...visit,
      status: "done",
      completedAt: new Date().toISOString(),
      stretches: ((visit.stretches as Array<{ id: string; memberId: string | null; fromMs: number; toMs: number | null }>) ?? []).map(
        (stretch) => ({
          ...stretch,
          toMs: stretch.toMs ?? durationMs,
        }),
      ),
    }));
    job.visits = visits;
    job.status = "done";
    job.on_site_accumulated_ms = durationMs;
    job.completed_at = new Date().toISOString();
    job.version = Number(job.version ?? 1) + 1;
    job.updated_at = new Date().toISOString();
  }

  it("closes the starter hours when another crew member finishes and the app stays open", async () => {
    const shop = await openShop();
    shop.controls.membershipRole = "tech";
    resetWorkspaceSessionForTests();
    await ensureWorkspace({ force: true });
    await prepareCrewVisit(shop);
    sendTechWithCache();
    await new Promise((resolve) => setTimeout(resolve, 80));
    startVisit("job-1");
    await waitUntil(
      () => visitHours("mem-1").length === 1,
      "starter hours did not open",
      4000,
    );
    await new Promise((resolve) => setTimeout(resolve, 40));
    finishCrewVisitOnServer(shop, 40);
    assert.equal(getJob("job-1")?.status, "in_progress");
    document.dispatchEvent(new Event("visibilitychange"));
    await waitUntil(
      () => Boolean(visitHours("mem-1")[0]?.endedAt) && (visitHours("mem-1")[0]?.durationMs ?? 0) >= 40,
      "starter hours were not closed",
      4000,
    );
    assert.equal(visitHours("mem-1").length, 1);
    assert.equal(visitHours("mem-2").length, 0);
  });

  it("sends waiting work once after a dead connection recovers", async () => {
    const shop = await openShop();
    shop.controls.membershipRole = "tech";
    resetWorkspaceSessionForTests();
    await ensureWorkspace({ force: true });
    await prepareCrewVisit(shop);
    await loadScreenData("/schedule");
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    shop.tables.jobs[0]!.date = today;
    const visits = shop.tables.jobs[0]!.visits as Row[];
    if (visits[0]) visits[0]!.date = today;
    await loadScreenData("/schedule");
    sendTechWithCache();
    await loadScreenData("/");
    resetWorkspaceSessionForTests();
    shop.controls.offline = true;
    Object.defineProperty(browserWindow!.navigator, "onLine", {
      configurable: true,
      value: true,
    });
    await ensureWorkspace({ force: true });
    await loadScreenData("/");
    const hoursDown = { current: false };
    const rows = installTimesheetRemote(shop, hoursDown);
    startVisit("job-1");
    await new Promise((resolve) => setTimeout(resolve, 40));
    completeVisit("job-1", { visitNotes: "Coil cleaned" });
    await new Promise((resolve) => setTimeout(resolve, 40));
    assert.notEqual(shop.tables.jobs[0]!.status, "done");
    shop.controls.offline = false;
    document.dispatchEvent(new Event("visibilitychange"));
    await waitUntil(
      () => shop.tables.jobs[0]!.status === "done",
      "waiting visit did not send after the connection recovered",
      4000,
    );
    await waitUntil(
      () => rows.filter((row) => row.job_id === "job-1").length === 1,
      "waiting hours did not send after the connection recovered",
      4000,
    );
    const version = Number(shop.tables.jobs[0]!.version ?? 1);
    document.dispatchEvent(new Event("visibilitychange"));
    await new Promise((resolve) => setTimeout(resolve, 80));
    assert.equal(shop.tables.jobs[0]!.status, "done");
    assert.equal(Number(shop.tables.jobs[0]!.version ?? 1), version);
    assert.equal(rows.filter((row) => row.job_id === "job-1").length, 1);
  });

  it("closes the starter hours after the app restarts", async () => {
    const shop = await openShop();
    shop.controls.membershipRole = "tech";
    resetWorkspaceSessionForTests();
    await ensureWorkspace({ force: true });
    await prepareCrewVisit(shop);
    sendTechWithCache();
    startVisit("job-1");
    await waitUntil(
      () => visitHours("mem-1").length === 1,
      "starter hours did not open",
      4000,
    );
    await new Promise((resolve) => setTimeout(resolve, 40));
    finishCrewVisitOnServer(shop, 40);
    resetWorkspaceSessionForTests();
    await ensureWorkspace({ force: true });
    await loadScreenData("/schedule");
    await waitUntil(
      () => Boolean(visitHours("mem-1")[0]?.endedAt) && (visitHours("mem-1")[0]?.durationMs ?? 0) >= 40,
      "starter hours stayed open after restart",
      4000,
    );
    assert.equal(visitHours("mem-1").length, 1);
    assert.equal(visitHours("mem-2").length, 0);
  });

  it("closes the starter hours when the office opens Timesheets", async () => {
    const shop = await openShop();
    await prepareCrewVisit(shop);
    sendTechWithCache();
    startVisit("job-1");
    await waitUntil(
      () => visitHours("mem-1").length === 1,
      "starter hours did not open",
      4000,
    );
    const opened = visitHours("mem-1")[0]!;
    finishCrewVisitOnServer(shop, 40);
    resetWorkspaceSessionForTests();
    shop.controls.membershipRole = "owner";
    await ensureWorkspace({ force: true });
    await loadScreenData("/schedule");
    await loadScreenData("/timesheets");
    window.localStorage.setItem(
      "proflow.timesheets.v1:org-review",
      JSON.stringify({ entries: [{ ...opened, endedAt: null, durationMs: 1, hours: 0 }], updatedAt: opened.updatedAt }),
    );
    await ensureTimesheetsHydrated();
    await waitUntil(
      () => Boolean(visitHours("mem-1")[0]?.endedAt) && (visitHours("mem-1")[0]?.durationMs ?? 0) >= 40,
      "office Timesheets did not close the starter hours",
      4000,
    );
    assert.equal(visitHours("mem-1").length, 1);
    assert.equal(visitHours("mem-2").length, 0);
  });

  it("leaves a submitted starter row unchanged when another crew member finishes", async () => {
    const shop = await openShop();
    shop.controls.membershipRole = "tech";
    resetWorkspaceSessionForTests();
    await ensureWorkspace({ force: true });
    await prepareCrewVisit(shop);
    sendTechWithCache();
    await new Promise((resolve) => setTimeout(resolve, 80));
    startVisit("job-1");
    await waitUntil(
      () => visitHours("mem-1").length === 1,
      "starter hours did not open",
      4000,
    );
    const opened = visitHours("mem-1")[0]!;
    window.localStorage.setItem(
      "proflow.timesheets.v1:org-review",
      JSON.stringify({
        entries: [{ ...opened, status: "submitted", endedAt: null, durationMs: 1, hours: 0 }],
        updatedAt: opened.updatedAt,
      }),
    );
    finishCrewVisitOnServer(shop, 40);
    document.dispatchEvent(new Event("visibilitychange"));
    await new Promise((resolve) => setTimeout(resolve, 200));
    const row = visitHours("mem-1")[0];
    assert.equal(row?.status, "submitted");
    assert.equal(row?.endedAt, null);
    assert.equal(row?.durationMs, 1);
    assert.equal(visitHours("mem-1").length, 1);
    assert.equal(visitHours("mem-2").length, 0);
  });

  it("does not approve a finished visit at the starter's old short time", async () => {
    const shop = await openShop();
    await prepareCrewVisit(shop);
    sendTechWithCache();
    startVisit("job-1");
    await waitUntil(
      () => visitHours("mem-1").length === 1,
      "starter hours did not open",
      4000,
    );
    const opened = visitHours("mem-1")[0]!;
    finishCrewVisitOnServer(shop, 40);
    resetWorkspaceSessionForTests();
    shop.controls.membershipRole = "owner";
    await ensureWorkspace({ force: true });
    await loadScreenData("/schedule");
    await loadScreenData("/timesheets");

    const remoteRows = new Map<string, typeof opened>();
    const short = { ...opened, endedAt: null, durationMs: 1, hours: 0 };
    remoteRows.set(short.id, short);
    setTimesheetRemoteForTests({
      async loadAll() {
        return [...remoteRows.values()];
      },
      async loadVisit(jobId, visitIndex) {
        return [...remoteRows.values()].filter(
          (entry) => entry.jobId === jobId && (entry.visitIndex || 1) === visitIndex,
        );
      },
      async saveDraft(entry) {
        remoteRows.set(entry.id, entry);
      },
      async setStatus(id, status) {
        const row = remoteRows.get(id);
        if (row) remoteRows.set(id, { ...row, status });
      },
      async reopen() {},
      async remove(id) {
        remoteRows.delete(id);
      },
    });

    const restoreShortDraft = () => {
      remoteRows.set(short.id, { ...short });
      window.localStorage.setItem(
        "proflow.timesheets.v1:org-review",
        JSON.stringify({
          entries: [{ ...short }],
          updatedAt: short.updatedAt,
        }),
      );
    };

    const React = await import("react");
    const { TimesheetsPage } = await import("../components/timesheets/TimesheetsPage.tsx");
    const { createRoot } = await import("react-dom/client");
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    mountedRoots.push(root);
    root.render(React.createElement(TimesheetsPage));
    await waitUntil(
      () => Boolean(host.textContent?.includes("Alex Tech")),
      "timesheets page did not open",
      4000,
    );
    await waitUntil(
      () => Boolean(visitHours("mem-1")[0]?.endedAt) && (visitHours("mem-1")[0]?.durationMs ?? 0) >= 40,
      "timesheets load did not close the starter draft",
      4000,
    );

    restoreShortDraft();
    window.dispatchEvent(new Event("focus"));
    await waitUntil(
      () => Boolean(visitHours("mem-1")[0]?.endedAt) && (visitHours("mem-1")[0]?.durationMs ?? 0) >= 40,
      "timesheets focus did not update the starter draft",
      4000,
    );

    restoreShortDraft();
    await waitUntil(
      () =>
        [...host.querySelectorAll("button")].some((button) =>
          (button.textContent ?? "").startsWith("Approve"),
        ),
      "approve button missing",
      4000,
    );
    const approve = [...host.querySelectorAll("button")].find((button) =>
      (button.textContent ?? "").startsWith("Approve"),
    );
    assert.ok(approve);
    approve.click();
    await waitUntil(
      () => visitHours("mem-1")[0]?.status === "approved",
      "approve did not save",
      4000,
    );
    assert.equal((visitHours("mem-1")[0]?.durationMs ?? 0) >= 40, true);
    assert.equal(visitHours("mem-1").length, 1);
  });

  function photoAddresses(row: Row | undefined) {
    const photos = [
      ...((row?.before_photos as Array<{ path?: string; url?: string | null }>) ?? []),
      ...((row?.after_photos as Array<{ path?: string; url?: string | null }>) ?? []),
    ];
    return photos.flatMap((photo) => [photo.path ?? "", photo.url ?? ""]);
  }

  async function bootTechShop() {
    const shop = createShop();
    shop.controls.membershipRole = "tech";
    shop.tables.team_members[0]!.auth_user_id = "user-review";
    shop.tables.jobs[0]!.assignee_id = "mem-1";
    openShopHandle = shop;
    setWorkspaceClientForTests(shop.client as never);
    await ensureWorkspace({ force: true });
    await loadScreenData("/team");
    await loadScreenData("/schedule");
    bindVisitOfflineScope({ orgId: "org-review", userId: "user-review", cacheJobs: true });
    return shop;
  }

  async function openVisitPage() {
    const React = await import("react");
    const { JobDetail } = await import("../components/schedule/JobDetail.tsx");
    const { createRoot } = await import("react-dom/client");
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    mountedRoots.push(root);
    root.render(React.createElement(JobDetail, { jobId: "job-1" }));
    await waitUntil(
      () => Boolean(host.querySelector(".visit-page-title")),
      "visit page did not open",
      4000,
    );
    return host;
  }

  async function addBeforePhoto(host: HTMLElement, name: string) {
    const expander = [...host.querySelectorAll("button")].find((button) =>
      (button.textContent ?? "").includes("Before photos"),
    );
    assert.ok(expander);
    if (!host.querySelector(".visit-photo-upload input")) expander.click();
    await waitUntil(
      () => Boolean(host.querySelector(".visit-photo-upload input")),
      "photo input missing",
    );
    const input = host.querySelector(".visit-photo-upload input") as HTMLInputElement;
    const file = new File(["photo-bytes"], name, { type: "image/jpeg" });
    Object.defineProperty(input, "files", { configurable: true, value: [file] });
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function installTimesheetRemote(shop: Awaited<ReturnType<typeof bootTechShop>>, fail: { current: boolean }) {
    const rows: Row[] = [];
    shop.tables.timesheet_entries = rows;
    setTimesheetRemoteForTests({
      async loadAll() {
        return rows.map((row) => ({
          id: String(row.id),
          memberId: (row.member_id as string | null) ?? null,
          jobId: (row.job_id as string | null) ?? null,
          visitIndex: (row.visit_index as number | null) ?? null,
          workDate: String(row.work_date ?? "2026-12-22"),
          startedAt: (row.started_at as string | null) ?? null,
          endedAt: (row.ended_at as string | null) ?? null,
          durationMs: Number(row.duration_ms ?? 0),
          hours: Number(row.hours ?? 0),
          source: "visit",
          status: "draft",
          notes: String(row.notes ?? ""),
          costRateCents: null,
          billRateCents: null,
          createdAt: String(row.created_at ?? now()),
          updatedAt: String(row.updated_at ?? now()),
        }));
      },
      async loadVisit(jobId, visitIndex) {
        return (await this.loadAll("org-review")).filter(
          (entry) => entry.jobId === jobId && (entry.visitIndex || 1) === visitIndex,
        );
      },
      async saveDraft(entry) {
        if (fail.current) throw new Error("hours could not be saved");
        const index = rows.findIndex((row) => row.id === entry.id);
        const saved = {
          id: entry.id,
          member_id: entry.memberId,
          job_id: entry.jobId,
          visit_index: entry.visitIndex,
          work_date: entry.workDate,
          started_at: entry.startedAt,
          ended_at: entry.endedAt,
          duration_ms: entry.durationMs,
          hours: entry.hours,
          notes: entry.notes,
          created_at: entry.createdAt,
          updated_at: entry.updatedAt,
        };
        if (index >= 0) rows[index] = saved;
        else rows.push(saved);
      },
      async setStatus() {},
      async reopen() {},
      async remove(id) {
        shop.tables.timesheet_entries = rows.filter((row) => row.id !== id);
      },
    });
    return rows;
  }

  it("sends waiting work after requests recover, with no tap", async () => {
    const shop = await bootTechShop();
    shop.controls.failTechVisit = true;
    startVisit("job-1");
    updateVisitFields("job-1", { visitNotes: "Waiting visit" });
    await workspaceWritesSettled();
    assert.equal(shop.tables.jobs[0]!.status, "scheduled");
    shop.controls.failTechVisit = false;
    document.dispatchEvent(new Event("visibilitychange"));
    await waitUntil(
      () => shop.tables.jobs[0]!.status === "in_progress",
      "waiting visit did not send after requests recovered",
      4000,
    );
    assert.equal(shop.tables.job_staff[0]!.visit_notes, "Waiting visit");
  });

  it("sends pending hours once after a restart on the Dashboard", async () => {
    const shop = await bootTechShop();
    const hoursDown = { current: true };
    const rows = installTimesheetRemote(shop, hoursDown);
    startVisit("job-1");
    await workspaceWritesSettled();
    await new Promise((resolve) => setTimeout(resolve, 30));
    completeVisit("job-1", { visitNotes: "Hours waiting" });
    await workspaceWritesSettled();
    await waitUntil(
      () =>
        JSON.parse(
          window.localStorage.getItem("proflow.timesheets.pending.v1:org-review") ?? "[]",
        ).length > 0,
      "hours were not left waiting",
      4000,
    );
    assert.equal(rows.length, 0);
    hoursDown.current = false;
    resetWorkspaceSessionForTests();
    await ensureWorkspace({ force: true });
    await loadScreenData("/");
    await waitUntil(() => rows.length === 1, "pending hours did not arrive after restart", 4000);
    await new Promise((resolve) => setTimeout(resolve, 80));
    assert.equal(rows.length, 1);
    assert.equal(rows[0]!.job_id, "job-1");
  });

  it("keeps both photos when two are added during a slow upload", async () => {
    const shop = await bootTechShop();
    startVisit("job-1");
    await workspaceWritesSettled();
    shop.controls.hangPhotoUpload = true;
    const host = await openVisitPage();
    await addBeforePhoto(host, "first.jpg");
    await addBeforePhoto(host, "second.jpg");
    await waitUntil(
      () => shop.controls.photoUploadWaiters.length >= 1,
      "photo upload did not start",
      4000,
    );
    shop.controls.releasePhotoUpload?.();
    await waitUntil(
      () => (getJob("job-1")?.beforePhotos || []).length === 2,
      "second photo did not stay on the job",
      4000,
    );
    assert.deepEqual(
      (getJob("job-1")?.beforePhotos || []).map((photo) => photo.label).sort(),
      ["first.jpg", "second.jpg"],
    );
  });

  it("keeps a waiting photo through Complete and a restart", async () => {
    const shop = await bootTechShop();
    startVisit("job-1");
    await workspaceWritesSettled();
    shop.controls.hangPhotoUpload = true;
    const host = await openVisitPage();
    await addBeforePhoto(host, "coil.jpg");
    await waitUntil(
      () => (getJob("job-1")?.beforePhotos || []).some((photo) => photo.label === "coil.jpg"),
      "waiting photo was not listed",
      4000,
    );
    completeVisit("job-1", { visitNotes: "Photo still here" });
    await workspaceWritesSettled();
    resetWorkspaceSessionForTests();
    await ensureWorkspace({ force: true });
    await loadScreenData("/schedule");
    await waitUntil(
      () => (getJob("job-1")?.beforePhotos || []).some((photo) => photo.label === "coil.jpg"),
      "photo did not survive the restart",
      4000,
    );
    shop.controls.releasePhotoUpload?.();
    shop.controls.failPhotoUpload = false;
    document.dispatchEvent(new Event("visibilitychange"));
    await waitUntil(
      () => shop.controls.uploadedPhotos.length > 0,
      "waiting photo did not upload later",
      4000,
    );
  });

  it("keeps office changes made during a slow photo upload", async () => {
    const shop = await bootTechShop();
    startVisit("job-1");
    await workspaceWritesSettled();
    shop.controls.hangPhotoUpload = true;
    const host = await openVisitPage();
    await addBeforePhoto(host, "coil.jpg");
    await waitUntil(
      () => shop.controls.photoUploadWaiters.length >= 1,
      "photo upload did not start",
      4000,
    );
    const job = shop.tables.jobs[0]!;
    job.status = "cancelled";
    job.title = "Office title";
    job.start_time = "11:30";
    job.visits = (job.visits as Row[]).map((visit) => ({
      ...visit,
      status: "cancelled",
      startTime: "11:30",
    }));
    job.version = Number(job.version ?? 1) + 1;
    job.updated_at = new Date().toISOString();
    shop.tables.job_staff[0]!.internal_notes = "Office crew note";
    shop.controls.releasePhotoUpload?.();
    await workspaceWritesSettled();
    await waitUntil(
      () =>
        ((shop.tables.jobs[0]!.before_photos as Array<{ label?: string }>) ?? []).some(
          (photo) => photo.label === "coil.jpg",
        ),
      "photo did not land on the job",
      4000,
    );
    assert.equal(shop.tables.jobs[0]!.status, "cancelled");
    assert.equal(shop.tables.jobs[0]!.title, "Office title");
    assert.equal(shop.tables.jobs[0]!.start_time, "11:30");
    assert.match(String(shop.tables.job_staff[0]!.internal_notes ?? ""), /Office crew note/);
  });

  async function leaveVisitPhotoWaiting(shop: Awaited<ReturnType<typeof bootTechShop>>) {
    startVisit("job-1");
    await workspaceWritesSettled();
    shop.controls.failTechVisit = true;
    shop.controls.hangPhotoUpload = true;
    const host = await openVisitPage();
    await addBeforePhoto(host, "coil.jpg");
    await waitUntil(
      () => (getJob("job-1")?.beforePhotos || []).some((photo) => photo.label === "coil.jpg"),
      "photo was not added",
      4000,
    );
    updateVisitFields("job-1", { visitNotes: "Photo waiting" });
    await workspaceWritesSettled();
    await waitUntil(
      () => shop.controls.photoUploadWaiters.length >= 1,
      "photo upload did not start",
      4000,
    );
    shop.controls.releasePhotoUpload?.();
    await waitUntil(
      () => shop.controls.uploadedPhotos.length > 0,
      "photo did not finish uploading",
      4000,
    );
    await workspaceWritesSettled();
    shop.controls.failTechVisit = false;
  }

  function serverHasCoilPhoto(shop: Awaited<ReturnType<typeof bootTechShop>>) {
    return ((shop.tables.jobs[0]!.before_photos as Array<{ label?: string }>) ?? []).some(
      (photo) => photo.label === "coil.jpg",
    );
  }

  it("keeps a visit photo when waiting saves retry first", async () => {
    const shop = await bootTechShop();
    await leaveVisitPhotoWaiting(shop);
    retryFailedSaves();
    await workspaceWritesSettled();
    window.dispatchEvent(new Event("online"));
    await waitUntil(() => serverHasCoilPhoto(shop), "photo did not land on the server job", 4000);
    assert.equal(
      String(shop.tables.job_staff[0]!.internal_notes ?? "").includes("[Photo missing]"),
      false,
    );
  });

  it("keeps a visit photo when the later save lands last", async () => {
    const shop = await bootTechShop();
    await leaveVisitPhotoWaiting(shop);
    shop.controls.holdTechVisitOnce = true;
    retryFailedSaves();
    await waitUntil(
      () => shop.controls.holdTechVisitWaiters.length >= 1,
      "visit save did not start",
      4000,
    );
    window.dispatchEvent(new Event("online"));
    await new Promise((resolve) => setTimeout(resolve, 80));
    shop.controls.releaseTechVisitHold?.();
    await workspaceWritesSettled();
    await waitUntil(() => serverHasCoilPhoto(shop), "later save removed the photo", 4000);
    assert.equal(serverHasCoilPhoto(shop), true);
    assert.equal(
      String(shop.tables.job_staff[0]!.internal_notes ?? "").includes("[Photo missing]"),
      false,
    );
  });

  it("does not save a phone photo address on the job", async () => {
    const shop = await bootTechShop();
    startVisit("job-1");
    await workspaceWritesSettled();
    shop.controls.failPhotoUpload = true;
    const host = await openVisitPage();
    await addBeforePhoto(host, "coil.jpg");
    await waitUntil(
      () => (getJob("job-1")?.beforePhotos || []).length === 1,
      "photo was not added",
      4000,
    );
    await workspaceWritesSettled();
    completeVisit("job-1", { visitNotes: "Saved without a phone path" });
    await workspaceWritesSettled();
    const addresses = photoAddresses(shop.tables.jobs[0]);
    assert.equal(
      addresses.some((value) => value.startsWith("local:") || value.startsWith("blob:")),
      false,
    );
  });

  it("does not let a hanging photo resend block other waiting work", async () => {
    const shop = await bootTechShop();
    const today = new Date().toISOString().slice(0, 10);
    shop.tables.jobs.push({
      ...shop.tables.jobs[0]!,
      id: "job-2",
      title: "Second visit",
      date: today,
      status: "scheduled",
      assignee_id: "mem-1",
      visits: [
        {
          index: 1,
          kind: "diagnose",
          status: "scheduled",
          date: today,
          startTime: "11:00",
          durationMinutes: 60,
          completedAt: null,
          outcome: null,
          invoiceId: null,
          stretches: [],
        },
      ],
      version: 1,
      updated_at: new Date().toISOString(),
    });
    shop.tables.job_staff.push({
      job_id: "job-2",
      organization_id: "org-review",
      visit_notes: "",
      internal_notes: "",
      diagnose_notes: "",
      access_notes: "",
    });
    await loadScreenData("/schedule");

    goOnline(false);
    startVisit("job-1");
    const host = await openVisitPage();
    await addBeforePhoto(host, "coil.jpg");
    await waitUntil(
      () => (getJob("job-1")?.beforePhotos || []).some((photo) => photo.label === "coil.jpg"),
      "photo was not added",
      4000,
    );
    completeVisit("job-1", { visitNotes: "Photo waiting" });
    startVisit("job-2");
    updateVisitFields("job-2", { visitNotes: "Other waiting work" });
    await workspaceWritesSettled();
    assert.equal(shop.tables.jobs[0]!.status, "scheduled");
    assert.equal(
      shop.tables.job_staff.find((row) => row.job_id === "job-2")?.visit_notes,
      "",
    );

    shop.controls.hangPhotoUpload = true;
    shop.controls.failTechVisit = true;
    goOnline(true);
    await waitUntil(
      () => shop.controls.photoUploadWaiters.length >= 1,
      "photo resend did not start",
      4000,
    );
    shop.controls.failTechVisit = false;
    window.dispatchEvent(new Event("online"));
    await waitUntil(
      () =>
        shop.tables.job_staff.find((row) => row.job_id === "job-2")?.visit_notes ===
        "Other waiting work",
      "hanging photo resend blocked the other waiting work",
      40000,
    );
    assert.equal(shop.controls.photoUploadWaiters.length >= 1, true);
  });

  function localToday() {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  }

  async function openTechFromSavedCopy(shop: Awaited<ReturnType<typeof bootTechShop>>) {
    const today = localToday();
    const settings = shop.tables.organizations[0]!.settings as Row;
    settings.timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
    shop.tables.jobs[0]!.date = today;
    const visits = shop.tables.jobs[0]!.visits as Row[];
    if (visits[0]) visits[0]!.date = today;
    await ensureWorkspace({ force: true });
    await loadScreenData("/team");
    await loadScreenData("/schedule");
    assert.ok(readVisitOfflineWorkspace());
    assert.ok(listCachedVisitJobs().some((job) => job.id === "job-1"));
    resetWorkspaceSessionForTests();
    shop.controls.offline = true;
    Object.defineProperty(browserWindow!.navigator, "onLine", {
      configurable: true,
      value: false,
    });
    await ensureWorkspace({ force: true });
    browserWindow!.happyDOM.setURL("http://localhost/");
    await loadScreenData("/");
    assert.equal(getWorkspaceState().jobs.some((job) => job.id === "job-1"), true);
    assert.equal(getWorkspaceState().members.some((member) => member.id === "mem-1"), true);
  }

  it("reloads today's jobs and team members after the saved copy reconnects", async () => {
    const shop = await bootTechShop();
    await openTechFromSavedCopy(shop);
    shop.controls.offline = false;
    Object.defineProperty(browserWindow!.navigator, "onLine", {
      configurable: true,
      value: true,
    });
    shop.tables.jobs[0]!.title = "Server tune-up";
    window.dispatchEvent(new Event("online"));
    await waitUntil(
      () =>
        getWorkspaceState().jobs.some(
          (job) => job.id === "job-1" && job.title === "Server tune-up" && job.date === localToday(),
        ) && getWorkspaceState().members.some((member) => member.id === "mem-1"),
      "today's jobs and team members were not loaded after reconnect",
      4000,
    );
  });

  it("reloads today's jobs and team members after the saved copy reconnects with no online event", async () => {
    const shop = await bootTechShop();
    await openTechFromSavedCopy(shop);
    shop.controls.offline = false;
    Object.defineProperty(browserWindow!.navigator, "onLine", {
      configurable: true,
      value: true,
    });
    shop.tables.jobs[0]!.title = "Server tune-up";
    document.dispatchEvent(new Event("visibilitychange"));
    await waitUntil(
      () =>
        getWorkspaceState().jobs.some(
          (job) => job.id === "job-1" && job.title === "Server tune-up" && job.date === localToday(),
        ) && getWorkspaceState().members.some((member) => member.id === "mem-1"),
      "today's jobs and team members were not loaded after the connection recovered",
      4000,
    );
  });

  it("sends hours left waiting from an earlier session once after reopening", async () => {
    const shop = await bootTechShop();
    const hoursDown = { current: true };
    const rows = installTimesheetRemote(shop, hoursDown);
    startVisit("job-1");
    await new Promise((resolve) => setTimeout(resolve, 40));
    completeVisit("job-1", { visitNotes: "Hours waiting" });
    await workspaceWritesSettled();
    await waitUntil(
      () =>
        JSON.parse(
          window.localStorage.getItem("proflow.timesheets.pending.v1:org-review") ?? "[]",
        ).length > 0,
      "hours were not left waiting",
      4000,
    );
    assert.equal(rows.length, 0);
    hoursDown.current = false;
    resetWorkspaceSessionForTests();
    await ensureWorkspace({ force: true });
    await new Promise((resolve) => setTimeout(resolve, 400));
    assert.equal(getWorkspaceState().members.length, 0);
    assert.equal(rows.length, 0);
    await loadScreenData("/schedule");
    await waitUntil(() => rows.length === 1, "waiting hours did not send after reopening", 1500);
    await new Promise((resolve) => setTimeout(resolve, 80));
    assert.equal(rows.length, 1);
    assert.equal(rows[0]!.job_id, "job-1");
  });

  it("adds a job that arrives through the poll to the phone's saved list", async () => {
    const shop = await bootTechShop();
    const today = localToday();
    shop.tables.jobs[0]!.date = today;
    await loadScreenData("/schedule");
    await new Promise((resolve) => setTimeout(resolve, 40));
    shop.tables.jobs.push({
      ...shop.tables.jobs[0]!,
      id: "job-2",
      title: "Added stop",
      date: today,
      assignee_id: "mem-1",
      updated_at: new Date().toISOString(),
      version: 1,
    });
    document.dispatchEvent(new Event("visibilitychange"));
    await waitUntil(
      () => getWorkspaceState().jobs.some((job) => job.id === "job-2"),
      "polled job did not reach the screen",
      4000,
    );
    assert.equal(
      listCachedVisitJobs().some((job) => job.id === "job-2"),
      true,
    );
  });
});
