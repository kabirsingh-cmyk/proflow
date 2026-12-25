import assert from "node:assert/strict";
import { register } from "node:module";
import { after, afterEach, beforeEach, describe, it } from "node:test";
import { Window } from "happy-dom";
import {
  INVITE_TOKEN_KEY,
  stashInviteToken,
} from "./auth/pending-signup.ts";
import {
  ensureWorkspace,
  getWorkspaceState,
  resetWorkspace,
  setWorkspaceClientForTests,
} from "./workspace/store.ts";

register(new URL("../../scripts/test-next-hooks.mjs", import.meta.url));
register(new URL("./invite-signin-hooks.mjs", import.meta.url));

type InviteRecord = {
  token: string;
  email: string;
  role: string;
  orgId: string;
  orgName: string;
  expired?: boolean;
  revoked?: boolean;
  accepted?: boolean;
};

type ShopUser = {
  id: string;
  email: string;
  password: string;
  user_metadata: Record<string, unknown>;
  orgId: string | null;
  role: string | null;
};

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitFor(check: () => boolean, label: string, timeout = 4000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    if (check()) return;
    await sleep(20);
  }
  assert.fail(label);
}

let browserWindow: (Window & { happyDOM: { close: () => Promise<void> } }) | null =
  null;
const mountedRoots: Array<{ unmount: () => void }> = [];

function installBrowser(url = "http://localhost/login") {
  browserWindow = new Window({ url });
  const scope = globalThis as typeof globalThis & Record<string, unknown>;
  scope.window = browserWindow;
  scope.document = browserWindow.document;
  scope.Event = browserWindow.Event;
  scope.CustomEvent = browserWindow.CustomEvent;
  scope.HTMLElement = browserWindow.HTMLElement;
  scope.HTMLInputElement = browserWindow.HTMLInputElement;
  scope.Node = browserWindow.Node;
  scope.MutationObserver = browserWindow.MutationObserver;
  scope.getComputedStyle = browserWindow.getComputedStyle.bind(browserWindow);
  scope.requestAnimationFrame = (callback: FrameRequestCallback) =>
    setTimeout(() => callback(Date.now()), 0) as unknown as number;
  scope.cancelAnimationFrame = (id: number) => clearTimeout(id);
  Object.defineProperty(browserWindow.navigator, "onLine", {
    configurable: true,
    value: true,
  });
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: browserWindow.navigator,
  });
  scope.localStorage = browserWindow.localStorage;
  scope.sessionStorage = browserWindow.sessionStorage;
  scope.location = browserWindow.location;
}

function setReactInput(element: HTMLInputElement, value: string) {
  const proto = Object.getOwnPropertyDescriptor(
    window.HTMLInputElement.prototype,
    "value",
  );
  proto?.set?.call(element, value);
  element.dispatchEvent(new Event("input", { bubbles: true }));
  element.dispatchEvent(new Event("change", { bubbles: true }));
}

