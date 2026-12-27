import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, it, mock } from "node:test";

mock.module("next/navigation", {
  namedExports: {
    useRouter: () => ({
      push() {},
      replace() {},
    }),
    useSearchParams: () => new URLSearchParams(),
  },
});
import { Window } from "happy-dom";
import {
  currentExpenseMonth,
  expenseDay,
  expenseHref,
  expenseIsToFix,
  expenseMatchesSearch,
  expenseMonthAmounts,
  expenseMonthHeading,
  expenseMonthKey,
  expensesInMonth,
  jobChoice,
  olderReceiptsLinkLabel,
  olderReceiptsToFix,
  parseExpenseMonthParam,
  shiftExpenseMonth,
} from "./expense-month.ts";
import {
  EXPENSE_JOB_ALREADY_SET,
  ensureExpensesHydrated,
  getExpensesSnapshot,
  setExpenseRemoteForTests,
  updateExpense,
  assignSuggestedExpenseJob,
  type Expense,
  type ExpenseRemote,
} from "./expenses.ts";
import { emptyJob, todayIsoDate, upsertJob } from "./schedule.ts";
import {
  resetWorkspace,
  setWorkspaceStateForTests,
} from "./workspace/store.ts";

function sample(id: string, patch: Partial<Expense> = {}): Expense {
  return {
    id,
    vendor: "Fuel stop",
    expenseDate: "2026-12-20",
    totalCents: 4200,
    currency: "USD",
    category: "Fuel",
    lineHints: [],
    receiptMime: null,
    receiptName: null,
    receiptPath: null,
    rawEntities: null,
    jobId: null,
    isShopCost: false,
    status: "saved",
    qboSyncStatus: "unlinked",
    qboTxnId: null,
    notes: "",
    createdByName: "",
    createdByUserId: "user-a",
    createdAt: "2026-12-20T18:00:00.000Z",
    updatedAt: "2026-12-20T18:00:00.000Z",
    ocrMode: "manual",
    ...patch,
  };
}

function memoryRemote(seed: Expense[] = []): ExpenseRemote & {
  rows: Expense[];
  updates: Array<Record<string, unknown>>;
  failAssign?: boolean;
} {
  const rows = seed.map((row) => ({ ...row }));
  const updates: Array<Record<string, unknown>> = [];
  const remote: ExpenseRemote & {
    rows: Expense[];
    updates: Array<Record<string, unknown>>;
    failAssign?: boolean;
  } = {
    rows,
    updates,
    async load() {
      return rows
        .filter((row) => row.status !== "void")
        .map((row) => ({ ...row }));
    },
    async insert(_orgId, expense) {
      rows.push({ ...expense });
    },
    async update(_orgId, id, patch) {
      updates.push({ ...patch });
      const row = rows.find((item) => item.id === id);
      if (!row) return 0;
      if (typeof patch.vendor === "string") row.vendor = patch.vendor;
      if (typeof patch.notes === "string") row.notes = patch.notes;
      if (typeof patch.total_cents === "number") row.totalCents = patch.total_cents;
      if (patch.job_id === null || typeof patch.job_id === "string") {
        row.jobId = patch.job_id as string | null;
      }
      if (typeof patch.is_shop_cost === "boolean") row.isShopCost = patch.is_shop_cost;
      if (patch.status === "void") row.status = "void";
      return 1;
    },
    async assignJobIfUnset(_orgId, id, jobId) {
      if (remote.failAssign) throw new Error("Could not save this receipt.");
      const row = rows.find((item) => item.id === id);
      if (!row || row.status === "void" || row.jobId || row.isShopCost) return 0;
      row.jobId = jobId;
      row.isShopCost = false;
      updates.push({ job_id: jobId, onlyIfUnset: true });
      return 1;
    },
    async upload() {},
    async signUrl(path, expiresIn) {
      assert.equal(expiresIn, 3600);
      return `https://files.example/${path}`;
    },
  };
  return remote;
}

let browserWindow: (Window & { happyDOM: { close: () => Promise<void> } }) | null =
  null;

