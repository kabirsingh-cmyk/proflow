import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { register } from "node:module";
import { after, afterEach, beforeEach, describe, it } from "node:test";
import { Window } from "happy-dom";
import {
  ensureWorkspace,
  getWorkspaceState,
  resetWorkspace,
} from "./workspace/store.ts";

register(new URL("../../scripts/test-next-hooks.mjs", import.meta.url));

const root = new URL("../../", import.meta.url);

function readRepo(rel: string): string {
  return readFileSync(new URL(rel, root), "utf8");
}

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

function installBrowser() {
  browserWindow = new Window({ url: "http://localhost/" });
  const scope = globalThis as typeof globalThis & Record<string, unknown>;
  scope.window = browserWindow;
  scope.document = browserWindow.document;
  scope.Event = browserWindow.Event;
  scope.KeyboardEvent = browserWindow.KeyboardEvent;
  scope.CustomEvent = browserWindow.CustomEvent;
  Object.defineProperty(browserWindow.navigator, "onLine", {
    configurable: true,
    value: true,
  });
  scope.localStorage = browserWindow.localStorage;
  scope.sessionStorage = browserWindow.sessionStorage;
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

after(() => {
  setImmediate(() => process.exit(process.exitCode ?? 0));
});

describe("hidden Ask JobsFlow", () => {
  const previousUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const previousKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  beforeEach(() => {
    installBrowser();
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    resetWorkspace();
  });

  afterEach(async () => {
    for (const mounted of mountedRoots.splice(0)) mounted.unmount();
    resetWorkspace();
    await browserWindow?.happyDOM.close();
    browserWindow = null;
    if (previousUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = previousUrl;
    if (previousKey === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    else process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = previousKey;
  });

  it("keeps Ask code and the ask API while the shell stays intact", () => {
    assert.equal(existsSync(new URL("src/components/ask/AskJobsFlow.tsx", root)), true);
    assert.equal(existsSync(new URL("src/app/api/ai/ask/route.ts", root)), true);
    assert.match(readRepo("src/components/ask/AskJobsFlow.tsx"), /export function AskJobsFlow/);
    assert.match(readRepo("src/app/api/ai/ask/route.ts"), /runAskJobsFlow/);
    assert.match(readRepo("src/app/ask/page.tsx"), /redirect\("\/"\)/);
    assert.match(readRepo("src/components/AppShell.tsx"), /ScreenDataGate/);
    assert.match(readRepo("src/components/AppShell.tsx"), /aria-label="Primary"/);
    assert.doesNotMatch(readRepo("src/components/AppShell.tsx"), /AskJobsFlow/);
    assert.doesNotMatch(readRepo("src/components/AppShell.tsx"), /jobsflow:ask-open/);
    assert.doesNotMatch(readRepo("src/components/AppShell.tsx"), /Search or jump to/);
  });

  it("does not render Ask in the signed-in shell", async () => {
    await ensureWorkspace({ force: true });
    assert.equal(getWorkspaceState().ready, true);
    assert.equal(getWorkspaceState().membershipRole, "owner");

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
    const shellRoot = createRoot(host);
    mountedRoots.push(shellRoot);
    shellRoot.render(
      React.createElement(AppShell, null, React.createElement("div", null, "home-page")),
    );

    await waitFor(
      () =>
        Boolean(host.querySelector(".app-shell")) &&
        (host.textContent ?? "").includes("Dashboard") &&
        (host.textContent ?? "").includes("home-page"),
      "signed-in shell did not render the menu",
    );

    const text = host.textContent ?? "";
    assert.match(text, /Dashboard/);
    assert.match(text, /Jobs/);
    assert.match(text, /Schedule/);
    assert.match(text, /Settings/);
    assert.equal(host.querySelector(".ask-jobsflow-trigger"), null);
    assert.equal(host.querySelector("#ask-jobsflow-panel"), null);
    assert.equal(host.querySelector(".sidebar-search"), null);
    assert.doesNotMatch(text, /Ask JobsFlow/);
    assert.doesNotMatch(text, /Search or jump to/);
    assert.equal(
      [...host.querySelectorAll("button")].some(
        (button) => (button.textContent ?? "").trim() === "Ask",
      ),
      false,
    );

    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: "k", metaKey: true, bubbles: true }),
    );
    window.dispatchEvent(new Event("jobsflow:ask-open"));
    await sleep(50);
    assert.equal(host.querySelector("#ask-jobsflow-panel"), null);
    assert.equal(host.querySelector(".ask-jobsflow-layer"), null);
  });
});