function createInviteShop(options: {
  users: ShopUser[];
  invites: InviteRecord[];
  signedInUserId?: string | null;
}) {
  const users = options.users.map((user) => ({
    ...user,
    user_metadata: { ...user.user_metadata },
  }));
  const invites = options.invites.map((invite) => ({ ...invite }));
  const bootstrapCalls: string[] = [];
  const joinCalls: string[] = [];
  let signedInUserId = options.signedInUserId ?? null;
  let metadataClearFails = false;

  function currentUser() {
    return users.find((user) => user.id === signedInUserId) ?? null;
  }

  function inviteByToken(token: string) {
    return invites.find((invite) => invite.token === token) ?? null;
  }

  function acceptInvite(token: string) {
    const user = currentUser();
    if (!user) return { organizationId: null, error: "Sign in to join a workspace." };
    const invite = inviteByToken(token);
    joinCalls.push(token);
    if (!invite) return { organizationId: null, error: "Invite not found" };
    if (invite.revoked) return { organizationId: null, error: "Invite was revoked" };
    if (invite.accepted) return { organizationId: null, error: "Invite already used" };
    if (invite.expired) return { organizationId: null, error: "Invite expired" };
    if (user.email.toLowerCase() !== invite.email.toLowerCase()) {
      return {
        organizationId: null,
        error: `Sign in with the invited email (${invite.email})`,
      };
    }
    if (user.orgId && user.orgId !== invite.orgId) {
      return {
        organizationId: null,
        error: "Already a member of another workspace",
      };
    }
    user.orgId = invite.orgId;
    user.role = invite.role;
    invite.accepted = true;
    return { organizationId: invite.orgId, error: null };
  }

  function from(table: string) {
    const filters: Array<[string, string]> = [];
    let selected = "*";
    const builder: Record<string, unknown> = {};
    const chain = () => builder;
    builder.select = (columns?: string) => {
      selected = columns ?? "*";
      return builder;
    };
    builder.eq = (column: string, value: string) => {
      filters.push([column, String(value)]);
      return builder;
    };
    builder.in = chain;
    builder.gte = chain;
    builder.lte = chain;
    builder.or = chain;
    builder.order = chain;
    builder.limit = chain;
    const execute = (maybeSingle: boolean) => {
      const user = currentUser();
      if (table === "organization_members") {
        if (!user?.orgId) return { data: null, error: null };
        if (selected === "role") {
          return { data: { role: user.role }, error: null };
        }
        return {
          data: { organization_id: user.orgId, role: user.role },
          error: null,
        };
      }
      if (table === "organizations") {
        const orgId =
          filters.find(([column]) => column === "id")?.[1] ?? user?.orgId;
        const invite = invites.find((item) => item.orgId === orgId);
        const owner = users.find((item) => item.orgId === orgId);
        return {
          data: {
            id: orgId,
            name: invite?.orgName ?? (owner ? "Owner Shop" : "Jobsflow workspace"),
            slug: orgId === "org-owner" ? "owner-shop" : "invite-shop",
            settings: {
              businessName: invite?.orgName ?? "Owner Shop",
              onboardingComplete: true,
            },
            seeded_at: "2026-12-01T00:00:00.000Z",
          },
          error: null,
        };
      }
      return { data: maybeSingle ? null : [], error: null };
    };
    builder.maybeSingle = async () => execute(true);
    builder.then = (
      resolve: (value: { data: unknown; error: null }) => unknown,
      reject?: (reason: unknown) => unknown,
    ) => Promise.resolve(execute(false)).then(resolve, reject);
    return builder;
  }

  const client = {
    auth: {
      getSession: async () => {
        const hash = String(
          (globalThis as { location?: { hash?: string } }).location?.hash ?? "",
        );
        if (hash.includes("access_token") || hash.includes("error=")) {
          return {
            data: { session: null },
            error: { message: "Not a valid PKCE flow url." },
          };
        }
        const user = currentUser();
        return {
          data: {
            session: user
              ? {
                  user: {
                    id: user.id,
                    email: user.email,
                    user_metadata: { ...user.user_metadata },
                  },
                }
              : null,
          },
          error: null,
        };
      },
      signInWithPassword: async ({
        email,
        password,
      }: {
        email: string;
        password: string;
      }) => {
        const user = users.find(
          (item) =>
            item.email.toLowerCase() === email.trim().toLowerCase() &&
            item.password === password,
        );
        if (!user) {
          return { data: { session: null }, error: { message: "Invalid login" } };
        }
        signedInUserId = user.id;
        return {
          data: {
            session: {
              user: {
                id: user.id,
                email: user.email,
                user_metadata: { ...user.user_metadata },
              },
            },
          },
          error: null,
        };
      },
      updateUser: async ({ data }: { data: Record<string, unknown> }) => {
        const user = currentUser();
        if (!user) {
          return { data: { user: null }, error: { message: "Not signed in" } };
        }
        if (metadataClearFails && data.invite_token === null) {
          return {
            data: { user: null },
            error: { message: "Could not update user" },
          };
        }
        user.user_metadata = { ...user.user_metadata, ...data };
        return {
          data: {
            user: {
              id: user.id,
              email: user.email,
              user_metadata: { ...user.user_metadata },
            },
          },
          error: null,
        };
      },
      mfa: {
        getAuthenticatorAssuranceLevel: async () => ({
          data: { currentLevel: "aal1", nextLevel: "aal1" },
          error: null,
        }),
      },
    },
    rpc: async (name: string, args?: Record<string, unknown>) => {
      if (name === "god_active_support_session") return { data: [], error: null };
      if (name === "org_quickbooks_connected") return { data: false, error: null };
      if (name === "get_my_portal_links") return { data: [], error: null };
      if (name === "get_organization_invite") {
        const invite = inviteByToken(String(args?.invite_token ?? ""));
        if (!invite || invite.expired || invite.revoked || invite.accepted) {
          return { data: null, error: { message: "Invite not found or expired" } };
        }
        return {
          data: [
            {
              email: invite.email,
              full_name: "Invited Person",
              membership_role: invite.role,
              organization_name: invite.orgName,
              organization_slug: "invite-shop",
            },
          ],
          error: null,
        };
      }
      if (name === "bootstrap_organization") {
        bootstrapCalls.push(String(args?.org_name ?? "Jobsflow workspace"));
        const user = currentUser();
        if (!user) return { data: null, error: { message: "Not signed in" } };
        user.orgId = "org-bootstrap";
        user.role = "owner";
        return { data: "org-bootstrap", error: null };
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
    client,
    users,
    invites,
    bootstrapCalls,
    joinCalls,
    acceptInvite,
    setMetadataClearFails(next: boolean) {
      metadataClearFails = next;
    },
    signIn(userId: string | null) {
      signedInUserId = userId;
    },
  };
}

type Shop = ReturnType<typeof createInviteShop>;

function installJoinFetch(shop: Shop) {
  const scope = globalThis as typeof globalThis & {
    fetch: typeof fetch;
  };
  scope.fetch = async (input, init) => {
    const url = String(input);
    if (url.includes("/api/team/join")) {
      const body = JSON.parse(String(init?.body ?? "{}")) as {
        inviteToken?: string;
      };
      const accepted = shop.acceptInvite(body.inviteToken ?? "");
      if (accepted.error || !accepted.organizationId) {
        return new Response(
          JSON.stringify({ ok: false, error: accepted.error }),
          { status: 400, headers: { "content-type": "application/json" } },
        );
      }
      return new Response(
        JSON.stringify({ ok: true, organizationId: accepted.organizationId }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    return new Response(JSON.stringify({ pastDue: false, readOnly: false }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };
}

async function mountAuthForm(mode: "login" | "signup", search = "") {
  (globalThis as { __jobsflowTestNav?: unknown }).__jobsflowTestNav = {
    pathname: mode === "login" ? "/login" : "/signup",
    search,
    params: {},
  };
  (globalThis as { __jobsflowTestNavReplaces?: string[] }).__jobsflowTestNavReplaces =
    [];
  const React = await import("react");
  const { createRoot } = await import("react-dom/client");
  const { AuthForm } = await import("../components/auth/AuthForm.tsx");
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  mountedRoots.push(root);
  root.render(React.createElement(AuthForm, { mode }));
  await waitFor(
    () => Boolean(host.querySelector("form.auth-form")),
    "auth form did not render",
  );
  return host;
}

async function submitLogin(host: HTMLElement, email: string, password: string) {
  const emailInput = host.querySelector(
    'input[type="email"]',
  ) as HTMLInputElement | null;
  const passwordInput = host.querySelector(
    "#auth-password",
  ) as HTMLInputElement | null;
  const form = host.querySelector("form.auth-form") as HTMLFormElement | null;
  assert.ok(emailInput && passwordInput && form, "login fields missing");
  setReactInput(emailInput, email);
  setReactInput(passwordInput, password);
  form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
}

async function mountConfirmPage(search: string, hash: string) {
  (globalThis as { __jobsflowTestNav?: unknown }).__jobsflowTestNav = {
    pathname: "/auth/confirm",
    search,
    params: {},
  };
  (globalThis as { __jobsflowTestNavReplaces?: string[] }).__jobsflowTestNavReplaces =
    [];
  if (browserWindow) {
    browserWindow.location.hash = hash;
  }
  const React = await import("react");
  const { createRoot } = await import("react-dom/client");
  const ConfirmPage = (await import("../app/auth/confirm/page.tsx")).default;
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  mountedRoots.push(root);
  root.render(React.createElement(ConfirmPage));
  return host;
}

after(() => {
  setImmediate(() => process.exit(process.exitCode ?? 0));
});

describe("invite sign-in", () => {
  const previousUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const previousKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  beforeEach(() => {
    installBrowser();
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-test-key";
    resetWorkspace();
    (globalThis as { __jobsflowTestAuthClient?: unknown }).__jobsflowTestAuthClient =
      null;
  });

  afterEach(async () => {
    for (const root of mountedRoots.splice(0)) root.unmount();
    resetWorkspace();
    setWorkspaceClientForTests(null);
    (globalThis as { __jobsflowTestAuthClient?: unknown }).__jobsflowTestAuthClient =
      null;
    await browserWindow?.happyDOM.close();
    browserWindow = null;
    if (previousUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = previousUrl;
    if (previousKey === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    else process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = previousKey;
  });

  it("lets an invited tech accept, then reload twice", async () => {
    const shop = createInviteShop({
      signedInUserId: "user-tech",
      users: [
        {
          id: "user-tech",
          email: "tech@shop.test",
          password: "secret1",
          user_metadata: { invite_token: "invite-tech" },
          orgId: null,
          role: null,
        },
      ],
      invites: [
        {
          token: "invite-tech",
          email: "tech@shop.test",
          role: "tech",
          orgId: "org-invite",
          orgName: "Invite Shop",
        },
      ],
    });
    installJoinFetch(shop);
    setWorkspaceClientForTests(shop.client as never);
    stashInviteToken("invite-tech");

    const accepted = await ensureWorkspace({
      force: true,
      preferInviteToken: "invite-tech",
      requireJoin: true,
    });
    assert.equal(accepted.error, null);
    assert.equal(accepted.ready, true);
    assert.equal(accepted.orgId, "org-invite");
    assert.equal(accepted.membershipRole, "tech");

    resetWorkspace();
    const firstReload = await ensureWorkspace({ force: true });
    assert.equal(firstReload.error, null);
    assert.equal(firstReload.ready, true);
    assert.equal(firstReload.orgId, "org-invite");
    assert.equal(firstReload.membershipRole, "tech");

    resetWorkspace();
    const secondReload = await ensureWorkspace({ force: true });
    assert.equal(secondReload.error, null);
    assert.equal(secondReload.ready, true);
    assert.equal(secondReload.orgId, "org-invite");
    assert.equal(shop.bootstrapCalls.length, 0);
  });

  it("lets an owner sign in at /login with someone else's stored invite", async () => {
    const shop = createInviteShop({
      users: [
        {
          id: "user-owner",
          email: "owner@shop.test",
          password: "secret1",
          user_metadata: {},
          orgId: "org-owner",
          role: "owner",
        },
      ],
      invites: [
        {
          token: "invite-other",
          email: "tech@other.test",
          role: "tech",
          orgId: "org-other",
          orgName: "Other Shop",
        },
      ],
    });
    installJoinFetch(shop);
    setWorkspaceClientForTests(shop.client as never);
    (globalThis as { __jobsflowTestAuthClient?: unknown }).__jobsflowTestAuthClient =
      shop.client;
    stashInviteToken("invite-other");

    const host = await mountAuthForm("login");
    await submitLogin(host, "owner@shop.test", "secret1");
    await waitFor(
      () =>
        getWorkspaceState().ready === true &&
        getWorkspaceState().orgId === "org-owner",
      "owner workspace did not load after sign-in with a leftover invite",
    );
    assert.equal(getWorkspaceState().error, null);
    assert.equal(getWorkspaceState().membershipRole, "owner");
    assert.equal(window.localStorage.getItem(INVITE_TOKEN_KEY), null);
    assert.equal(shop.bootstrapCalls.length, 0);
    assert.doesNotMatch(host.textContent ?? "", /invited to Other Shop/i);
    assert.doesNotMatch(
      host.querySelector(".auth-error")?.textContent ?? "",
      /invite/i,
    );
  });

  it("lets the same owner sign in via /login?invite= and shows why the invite failed", async () => {
    const shop = createInviteShop({
      users: [
        {
          id: "user-owner",
          email: "owner@shop.test",
          password: "secret1",
          user_metadata: {},
          orgId: "org-owner",
          role: "owner",
        },
      ],
      invites: [
        {
          token: "invite-other",
          email: "tech@other.test",
          role: "tech",
          orgId: "org-other",
          orgName: "Other Shop",
        },
      ],
    });
    installJoinFetch(shop);
    setWorkspaceClientForTests(shop.client as never);
    (globalThis as { __jobsflowTestAuthClient?: unknown }).__jobsflowTestAuthClient =
      shop.client;

    const host = await mountAuthForm("login", "invite=invite-other");
    await waitFor(
      () => (host.textContent ?? "").includes("Other Shop"),
      "invite banner did not load",
    );
    await submitLogin(host, "owner@shop.test", "secret1");
    await waitFor(
      () =>
        getWorkspaceState().ready === true &&
        getWorkspaceState().orgId === "org-owner" &&
        /Sign in with the invited email/i.test(host.textContent ?? ""),
      "owner workspace did not load after a failed invite URL",
    );
    assert.equal(getWorkspaceState().membershipRole, "owner");
    assert.equal(shop.bootstrapCalls.length, 0);
    assert.match(host.textContent ?? "", /Sign in with the invited email/i);
  });

  it("does not create a workspace for a new user with an expired invite", async () => {
    const shop = createInviteShop({
      signedInUserId: "user-new",
      users: [
        {
          id: "user-new",
          email: "new@shop.test",
          password: "secret1",
          user_metadata: { invite_token: "invite-expired" },
          orgId: null,
          role: null,
        },
      ],
      invites: [
        {
          token: "invite-expired",
          email: "new@shop.test",
          role: "tech",
          orgId: "org-invite",
          orgName: "Invite Shop",
          expired: true,
        },
      ],
    });
    installJoinFetch(shop);
    setWorkspaceClientForTests(shop.client as never);
    stashInviteToken("invite-expired");

    const workspace = await ensureWorkspace({
      force: true,
      preferInviteToken: "invite-expired",
      requireJoin: true,
    });
    assert.equal(workspace.ready, false);
    assert.match(workspace.error ?? "", /expired/i);
    assert.equal(workspace.orgId, null);
    assert.equal(shop.bootstrapCalls.length, 0);

    // The next page load must not turn the invited person into an owner.
    for (let load = 0; load < 2; load += 1) {
      resetWorkspace();
      const reloaded = await ensureWorkspace({ force: true });
      assert.equal(reloaded.ready, false);
      assert.match(reloaded.error ?? "", /expired/i);
      assert.equal(reloaded.orgId, null);
    }
    assert.equal(shop.bootstrapCalls.length, 0);

    // A fresh invite still works.
    shop.invites.push({
      token: "invite-fresh",
      email: "new@shop.test",
      role: "tech",
      orgId: "org-invite",
      orgName: "Invite Shop",
    });
    resetWorkspace();
    const joined = await ensureWorkspace({
      force: true,
      preferInviteToken: "invite-fresh",
      requireJoin: true,
    });
    assert.equal(joined.error, null);
    assert.equal(joined.orgId, "org-invite");
    assert.equal(joined.membershipRole, "tech");
    assert.equal(shop.bootstrapCalls.length, 0);
    assert.equal(window.localStorage.getItem(INVITE_TOKEN_KEY), null);
    assert.equal(shop.users[0].user_metadata.invite_token, null);
  });

  it("keeps a good invite when the server fails, and joins on the next load", async () => {
    const shop = createInviteShop({
      signedInUserId: "user-new",
      users: [
        {
          id: "user-new",
          email: "new@shop.test",
          password: "secret1",
          user_metadata: { invite_token: "invite-good" },
          orgId: null,
          role: null,
        },
      ],
      invites: [
        {
          token: "invite-good",
          email: "new@shop.test",
          role: "tech",
          orgId: "org-invite",
          orgName: "Invite Shop",
        },
      ],
    });
    installJoinFetch(shop);
    setWorkspaceClientForTests(shop.client as never);
    const working = globalThis.fetch;
    globalThis.fetch = (async (input, init) =>
      String(input).includes("/api/team/join")
        ? new Response("{}", { status: 500 })
        : working(input, init)) as typeof fetch;

    const failed = await ensureWorkspace({
      force: true,
      preferInviteToken: "invite-good",
      requireJoin: true,
    });
    assert.equal(failed.ready, false);
    assert.equal(failed.orgId, null);

    globalThis.fetch = working;
    resetWorkspace();
    const reloaded = await ensureWorkspace({ force: true });
    assert.equal(reloaded.error, null);
    assert.equal(reloaded.orgId, "org-invite");
    assert.equal(reloaded.membershipRole, "tech");
    assert.equal(shop.bootstrapCalls.length, 0);
  });

  it("does not create a workspace after a dead invite link opened while signed in", async () => {
    const shop = createInviteShop({
      signedInUserId: "user-new",
      users: [
        {
          id: "user-new",
          email: "new@shop.test",
          password: "secret1",
          user_metadata: {},
          orgId: null,
          role: null,
        },
      ],
      invites: [
        {
          token: "invite-dead",
          email: "new@shop.test",
          role: "tech",
          orgId: "org-invite",
          orgName: "Invite Shop",
          revoked: true,
        },
      ],
    });
    installJoinFetch(shop);
    setWorkspaceClientForTests(shop.client as never);
    const opened = await ensureWorkspace({
      force: true,
      preferInviteToken: "invite-dead",
      requireJoin: true,
    });
    assert.match(opened.error ?? "", /revoked/i);
    resetWorkspace();
    const reloaded = await ensureWorkspace({ force: true });
    assert.match(reloaded.error ?? "", /revoked/i);
    assert.equal(reloaded.orgId, null);
    assert.equal(shop.bootstrapCalls.length, 0);

    // Signing out clears this browser; another device never had the invite.
    window.localStorage.clear();
    resetWorkspace();
    const otherDevice = await ensureWorkspace({ force: true });
    assert.match(otherDevice.error ?? "", /revoked/i);
    assert.equal(otherDevice.orgId, null);
    assert.equal(shop.bootstrapCalls.length, 0);

    // A fresh invite replaces the dead one everywhere.
    shop.invites.push({
      token: "invite-fresh",
      email: "new@shop.test",
      role: "tech",
      orgId: "org-invite",
      orgName: "Invite Shop",
    });
    resetWorkspace();
    const joined = await ensureWorkspace({
      force: true,
      preferInviteToken: "invite-fresh",
      requireJoin: true,
    });
    assert.equal(joined.error, null);
    assert.equal(joined.membershipRole, "tech");
    assert.equal(shop.users[0].user_metadata.invite_token, null);
  });

  it("joins a valid invite with the invited role", async () => {
    const shop = createInviteShop({
      signedInUserId: "user-tech",
      users: [
        {
          id: "user-tech",
          email: "tech@shop.test",
          password: "secret1",
          user_metadata: {},
          orgId: null,
          role: null,
        },
      ],
      invites: [
        {
          token: "invite-tech",
          email: "tech@shop.test",
          role: "tech",
          orgId: "org-invite",
          orgName: "Invite Shop",
        },
      ],
    });
    installJoinFetch(shop);
    setWorkspaceClientForTests(shop.client as never);

    const workspace = await ensureWorkspace({
      force: true,
      preferInviteToken: "invite-tech",
      requireJoin: true,
    });
    assert.equal(workspace.error, null);
    assert.equal(workspace.ready, true);
    assert.equal(workspace.orgId, "org-invite");
    assert.equal(workspace.membershipRole, "tech");
    assert.equal(shop.bootstrapCalls.length, 0);
    assert.deepEqual(shop.joinCalls, ["invite-tech"]);
  });

  it("sends a resent confirmation success hash to sign-in and keeps the invite", async () => {
    installBrowser(
      "http://localhost/auth/confirm?next=%2Fsignup%3Finvite%3Dinvite-tech#access_token=tok&expires_in=3600&refresh_token=ref&token_type=bearer&type=signup",
    );
    const shop = createInviteShop({ users: [], invites: [] });
    (globalThis as { __jobsflowTestAuthClient?: unknown }).__jobsflowTestAuthClient =
      shop.client;

    await mountConfirmPage("next=%2Fsignup%3Finvite%3Dinvite-tech", "#access_token=tok&expires_in=3600&refresh_token=ref&token_type=bearer&type=signup");
    await waitFor(
      () =>
        ((globalThis as { __jobsflowTestNavReplaces?: string[] })
          .__jobsflowTestNavReplaces ?? []).length > 0,
      "confirm page did not redirect after a success hash",
    );
    const target =
      ((globalThis as { __jobsflowTestNavReplaces?: string[] })
        .__jobsflowTestNavReplaces ?? [])[0] ?? "";
    assert.match(target, /^\/login\?/);
    assert.match(target, /invite=invite-tech/);
    assert.match(
      decodeURIComponent(target),
      /Email confirmed\. Sign in to continue\./,
    );
    assert.equal(window.location.hash, "");
    await sleep(80);
    const replaces =
      (globalThis as { __jobsflowTestNavReplaces?: string[] })
        .__jobsflowTestNavReplaces ?? [];
    assert.equal(
      replaces.some((path) => path.includes("error=confirm")),
      false,
    );
    const session = await shop.client.auth.getSession();
    assert.equal(session.data.session, null);
  });

  it("says a confirmation error hash expired and offers resend", async () => {
    installBrowser(
      "http://localhost/auth/confirm?next=%2Fsignup%3Finvite%3Dinvite-tech#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired",
    );
    const shop = createInviteShop({ users: [], invites: [] });
    (globalThis as { __jobsflowTestAuthClient?: unknown }).__jobsflowTestAuthClient =
      shop.client;

    const host = await mountConfirmPage(
      "next=%2Fsignup%3Finvite%3Dinvite-tech",
      "#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired",
    );
    await waitFor(
      () => /expired/i.test(host.textContent ?? ""),
      "confirm page did not say the link expired",
    );
    assert.match(host.textContent ?? "", /resend/i);
    await sleep(80);
    const replaces =
      (globalThis as { __jobsflowTestNavReplaces?: string[] })
        .__jobsflowTestNavReplaces ?? [];
    assert.equal(
      replaces.some((path) => path.includes("error=confirm")),
      false,
    );
    assert.match(host.textContent ?? "", /expired/i);
    const session = await shop.client.auth.getSession();
    assert.equal(session.data.session, null);
  });
});
