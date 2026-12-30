import assert from "node:assert/strict";
import { register } from "node:module";
import { after, afterEach, beforeEach, describe, it } from "node:test";
import { Window } from "happy-dom";
import {
  crewFromRow,
  crewToRow,
  memberFromRow,
  memberToRow,
} from "./workspace/mappers.ts";
import { rememberServerCopy } from "./workspace/save-if-unchanged.ts";

register(new URL("../../scripts/test-next-hooks.mjs", import.meta.url));

after(() => {
  setImmediate(() => process.exit(process.exitCode ?? 0));
});

const team = await import("./team.ts");
const schedule = await import("./schedule.ts");
const calendar = await import("./jobs-calendar.ts");
const store = await import("./workspace/store.ts");

type Row = Record<string, unknown>;

const ORG = "org-shop";
const DATE = "2026-12-22";

let browserWindow: (Window & { happyDOM: { close: () => Promise<void> } }) | null =
  null;
const previousUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const previousKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

function installBrowser() {
  browserWindow = new Window({ url: "http://localhost/team" });
  const scope = globalThis as typeof globalThis & Record<string, unknown>;
  scope.window = browserWindow;
  scope.document = browserWindow.document;
  scope.Event = browserWindow.Event;
  scope.CustomEvent = browserWindow.CustomEvent;
  scope.HTMLElement = browserWindow.HTMLElement;
  scope.HTMLFormElement = browserWindow.HTMLFormElement;
  scope.HTMLInputElement = browserWindow.HTMLInputElement;
  scope.HTMLSelectElement = browserWindow.HTMLSelectElement;
  scope.localStorage = browserWindow.localStorage;
  scope.sessionStorage = browserWindow.sessionStorage;
  Object.defineProperty(browserWindow.navigator, "onLine", {
    configurable: true,
    value: true,
  });
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: browserWindow.navigator,
  });
  scope.fetch = async () =>
    new Response(JSON.stringify({ ok: true, pastDue: false, readOnly: false }), {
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

function createShop(options?: {
  members?: ReturnType<typeof team.emptyMember>[];
  crews?: ReturnType<typeof team.emptyCrew>[];
  failCrewDelete?: boolean;
}) {
  const members = (options?.members ?? []).map((member) => ({
    ...member,
    version: member.version ?? 1,
  }));
  const crews = (options?.crews ?? []).map((crew) => ({
    ...crew,
    version: crew.version ?? 1,
  }));
  const tables: Record<string, Row[]> = {
    team_members: members.map((member) => ({
      ...memberToRow(member, ORG),
      version: member.version ?? 1,
    })),
    crews: crews.map((crew) => ({
      ...crewToRow(crew, ORG),
      version: crew.version ?? 1,
    })),
  };
  const failCrewDelete = { value: Boolean(options?.failCrewDelete) };

  function rowsFor(table: string) {
    if (table === "team_members_visible") return tables.team_members;
    if (!tables[table]) tables[table] = [];
    return tables[table];
  }

  function from(table: string) {
    const call = {
      action: "select" as "select" | "insert" | "update" | "delete",
      filters: [] as Array<[string, string]>,
      payload: null as unknown,
    };
    let maybeSingle = false;
    let selected = false;
    const builder: Record<string, unknown> = {};
    builder.select = () => {
      selected = true;
      return builder;
    };
    builder.eq = (column: string, value: string | number) => {
      call.filters.push([column, String(value)]);
      return builder;
    };
    builder.in = () => builder;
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
    builder.insert = (payload: Row | Row[]) => {
      call.action = "insert";
      call.payload = payload;
      return builder;
    };
    const execute = () => {
      const rows = rowsFor(table);
      if (call.action === "select") {
        const found = rows.filter((row) => matches(row, call.filters));
        if (maybeSingle) return { data: found[0] ? { ...found[0] } : null, error: null };
        return { data: found.map((row) => ({ ...row })), error: null };
      }
      if (call.action === "delete") {
        if (table === "crews" && failCrewDelete.value) {
          return { data: null, error: { message: "Could not delete crew" } };
        }
        const keep = rows.filter((row) => !matches(row, call.filters));
        if (table === "team_members_visible") tables.team_members = keep;
        else tables[table] = keep;
        return { data: null, error: null };
      }
      if (call.action === "update") {
        const patch = call.payload as Row;
        const updated = rows.filter((row) => matches(row, call.filters));
        if (!updated.length) return { data: selected ? [] : null, error: null };
        for (const row of updated) {
          Object.assign(row, patch, { version: Number(row.version ?? 1) + 1 });
        }
        return {
          data: selected ? updated.map((row) => ({ ...row })) : null,
          error: null,
        };
      }
      const incoming = Array.isArray(call.payload)
        ? call.payload
        : [call.payload as Row];
      for (const row of incoming) {
        rows.push({ version: 1, ...row });
      }
      return { data: incoming, error: null };
    };
    builder.maybeSingle = async () => {
      maybeSingle = true;
      return execute();
    };
    builder.then = (
      resolve: (value: { data: unknown; error: unknown }) => unknown,
      reject?: (reason: unknown) => unknown,
    ) => Promise.resolve(execute()).then(resolve, reject);
    return builder;
  }

  const client = {
    from,
    rpc: async () => ({ data: null, error: null }),
    channel: () => {
      const channel = { on: () => channel, subscribe: () => channel };
      return channel;
    },
    removeChannel: async () => undefined,
  };

  return { client, tables, members, crews, failCrewDelete };
}

function seedShop(shop: ReturnType<typeof createShop>) {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-test-key";
  store.resetWorkspace();
  store.setWorkspaceClientForTests(shop.client as never);
  store.setWorkspaceStateForTests({
    ready: true,
    loading: false,
    orgId: ORG,
    userId: "user-owner",
    membershipRole: "owner",
    members: shop.members,
    crews: shop.crews,
  });
  for (const member of shop.members) {
    rememberServerCopy("members", member.id, member.version ?? 1, {
      ...memberToRow(member, ORG),
      version: member.version ?? 1,
    });
  }
  for (const crew of shop.crews) {
    rememberServerCopy("crews", crew.id, crew.version ?? 1, {
      ...crewToRow(crew, ORG),
      version: crew.version ?? 1,
    });
  }
}

function reloadFromShop(shop: ReturnType<typeof createShop>) {
  const members = shop.tables.team_members.map((row) => memberFromRow(row));
  const crews = shop.tables.crews.map((row) => crewFromRow(row));
  store.resetWorkspace();
  store.setWorkspaceClientForTests(shop.client as never);
  store.setWorkspaceStateForTests({
    ready: true,
    loading: false,
    orgId: ORG,
    userId: "user-owner",
    membershipRole: "owner",
    members,
    crews,
  });
}

function person(partial: Parameters<typeof team.emptyMember>[0]) {
  return team.emptyMember({
    status: "active",
    roleId: "crew_standard",
    ...partial,
  });
}

function crew(partial: Parameters<typeof team.emptyCrew>[0] & { id: string; name: string }) {
  return {
    ...team.emptyCrew(),
    ...partial,
  };
}

async function pause(ms = 40) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

describe("roster crews and dispatch", () => {
  beforeEach(() => {
    installBrowser();
  });

  afterEach(async () => {
    store.resetWorkspace();
    store.setWorkspaceClientForTests(null);
    await browserWindow?.happyDOM.close();
    browserWindow = null;
    if (previousUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = previousUrl;
    if (previousKey === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    else process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = previousKey;
  });

  it("keeps a deleted crew gone after reload and moves members to the crew that takes over", async () => {
    const north = crew({
      id: "crew-north",
      name: "North",
      memberIds: ["mem-jordan"],
    });
    const bay = crew({
      id: "crew-bay",
      name: "Bay",
      memberIds: ["mem-alex"],
    });
    const jordan = person({
      id: "mem-jordan",
      fullName: "Jordan Hale",
      email: "jordan@shop.test",
      crewIds: ["crew-north"],
    });
    const alex = person({
      id: "mem-alex",
      fullName: "Alex Tech",
      email: "alex@shop.test",
      crewIds: ["crew-bay"],
    });
    const shop = createShop({ members: [jordan, alex], crews: [north, bay] });
    seedShop(shop);

    team.deleteCrew("crew-north", "crew-bay");
    await store.workspaceWritesSettled();

    assert.equal(
      team.getTeamSnapshot().crews.some((item) => item.id === "crew-north"),
      false,
    );
    const moved = team.getTeamSnapshot().members.find((item) => item.id === "mem-jordan");
    assert.deepEqual(moved?.crewIds, ["crew-bay"]);
    assert.equal(
      team.getTeamSnapshot().crews.find((item) => item.id === "crew-bay")?.memberIds.includes("mem-jordan"),
      true,
    );
    assert.equal(
      team.getTeamSnapshot().crews.some((item) => item.memberIds.includes("mem-jordan") && item.id !== "crew-bay"),
      false,
    );

    reloadFromShop(shop);
    assert.equal(
      team.getTeamSnapshot().crews.some((item) => item.id === "crew-north"),
      false,
    );
    assert.deepEqual(
      team.getTeamSnapshot().members.find((item) => item.id === "mem-jordan")?.crewIds,
      ["crew-bay"],
    );

    const failing = createShop({
      members: [jordan, alex],
      crews: [north, bay],
      failCrewDelete: true,
    });
    seedShop(failing);
    team.deleteCrew("crew-north", "crew-bay");
    await store.workspaceWritesSettled();
    const shown =
      Boolean(store.getWorkspaceState().error) ||
      store.getWorkspaceState().failedSaveLabels.length > 0;
    assert.equal(shown, true);
  });

  it("keeps a revoked person gone after reload", async () => {
    const pending = person({
      id: "mem-pending",
      fullName: "Pat Pending",
      email: "pat@shop.test",
      status: "pending",
      invitedAt: "2026-12-20T00:00:00.000Z",
    });
    const shop = createShop({ members: [pending], crews: [] });
    seedShop(shop);

    const result = await team.revokeInvite("mem-pending");
    assert.equal(result.error, null);
    await store.workspaceWritesSettled();
    assert.equal(
      team.getTeamSnapshot().members.some((item) => item.id === "mem-pending"),
      false,
    );

    reloadFromShop(shop);
    assert.equal(
      team.getTeamSnapshot().members.some((item) => item.id === "mem-pending"),
      false,
    );
  });

  it("reuses one pending row when an invite is tried again", async () => {
    store.resetWorkspace();
    store.setWorkspaceStateForTests({
      ready: true,
      loading: false,
      members: [],
      crews: [],
    });

    const first = await team.inviteMember({
      email: "retry@shop.test",
      fullName: "Riley Chen",
      roleId: "crew_standard",
      crewIds: [],
    });
    assert.equal(Boolean(first.error), true);

    await team.inviteMember({
      email: "retry@shop.test",
      fullName: "Riley Chen",
      roleId: "crew_standard",
      crewIds: [],
    });

    const matchesEmail = team
      .getTeamSnapshot()
      .members.filter((item) => item.email === "retry@shop.test");
    assert.equal(matchesEmail.length, 1);
    assert.equal(matchesEmail[0]?.status, "pending");
  });

  it("shows unfinished visits with a missing lane on the dispatch board", () => {
    const crews = [
      crew({ id: "crew-north", name: "North", memberIds: ["mem-jordan"] }),
    ];
    const solos = [
      person({ id: "mem-casey", fullName: "Casey Holt", email: "casey@shop.test" }),
    ];
    const jobs = [
      schedule.emptyJob({
        id: "job-removed",
        title: "Removed tech visit",
        date: DATE,
        assigneeId: "mem-gone",
        crewId: null,
        status: "scheduled",
      }),
      schedule.emptyJob({
        id: "job-off",
        title: "Deactivated tech visit",
        date: DATE,
        assigneeId: "mem-off",
        crewId: null,
        status: "scheduled",
      }),
      schedule.emptyJob({
        id: "job-crew-tech",
        title: "Crew tech visit",
        date: DATE,
        assigneeId: "mem-jordan",
        crewId: null,
        status: "scheduled",
      }),
      schedule.emptyJob({
        id: "job-crew-gone",
        title: "Deleted crew visit",
        date: DATE,
        assigneeId: null,
        crewId: "crew-missing",
        status: "scheduled",
      }),
    ];

    const lanes = schedule.dispatchLanes(jobs, crews, solos, DATE);
    const shown = new Set(lanes.flatMap((lane) => lane.jobs.map((job) => job.id)));
    for (const job of jobs) {
      assert.equal(shown.has(job.id), true, `${job.id} missing from dispatch`);
    }
    const unassigned = lanes.find((lane) => lane.kind === "unassigned");
    assert.ok(unassigned);
    const leftoverIds = ["job-removed", "job-off", "job-crew-gone"];
    for (const id of leftoverIds) {
      assert.equal(
        unassigned.jobs.some((job) => job.id === id),
        true,
      );
    }
    assert.equal(unassigned.load.stopCount >= leftoverIds.length, true);

    const soloIds = new Set(solos.map((member) => member.id));
    assert.equal(
      calendar.schedulerRowIdForJob(
        { crewId: "crew-missing", assigneeId: null },
        soloIds,
        crews,
      ),
      "unassigned",
    );
    assert.equal(
      jobs.find((job) => job.id === "job-crew-gone")?.crewId,
      "crew-missing",
    );
  });

  it("lets a tech with no email be edited", async () => {
    const tech = person({
      id: "mem-notech-email",
      fullName: "No Email Tech",
      email: "",
      title: "Tech",
      authUserId: null,
      invitedAt: null,
      status: "active",
    });
    store.resetWorkspace();
    store.setWorkspaceStateForTests({
      ready: true,
      loading: false,
      membershipRole: "owner",
      members: [tech],
      crews: [],
    });

    const React = await import("react");
    const { createRoot } = await import("react-dom/client");
    const { MemberForm } = await import("../components/team/MemberForm.tsx");
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    root.render(React.createElement(MemberForm, { memberId: tech.id }));
    await pause(80);
    await pause(80);

    const title = [...host.querySelectorAll("input")].find(
      (item) => (item as HTMLInputElement).value === "Tech",
    ) as HTMLInputElement | undefined;
    assert.ok(title, "title field missing");
    const valueSetter = Object.getOwnPropertyDescriptor(
      browserWindow!.HTMLInputElement.prototype,
      "value",
    )?.set;
    valueSetter?.call(title, "Lead tech");
    title.dispatchEvent(new Event("input", { bubbles: true }));
    title.dispatchEvent(new Event("change", { bubbles: true }));
    await pause();

    const save = [...host.querySelectorAll("button")].find((item) =>
      item.textContent?.includes("Save member"),
    );
    assert.ok(save, "save button missing");
    save.click();
    await pause(80);
    await pause(80);

    const saved = team.getTeamSnapshot().members.find((item) => item.id === tech.id);
    root.unmount();
    assert.equal(saved?.title, "Lead tech");
    assert.equal(saved?.email, "");
  });
});
