import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { emptyCustomer } from "./customers.ts";
import {
  addDaysIso,
  createOrOpenInvoiceForJob,
  dueDateFromTerms,
} from "./invoices.ts";
import { emptyJob, upsertJob } from "./schedule.ts";
import { DEFAULT_SETTINGS, type PaymentTerms } from "./settings.ts";
import {
  resetWorkspaceSessionForTests,
  setWorkspaceStateForTests,
} from "./workspace/store.ts";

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

function installReadyWorkspace(input: {
  paymentTerms: PaymentTerms | null;
  shopTerms: PaymentTerms;
  customDueDays?: number | null;
}) {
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
  resetWorkspaceSessionForTests();
  setWorkspaceStateForTests({
    ready: true,
    orgId: null,
    jobs: [],
    invoices: [],
    customers: [
      {
        ...emptyCustomer(),
        id: "cus-terms",
        companyName: "Terms Co",
        paymentTerms: input.paymentTerms,
        customDueDays: input.customDueDays ?? null,
      },
    ],
    settings: {
      ...DEFAULT_SETTINGS,
      paymentTerms: input.shopTerms,
      customDueDays: 45,
    },
  });
  upsertJob(
    emptyJob({
      id: "job-terms",
      customerId: "cus-terms",
      siteId: "site-terms",
      billingType: "flat_rate",
      priceCents: 15000,
      title: "Filter change",
    }),
  );
}

describe("invoice created from a job", () => {
  afterEach(() => {
    resetWorkspaceSessionForTests();
  });

  it("uses the customer's payment terms for the due date", async () => {
    installReadyWorkspace({ paymentTerms: "net_15", shopTerms: "net_7" });
    const result = await createOrOpenInvoiceForJob("job-terms");
    assert.equal(result.ok, true);
    assert.equal(result.created, true);
    assert.equal(
      result.invoice.dueDate,
      dueDateFromTerms(result.invoice.issueDate, "net_15", 45),
    );
    assert.equal(
      result.invoice.dueDate,
      addDaysIso(result.invoice.issueDate, 15),
    );
  });

  it("falls back to the shop payment terms when the customer has none", async () => {
    installReadyWorkspace({ paymentTerms: null, shopTerms: "net_30" });
    const result = await createOrOpenInvoiceForJob("job-terms");
    assert.equal(result.ok, true);
    assert.equal(
      result.invoice.dueDate,
      dueDateFromTerms(result.invoice.issueDate, "net_30", 45),
    );
    assert.equal(
      result.invoice.dueDate,
      addDaysIso(result.invoice.issueDate, 30),
    );
  });

  it("ignores leftover custom days when the customer is on shop terms", async () => {
    installReadyWorkspace({
      paymentTerms: null,
      shopTerms: "net_7",
      customDueDays: 12,
    });
    const result = await createOrOpenInvoiceForJob("job-terms");
    assert.equal(result.ok, true);
    assert.equal(
      result.invoice.dueDate,
      addDaysIso(result.invoice.issueDate, 7),
    );
  });
});
