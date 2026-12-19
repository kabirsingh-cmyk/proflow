import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
  DEFAULT_INVOICES,
  getInvoicesSnapshot,
  getServerInvoicesSnapshot,
  type Invoice,
} from "./invoices.ts";
import {
  resetWorkspace,
  setWorkspaceStateForTests,
} from "./workspace/store.ts";

const realInvoice: Invoice = {
  id: "inv-real-db-1",
  number: 901,
  customerId: "cus-real-1",
  siteId: null,
  jobId: null,
  status: "draft",
  issueDate: "2026-12-18",
  dueDate: "2026-12-25",
  lineItems: [
    {
      id: "line-real-1",
      description: "Database line item",
      quantity: 1,
      unitCents: 12500,
    },
  ],
  taxRateBps: 0,
  notes: "",
  memo: "Loaded from the database",
  sentVia: null,
  sentAt: null,
  paidAt: null,
  paymentMethod: null,
  paymentIntentId: null,
  activity: [],
  createdAt: "2026-12-18T18:00:00.000Z",
  updatedAt: "2026-12-18T18:00:00.000Z",
};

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

describe("invoice snapshots before the workspace is ready", () => {
  beforeEach(() => {
    installBrowserWindow();
    resetWorkspace();
  });

  afterEach(() => {
    resetWorkspace();
  });

  it("returns no seed invoices while the workspace is not ready", () => {
    const snapshot = getInvoicesSnapshot();
    assert.equal(snapshot.invoices.length, 0);
    assert.equal(
      snapshot.invoices.some((invoice) => invoice.id === "inv-chen-318"),
      false,
    );
    assert.equal(
      getServerInvoicesSnapshot().invoices.some(
        (invoice) => invoice.id === DEFAULT_INVOICES[0]?.id,
      ),
      false,
    );
  });

  it("returns the workspace invoices once the store is ready", () => {
    setWorkspaceStateForTests({
      ready: true,
      invoices: [realInvoice],
    });
    const snapshot = getInvoicesSnapshot();
    assert.equal(snapshot.invoices.length, 1);
    assert.equal(snapshot.invoices[0]?.id, "inv-real-db-1");
    assert.equal(snapshot.invoices[0]?.memo, "Loaded from the database");
    assert.equal(snapshot.invoices[0]?.lineItems[0]?.description, "Database line item");
    assert.equal(
      snapshot.invoices.some((invoice) => invoice.id === "inv-chen-318"),
      false,
    );
  });
});
