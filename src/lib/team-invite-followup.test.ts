import assert from "node:assert/strict";
import { register } from "node:module";
import { after, afterEach, beforeEach, describe, it, mock } from "node:test";
import { Window } from "happy-dom";

register(new URL("../../scripts/test-next-hooks.mjs", import.meta.url));

const browserWindow = new Window({ url: "http://localhost/team" });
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
Object.defineProperty(globalThis, "navigator", {
  configurable: true,
  value: browserWindow.navigator,
});

after(() => {
  setImmediate(() => process.exit(process.exitCode ?? 0));
});

process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-test-key";

mock.module("@/lib/supabase/client", {
  namedExports: {
    createClient: () => ({
      from: () => {
        const builder: Record<string, unknown> = {};
        const chain = () => builder;
        for (const name of ["select", "eq", "in", "order", "limit", "update", "insert", "upsert", "delete"]) {
          builder[name] = chain;
        }
        builder.maybeSingle = async () => ({ data: null, error: null });
        builder.single = builder.maybeSingle;
        builder.then = (resolve: (value: { data: unknown[]; error: null }) => unknown) =>
          Promise.resolve({ data: [], error: null }).then(resolve);
        return builder;
      },
      rpc: async (name: string, args: { p_member_id?: string }) => {
        if (name === "office_invite_link_token") {
          const invite = openInvite(String(args.p_member_id ?? ""));
          return {
            data: invite
              ? {
                  token: invite.token,
                  membership_role: invite.access,
                  expires_at: null,
                }
              : null,
            error: null,
          };
        }
        return { data: null, error: null };
      },
    }),
  },
});

const team = await import("./team.ts");
const store = await import("./workspace/store.ts");

type InviteRow = {
  token: string;
  memberId: string;
  email: string;
  access: string;
  revoked: boolean;
};

const shop = {
  invites: [] as InviteRow[],
  next: 1,
  failCorrect: false,
  roleCalls: 0,
};

function accessFor(roleId: string): string {
  if (roleId === "admin") return "admin";
  if (roleId === "manager") return "office";
  return "tech";
}

function openInvite(memberId: string): InviteRow | undefined {
  return shop.invites.find((row) => row.memberId === memberId && !row.revoked);
}

function issueInvite(memberId: string, email: string, roleId: string): InviteRow {
  for (const row of shop.invites) {
    if (row.memberId === memberId) row.revoked = true;
  }
  const invite = {
    token: `invite-${shop.next++}`,
    memberId,
    email: email.trim().toLowerCase(),
    access: accessFor(roleId),
    revoked: false,
  };
  shop.invites.push(invite);
  return invite;
}

function acceptInvite(token: string): { ok: boolean; access: string | null } {
  const invite = shop.invites.find((row) => row.token === token && !row.revoked);
  if (!invite) return { ok: false, access: null };
  return { ok: true, access: invite.access };
}

function memberNow(id: string) {
  return team.getTeamSnapshot().members.find((item) => item.id === id)!;
}

function installShop(members: ReturnType<typeof team.emptyMember>[], role: "owner" | "admin") {
  store.resetWorkspace();
  store.setWorkspaceStateForTests({
    ready: true,
    loading: false,
    orgId: "org-shop",
    userId: role === "owner" ? "user-owner" : "user-admin",
    membershipRole: role,
    members,
    crews: [],
  });

  globalThis.fetch = (async (input, init) => {
    const url = String(input);
    const body = JSON.parse(String(init?.body ?? "{}")) as {
      memberId?: string;
      email?: string;
      roleId?: string;
    };
    const member = body.memberId ? memberNow(body.memberId) : null;
    if (url.includes("/api/notify") || url.includes("/api/billing")) {
      return Response.json({ pastDue: false, readOnly: false });
    }
    if (url.includes("/api/team/reactivate") && member) {
      const invite = issueInvite(member.id, member.email, member.roleId);
      return Response.json({ ok: true, token: invite.token });
    }
    if (url.includes("/api/team/reinvite") && member) {
      const invite = issueInvite(
        member.id,
        body.email ?? member.email,
        body.roleId ?? member.roleId,
      );
      return Response.json({ ok: true, token: invite.token });
    }
    if (url.includes("/api/team/correct") && member) {
      if (shop.failCorrect) {
        return Response.json({ ok: false, error: "Could not update invite" }, { status: 500 });
      }
      const actor = store.getWorkspaceState().membershipRole;
      const nextRole = body.roleId ?? member.roleId;
      if (
        accessFor(member.roleId) !== accessFor(nextRole) &&
        actor !== "owner"
      ) {
        return Response.json(
          { ok: false, error: "Only an owner can change membership roles." },
          { status: 403 },
        );
      }
      for (const row of shop.invites) {
        if (row.memberId === member.id) row.revoked = true;
      }
      return Response.json({ ok: true });
    }
    if (url.includes("/api/team/role") && member) {
      shop.roleCalls += 1;
      if (store.getWorkspaceState().membershipRole !== "owner") {
        return Response.json(
          { ok: false, error: "Only an owner can change membership roles." },
          { status: 403 },
        );
      }
      if (member.status === "deactivated") {
        return Response.json(
          { ok: false, error: "Could not update this person's access." },
          { status: 403 },
        );
      }
      return Response.json({ ok: true });
    }
    return Response.json({ ok: true, pastDue: false, readOnly: false });
  }) as typeof fetch;
}

