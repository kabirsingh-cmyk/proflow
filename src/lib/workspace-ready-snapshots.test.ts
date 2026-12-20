import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
  ensureExpensesHydrated,
  EXPENSES_STORAGE_KEY,
  getExpensesSnapshot,
} from "./expenses.ts";
import { needsOnboarding } from "./onboarding.ts";
import { ensurePartsDemoSeeds } from "./parts-requests.ts";
import { getQuotesSnapshot } from "./quotes.ts";
import { getScheduleSnapshot } from "./schedule.ts";
import {
  DEFAULT_SETTINGS,
  getServerSettingsSnapshot,
  getSettingsSnapshot,
} from "./settings.ts";
import {
  getWorkspaceState,
  resetWorkspace,
  setWorkspaceStateForTests,
} from "./workspace/store.ts";
import { settingsFromJson } from "./workspace/mappers.ts";

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    getItem(key: string) {
      return data.has(key) ? data.get(key)! : null;
    },
    setItem(key: string, value: string) {
      data.set(key, String(value));
    },
    removeItem(key: string) {
      data.delete(key);
    },
  };
}

function installBrowserWindow() {
  const listeners = new EventTarget();
  const scope = globalThis as typeof globalThis & {
    window?: {
      addEventListener: EventTarget["addEventListener"];
      removeEventListener: EventTarget["removeEventListener"];
      dispatchEvent: EventTarget["dispatchEvent"];
      localStorage: ReturnType<typeof memoryStorage>;
      sessionStorage: ReturnType<typeof memoryStorage>;
    };
  };
  scope.window = {
    addEventListener: listeners.addEventListener.bind(listeners),
    removeEventListener: listeners.removeEventListener.bind(listeners),
    dispatchEvent: listeners.dispatchEvent.bind(listeners),
    localStorage: memoryStorage(),
    sessionStorage: memoryStorage(),
  };
}

function storedExpenseIds(): string[] {
  const raw = globalThis.window?.localStorage.getItem(EXPENSES_STORAGE_KEY);
  if (!raw) return [];
  const parsed = JSON.parse(raw) as { expenses?: Array<{ id?: string }> };
  return (parsed.expenses ?? [])
    .map((row) => row.id)
    .filter((id): id is string => Boolean(id));
}

describe("settings snapshots before the workspace is ready", () => {
  beforeEach(() => {
    installBrowserWindow();
    resetWorkspace();
  });

  afterEach(() => {
    resetWorkspace();
  });

  it("does not return the Edwards demo company while the workspace is not ready", () => {
    const browser = getSettingsSnapshot();
    const server = getServerSettingsSnapshot();
    assert.notEqual(browser.businessName, DEFAULT_SETTINGS.businessName);
    assert.notEqual(browser.ownerName, DEFAULT_SETTINGS.ownerName);
    assert.notEqual(server.businessName, "Edwards Commercial HVAC");
    assert.equal(browser.businessName, "");
    assert.equal(server.ownerName, "");
    assert.equal(browser.businessEmail, "");
  });

  it("returns the workspace settings once the store is ready", () => {
    setWorkspaceStateForTests({
      ready: true,
      settings: {
        ...getSettingsSnapshot(),
        businessName: "Credit Memo Shop",
        ownerName: "Office",
      },
    });
    const snapshot = getSettingsSnapshot();
    assert.equal(snapshot.businessName, "Credit Memo Shop");
    assert.equal(snapshot.ownerName, "Office");
    assert.notEqual(snapshot.businessName, DEFAULT_SETTINGS.businessName);
  });
});

describe("stored org settings that omit onboardingComplete", () => {
  beforeEach(() => {
    installBrowserWindow();
    resetWorkspace();
  });

  afterEach(() => {
    resetWorkspace();
  });

  it("does not treat an omitted onboarding flag as unfinished", () => {
    const settings = settingsFromJson({ laborRateCents: 12500 });
    assert.notEqual(settings.onboardingComplete, false);
    assert.notEqual(settings.businessName, DEFAULT_SETTINGS.businessName);
    assert.equal(settings.businessName, "");
    assert.equal(settings.laborRateCents, 12500);

    setWorkspaceStateForTests({
      ready: true,
      orgId: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
      orgSlug: "credit-memo-shop",
      membershipRole: "owner",
      portalOnly: false,
      supportActive: false,
      settings,
    });
    assert.equal(needsOnboarding(getWorkspaceState()), false);
  });

  it("still treats an explicit false as unfinished for an owner", () => {
    const settings = settingsFromJson({ onboardingComplete: false });
    assert.equal(settings.onboardingComplete, false);
    setWorkspaceStateForTests({
      ready: true,
      orgId: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb",
      membershipRole: "owner",
      settings,
    });
    assert.equal(needsOnboarding(getWorkspaceState()), true);
  });
});

