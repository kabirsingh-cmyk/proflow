import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import vm from "node:vm";

const source = readFileSync(
  new URL("../../public/visit-offline-sw.js", import.meta.url),
  "utf8",
);
const registerSource = readFileSync(
  new URL("../components/schedule/VisitOfflineRegister.tsx", import.meta.url),
  "utf8",
);

const ORIGIN = "https://app.test";

function loadVisitShell() {
  const match = source.match(/function isVisitShell\(url\) \{[\s\S]*?\n\}/);
  assert.ok(match);
  return new Function(`${match[0]}; return isVisitShell;`)() as (url: {
    pathname: string;
  }) => boolean;
}

type FakeRequest = {
  method: string;
  mode: string;
  url: string;
  headers: { get(name: string): string | null };
};

function fakeRequest(
  path: string,
  init: { mode?: string; headers?: Record<string, string> } = {},
): FakeRequest {
  const headers = new Headers(init.headers);
  return {
    method: "GET",
    mode: init.mode ?? "navigate",
    url: new URL(path, ORIGIN).href,
    headers: {
      get(name: string) {
        return headers.get(name);
      },
    },
  };
}

function htmlPage(label: string, scriptPath: string): string {
  return `<!doctype html><html><body>${label}<script src="${scriptPath}"></script></body></html>`;
}

function pageResponse(body: string, init: { redirected?: boolean; status?: number } = {}) {
  const response = new Response(body, {
    status: init.status ?? 200,
    headers: { "content-type": "text/html" },
  });
  if (init.redirected) {
    Object.defineProperty(response, "redirected", { value: true });
  }
  return response;
}

class MemoryCache {
  store = new Map<string, Response>();

  private key(request: FakeRequest | string): string {
    const href = typeof request === "string" ? new URL(request, ORIGIN).href : request.url;
    return href;
  }

  async put(request: FakeRequest | string, response: Response) {
    this.store.set(this.key(request), response.clone());
  }

  async match(request: FakeRequest | string) {
    const hit = this.store.get(this.key(request));
    return hit ? hit.clone() : undefined;
  }

  async keys() {
    return [...this.store.keys()].map((url) => fakeRequest(url));
  }

  async delete(request: FakeRequest | string) {
    return this.store.delete(this.key(request));
  }
}

class MemoryCaches {
  caches = new Map<string, MemoryCache>();

  async open(name: string) {
    let cache = this.caches.get(name);
    if (!cache) {
      cache = new MemoryCache();
      this.caches.set(name, cache);
    }
    return cache;
  }

  async keys() {
    return [...this.caches.keys()];
  }

  async delete(name: string) {
    return this.caches.delete(name);
  }

  async match(request: FakeRequest | string) {
    for (const cache of this.caches.values()) {
      const hit = await cache.match(request);
      if (hit) return hit;
    }
    return undefined;
  }
}

function loadWorker(fetchImpl: (request: FakeRequest | string) => Promise<Response>) {
  const listeners = new Map<string, (event: Record<string, unknown>) => void>();
  const caches = new MemoryCaches();
  const self = {
    location: { origin: ORIGIN },
    addEventListener(type: string, handler: (event: Record<string, unknown>) => void) {
      listeners.set(type, handler);
    },
    skipWaiting: async () => undefined,
    clients: { claim: async () => undefined },
  };
  vm.runInNewContext(source, {
    self,
    caches,
    fetch: fetchImpl,
    URL,
    Response,
    Headers,
    Promise,
    Error,
  });
  return { listeners, caches };
}

async function lifecycle(
  worker: ReturnType<typeof loadWorker>,
  type: "install" | "activate",
) {
  const pending: Promise<unknown>[] = [];
  worker.listeners.get(type)?.({
    waitUntil(promise: Promise<unknown>) {
      pending.push(promise);
    },
  });
  await Promise.all(pending);
}

async function sendMessage(worker: ReturnType<typeof loadWorker>, data: unknown) {
  const pending: Promise<unknown>[] = [];
  worker.listeners.get("message")?.({
    data,
    waitUntil(promise: Promise<unknown>) {
      pending.push(promise);
    },
  });
  await Promise.all(pending);
}

async function dispatchFetch(
  worker: ReturnType<typeof loadWorker>,
  request: FakeRequest,
): Promise<Response | null> {
  let responded: Promise<Response> | null = null;
  worker.listeners.get("fetch")?.({
    request,
    respondWith(promise: Promise<Response>) {
      responded = promise;
    },
  });
  if (!responded) return null;
  return responded;
}

function hrefOf(request: FakeRequest | string): string {
  return typeof request === "string" ? new URL(request, ORIGIN).href : request.url;
}