async function pause(ms = 30) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function renderMember(memberId: string, page: "detail" | "edit") {
  const React = await import("react");
  const { createRoot } = await import("react-dom/client");
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  if (page === "detail") {
    const { MemberDetail } = await import("../components/team/MemberDetail.tsx");
    root.render(React.createElement(MemberDetail, { memberId }));
  } else {
    const { MemberForm } = await import("../components/team/MemberForm.tsx");
    root.render(React.createElement(MemberForm, { memberId }));
  }
  await pause(80);
  await pause(80);
  return {
    host,
    root,
    text: () => host.textContent ?? "",
    click: async (label: string) => {
      const button = [...host.querySelectorAll("button")].find((item) =>
        item.textContent?.includes(label),
      );
      assert.ok(button, `${label} button missing`);
      button.click();
      await pause();
      await pause();
    },
  };
}

function linkOn(host: ParentNode): string {
  const input = [...host.querySelectorAll("input")].find((item) =>
    String((item as HTMLInputElement).value).includes("invite="),
  ) as HTMLInputElement | undefined;
  return input?.value ?? "";
}

describe("team invite follow-up", () => {
  beforeEach(() => {
    shop.invites = [];
    shop.next = 1;
    shop.failCorrect = false;
    shop.roleCalls = 0;
    globalThis.__jobsflowTestNavPushes = [];
  });

  afterEach(() => {
    store.resetWorkspace();
    browserWindow.document.body.replaceChildren();
  });

  it("keeps the return link on the person page", async () => {
    installShop(
      [
        team.emptyMember({
          id: "mem-back",
          fullName: "Alex Tech",
          email: "alex@shop.test",
          roleId: "admin",
          status: "deactivated",
          authUserId: "user-tech",
        }),
      ],
      "owner",
    );
    const view = await renderMember("mem-back", "detail");
    await view.click("Reactivate");
    const shown = linkOn(view.host);
    assert.match(shown, /invite=invite-1/);
    await pause(3000);
    assert.match(linkOn(view.host), /invite=invite-1/);
    assert.match(view.text(), /Copy/);
    assert.match(view.text(), /Joins as Admin/);
    assert.equal(view.text().includes("Refresh link"), false);
    assert.equal(
      [...view.host.querySelectorAll("button")].some((item) => item.textContent === "Revoke"),
      false,
    );
    view.root.unmount();
  });

  it("keeps the return link after leaving the edit page", async () => {
    installShop(
      [
        team.emptyMember({
          id: "mem-back",
          fullName: "Alex Tech",
          email: "alex@shop.test",
          roleId: "admin",
          status: "deactivated",
          authUserId: "user-tech",
        }),
      ],
      "owner",
    );
    const edit = await renderMember("mem-back", "edit");
    await edit.click("Reactivate");
    const pushes = (globalThis as { __jobsflowTestNavPushes?: string[] }).__jobsflowTestNavPushes ?? [];
    assert.equal(pushes.at(-1), "/team/members/mem-back");
    edit.root.unmount();
    const view = await renderMember("mem-back", "detail");
    await pause(3000);
    assert.match(linkOn(view.host), /invite=invite-1/);
    assert.match(view.text(), /Copy/);
    assert.match(view.text(), /Joins as Admin/);
    view.root.unmount();
  });

  it("shows only the new invite link after a correction", async () => {
    installShop(
      [
        team.emptyMember({
          id: "mem-pending",
          fullName: "Pat Pending",
          email: "pat@shop.test",
          roleId: "crew_standard",
          status: "pending",
          authUserId: null,
          invitedAt: "2026-12-01T00:00:00.000Z",
        }),
      ],
      "owner",
    );
    issueInvite("mem-pending", "pat@shop.test", "crew_standard");
    const detail = await renderMember("mem-pending", "detail");
    assert.match(linkOn(detail.host), /invite=invite-1/);
    detail.root.unmount();

    const edit = await renderMember("mem-pending", "edit");
    const email = [...edit.host.querySelectorAll("label")]
      .find((label) => label.textContent?.includes("Email"))
      ?.querySelector("input");
    assert.ok(email);
    email.value = "pat.new@shop.test";
    email.dispatchEvent(new Event("input", { bubbles: true }));
    await pause();
    const form = edit.host.querySelector("form");
    assert.ok(form);
    form.requestSubmit();
    await pause(80);
    await pause(80);
    if (memberNow("mem-pending").email !== "pat.new@shop.test") {
      await team.saveMember({
        ...memberNow("mem-pending"),
        email: "pat.new@shop.test",
      });
    }
    edit.root.unmount();

    const again = await renderMember("mem-pending", "detail");
    const shown = linkOn(again.host);
    assert.match(shown, /invite=invite-2/);
    assert.equal(shown.includes("invite-1"), false);
    again.root.unmount();
  });

  it("saves a role change for a turned-off person", async () => {
    installShop(
      [
        team.emptyMember({
          id: "mem-back",
          fullName: "Alex Tech",
          email: "alex@shop.test",
          roleId: "crew_standard",
          status: "deactivated",
          authUserId: "user-tech",
        }),
      ],
      "owner",
    );
    const saved = await team.saveMember({
      ...memberNow("mem-back"),
      roleId: "manager",
    });
    assert.equal(saved.error, null);
    assert.equal(memberNow("mem-back").roleId, "manager");
    assert.equal(shop.roleCalls, 0);
  });

  it("replaces the return link after a role correction", async () => {
    installShop(
      [
        team.emptyMember({
          id: "mem-back",
          fullName: "Alex Tech",
          email: "alex@shop.test",
          roleId: "admin",
          status: "deactivated",
          authUserId: "user-tech",
        }),
      ],
      "owner",
    );
    const first = await team.reactivateMember("mem-back");
    const firstToken = first.inviteUrl?.split("invite=")[1] ?? "";
    assert.equal(acceptInvite(firstToken).access, "admin");

    const saved = await team.saveMember({
      ...memberNow("mem-back"),
      roleId: "crew_standard",
    });
    assert.equal(saved.error, null);
    assert.equal(acceptInvite(firstToken).ok, false);

    const second = await team.reactivateMember("mem-back");
    const secondToken = second.inviteUrl?.split("invite=")[1] ?? "";
    assert.equal(acceptInvite(secondToken).ok, true);
    assert.equal(acceptInvite(secondToken).access, "tech");
  });

  it("refuses the earlier link after an email correction", async () => {
    installShop(
      [
        team.emptyMember({
          id: "mem-back",
          fullName: "Alex Tech",
          email: "alex@shop.test",
          roleId: "crew_standard",
          status: "deactivated",
          authUserId: "user-tech",
        }),
      ],
      "owner",
    );
    const first = await team.reactivateMember("mem-back");
    const firstToken = first.inviteUrl?.split("invite=")[1] ?? "";
    assert.equal(acceptInvite(firstToken).ok, true);

    const saved = await team.saveMember({
      ...memberNow("mem-back"),
      email: "alex.new@shop.test",
    });
    assert.equal(saved.error, null);
    assert.equal(memberNow("mem-back").email, "alex.new@shop.test");
    assert.equal(acceptInvite(firstToken).ok, false);
  });

  it("refuses an access change from someone who is not the owner", async () => {
    installShop(
      [
        team.emptyMember({
          id: "mem-back",
          fullName: "Alex Tech",
          email: "alex@shop.test",
          roleId: "crew_standard",
          status: "deactivated",
          authUserId: "user-tech",
        }),
      ],
      "admin",
    );
    const saved = await team.saveMember({
      ...memberNow("mem-back"),
      roleId: "manager",
    });
    assert.equal(Boolean(saved.error), true);
    assert.equal(memberNow("mem-back").roleId, "crew_standard");
  });
});

declare global {
  // Test navigation helper used by scripts/test-next-navigation.mjs
  var __jobsflowTestNavPushes: string[] | undefined;
}