describe("expense demo seed", () => {
  beforeEach(() => {
    installBrowserWindow();
    resetWorkspace();
  });

  afterEach(() => {
    resetWorkspace();
  });

  it("does not write demo expenses while the workspace is not ready", async () => {
    await ensureExpensesHydrated();
    assert.deepEqual(storedExpenseIds(), []);
    assert.equal(getExpensesSnapshot().expenses.length, 0);
  });

  it("does not seed or return demo expenses for a real org", async () => {
    window.localStorage.setItem(
      EXPENSES_STORAGE_KEY,
      JSON.stringify({
        expenses: [
          {
            id: "exp-johnstone-filters",
            vendor: "Johnstone Supply",
            expenseDate: "2026-12-07",
            totalCents: 18645,
            currency: "USD",
            category: "Parts",
            lineHints: [],
            receiptMime: null,
            receiptName: null,
            rawEntities: null,
            jobId: null,
            status: "saved",
            qboSyncStatus: "stubbed",
            qboTxnId: null,
            notes: "",
            createdByName: "Greg Edwards",
            createdAt: "2026-12-07T18:30:00.000Z",
            updatedAt: "2026-12-07T18:30:00.000Z",
            ocrMode: "demo",
          },
        ],
        updatedAt: "2026-12-07T18:30:00.000Z",
      }),
    );
    setWorkspaceStateForTests({
      ready: true,
      orgId: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
      orgSlug: "credit-memo-shop",
    });
    await ensureExpensesHydrated();
    const snapshot = getExpensesSnapshot();
    assert.equal(
      snapshot.expenses.some((expense) => expense.id === "exp-johnstone-filters"),
      false,
    );
    assert.equal(snapshot.expenses.length, 0);
    // useSyncExternalStore loops forever (React #185) if this is a new object per read.
    assert.equal(getExpensesSnapshot(), snapshot);
  });

  it("still seeds demo expenses for local preview after ready", async () => {
    setWorkspaceStateForTests({
      ready: true,
      orgId: null,
      orgSlug: null,
    });
    await ensureExpensesHydrated();
    assert.equal(
      storedExpenseIds().includes("exp-johnstone-filters"),
      true,
    );
  });
});

describe("parts demo seed", () => {
  beforeEach(() => {
    installBrowserWindow();
    resetWorkspace();
  });

  afterEach(() => {
    resetWorkspace();
  });

  it("does not upsert the parts demo job or quote while the workspace is not ready", () => {
    ensurePartsDemoSeeds();
    assert.equal(
      getScheduleSnapshot().jobs.some((job) => job.id === "job-parts-demo-capacitor"),
      false,
    );
    assert.equal(
      getQuotesSnapshot().quotes.some(
        (quote) => quote.id === "quo-parts-demo-capacitor",
      ),
      false,
    );
  });

  it("does not upsert or expose the parts demo rows on a real org", () => {
    setWorkspaceStateForTests({
      ready: true,
      orgId: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
      orgSlug: "credit-memo-shop",
      jobs: [],
      quotes: [],
    });
    ensurePartsDemoSeeds();
    assert.equal(
      getScheduleSnapshot().jobs.some((job) => job.id === "job-parts-demo-capacitor"),
      false,
    );
    assert.equal(
      getQuotesSnapshot().quotes.some(
        (quote) => quote.id === "quo-parts-demo-capacitor",
      ),
      false,
    );

    setWorkspaceStateForTests({
      ready: true,
      orgId: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
      orgSlug: "credit-memo-shop",
      jobs: [
        {
          id: "job-parts-demo-capacitor",
        } as ReturnType<typeof getScheduleSnapshot>["jobs"][number],
      ],
      quotes: [
        {
          id: "quo-parts-demo-capacitor",
        } as ReturnType<typeof getQuotesSnapshot>["quotes"][number],
      ],
    });
    assert.equal(
      getScheduleSnapshot().jobs.some((job) => job.id === "job-parts-demo-capacitor"),
      false,
    );
    assert.equal(
      getQuotesSnapshot().quotes.some(
        (quote) => quote.id === "quo-parts-demo-capacitor",
      ),
      false,
    );
  });

  it("still seeds the parts demo job for local preview after ready", () => {
    setWorkspaceStateForTests({
      ready: true,
      orgId: null,
      orgSlug: null,
      jobs: [],
      quotes: [],
    });
    ensurePartsDemoSeeds();
    assert.equal(
      getScheduleSnapshot().jobs.some((job) => job.id === "job-parts-demo-capacitor"),
      true,
    );
    assert.equal(
      getQuotesSnapshot().quotes.some(
        (quote) => quote.id === "quo-parts-demo-capacitor",
      ),
      true,
    );
  });
});