function installDom() {
  browserWindow = new Window({ url: "http://localhost/expenses" });
  const scope = globalThis as typeof globalThis & Record<string, unknown>;
  for (const key of [
    "document",
    "Event",
    "CustomEvent",
    "localStorage",
    "sessionStorage",
    "HTMLElement",
    "HTMLInputElement",
    "HTMLTextAreaElement",
    "HTMLSelectElement",
    "Node",
    "URL",
    "Blob",
    "File",
    "MutationObserver",
  ] as const) {
    if (browserWindow[key] != null) scope[key] = browserWindow[key];
  }
  scope.window = browserWindow;
  scope.self = browserWindow;
  scope.requestAnimationFrame = (run: FrameRequestCallback) =>
    setTimeout(() => run(Date.now()), 0);
  if (!browserWindow.matchMedia) {
    browserWindow.matchMedia = (() => ({
      matches: false,
      addEventListener() {},
      removeEventListener() {},
    })) as typeof browserWindow.matchMedia;
  }
  scope.matchMedia = browserWindow.matchMedia.bind(browserWindow);
}

describe("expense screens", () => {
  beforeEach(() => {
    installDom();
    resetWorkspace();
    setWorkspaceStateForTests({
      ready: true,
      orgId: "org-a",
      orgSlug: "shop-a",
      userId: "user-a",
      membershipRole: "office",
      members: [
        {
          id: "mem-1",
          fullName: "Alex Rivera",
          authUserId: "user-a",
        } as never,
      ],
    });
  });

  afterEach(async () => {
    setExpenseRemoteForTests(null);
    resetWorkspace();
    await browserWindow?.happyDOM.close();
    browserWindow = null;
  });

  it("marks receipts to fix and leaves shop costs and removed receipts alone", () => {
    assert.equal(expenseIsToFix(sample("a", { jobId: null, totalCents: 100 })), true);
    assert.equal(expenseIsToFix(sample("b", { jobId: "job-1", totalCents: 0 })), true);
    assert.equal(
      expenseIsToFix(sample("c", { jobId: null, totalCents: 0 })),
      true,
    );
    assert.equal(
      expenseIsToFix(sample("d", { jobId: null, isShopCost: true, totalCents: 100 })),
      false,
    );
    assert.equal(
      expenseIsToFix(sample("e", { status: "void", jobId: null, totalCents: 0 })),
      false,
    );
  });

  it("writes each heading, with singular and plural, and the older link", () => {
    assert.deepEqual(
      expenseMonthHeading({
        receiptCount: 4,
        toFixCount: 3,
        needsJob: 3,
        needsTotal: 1,
      }),
      {
        heading: "3 receipts to fix",
        line: "3 need a job, 1 needs a total. Job costs may be low until these are done.",
      },
    );
    assert.deepEqual(
      expenseMonthHeading({
        receiptCount: 1,
        toFixCount: 1,
        needsJob: 1,
        needsTotal: 0,
      }),
      {
        heading: "1 receipt to fix",
        line: "1 needs a job. Job costs may be low until these are done.",
      },
    );
    assert.deepEqual(
      expenseMonthHeading({
        receiptCount: 2,
        toFixCount: 0,
        needsJob: 0,
        needsTotal: 0,
      }),
      {
        heading: "All receipts are done",
        line: "Every receipt has a total and a job, or is a shop cost.",
      },
    );
    assert.deepEqual(
      expenseMonthHeading({
        receiptCount: 0,
        toFixCount: 0,
        needsJob: 0,
        needsTotal: 0,
      }),
      {
        heading: "No receipts this month",
        line: "Add one to get started.",
      },
    );
    const older = olderReceiptsToFix(
      [
        sample("old", { expenseDate: "2026-11-02", jobId: null }),
        sample("older", { expenseDate: "2026-10-02", jobId: null }),
        sample("now", { expenseDate: "2026-12-02", jobId: "job-1" }),
      ],
      "2026-12",
    );
    assert.deepEqual(older, { count: 2, month: "2026-11" });
    assert.equal(olderReceiptsLinkLabel(1), "1 older receipt to fix");
    assert.equal(olderReceiptsLinkLabel(2), "2 older receipts to fix");
  });

  it("keeps month amounts adding up, and search changes only the showing total", () => {
    const rows = [
      sample("job", { jobId: "job-1", totalCents: 95765 }),
      sample("shop", { isShopCost: true, totalCents: 5430 }),
      sample("open", { totalCents: 31515 }),
    ];
    const amounts = expenseMonthAmounts(rows);
    assert.equal(amounts.onJobs, 95765);
    assert.equal(amounts.shopCosts, 5430);
    assert.equal(amounts.notOnJob, 31515);
    assert.equal(amounts.total, 95765 + 5430 + 31515);
    const shown = rows.filter((row) =>
      expenseMatchesSearch(row, "fuel", "", "Alex"),
    );
    assert.equal(shown.length, 3);
    const narrowed = rows.filter((row) =>
      expenseMatchesSearch({ ...row, vendor: row.id }, "shop", "", ""),
    );
    assert.equal(
      narrowed.reduce((sum, row) => sum + row.totalCents, 0),
      5430,
    );
    assert.equal(expenseMonthAmounts(rows).total, amounts.total);
    assert.equal(rows.filter(expenseIsToFix).length, 1);
  });

  it("keeps the last day of a month in that month in the shop time zone", () => {
    const lastDay = sample("last", {
      expenseDate: "2026-11-30",
      createdAt: "2026-12-01T07:30:00.000Z",
    });
    assert.equal(expenseMonthKey(lastDay), "2026-11");
    const added = sample("added", {
      expenseDate: null,
      createdAt: "2026-12-01T07:30:00.000Z",
    });
    assert.equal(expenseDay(added), "2026-11-30");
    assert.equal(expenseMonthKey(added), "2026-11");
    assert.equal(expensesInMonth([lastDay, added], "2026-11").length, 2);
    assert.equal(expensesInMonth([lastDay], "2026-12").length, 0);
  });

  it("opens the month in the link and ignores a bad or future month", () => {
    const today = "2026-12-27";
    assert.equal(parseExpenseMonthParam("2026-11", today), "2026-11");
    assert.equal(parseExpenseMonthParam("2026-13", today), null);
    assert.equal(parseExpenseMonthParam("November", today), null);
    assert.equal(parseExpenseMonthParam("2027-01", today), null);
    assert.equal(expenseHref({ month: "2026-12", today }), "/expenses");
    assert.equal(
      expenseHref({ month: "2026-11", today, toFix: true }),
      "/expenses?month=2026-11&fix=1",
    );
    assert.equal(
      expenseHref({ month: "2026-12", today, search: "q=filter" }),
      "/expenses?q=filter",
    );
    assert.equal(shiftExpenseMonth("2026-01", -1), "2025-12");
    assert.equal(currentExpenseMonth(today), "2026-12");
  });

  it("clears shop cost when a job is chosen, and the other way around", () => {
    assert.deepEqual(jobChoice("job-1"), { jobId: "job-1", isShopCost: false });
    assert.deepEqual(jobChoice("shop"), { jobId: null, isShopCost: true });
    assert.deepEqual(jobChoice(""), { jobId: null, isShopCost: false });
  });

  it("saves the suggested job only while the server row still has none", async () => {
    const remote = memoryRemote([sample("exp-a")]);
    setExpenseRemoteForTests(remote);
    await ensureExpensesHydrated();
    await assignSuggestedExpenseJob("exp-a", "job-shown");
    assert.equal(remote.rows[0]?.jobId, "job-shown");
    assert.equal(remote.updates.at(-1)?.onlyIfUnset, true);

    remote.rows[0].jobId = "job-other";
    remote.rows[0].isShopCost = false;
    await assert.rejects(
      () => assignSuggestedExpenseJob("exp-a", "job-shown"),
      (err: Error) => err.message === EXPENSE_JOB_ALREADY_SET,
    );
    assert.equal(remote.rows[0]?.jobId, "job-other");

    remote.rows[0].jobId = null;
    remote.rows[0].isShopCost = true;
    await assert.rejects(
      () => assignSuggestedExpenseJob("exp-a", "job-shown"),
      (err: Error) => err.message === EXPENSE_JOB_ALREADY_SET,
    );
    assert.equal(remote.rows[0]?.isShopCost, true);
    assert.equal(remote.rows[0]?.jobId, null);

    const source = readFileSync(new URL("./expenses.ts", import.meta.url), "utf8");
    assert.match(source, /\.is\("job_id", null\)/);
    assert.match(source, /\.eq\("is_shop_cost", false\)/);
  });

  it("leaves the row as it was when Use this job fails", async () => {
    const remote = memoryRemote([sample("exp-a", { vendor: "Fuel stop" })]);
    remote.failAssign = true;
    setExpenseRemoteForTests(remote);
    await ensureExpensesHydrated();
    await assert.rejects(() => assignSuggestedExpenseJob("exp-a", "job-shown"));
    assert.equal(getExpensesSnapshot().expenses[0]?.jobId, null);
    assert.equal(remote.rows[0]?.jobId, null);
  });

  it("sends only the fields an edit changed", async () => {
    const remote = memoryRemote([
      sample("exp-a", { vendor: "Fuel stop", notes: "pump", jobId: null }),
    ]);
    setExpenseRemoteForTests(remote);
    await ensureExpensesHydrated();
    await updateExpense("exp-a", { notes: "diesel" });
    const patch = remote.updates.at(-1) || {};
    assert.equal(patch.notes, "diesel");
    assert.equal("vendor" in patch, false);
    assert.equal("total_cents" in patch, false);
    assert.equal("job_id" in patch, false);
  });

  it("asks for a one-hour receipt link", async () => {
    const remote = memoryRemote();
    setExpenseRemoteForTests(remote);
    const { signedExpenseReceiptUrl } = await import("./expenses.ts");
    assert.equal(
      await signedExpenseReceiptUrl("org-a/user-a/exp.jpg"),
      "https://files.example/org-a/user-a/exp.jpg",
    );
  });
});