describe("visit offline shell paths", () => {
  it("caches job visits and old schedule visit links", () => {
    assert.match(source, /jobsflow-visit-offline-v5/);
    assert.doesNotMatch(source, /jobsflow-visit-offline-v4/);
    const isVisitShell = loadVisitShell();
    assert.equal(isVisitShell({ pathname: "/jobs/job-ortiz-broadway" }), true);
    assert.equal(isVisitShell({ pathname: "/jobs/job-ortiz-broadway/" }), true);
    assert.equal(isVisitShell({ pathname: "/schedule/job-ortiz-broadway" }), true);
    assert.equal(isVisitShell({ pathname: "/jobs" }), false);
    assert.equal(isVisitShell({ pathname: "/jobs/new" }), false);
    assert.equal(
      isVisitShell({ pathname: "/jobs/job-ortiz-broadway/edit" }),
      false,
    );
  });
});

describe("open the app with no signal", () => {
  it("opens saved pages with no signal", async () => {
    const jobPath = "/jobs/job-today-stop";
    const pages = new Map<string, string>([
      [`${ORIGIN}/`, htmlPage("Dashboard", "/_next/static/chunks/dash.js")],
      [`${ORIGIN}/jobs`, htmlPage("Jobs", "/_next/static/chunks/jobs.js")],
      [`${ORIGIN}${jobPath}`, htmlPage("Today stop", "/_next/static/chunks/job.js")],
      [`${ORIGIN}/_next/static/chunks/dash.js`, "window.dash=1"],
      [`${ORIGIN}/_next/static/chunks/jobs.js`, "window.jobs=1"],
      [`${ORIGIN}/_next/static/chunks/job.js`, "window.job=1"],
    ]);
    let online = true;
    const worker = loadWorker(async (request) => {
      if (!online) throw new Error("offline");
      const href = hrefOf(request);
      const body = pages.get(href) ?? pages.get(href.split("?")[0] ?? href);
      if (!body) return new Response("missing", { status: 404 });
      const type = href.includes("/_next/static/")
        ? "application/javascript"
        : "text/html";
      return new Response(body, { status: 200, headers: { "content-type": type } });
    });
    await lifecycle(worker, "install");
    await lifecycle(worker, "activate");
    await sendMessage(worker, {
      type: "jobsflow-visit-offline-tech",
      paths: ["/", "/jobs", jobPath],
    });
    online = false;
    const dashboard = await dispatchFetch(worker, fakeRequest("/"));
    const schedule = await dispatchFetch(worker, fakeRequest("/jobs?view=day"));
    const jobs = await dispatchFetch(worker, fakeRequest("/jobs?view=list"));
    const job = await dispatchFetch(worker, fakeRequest(jobPath));
    assert.ok(dashboard);
    assert.ok(schedule);
    assert.ok(jobs);
    assert.ok(job);
    assert.match(await dashboard.text(), /Dashboard/);
    assert.match(await schedule.text(), /Jobs/);
    assert.match(await jobs.text(), /Jobs/);
    assert.match(await job.text(), /Today stop/);
  });

  it("shows a short offline page when the page was not saved", async () => {
    const worker = loadWorker(async () => {
      throw new Error("offline");
    });
    await lifecycle(worker, "install");
    await lifecycle(worker, "activate");
    const missed = await dispatchFetch(worker, fakeRequest("/customers"));
    assert.ok(missed);
    const text = await missed.text();
    assert.match(text, /You're offline/);
    assert.doesNotMatch(text, /href="\/"/);
    assert.doesNotMatch(text, /Offline and not cached/);
  });

  it("links Today's stops only when the home page is saved", async () => {
    let online = true;
    const worker = loadWorker(async (request) => {
      if (!online) throw new Error("offline");
      const href = hrefOf(request);
      if (href.includes("/_next/static/")) {
        return new Response("chunk", { status: 200 });
      }
      return pageResponse(htmlPage("Dashboard", "/_next/static/chunks/dash.js"));
    });
    await lifecycle(worker, "install");
    await lifecycle(worker, "activate");
    await sendMessage(worker, {
      type: "jobsflow-visit-offline-tech",
      paths: ["/"],
    });
    online = false;
    const missed = await dispatchFetch(worker, fakeRequest("/customers"));
    assert.ok(missed);
    const text = await missed.text();
    assert.match(text, /You're offline/);
    assert.match(text, /href="\/"/);
    assert.match(text, /Today's stops/);
  });

  it("never saves or replaces api, portal, auth, or form pages", async () => {
    const worker = loadWorker(async (request) => {
      const href = hrefOf(request);
      if (href.includes("/_next/static/")) {
        return new Response("chunk", { status: 200 });
      }
      return pageResponse("secret");
    });
    await lifecycle(worker, "install");
    await lifecycle(worker, "activate");
    await sendMessage(worker, {
      type: "jobsflow-visit-offline-tech",
      paths: ["/", "/api/jobs", "/portal", "/auth/confirm", "/f/form-1", "/customers"],
    });
    for (const path of [
      "/api/jobs",
      "/portal",
      "/portal/jobs/1",
      "/auth/confirm",
      "/f/form-1",
    ]) {
      const handled = await dispatchFetch(worker, fakeRequest(path));
      assert.equal(handled, null);
      assert.equal(await worker.caches.match(path), undefined);
    }
  });

  it("does not save a redirected response", async () => {
    const worker = loadWorker(async (request) => {
      const href = hrefOf(request);
      if (href.includes("/_next/static/")) {
        return new Response("chunk", { status: 200 });
      }
      return pageResponse(htmlPage("Sign in", "/_next/static/chunks/login.js"), {
        redirected: true,
      });
    });
    await lifecycle(worker, "install");
    await lifecycle(worker, "activate");
    await sendMessage(worker, {
      type: "jobsflow-visit-offline-tech",
      paths: ["/"],
    });
    assert.equal(await worker.caches.match("/"), undefined);
  });

  it("keeps the old page when a new script fails", async () => {
    let generation: "old" | "new" = "old";
    const worker = loadWorker(async (request) => {
      const href = hrefOf(request);
      if (href.endsWith("/_next/static/chunks/old.js")) {
        return new Response("old-script", { status: 200 });
      }
      if (href.endsWith("/_next/static/chunks/new.js")) {
        throw new Error("new script missing");
      }
      if (generation === "old") {
        return pageResponse(htmlPage("Old dashboard", "/_next/static/chunks/old.js"));
      }
      return pageResponse(htmlPage("New dashboard", "/_next/static/chunks/new.js"));
    });
    await lifecycle(worker, "install");
    await lifecycle(worker, "activate");
    await sendMessage(worker, {
      type: "jobsflow-visit-offline-tech",
      paths: ["/"],
    });
    generation = "new";
    await sendMessage(worker, {
      type: "jobsflow-visit-offline-tech",
      paths: ["/"],
    });
    const cached = await worker.caches.match("/");
    assert.ok(cached);
    const text = await cached.text();
    assert.match(text, /Old dashboard/);
    assert.doesNotMatch(text, /New dashboard/);
    const oldScript = await worker.caches.match("/_next/static/chunks/old.js");
    assert.ok(oldScript);
  });

  it("saves nothing ahead for office roles", async () => {
    const fetched: string[] = [];
    const worker = loadWorker(async (request) => {
      const href = hrefOf(request);
      fetched.push(href);
      if (href.includes("/_next/static/")) {
        return new Response("chunk", { status: 200 });
      }
      return pageResponse(htmlPage("Office", "/_next/static/chunks/office.js"));
    });
    await lifecycle(worker, "install");
    await lifecycle(worker, "activate");
    await dispatchFetch(worker, fakeRequest("/"));
    await dispatchFetch(worker, fakeRequest("/jobs"));
    assert.equal(await worker.caches.match("/"), undefined);
    assert.equal(await worker.caches.match("/jobs"), undefined);
    assert.match(registerSource, /isFieldTech/);
    assert.match(registerSource, /listCachedVisitJobs/);
    assert.match(registerSource, /"\/jobs"/);
    assert.doesNotMatch(registerSource, /"\/schedule"/);
  });

  it("serves the saved copy only when the network request fails", async () => {
    let label = "Live dashboard";
    const worker = loadWorker(async (request) => {
      const href = hrefOf(request);
      if (href.includes("/_next/static/")) {
        return new Response("chunk", { status: 200 });
      }
      return pageResponse(htmlPage(label, "/_next/static/chunks/dash.js"));
    });
    await lifecycle(worker, "install");
    await lifecycle(worker, "activate");
    await sendMessage(worker, {
      type: "jobsflow-visit-offline-tech",
      paths: ["/"],
    });
    label = "Fresh dashboard";
    const live = await dispatchFetch(worker, fakeRequest("/"));
    assert.ok(live);
    assert.match(await live.text(), /Fresh dashboard/);
  });

  it("loads the late visit script while the phone is online", () => {
    assert.match(registerSource, /import\("@\/lib\/flow"\)/);
    assert.doesNotMatch(registerSource, /import\("@\/lib\/timesheets"\)/);
    assert.doesNotMatch(registerSource, /import\("@\/lib\/service-agreements"\)/);
  });

  it("clears saved pages on log out", async () => {
    const worker = loadWorker(async (request) => {
      const href = hrefOf(request);
      if (href.includes("/_next/static/")) {
        return new Response("chunk", { status: 200 });
      }
      return pageResponse(htmlPage("Dashboard", "/_next/static/chunks/dash.js"));
    });
    await lifecycle(worker, "install");
    await lifecycle(worker, "activate");
    await sendMessage(worker, {
      type: "jobsflow-visit-offline-tech",
      paths: ["/"],
    });
    assert.ok(await worker.caches.match("/"));
    await sendMessage(worker, "jobsflow-visit-offline-clear");
    assert.equal(await worker.caches.match("/"), undefined);
    assert.equal(await worker.caches.match("/_next/static/chunks/dash.js"), undefined);
  });
});
