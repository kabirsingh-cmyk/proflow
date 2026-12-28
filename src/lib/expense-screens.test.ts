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
    "FileReader",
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

  function setField(
    field: HTMLInputElement | HTMLTextAreaElement,
    value: string,
  ) {
    const proto = Object.getOwnPropertyDescriptor(
      field instanceof window.HTMLTextAreaElement
        ? window.HTMLTextAreaElement.prototype
        : window.HTMLInputElement.prototype,
      "value",
    );
    proto?.set?.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
    field.dispatchEvent(new Event("change", { bubbles: true }));
  }

  async function waitFor(check: () => boolean, label: string) {
    for (let tries = 0; tries < 50; tries += 1) {
      if (check()) return;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    assert.fail(label);
  }

  async function renderNode(node: unknown) {
    const React = await import("react");
    const { createRoot } = await import("react-dom/client");
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    root.render(node as never);
    await new Promise((resolve) => setTimeout(resolve, 20));
    return { host, root, React };
  }

  function jpegFile(name = "receipt.jpg") {
    return new File([new Uint8Array([1, 2, 3, 4])], name, { type: "image/jpeg" });
  }

  function chooseFile(host: HTMLElement, file: File) {
    const input = host.querySelector('input[type="file"]') as HTMLInputElement;
    Object.defineProperty(input, "files", { configurable: true, value: [file] });
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }

  it("saves a reader future date as today and keeps an existing future receipt in this month", async () => {
    const today = todayIsoDate();
    const future = "2099-01-15";
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      ({
        ok: true,
        json: async () => ({
          ok: true,
          vendor: "Future Mart",
          expenseDate: future,
          totalCents: 1800,
          currency: "USD",
          lineHints: [],
          mode: "live",
        }),
      }) as Response) as typeof fetch;
    const remote = memoryRemote([
      sample("exp-future", {
        vendor: "Old future receipt",
        expenseDate: future,
        jobId: "job-keep",
        totalCents: 900,
      }),
    ]);
    setExpenseRemoteForTests(remote);
    await ensureExpensesHydrated();
    const { ExpensesPage } = await import("../components/expenses/ExpensesPage.tsx");
    const { JobExpensesPanel } = await import(
      "../components/expenses/JobExpensesPanel.tsx"
    );
    const React = await import("react");
    try {
      const office = await renderNode(React.createElement(ExpensesPage));
      try {
        assert.equal(
          (office.host.textContent || "").includes("Old future receipt"),
          true,
        );
        const add = [...office.host.querySelectorAll("button")].find(
          (row) => row.textContent === "Add receipt",
        );
        add?.click();
        await new Promise((resolve) => setTimeout(resolve, 20));
        chooseFile(office.host, jpegFile());
        await waitFor(
          () => Boolean(office.host.querySelector('input[type="date"]')),
          "office receipt dialog",
        );
        const date = office.host.querySelector(
          'input[type="date"]',
        ) as HTMLInputElement;
        assert.equal(date.value, today);
        const save = [...office.host.querySelectorAll("button")].find(
          (row) => row.textContent === "Save",
        );
        save?.click();
        await waitFor(
          () => remote.rows.some((row) => row.vendor === "Future Mart"),
          "office future-date save",
        );
        assert.equal(
          remote.rows.find((row) => row.vendor === "Future Mart")?.expenseDate,
          today,
        );
      } finally {
        office.root.unmount();
      }

      setWorkspaceStateForTests({ membershipRole: "tech" });
      const tech = await renderNode(React.createElement(ExpensesPage));
      try {
        chooseFile(tech.host, jpegFile("tech.jpg"));
        await waitFor(
          () =>
            [...tech.host.querySelectorAll("button")].some(
              (row) => row.textContent === "Save",
            ),
          "tech receipt dialog",
        );
        [...tech.host.querySelectorAll("button")]
          .find((row) => row.textContent === "Save")
          ?.click();
        await waitFor(
          () => remote.rows.filter((row) => row.vendor === "Future Mart").length === 2,
          "tech future-date save",
        );
        assert.equal(
          remote.rows.filter((row) => row.vendor === "Future Mart").at(-1)
            ?.expenseDate,
          today,
        );
      } finally {
        tech.root.unmount();
      }

      setWorkspaceStateForTests({ membershipRole: "office" });
      const job = await renderNode(
        React.createElement(JobExpensesPanel, { jobId: "job-keep" }),
      );
      try {
        [...job.host.querySelectorAll("button")]
          .find((row) => row.textContent === "Scan receipt")
          ?.click();
        await new Promise((resolve) => setTimeout(resolve, 20));
        chooseFile(job.host, jpegFile("job.jpg"));
        await waitFor(
          () => Boolean(job.host.querySelector('input[type="date"]')),
          "job receipt dialog",
        );
        assert.equal(
          (job.host.querySelector('input[type="date"]') as HTMLInputElement).value,
          today,
        );
        [...job.host.querySelectorAll("button")]
          .find((row) => row.textContent === "Save")
          ?.click();
        await waitFor(
          () => remote.rows.filter((row) => row.vendor === "Future Mart").length === 3,
          "job future-date save",
        );
        assert.equal(
          remote.rows.filter((row) => row.vendor === "Future Mart").at(-1)
            ?.expenseDate,
          today,
        );
      } finally {
        job.root.unmount();
      }
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("shows loading, then a load error, without the empty-month copy", async () => {
    let finish: ((rows: Expense[]) => void) | null = null;
    const remote = memoryRemote();
    remote.load = () =>
      new Promise((resolve) => {
        finish = resolve;
      });
    setExpenseRemoteForTests(remote);
    const { ExpensesPage } = await import("../components/expenses/ExpensesPage.tsx");
    const { JobExpensesPanel } = await import(
      "../components/expenses/JobExpensesPanel.tsx"
    );
    const React = await import("react");

    const office = await renderNode(React.createElement(ExpensesPage));
    try {
      assert.equal((office.host.textContent || "").includes("Loading receipts…"), true);
      assert.equal(
        (office.host.textContent || "").includes("No receipts this month"),
        false,
      );
      assert.equal((office.host.textContent || "").includes("$0.00 on jobs"), false);
      await waitFor(() => finish !== null, "office load started");
      finish?.([]);
      await waitFor(
        () => (office.host.textContent || "").includes("No receipts this month"),
        `office empty month after load: ${office.host.textContent}`,
      );
    } finally {
      office.root.unmount();
    }

    const failing = memoryRemote();
    failing.load = async () => {
      throw new Error("database exploded");
    };
    setExpenseRemoteForTests(failing);
    const failed = await renderNode(
      React.createElement(
        "div",
        null,
        React.createElement(ExpensesPage),
        React.createElement(JobExpensesPanel, { jobId: "job-1" }),
      ),
    );
    try {
      await waitFor(
        () => (failed.host.textContent || "").includes("Couldn't load receipts"),
        "office load error",
      );
      const text = failed.host.textContent || "";
      assert.equal(text.includes("No receipts this month"), false);
      assert.equal(text.includes("Showing the last copy"), false);
      assert.equal(text.includes("No receipts on this job yet"), false);
      assert.equal(text.includes("$0.00 on jobs"), false);
      assert.equal(text.includes("database exploded"), false);
    } finally {
      failed.root.unmount();
    }

    setWorkspaceStateForTests({ membershipRole: "tech" });
    let releaseTech: ((rows: Expense[]) => void) | null = null;
    const techRemote = memoryRemote();
    techRemote.load = () =>
      new Promise((resolve) => {
        releaseTech = resolve;
      });
    setExpenseRemoteForTests(techRemote);
    const tech = await renderNode(React.createElement(ExpensesPage));
    try {
      assert.equal((tech.host.textContent || "").includes("Loading receipts…"), true);
      assert.equal((tech.host.textContent || "").includes("No receipts yet"), false);
      await waitFor(() => releaseTech !== null, "tech load started");
      releaseTech?.([]);
      await waitFor(
        () => (tech.host.textContent || "").includes("No receipts yet"),
        "tech empty after load",
      );
    } finally {
      tech.root.unmount();
    }
  });

  it("rejects a bad file and still saves a typed receipt", async () => {
    const remote = memoryRemote();
    setExpenseRemoteForTests(remote);
    await ensureExpensesHydrated();
    const { ExpensesPage } = await import("../components/expenses/ExpensesPage.tsx");
    const React = await import("react");
    const page = await renderNode(React.createElement(ExpensesPage));
    try {
      [...page.host.querySelectorAll("button")]
        .find((row) => row.textContent === "Add receipt")
        ?.click();
      await new Promise((resolve) => setTimeout(resolve, 20));
      chooseFile(
        page.host,
        new File([new Uint8Array(10 * 1024 * 1024 + 1)], "big.jpg", {
          type: "image/jpeg",
        }),
      );
      await waitFor(
        () => (page.host.textContent || "").includes("That file is over 10 MB."),
        "oversize file reason",
      );
      assert.equal(page.host.querySelector('input[type="date"]'), null);

      chooseFile(
        page.host,
        new File(["nope"], "notes.txt", { type: "text/plain" }),
      );
      await waitFor(
        () => (page.host.textContent || "").includes("Use a photo or a PDF."),
        "wrong type reason",
      );

      [...page.host.querySelectorAll("button")]
        .find((row) => row.textContent === "Type it in instead")
        ?.click();
      await waitFor(
        () => Boolean(page.host.querySelector("textarea")),
        "typed receipt form",
      );
      assert.equal(
        (page.host.textContent || "").includes("That file is over 10 MB."),
        false,
      );
      assert.equal(
        (page.host.textContent || "").includes("Use a photo or a PDF."),
        false,
      );
      const store = [...page.host.querySelectorAll("label.field")].find((row) =>
        (row.textContent || "").includes("Store"),
      )?.querySelector("input") as HTMLInputElement;
      setField(store, "Typed Supply");
      const total = page.host.querySelector(
        'input[placeholder="0.00"]',
      ) as HTMLInputElement;
      setField(total, "12.50");
      [...page.host.querySelectorAll("button")]
        .find((row) => row.textContent === "Save")
        ?.click();
      await waitFor(
        () => remote.rows.some((row) => row.vendor === "Typed Supply"),
        `typed save after bad file: ${page.host.textContent}`,
      );
      assert.equal(
        remote.rows.find((row) => row.vendor === "Typed Supply")?.totalCents,
        1250,
      );
    } finally {
      page.root.unmount();
    }
  });

  it("loads a saved photo, retries a failed load, and says when none is saved", async () => {
    const withPhoto = sample("exp-photo", {
      vendor: "Photo house",
      receiptPath: "org-a/user-a/exp-photo.jpg",
      receiptMime: "image/jpeg",
      jobId: "job-keep",
    });
    const remote = memoryRemote([withPhoto, sample("exp-plain", { vendor: "No photo" })]);
    let calls = 0;
    remote.signUrl = async (path) => {
      calls += 1;
      if (calls === 1) {
        await new Promise((resolve) => setTimeout(resolve, 40));
        throw new Error("sign failed");
      }
      return `https://files.example/${path}`;
    };
    setExpenseRemoteForTests(remote);
    await ensureExpensesHydrated();
    const { host, root } = await renderDialog(false, withPhoto);
    try {
      assert.equal((host.textContent || "").includes("Loading photo…"), true);
      assert.equal((host.textContent || "").includes("No photo saved"), false);
      await waitFor(
        () => (host.textContent || "").includes("Couldn't load the photo"),
        "photo load failure",
      );
      [...host.querySelectorAll("button")]
        .find((row) => row.textContent === "Try again")
        ?.click();
      await waitFor(
        () => Boolean(host.querySelector("img")),
        "photo after retry",
      );
      assert.equal(
        (host.querySelector("img") as HTMLImageElement).getAttribute("src"),
        "https://files.example/org-a/user-a/exp-photo.jpg",
      );
    } finally {
      root.unmount();
    }

    const plain = await renderDialog(false, sample("exp-plain", { vendor: "No photo" }));
    try {
      assert.equal((plain.host.textContent || "").includes("No photo saved"), true);
      assert.equal((plain.host.textContent || "").includes("Loading photo…"), false);
    } finally {
      plain.root.unmount();
    }
  });

  it("sends the job and shop cost together when the job choice changes", async () => {
    const existing = sample("exp-shop", {
      vendor: "Shop receipt",
      jobId: null,
      isShopCost: true,
      totalCents: 800,
    });
    const remote = memoryRemote([existing]);
    setExpenseRemoteForTests(remote);
    await ensureExpensesHydrated();
    upsertJob(
      emptyJob({
        id: "job-keep",
        title: "Keep this job",
        kind: "job",
        status: "scheduled",
        date: todayIsoDate(),
      }),
    );
    const { host, root } = await renderDialog(false, existing);
    try {
      const select = host.querySelector("select") as HTMLSelectElement;
      setSelect(select, "job-keep");
      await new Promise((resolve) => setTimeout(resolve, 20));
      [...host.querySelectorAll("button")]
        .find((row) => row.textContent === "Save")
        ?.click();
      await waitFor(() => remote.updates.length > 0, "job choice save");
      const patch = remote.updates.at(-1) || {};
      assert.equal(patch.job_id, "job-keep");
      assert.equal(patch.is_shop_cost, false);
    } finally {
      root.unmount();
    }
  });

  it("keeps a cancelled current job in the Job list", async () => {
    upsertJob(
      emptyJob({
        id: "job-cancelled",
        title: "Cancelled visit",
        kind: "job",
        status: "cancelled",
        date: todayIsoDate(),
      }),
    );
    const existing = sample("exp-cancelled", {
      vendor: "Old job receipt",
      jobId: "job-cancelled",
      totalCents: 600,
    });
    const remote = memoryRemote([existing]);
    setExpenseRemoteForTests(remote);
    await ensureExpensesHydrated();
    const { host, root } = await renderDialog(false, existing);
    try {
      const select = host.querySelector("select") as HTMLSelectElement;
      assert.equal(
        [...select.options].some((option) => option.value === "job-cancelled"),
        true,
      );
      assert.equal(select.value, "job-cancelled");
    } finally {
      root.unmount();
    }
  });

  it("reloads receipts after a save that followed a failed load", async () => {
    const existing = sample("exp-server", {
      vendor: "Server Supply",
      expenseDate: todayIsoDate(),
      jobId: "job-keep",
      totalCents: 1500,
    });
    const remote = memoryRemote([existing]);
    let loads = 0;
    let failLoads = true;
    remote.load = async () => {
      loads += 1;
      if (failLoads) throw new Error("database exploded");
      return remote.rows
        .filter((row) => row.status !== "void")
        .map((row) => ({ ...row }));
    };
    setExpenseRemoteForTests(remote);
    const { ExpensesPage } = await import("../components/expenses/ExpensesPage.tsx");
    const React = await import("react");
    const page = await renderNode(React.createElement(ExpensesPage));
    try {
      await waitFor(
        () => (page.host.textContent || "").includes("Couldn't load receipts"),
        "failed first load",
      );
      assert.equal((page.host.textContent || "").includes("Server Supply"), false);
      assert.equal((page.host.textContent || "").includes("$0.00 on jobs"), false);
      failLoads = false;

      [...page.host.querySelectorAll("button")]
        .find((row) => row.textContent === "Add receipt")
        ?.click();
      await new Promise((resolve) => setTimeout(resolve, 20));
      [...page.host.querySelectorAll("button")]
        .find((row) => row.textContent === "Type it in instead")
        ?.click();
      await waitFor(
        () => Boolean(page.host.querySelector('input[placeholder="0.00"]')),
        "typed receipt form",
      );
      const store = [...page.host.querySelectorAll("label.field")].find((row) =>
        (row.textContent || "").includes("Store"),
      )?.querySelector("input") as HTMLInputElement;
      setField(store, "Added After Failure");
      setField(
        page.host.querySelector('input[placeholder="0.00"]') as HTMLInputElement,
        "9.00",
      );
      [...page.host.querySelectorAll("button")]
        .find((row) => row.textContent === "Save")
        ?.click();
      await waitFor(
        () =>
          (page.host.textContent || "").includes("Added After Failure") &&
          (page.host.textContent || "").includes("Server Supply"),
        `full list after reload: ${page.host.textContent}`,
      );
      assert.equal(
        (page.host.textContent || "").includes("Couldn't load receipts"),
        false,
      );
      assert.equal(loads >= 2, true);
    } finally {
      page.root.unmount();
    }
  });

  it("keeps the load error when the reload after a save also fails", async () => {
    const remote = memoryRemote();
    remote.load = async () => {
      throw new Error("database exploded");
    };
    setExpenseRemoteForTests(remote);
    const { ExpensesPage } = await import("../components/expenses/ExpensesPage.tsx");
    const React = await import("react");
    const page = await renderNode(React.createElement(ExpensesPage));
    try {
      await waitFor(
        () => (page.host.textContent || "").includes("Couldn't load receipts"),
        "failed first load",
      );
      [...page.host.querySelectorAll("button")]
        .find((row) => row.textContent === "Add receipt")
        ?.click();
      await new Promise((resolve) => setTimeout(resolve, 20));
      [...page.host.querySelectorAll("button")]
        .find((row) => row.textContent === "Type it in instead")
        ?.click();
      await waitFor(
        () => Boolean(page.host.querySelector('input[placeholder="0.00"]')),
        "typed receipt form",
      );
      const store = [...page.host.querySelectorAll("label.field")].find((row) =>
        (row.textContent || "").includes("Store"),
      )?.querySelector("input") as HTMLInputElement;
      setField(store, "Still Unsynced");
      setField(
        page.host.querySelector('input[placeholder="0.00"]') as HTMLInputElement,
        "4.00",
      );
      [...page.host.querySelectorAll("button")]
        .find((row) => row.textContent === "Save")
        ?.click();
      await waitFor(
        () => remote.rows.some((row) => row.vendor === "Still Unsynced"),
        "receipt saved after failed load",
      );
      await new Promise((resolve) => setTimeout(resolve, 80));
      assert.equal(
        (page.host.textContent || "").includes("Couldn't load receipts"),
        true,
      );
      assert.equal((page.host.textContent || "").includes("database exploded"), false);
    } finally {
      page.root.unmount();
    }
  });
});