describe("expense screen actions", () => {
  beforeEach(() => {
    installDom();
    resetWorkspace();
    setWorkspaceStateForTests({
      ready: true,
      orgId: "org-a",
      orgSlug: "shop-a",
      userId: "user-a",
      membershipRole: "office",
      members: [
        {
          id: "mem-1",
          fullName: "Alex Rivera",
          authUserId: "user-a",
        } as never,
      ],
    });
  });

  afterEach(async () => {
    setExpenseRemoteForTests(null);
    resetWorkspace();
    await browserWindow?.happyDOM.close();
    browserWindow = null;
  });

  async function renderDialog(tech: boolean, existing: Expense | null) {
    const React = await import("react");
    const { createRoot } = await import("react-dom/client");
    const { ReceiptDialog, emptyReceiptDraft } = await import(
      "../components/expenses/ReceiptDialog.tsx"
    );
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    const draft = {
      ...emptyReceiptDraft(existing?.id || "exp-new"),
      vendor: existing?.vendor || "Fuel stop",
      expenseDate: existing?.expenseDate || todayIsoDate(),
      totalCents: existing?.totalCents || 1200,
      notes: existing?.notes || "",
      jobId: existing?.jobId || null,
      isShopCost: existing?.isShopCost || false,
    };
    root.render(
      React.createElement(ReceiptDialog, {
        draft,
        existing,
        tech,
        onClose() {},
        onSaved() {},
      }),
    );
    await new Promise((resolve) => setTimeout(resolve, 30));
    return { host, root };
  }

  function setSelect(select: HTMLSelectElement, value: string) {
    const proto = Object.getOwnPropertyDescriptor(
      window.HTMLSelectElement.prototype,
      "value",
    );
    proto?.set?.call(select, value);
    select.dispatchEvent(new Event("change", { bubbles: true }));
  }

  it("keeps a chosen job when the date changes", async () => {
    const remote = memoryRemote();
    setExpenseRemoteForTests(remote);
    upsertJob(
      emptyJob({
        id: "job-keep",
        title: "Keep this job",
        kind: "job",
        status: "scheduled",
        date: todayIsoDate(),
      }),
    );
    const { host, root } = await renderDialog(false, null);
    try {
      const select = host.querySelector("select") as HTMLSelectElement;
      const job = [...select.options].find((option) => option.value && option.value !== "shop");
      assert.ok(job);
      setSelect(select, job.value);
      await new Promise((resolve) => setTimeout(resolve, 20));
      const date = host.querySelector('input[type="date"]') as HTMLInputElement;
      const proto = Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype,
        "value",
      );
      proto?.set?.call(date, "2026-12-01");
      date.dispatchEvent(new Event("input", { bubbles: true }));
      date.dispatchEvent(new Event("change", { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 20));
      assert.equal((host.querySelector("select") as HTMLSelectElement).value, job.value);

      setSelect(select, "shop");
      await new Promise((resolve) => setTimeout(resolve, 20));
      proto?.set?.call(date, "2026-12-02");
      date.dispatchEvent(new Event("input", { bubbles: true }));
      date.dispatchEvent(new Event("change", { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 20));
      assert.equal((host.querySelector("select") as HTMLSelectElement).value, "shop");
    } finally {
      root.unmount();
    }
  });

  it("sends only the fields changed in the receipt dialog", async () => {
    const existing = sample("exp-edit", {
      vendor: "Fuel stop",
      notes: "pump",
      jobId: "job-keep",
      totalCents: 1200,
    });
    const remote = memoryRemote([existing]);
    setExpenseRemoteForTests(remote);
    await ensureExpensesHydrated();
    const { host, root } = await renderDialog(false, existing);
    try {
      const notes = host.querySelector("textarea") as HTMLTextAreaElement;
      const proto = Object.getOwnPropertyDescriptor(
        window.HTMLTextAreaElement.prototype,
        "value",
      );
      proto?.set?.call(notes, "diesel");
      notes.dispatchEvent(new Event("input", { bubbles: true }));
      notes.dispatchEvent(new Event("change", { bubbles: true }));
      const save = [...host.querySelectorAll("button")].find(
        (row) => row.textContent === "Save",
      );
      save?.click();
      for (let tries = 0; tries < 40; tries += 1) {
        if (remote.updates.length > 0) break;
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      const patch = remote.updates.at(-1) || {};
      assert.equal(patch.notes, "diesel");
      assert.equal("vendor" in patch, false);
      assert.equal("total_cents" in patch, false);
      assert.equal("job_id" in patch, false);
    } finally {
      root.unmount();
    }
  });

  it("saves once when Save is clicked twice", async () => {
    const remote = memoryRemote();
    let inserts = 0;
    const original = remote.insert.bind(remote);
    remote.insert = async (orgId, expense) => {
      inserts += 1;
      await new Promise((resolve) => setTimeout(resolve, 40));
      await original(orgId, expense);
    };
    setExpenseRemoteForTests(remote);
    const { host, root } = await renderDialog(false, null);
    try {
      const save = [...host.querySelectorAll("button")].find(
        (row) => row.textContent === "Save",
      );
      save?.click();
      save?.click();
      for (let tries = 0; tries < 40; tries += 1) {
        if (inserts > 0 && remote.rows.length > 0) break;
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      await new Promise((resolve) => setTimeout(resolve, 60));
      assert.equal(inserts, 1);
      assert.equal(remote.rows.length, 1);
    } finally {
      root.unmount();
    }
  });

  it("hides totals and line amounts from a tech", async () => {
    setWorkspaceStateForTests({ membershipRole: "tech" });
    const remote = memoryRemote([
      sample("exp-tech", {
        totalCents: 9999,
        lineHints: [
          {
            description: "Filter",
            amountCents: 500,
            quantity: 1,
            productCode: "",
          },
        ],
      }),
    ]);
    setExpenseRemoteForTests(remote);
    await ensureExpensesHydrated();
    const React = await import("react");
    const { createRoot } = await import("react-dom/client");
    const { ExpensesPage } = await import("../components/expenses/ExpensesPage.tsx");
    const { JobExpensesPanel } = await import(
      "../components/expenses/JobExpensesPanel.tsx"
    );
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    try {
      root.render(
        React.createElement(
          "div",
          null,
          React.createElement(ExpensesPage),
          React.createElement(JobExpensesPanel, { jobId: "job-1" }),
        ),
      );
      await new Promise((resolve) => setTimeout(resolve, 40));
      const text = host.textContent || "";
      assert.equal(text.includes("My receipts"), true);
      assert.equal(text.includes("$"), false);
      assert.equal(text.includes("99.99"), false);
      assert.equal(text.includes("Remove"), false);
      const { host: dialogHost, root: dialogRoot } = await renderDialog(
        true,
        sample("exp-tech", { totalCents: 9999 }),
      );
      try {
        const dialogText = dialogHost.textContent || "";
        assert.equal(dialogText.includes("Total"), false);
        assert.equal(dialogText.includes("$"), false);
        assert.equal(dialogText.includes("Remove"), false);
        assert.equal(dialogHost.querySelector('input[placeholder="0.00"]'), null);
      } finally {
        dialogRoot.unmount();
      }
    } finally {
      root.unmount();
    }
  });

  it("does not ask the server for amounts when a tech loads", async () => {
    setWorkspaceStateForTests({ membershipRole: "tech" });
    let hidden = false;
    const remote = memoryRemote([sample("exp-tech")]);
    const load = remote.load.bind(remote);
    remote.load = async (orgId, hideAmounts) => {
      hidden = hideAmounts;
      return load(orgId, hideAmounts);
    };
    setExpenseRemoteForTests(remote);
    await ensureExpensesHydrated();
    assert.equal(hidden, true);
  });

  it("does not remove a receipt when Remove is double-clicked", async () => {
    const existing = sample("exp-remove", {
      vendor: "Fuel stop",
      jobId: "job-keep",
      totalCents: 1200,
    });
    const remote = memoryRemote([existing]);
    setExpenseRemoteForTests(remote);
    await ensureExpensesHydrated();
    const { host, root } = await renderDialog(false, existing);
    try {
      const remove = [...host.querySelectorAll("button")].find(
        (row) => row.textContent === "Remove",
      );
      remove?.click();
      remove?.click();
      await new Promise((resolve) => setTimeout(resolve, 40));
      assert.equal(remote.rows[0]?.status, "saved");
      assert.equal(
        [...host.querySelectorAll("button")].some(
          (row) => row.textContent === "Yes, remove it",
        ),
        true,
      );
    } finally {
      root.unmount();
    }
  });

  it("saves the suggested job the button showed, once, and says so if it changed", async () => {
    const today = todayIsoDate();
    setWorkspaceStateForTests({
      members: [
        {
          id: "mem-jordan",
          fullName: "Jordan Lee",
          authUserId: "user-a",
        } as never,
      ],
    });
    upsertJob(
      emptyJob({
        id: "job-shown",
        title: "Shown visit",
        kind: "job",
        status: "scheduled",
        date: today,
        assigneeId: "mem-jordan",
      }),
    );
    const receipt = sample("exp-suggest", {
      vendor: "Parts house",
      expenseDate: today,
      totalCents: 2500,
      jobId: null,
      createdByUserId: "user-a",
    });
    const remote = memoryRemote([receipt]);
    let assigns = 0;
    const original = remote.assignJobIfUnset!.bind(remote);
    remote.assignJobIfUnset = async (orgId, id, jobId) => {
      assigns += 1;
      assert.equal(jobId, "job-shown");
      await new Promise((resolve) => setTimeout(resolve, 40));
      return original(orgId, id, jobId);
    };
    setExpenseRemoteForTests(remote);
    await ensureExpensesHydrated();

    const React = await import("react");
    const { createRoot } = await import("react-dom/client");
    const { ExpensesPage } = await import("../components/expenses/ExpensesPage.tsx");
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    try {
      root.render(React.createElement(ExpensesPage));
      await new Promise((resolve) => setTimeout(resolve, 40));
      const useJob = [...host.querySelectorAll("button")].find(
        (row) => row.textContent === "Use this job",
      );
      assert.ok(useJob);
      useJob.click();
      useJob.click();
      for (let tries = 0; tries < 40; tries += 1) {
        if (remote.rows[0]?.jobId === "job-shown") break;
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      assert.equal(assigns, 1);
      assert.equal(remote.rows[0]?.jobId, "job-shown");
    } finally {
      root.unmount();
    }

    const changed = memoryRemote([
      sample("exp-changed", {
        vendor: "Parts house",
        expenseDate: today,
        totalCents: 2500,
        jobId: null,
        createdByUserId: "user-a",
      }),
    ]);
    setExpenseRemoteForTests(changed);
    await ensureExpensesHydrated();
    const host2 = document.createElement("div");
    document.body.appendChild(host2);
    const root2 = createRoot(host2);
    try {
      root2.render(React.createElement(ExpensesPage));
      await new Promise((resolve) => setTimeout(resolve, 40));
      const useJob = [...host2.querySelectorAll("button")].find(
        (row) => row.textContent === "Use this job",
      );
      assert.ok(useJob);
      changed.rows[0].isShopCost = true;
      useJob.click();
      for (let tries = 0; tries < 40; tries += 1) {
        if ((host2.textContent || "").includes(EXPENSE_JOB_ALREADY_SET)) break;
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      assert.equal((host2.textContent || "").includes(EXPENSE_JOB_ALREADY_SET), true);
      assert.equal(changed.rows[0]?.jobId, null);
      assert.equal(changed.rows[0]?.isShopCost, true);
      assert.equal(
        getExpensesSnapshot().expenses.find((row) => row.id === "exp-changed")?.jobId,
        null,
      );
    } finally {
      root2.unmount();
    }
  });
});

