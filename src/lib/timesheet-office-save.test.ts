import assert from "node:assert/strict";
import { register } from "node:module";
import { afterEach, beforeEach, describe, it } from "node:test";
import { Window } from "happy-dom";

const requests: { op: string; ids: string[]; status?: string }[] = [];

register(
  `data:text/javascript,${encodeURIComponent(`
    export async function resolve(specifier, context, next) {
      if (specifier === "@/lib/supabase/client" || specifier.endsWith("/supabase/client") || specifier.endsWith("/supabase/client.ts")) {
        return {
          url: "data:text/javascript," + encodeURIComponent(
            "export function createClient() { return globalThis.__timesheetOfficeClient; }"
          ),
          shortCircuit: true,
        };
      }
      return next(specifier, context);
    }
  `)}`,
);

process.env.NEXT_PUBLIC_SUPABASE_URL = "https://db.test";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon";

register(new URL("../../scripts/test-next-hooks.mjs", import.meta.url));

const ORG = "aaaaaaaa-0000-4000-8000-000000000099";

type Row = {
  id: string;
  organization_id: string;
  member_id: string;
  job_id: null;
  visit_index: null;
  work_date: string;
  started_at: null;
  ended_at: null;
  duration_ms: number;
  hours: number;
  source: "manual";
  status: string;
  notes: string;
  cost_rate_cents: number;
  bill_rate_cents: number;
  created_at: string;
  updated_at: string;
};

let rows: Row[] = [];
let browserWindow: (Window & { happyDOM: { close: () => Promise<void> } }) | null =
  null;

function row(id: string, status: string): Row {
  return {
    id,
    organization_id: ORG,
    member_id: "mem-jordan",
    job_id: null,
    visit_index: null,
    work_date: "2026-12-22",
    started_at: null,
    ended_at: null,
    duration_ms: 7_200_000,
    hours: 2,
    source: "manual",
    status,
    notes: "Shop",
    cost_rate_cents: 4000,
    bill_rate_cents: 12500,
    created_at: "2026-12-22T18:00:00.000Z",
    updated_at: "2026-12-22T18:00:00.000Z",
  };
}

function installClient() {
  (globalThis as { __timesheetOfficeClient?: unknown }).__timesheetOfficeClient = {
    from() {
      const query = {
        op: "select" as "select" | "update",
        status: undefined as string | undefined,
        ids: [] as string[],
        select() {
          return query;
        },
        update(payload: { status: string }) {
          query.op = "update";
          query.status = payload.status;
          return query;
        },
        eq() {
          return query;
        },
        in(_column: string, ids: string[]) {
          query.ids = ids;
          return query;
        },
        then(
          resolve: (value: { data: { id: string }[] | Row[]; error: null }) => void,
        ) {
          if (query.op === "update") {
            requests.push({
              op: "update",
              ids: [...query.ids],
              status: query.status,
            });
            for (const item of rows) {
              if (query.ids.includes(item.id) && query.status) item.status = query.status;
            }
            resolve({
              data: query.ids.map((id) => ({ id })),
              error: null,
            });
            return;
          }
          requests.push({ op: "select", ids: [] });
          resolve({ data: rows.map((item) => ({ ...item })), error: null });
        },
      };
      return query;
    },
  };
}

describe("office timesheet save", () => {
  beforeEach(async () => {
    requests.length = 0;
    rows = [row("one", "submitted"), row("two", "submitted")];
    installClient();
    browserWindow = new Window({ url: "http://localhost/" });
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
    const { setWorkspaceStateForTests } = await import("./workspace/store.ts");
    setWorkspaceStateForTests({
      ready: true,
      orgId: ORG,
      membershipRole: "office",
      jobs: [],
      members: [],
    });
    window.localStorage.setItem(
      `proflow.timesheets.v1:${ORG}`,
      JSON.stringify({
        entries: rows.map((item) => ({
          id: item.id,
          memberId: item.member_id,
          jobId: null,
          visitIndex: null,
          workDate: item.work_date,
          startedAt: null,
          endedAt: null,
          durationMs: item.duration_ms,
          hours: item.hours,
          source: "manual",
          status: item.status,
          notes: item.notes,
          costRateCents: item.cost_rate_cents,
          billRateCents: item.bill_rate_cents,
          createdAt: item.created_at,
          updatedAt: item.updated_at,
        })),
        updatedAt: "2026-12-22T18:00:00.000Z",
      }),
    );
  });

  afterEach(async () => {
    const { setTimesheetRemoteForTests } = await import("./timesheets.ts");
    const { resetWorkspaceSessionForTests } = await import("./workspace/store.ts");
    setTimesheetRemoteForTests(null);
    resetWorkspaceSessionForTests();
    await browserWindow?.happyDOM.close();
    browserWindow = null;
  });

  it("sends one update for every office row", async () => {
    const { approveAllSubmitted, setTimesheetRemoteForTests } = await import(
      "./timesheets.ts"
    );
    setTimesheetRemoteForTests(null);
    const result = await approveAllSubmitted(["one", "two"]);
    assert.equal(result.ok, true);
    const updates = requests.filter((item) => item.op === "update");
    assert.equal(updates.length, 1);
    assert.deepEqual(updates[0]?.ids.sort(), ["one", "two"]);
    assert.equal(updates[0]?.status, "approved");
  });
});
