import assert from "node:assert/strict";
import { register } from "node:module";
import { after, afterEach, beforeEach, describe, it } from "node:test";
import { Window } from "happy-dom";
import { emptyCustomer } from "./customers.ts";
import { emptyJob, todayIsoDate, upsertJob, type Job } from "./schedule.ts";
import { DEFAULT_SETTINGS } from "./settings.ts";
import { emptyCrew, emptyMember } from "./team.ts";
import {
  resetWorkspaceSessionForTests,
  setWorkspaceStateForTests,
} from "./workspace/store.ts";

register(new URL("../../scripts/test-next-hooks.mjs", import.meta.url));
register(new URL("../../scripts/tsx-hooks.mjs", import.meta.url));

const JOB = "job-keep";
const today = todayIsoDate();

let browser: (Window & { happyDOM: { close: () => Promise<void> } }) | null = null;
const roots: Array<{ unmount: () => void }> = [];

function installDom() {
  browser = new Window({ url: "http://localhost/jobs" });
  const scope = globalThis as typeof globalThis & Record<string, unknown>;
  for (const key of [
    "document",
    "Event",
    "CustomEvent",
    "localStorage",
    "sessionStorage",
    "HTMLElement",
    "HTMLInputElement",
    "HTMLSelectElement",
    "Node",
  ] as const) {
    scope[key] = browser[key];
  }
  scope.window = browser;
  scope.self = browser;
  scope.__jobsflowTestNavPushes = [];
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: browser.navigator,
  });
  scope.requestAnimationFrame = (run: FrameRequestCallback) =>
    setTimeout(() => run(Date.now()), 0);
  scope.cancelAnimationFrame = (id: number) => clearTimeout(id);
  scope.fetch = async () =>
    new Response(JSON.stringify({ pastDue: false, readOnly: false }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
}

const pause = () => new Promise((resolve) => setTimeout(resolve, 40));

async function until(done: () => boolean, message: string) {
  for (let tries = 0; tries < 100; tries += 1) {
    if (done()) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.fail(message);
}

function seedJob(patch: Partial<Job> = {}) {
  upsertJob(
    emptyJob({
      id: JOB,
      title: "No cooling",
      service: "HVAC",
      customerId: "cus-keep",
      date: today,
      status: "scheduled",
      ...patch,
    }),
    { skipFlow: true },
  );
}

async function openJobPage() {
  const React = await import("react");
  const { JobDetail } = await import("../components/schedule/JobDetail.tsx");
  const { createRoot } = await import("react-dom/client");
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  roots.push(root);
  root.render(React.createElement(JobDetail, { jobId: JOB }));
  await pause();
  await until(() => Boolean(host.querySelector(".visit-page-title")), "job page did not open");
  const button = (text: string) =>
    [...host.querySelectorAll("button")].find((row) => row.textContent?.includes(text));
  return { host, button };
}

function setTech(memberPatch: { crewIds?: string[] } = {}) {
  setWorkspaceStateForTests({
    ready: true,
    orgId: null,
    userId: "user-tech",
    membershipRole: "tech",
    jobs: [],
    invoices: [],
    quotes: [],
    members: [
      {
        ...emptyMember(),
        id: "mem-tech",
        fullName: "Alex Tech",
        status: "active",
        authUserId: "user-tech",
        crewIds: memberPatch.crewIds ?? [],
      },
    ],
    crews: [{ ...emptyCrew(), id: "crew-north", name: "North" }],
    customers: [
      { ...emptyCustomer(), id: "cus-keep", companyName: "Keep Co", email: "a@keep.test" },
    ],
    settings: { ...DEFAULT_SETTINGS },
  });
}

after(() => {
  setImmediate(() => process.exit(process.exitCode ?? 0));
});

describe("tech visit assignment", () => {
  beforeEach(() => {
    installDom();
    resetWorkspaceSessionForTests();
  });

  afterEach(async () => {
    for (const root of roots.splice(0)) root.unmount();
    await pause();
    resetWorkspaceSessionForTests();
    await browser?.happyDOM.close();
    browser = null;
  });

  it("lets a crew member start a crew visit", async () => {
    setTech({ crewIds: ["crew-north"] });
    seedJob({ crewId: "crew-north", assigneeId: null });
    const page = await openJobPage();
    assert.ok(page.button("Start"), "crew member should see Start");
    assert.ok(page.button("On my way"), "crew member should see On my way");
  });

  it("hides visit actions on a job the tech is not assigned to", async () => {
    setTech({ crewIds: [] });
    seedJob({ crewId: "crew-other", assigneeId: "mem-other", status: "scheduled" });
    const page = await openJobPage();
    assert.equal(Boolean(page.button("On my way")), false);
    assert.equal(Boolean(page.button("Start")), false);
    roots.splice(0).forEach((root) => root.unmount());
    seedJob({
      crewId: "crew-other",
      assigneeId: "mem-other",
      status: "in_progress",
      startedAt: new Date().toISOString(),
    });
    const working = await openJobPage();
    assert.equal(Boolean(working.button("Pause")), false);
    assert.equal(Boolean(working.button("Complete visit")), false);
  });
});
