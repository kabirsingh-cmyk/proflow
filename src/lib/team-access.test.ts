import assert from "node:assert/strict";
import { after, afterEach, beforeEach, describe, it } from "node:test";
import { Window } from "happy-dom";
import {
  deactivateMember,
  emptyMember,
  getTeamSnapshot,
  reactivateMember,
  removeMember,
  saveMember,
} from "./team.ts";
import { removeTeamMember } from "./team-remove.ts";
import {
  ensureWorkspace,
  getWorkspaceState,
  resetWorkspace,
  setWorkspaceClientForTests,
  setWorkspaceStateForTests,
} from "./workspace/store.ts";

after(() => {
  setImmediate(() => process.exit(process.exitCode ?? 0));
});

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
}

function liveShop(members = [emptyMember({
  id: "mem-tech",
  fullName: "Alex Tech",
  email: "alex@shop.test",
  roleId: "crew_standard",
  status: "active",
  authUserId: "user-tech",
})]) {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-test-key";
  resetWorkspace();
  setWorkspaceStateForTests({
    ready: true,
    loading: false,
    orgId: "org-shop",
    userId: "user-owner",
    membershipRole: "owner",
    members,
    crews: [],
  });
}

describe("team access", () => {
  beforeEach(() => {
    installBrowser();
  });

  afterEach(async () => {
    resetWorkspace();
    setWorkspaceClientForTests(null);
    await browserWindow?.happyDOM.close();
    browserWindow = null;
    if (previousUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = previousUrl;
    if (previousKey === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    else process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = previousKey;
  });

  it("keeps a person listed when remove does not succeed", async () => {
    liveShop();
    let removeCalls = 0;
    globalThis.fetch = (async (input) => {
      const url = String(input);
      if (url.includes("/api/team/remove")) {
        removeCalls += 1;
        return new Response(JSON.stringify({ ok: false, error: "Could not remove" }), {
          status: 500,
          headers: { "content-type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ pastDue: false, readOnly: false }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as typeof fetch;

    const failed = await removeMember("mem-tech");
    assert.equal(removeCalls, 1);
    assert.equal(Boolean(failed.error), true);
    assert.equal(
      getTeamSnapshot().members.some((member) => member.id === "mem-tech"),
      true,
    );

    globalThis.fetch = (async (input) => {
      const url = String(input);
      if (url.includes("/api/team/remove")) {
        removeCalls += 1;
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ pastDue: false, readOnly: false }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as typeof fetch;
    const retried = await removeMember("mem-tech");
    assert.equal(retried.error, null);
    assert.equal(
      getTeamSnapshot().members.some((member) => member.id === "mem-tech"),
      false,
    );
  });

  it("ends access before taking a person off the roster", async () => {
    const order: string[] = [];
    const roster = new Set(["mem-tech"]);
    const membership = new Set(["user-tech"]);

    const first = await removeTeamMember({
      officeOrAbove: true,
      actorUserId: "user-owner",
      memberId: "mem-tech",
      loadMember: async () =>
        roster.has("mem-tech")
          ? { id: "mem-tech", authUserId: "user-tech", roleId: "crew_standard" }
          : null,
      deleteTeamMember: async (memberId) => {
        order.push("roster");
        if (!membership.has("user-tech")) {
          roster.delete(memberId);
          return [memberId];
        }
        throw new Error("access still present");
      },
      membershipRole: async (userId) => (membership.has(userId) ? "tech" : null),
      deleteMembership: async (userId) => {
        order.push("access");
        membership.delete(userId);
        return [userId];
      },
    });

    assert.equal(first.ok, true);
    assert.deepEqual(order, ["access", "roster"]);
    assert.equal(membership.has("user-tech"), false);
    assert.equal(roster.has("mem-tech"), false);

    roster.add("mem-tech");
    order.length = 0;
    const retry = await removeTeamMember({
      officeOrAbove: true,
      actorUserId: "user-owner",
      memberId: "mem-tech",
      loadMember: async () => ({
        id: "mem-tech",
        authUserId: "user-tech",
        roleId: "crew_standard",
      }),
      deleteTeamMember: async (memberId) => {
        order.push("roster");
        roster.delete(memberId);
        return [memberId];
      },
      membershipRole: async () => null,
      deleteMembership: async () => {
        order.push("access");
        return [];
      },
    });
    assert.equal(retry.ok, true);
    assert.deepEqual(order, ["roster"]);
    assert.equal(roster.has("mem-tech"), false);
  });

  it("refuses to remove a person with hours on record", async () => {
    const deleted: string[] = [];
    const result = await removeTeamMember({
      officeOrAbove: true,
      actorUserId: "user-owner",
      memberId: "mem-tech",
      loadMember: async () => ({
        id: "mem-tech",
        authUserId: "user-tech",
        roleId: "crew_standard",
      }),
      deleteTeamMember: async (memberId) => {
        deleted.push(memberId);
        return [memberId];
      },
      membershipRole: async () => "tech",
      deleteMembership: async (userId) => {
        deleted.push(userId);
      },
      hasTimesheetEntries: async () => true,
    } as Parameters<typeof removeTeamMember>[0] & {
      hasTimesheetEntries: () => Promise<boolean>;
    });

    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.match(result.error, /hours on record/i);
      assert.match(result.error, /deactivate/i);
    }
    assert.deepEqual(deleted, []);
  });

  it("waits for the server before showing deactivate as done", async () => {
    liveShop();
    let deactivateCalls = 0;
    globalThis.fetch = (async (input) => {
      const url = String(input);
      if (url.includes("/api/team/deactivate") || url.includes("/api/team/remove")) {
        deactivateCalls += 1;
        return new Response(JSON.stringify({ ok: false, error: "Could not update" }), {
          status: 500,
          headers: { "content-type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ pastDue: false, readOnly: false }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as typeof fetch;

    await deactivateMember("mem-tech");
    assert.equal(deactivateCalls > 0, true);
    assert.equal(
      getTeamSnapshot().members.find((member) => member.id === "mem-tech")?.status,
      "active",
    );
  });

  it("invites a returning person who had a login", async () => {
    liveShop([
      emptyMember({
        id: "mem-tech",
        fullName: "Alex Tech",
        email: "alex@shop.test",
        roleId: "crew_standard",
        status: "deactivated",
        authUserId: "user-tech",
      }),
    ]);
    const inviteCalls: string[] = [];
    globalThis.fetch = (async (input, init) => {
      const url = String(input);
      if (url.includes("/api/team/reactivate")) {
        inviteCalls.push(String(init?.body ?? ""));
        return new Response(
          JSON.stringify({
            ok: true,
            inviteUrl: "http://localhost/signup?invite=invite-back",
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response(JSON.stringify({ pastDue: false, readOnly: false }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as typeof fetch;

    const result = await reactivateMember("mem-tech");
    assert.equal(inviteCalls.length, 1);
    assert.equal(
      getTeamSnapshot().members.find((member) => member.id === "mem-tech")?.status,
      "deactivated",
    );
    assert.match(
      String((result as { inviteUrl?: string }).inviteUrl ?? ""),
      /invite=invite-back/,
    );
  });

  it("does not create a shop for a turned-off account", async () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-test-key";
    installBrowser();
    resetWorkspace();

    const bootstrapCalls: string[] = [];
    const client = {
      auth: {
        getSession: async () => ({
          data: {
            session: {
              user: {
                id: "user-tech",
                email: "alex@shop.test",
                user_metadata: {},
              },
            },
          },
          error: null,
        }),
        getUser: async () => ({
          data: {
            user: {
              id: "user-tech",
              email: "alex@shop.test",
              user_metadata: {},
            },
          },
          error: null,
        }),
        updateUser: async () => ({ data: { user: null }, error: null }),
      },
      rpc: async (name: string) => {
        if (name === "bootstrap_organization") {
          bootstrapCalls.push(name);
          return { data: "org-new", error: null };
        }
        if (name === "god_active_support_session") return { data: [], error: null };
        if (name === "get_my_portal_links") return { data: [], error: null };
        return { data: null, error: null };
      },
      from: (table: string) => {
        const builder: Record<string, unknown> = {};
        const chain = () => builder;
        builder.select = chain;
        builder.eq = chain;
        builder.in = chain;
        builder.order = chain;
        builder.limit = chain;
        builder.maybeSingle = async () => ({ data: null, error: null });
        builder.then = (
          resolve: (value: { data: unknown; error: null }) => unknown,
        ) => Promise.resolve({ data: table === "organization_members" ? null : [], error: null }).then(resolve);
        return builder;
      },
      channel: () => {
        const channel = { on: () => channel, subscribe: () => channel };
        return channel;
      },
      removeChannel: async () => undefined,
    };

    globalThis.fetch = (async (input) => {
      const url = String(input);
      if (url.includes("/api/team/access-status")) {
        return new Response(
          JSON.stringify({
            deactivated: true,
            message: "Your access to this shop is turned off. Ask the owner.",
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as typeof fetch;

    setWorkspaceClientForTests(client as never);
    const workspace = await ensureWorkspace({ force: true });
    assert.equal(bootstrapCalls.length, 0);
    assert.equal(workspace.orgId, null);
    assert.match(
      workspace.error ?? "",
      /Your access to this shop is turned off\. Ask the owner\./,
    );
    assert.equal(getWorkspaceState().ready, false);

    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ ok: true, deactivated: false }), {
        status: 200,
        headers: { "content-type": "application/json" },
      })) as typeof fetch;
    resetWorkspace();
    await ensureWorkspace({ force: true });
    assert.equal(bootstrapCalls.length, 1);
  });

  it("updates access when the owner changes a role", async () => {
    liveShop();
    const accessUpdates: string[] = [];
    globalThis.fetch = (async (input, init) => {
      const url = String(input);
      if (url.includes("/api/team/role")) {
        accessUpdates.push(String(init?.body ?? ""));
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ pastDue: false, readOnly: false }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as typeof fetch;

    const member = getTeamSnapshot().members[0]!;
    const saved = await saveMember({ ...member, roleId: "admin" });
    assert.equal(saved.error, null);
    assert.equal(accessUpdates.length, 1);
    assert.equal(getTeamSnapshot().members[0]?.roleId, "admin");

    liveShop();
    setWorkspaceStateForTests({ membershipRole: "admin" });
    globalThis.fetch = (async (input) => {
      const url = String(input);
      if (url.includes("/api/team/role")) {
        return new Response(
          JSON.stringify({ ok: false, error: "Only an owner can change membership roles." }),
          { status: 403, headers: { "content-type": "application/json" } },
        );
      }
      return new Response(JSON.stringify({ pastDue: false, readOnly: false }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as typeof fetch;
    const refused = await saveMember({
      ...getTeamSnapshot().members[0]!,
      roleId: "admin",
    });
    assert.equal(Boolean(refused.error), true);
    assert.equal(getTeamSnapshot().members[0]?.roleId, "crew_standard");
  });

  it("replaces an open invite when email or role changes", async () => {
    liveShop([
      emptyMember({
        id: "mem-pending",
        fullName: "Pat Pending",
        email: "pat@shop.test",
        roleId: "crew_standard",
        status: "pending",
        authUserId: null,
      }),
    ]);
    const inviteCalls: string[] = [];
    globalThis.fetch = (async (input) => {
      const url = String(input);
      if (url.includes("/api/team/reinvite") || url.includes("/api/team/revoke")) {
        inviteCalls.push(url);
        return new Response(
          JSON.stringify({
            ok: true,
            inviteUrl: "http://localhost/signup?invite=invite-new",
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response(JSON.stringify({ pastDue: false, readOnly: false }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as typeof fetch;

    const member = getTeamSnapshot().members[0]!;
    const saved = await saveMember({ ...member, email: "pat.new@shop.test" });
    assert.equal(saved.error, null);
    assert.equal(inviteCalls.length > 0, true);
    assert.match(saved.inviteUrl ?? "", /invite=invite-new/);
    assert.equal(
      getTeamSnapshot().members[0]?.email,
      "pat.new@shop.test",
    );
  });
});
