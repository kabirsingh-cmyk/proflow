import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, it } from "node:test";
import { Window } from "happy-dom";
import { confirmExpenseCategorizeProposal } from "./backoffice/expense.ts";
import { suggestJobForExpense } from "./backoffice/expense-build.ts";
import {
  BACKOFFICE_STORAGE_KEY,
  ensureBackofficeHydrated,
  ensurePendingProposal,
  getBackofficeProposalById,
} from "./backoffice/store.ts";
import { expenseAddedByName, fillJobForExpense } from "./expense-job-fill.ts";
import {
  readCopySize,
  receiptFileAllowed,
  receiptMimeType,
  shouldSkipReceiptRead,
  shrinkReceiptForRead,
} from "./expense-receipt.ts";
import {
  createExpense,
  ensureExpensesHydrated,
  expenseLoadColumns,
  expenseSamplesAllowed,
  getExpensesSnapshot,
  getExpensesSyncError,
  setExpenseRemoteForTests,
  updateExpense,
  uploadExpenseReceipt,
  type Expense,
  type ExpenseRemote,
} from "./expenses.ts";
import { clearFlowEventLog, getFlowEventLog } from "./flow/log.ts";
import { parseExpenseReceipt } from "./google/document-ai.ts";
import {
  resetWorkspace,
  setWorkspaceStateForTests,
} from "./workspace/store.ts";

type Call = {
  kind: string;
  id?: string;
  orgId?: string;
  patch?: Record<string, unknown>;
  hideAmounts?: boolean;
  bytes?: number;
  fileType?: string;
};

function sampleExpense(id: string, patch: Partial<Expense> = {}): Expense {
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
    createdByUserId: null,
    createdAt: "2026-12-20T18:00:00.000Z",
    updatedAt: "2026-12-20T18:00:00.000Z",
    ocrMode: "manual",
    ...patch,
  };
}

function memoryRemote(seed: Expense[] = []): ExpenseRemote & {
  calls: Call[];
  rows: Expense[];
} {
  const rows = seed.map((row) => ({ ...row }));
  const calls: Call[] = [];
  return {
    rows,
    calls,
    async load(orgId, hideAmounts) {
      calls.push({ kind: "load", orgId, hideAmounts });
      return rows
        .filter((row) => row.status !== "void")
        .map((row) => ({ ...row }));
    },
    async insert(_orgId, expense) {
      calls.push({ kind: "insert", id: expense.id });
      if (rows.some((row) => row.id === expense.id)) {
        throw new Error("duplicate");
      }
      rows.push({ ...expense });
    },
    async update(_orgId, id, patch) {
      calls.push({ kind: "update", id, patch: { ...patch } });
      const row = rows.find((item) => item.id === id);
      if (!row) return 0;
      if (typeof patch.vendor === "string") row.vendor = patch.vendor;
      if (typeof patch.notes === "string") row.notes = patch.notes;
      if (typeof patch.category === "string") row.category = patch.category;
      if (typeof patch.total_cents === "number") row.totalCents = patch.total_cents;
      if (Array.isArray(patch.line_hints)) {
        row.lineHints = patch.line_hints as Expense["lineHints"];
      }
      if (patch.raw_entities === null || Array.isArray(patch.raw_entities)) {
        row.rawEntities = patch.raw_entities as Expense["rawEntities"];
      }
      if (patch.job_id === null || typeof patch.job_id === "string") {
        row.jobId = patch.job_id as string | null;
      }
      if (typeof patch.is_shop_cost === "boolean") {
        row.isShopCost = patch.is_shop_cost;
      }
      if (patch.status === "void") row.status = "void";
      return 1;
    },
    async upload(_path, file) {
      calls.push({ kind: "upload", bytes: file.size, fileType: file.type });
    },
  };
}

let browserWindow: (Window & { happyDOM: { close: () => Promise<void> } }) | null =
  null;

function installDom() {
  browserWindow = new Window({ url: "http://localhost/" });
  const scope = globalThis as typeof globalThis & Record<string, unknown>;
  for (const key of [
    "document",
    "Event",
    "CustomEvent",
    "localStorage",
    "sessionStorage",
    "HTMLElement",
    "HTMLCanvasElement",
    "Image",
    "File",
    "Blob",
    "FileReader",
    "createImageBitmap",
  ] as const) {
    if (browserWindow[key] != null) scope[key] = browserWindow[key];
  }
  scope.window = browserWindow;
}

function installCanvasShrink() {
  const scope = globalThis as typeof globalThis & {
    createImageBitmap?: (file: Blob) => Promise<{
      width: number;
      height: number;
      close: () => void;
    }>;
  };
  scope.createImageBitmap = async () => ({
    width: 3200,
    height: 2400,
    close() {},
  });
  const originalCreate = document.createElement.bind(document);
  document.createElement = ((tag: string) => {
    if (tag !== "canvas") return originalCreate(tag);
    const canvas = {
      width: 0,
      height: 0,
      getContext() {
        return { drawImage() {} };
      },
      toBlob(cb: (blob: Blob | null) => void) {
        cb(new Blob([new Uint8Array(120_000)], { type: "image/jpeg" }));
      },
    };
    return canvas as unknown as HTMLCanvasElement;
  }) as typeof document.createElement;
}

async function largeJpeg(): Promise<File> {
  return new File([new Uint8Array(6_000_000)], "receipt.jpg", {
    type: "image/jpeg",
  });
}

describe("receipts you can trust", () => {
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

  it("returns blanks when a read finds nothing, and does not use sample data in a real shop", async () => {
    const parsed = await parseExpenseReceipt({
      contentBase64: "abc",
      mimeType: "image/jpeg",
      allowDemo: false,
    }).catch(() => null);
    if (parsed) {
      assert.equal(parsed.vendor, "");
      assert.equal(parsed.totalCents, null);
      assert.equal(parsed.mode, "live");
    }
    assert.notEqual(parsed?.vendor, "Johnstone Supply");
    assert.equal(expenseSamplesAllowed(), false);

    const demo = await parseExpenseReceipt({
      contentBase64: "abc",
      mimeType: "image/jpeg",
      allowDemo: true,
    });
    if (demo.mode === "demo") {
      assert.equal(expenseSamplesAllowed(), false);
    }

    const size = readCopySize(4000, 3000);
    assert.equal(Math.max(size.width, size.height), 2000);

    installCanvasShrink();
    const photo = await largeJpeg();
    assert.equal(photo.size, 6_000_000);
    const copy = await shrinkReceiptForRead(photo);
    assert.equal(copy.shrunk, true);
    assert.ok(copy.blob.size < photo.size);
    assert.equal(
      shouldSkipReceiptRead({ shrunk: copy.shrunk, byteLength: copy.blob.size }),
      false,
    );

    const original = new File([new Uint8Array(6_000_000)], "receipt.jpg", {
      type: "image/jpeg",
    });
    assert.equal(original.size, 6_000_000);
    const remote = memoryRemote();
    setExpenseRemoteForTests(remote);
    await uploadExpenseReceipt({ expenseId: "exp-photo", file: original });
    assert.equal(
      remote.calls.find((call) => call.kind === "upload")?.bytes,
      original.size,
    );
  });

  it("edits one receipt and only the changed fields", async () => {
    const remote = memoryRemote([
      sampleExpense("exp-a", { vendor: "A", notes: "old" }),
      sampleExpense("exp-b", { vendor: "B" }),
    ]);
    setExpenseRemoteForTests(remote);
    await ensureExpensesHydrated();
    remote.rows[1].vendor = "B newer";
    remote.rows[0].notes = "kept from the other device";
    await updateExpense("exp-a", { vendor: "A edited" });
    const update = remote.calls.find((call) => call.kind === "update");
    assert.equal(update?.id, "exp-a");
    assert.equal(update?.patch?.vendor, "A edited");
    assert.equal("notes" in (update?.patch || {}), false);
    assert.equal("total_cents" in (update?.patch || {}), false);
    assert.equal(remote.rows[1].vendor, "B newer");
    assert.equal(remote.rows[0].notes, "kept from the other device");
  });

  it("keeps a failed save from looking successful, and retry uses one id", async () => {
    const remote = memoryRemote();
    let uploads = 0;
    remote.upload = async (_path, file) => {
      uploads += 1;
      remote.calls.push({ kind: "upload", bytes: file.size });
      if (uploads === 1) throw new Error("photo upload failed");
    };
    let inserts = 0;
    const insert = remote.insert.bind(remote);
    remote.insert = async (orgId, expense) => {
      inserts += 1;
      if (inserts === 1) throw new Error("add failed");
      await insert(orgId, expense);
    };
    setExpenseRemoteForTests(remote);

    const photo = new File([new Uint8Array([1, 2, 3])], "receipt.jpg", {
      type: "image/jpeg",
    });
    await assert.rejects(() =>
      uploadExpenseReceipt({ expenseId: "exp-retry", file: photo }),
    );
    assert.equal(remote.rows.length, 0);
    assert.equal(getExpensesSnapshot().expenses.length, 0);

    await assert.rejects(() =>
      createExpense({
        id: "exp-retry",
        vendor: "Fuel",
        expenseDate: "2026-12-20",
        totalCents: 1000,
      }),
    );
    assert.equal(getExpensesSnapshot().expenses.length, 0);
    const saved = await createExpense({
      id: "exp-retry",
      vendor: "Fuel",
      expenseDate: "2026-12-20",
      totalCents: 1000,
    });
    assert.equal(saved.id, "exp-retry");
    assert.equal(remote.rows.filter((row) => row.id === "exp-retry").length, 1);

    remote.update = async () => 0;
    await ensureExpensesHydrated();
    await assert.rejects(() => updateExpense("exp-retry", { notes: "nope" }));
    assert.equal(
      getExpensesSnapshot().expenses.find((row) => row.id === "exp-retry")?.notes,
      "",
    );
  });

  it("keeps the last list when a load fails, and an empty shop uploads nothing", async () => {
    const remote = memoryRemote([sampleExpense("exp-keep")]);
    setExpenseRemoteForTests(remote);
    await ensureExpensesHydrated();
    assert.equal(getExpensesSnapshot().expenses[0]?.id, "exp-keep");
    remote.load = async () => {
      remote.calls.push({ kind: "load" });
      throw new Error("load failed");
    };
    await ensureExpensesHydrated();
    assert.equal(getExpensesSnapshot().expenses[0]?.id, "exp-keep");
    assert.ok(getExpensesSyncError());
    assert.equal(
      remote.calls.some((call) => call.kind === "insert"),
      false,
    );

    const empty = memoryRemote();
    setExpenseRemoteForTests(empty);
    setWorkspaceStateForTests({ orgId: "org-empty", orgSlug: "shop-empty" });
    await ensureExpensesHydrated();
    assert.equal(empty.rows.length, 0);
    assert.equal(getExpensesSnapshot().expenses.length, 0);
    assert.equal(
      empty.calls.some((call) => call.kind === "insert"),
      false,
    );
  });

  it("does not show or upload another shop's receipts", async () => {
    const remote = memoryRemote([sampleExpense("exp-a")]);
    setExpenseRemoteForTests(remote);
    await ensureExpensesHydrated();
    assert.equal(getExpensesSnapshot().expenses[0]?.id, "exp-a");
    remote.load = async (orgId) => {
      remote.calls.push({ kind: "load", orgId });
      return orgId === "org-b" ? [sampleExpense("exp-b")] : [];
    };
    setWorkspaceStateForTests({ orgId: "org-b", orgSlug: "shop-b" });
    assert.equal(
      getExpensesSnapshot().expenses.some((row) => row.id === "exp-a"),
      false,
    );
    await ensureExpensesHydrated();
    assert.deepEqual(
      getExpensesSnapshot().expenses.map((row) => row.id),
      ["exp-b"],
    );
    assert.equal(
      remote.calls.some((call) => call.kind === "insert"),
      false,
    );
  });

  it("does not ask for a tech's amounts, and a tech edit does not send a total", async () => {
    const columns = expenseLoadColumns(true);
    assert.equal(columns.includes("total_cents"), false);
    assert.equal(columns.includes("line_hints"), false);
    assert.equal(columns.includes("raw_entities"), false);

    const remote = memoryRemote([
      sampleExpense("exp-tech", { totalCents: 5000 }),
    ]);
    setExpenseRemoteForTests(remote);
    setWorkspaceStateForTests({ membershipRole: "tech" });
    await ensureExpensesHydrated();
    assert.equal(
      remote.calls.find((call) => call.kind === "load")?.hideAmounts,
      true,
    );
    remote.rows[0].totalCents = 8800;
    await updateExpense("exp-tech", { notes: "filters", totalCents: 1 });
    const update = remote.calls.find((call) => call.kind === "update");
    assert.equal("total_cents" in (update?.patch || {}), false);
    assert.equal(remote.rows[0].totalCents, 8800);
    assert.equal(remote.rows[0].notes, "filters");
  });

  it("saves the signed-in person's name, and shows a dash when the person is unknown", async () => {
    const remote = memoryRemote();
    setExpenseRemoteForTests(remote);
    const saved = await createExpense({
      vendor: "Fuel",
      expenseDate: "2026-12-20",
      totalCents: 1200,
    });
    assert.equal(saved.createdByName, "Alex Rivera");
    assert.equal(saved.createdByUserId, "user-a");
    assert.equal(
      expenseAddedByName(null, [
        { authUserId: "user-a", fullName: "Alex Rivera" },
      ]),
      "–",
    );
    assert.equal(
      expenseAddedByName("missing", [
        { authUserId: "user-a", fullName: "Alex Rivera" },
      ]),
      "–",
    );
  });

  it("fills a job from a running visit, one visit, or nothing", () => {
    const jobs = [
      {
        id: "job-run",
        assigneeId: "mem-1",
        status: "in_progress",
        date: "2026-12-20",
        visits: [{ date: "2026-12-20" }],
      },
      {
        id: "job-other",
        assigneeId: "mem-1",
        status: "scheduled",
        date: "2026-12-20",
        visits: [{ date: "2026-12-20" }],
      },
    ];
    assert.equal(
      fillJobForExpense({
        memberId: "mem-1",
        expenseDate: "2026-12-20",
        today: "2026-12-20",
        jobs,
      }),
      "job-run",
    );
    assert.equal(
      fillJobForExpense({
        memberId: "mem-1",
        expenseDate: "2026-12-21",
        today: "2026-12-20",
        jobs: [
          {
            id: "job-one",
            assigneeId: "mem-1",
            status: "scheduled",
            date: "2026-12-21",
          },
        ],
      }),
      "job-one",
    );
    assert.equal(
      fillJobForExpense({
        memberId: "mem-1",
        expenseDate: "2026-12-20",
        today: "2026-12-19",
        jobs,
      }),
      null,
    );
    assert.equal(
      fillJobForExpense({
        memberId: "mem-1",
        expenseDate: "2026-12-22",
        today: "2026-12-20",
        jobs,
      }),
      null,
    );
    assert.equal(
      fillJobForExpense({
        memberId: "mem-1",
        expenseDate: "2026-12-20",
        today: "2026-12-20",
        jobs: [
          {
            id: "job-cancelled",
            assigneeId: "mem-1",
            status: "cancelled",
            date: "2026-12-20",
          },
        ],
      }),
      null,
    );
  });

  it("suggests no job for an unrelated receipt, and confirming does not replace a job set since", async () => {
    const match = suggestJobForExpense({
      vendor: "Shell",
      notes: "fuel",
      jobs: [
        {
          id: "job-open",
          title: "Lobby visit",
          service: "HVAC",
          notes: "Morning",
          internalNotes: null,
          status: "scheduled",
          customerId: "cus-1",
          customerName: "North",
          date: "2026-12-02",
        },
      ],
    });
    assert.equal(match, null);

    const remote = memoryRemote([
      sampleExpense("exp-old", {
        vendor: "Johnstone Supply",
        notes: "filters for RTU",
        category: "",
        jobId: null,
      }),
    ]);
    setExpenseRemoteForTests(remote);
    await ensureExpensesHydrated();
    window.localStorage.removeItem(BACKOFFICE_STORAGE_KEY);
    await ensureBackofficeHydrated();
    const created = await ensurePendingProposal({
      skill: "expense",
      type: "expense.categorize_propose",
      fingerprint: "expense.categorize:exp-old",
      payload: {
        title: "Link receipt",
        expenseId: "exp-old",
        vendor: "Johnstone Supply",
        totalCents: 4200,
        currency: "USD",
        currentCategory: "",
        currentJobId: null,
        currentJobTitle: null,
        proposedCategory: "Parts",
        proposedJobId: "job-suggested",
        proposedJobTitle: "RTU filter + belt PM",
      },
      reason: "Matched receipt text",
    });
    assert.ok(created?.proposal.id);
    await updateExpense("exp-old", { jobId: "job-chosen" });
    const result = await confirmExpenseCategorizeProposal(created!.proposal.id);
    assert.equal(result.ok, true);
    assert.equal(remote.rows[0].jobId, "job-chosen");
    assert.equal(remote.rows[0].category, "Parts");

    remote.update = async () => {
      throw new Error("save failed");
    };
    const again = await ensurePendingProposal({
      skill: "expense",
      type: "expense.categorize_propose",
      fingerprint: "expense.categorize:exp-old-fail",
      payload: {
        title: "Link receipt",
        expenseId: "exp-old",
        vendor: "Johnstone Supply",
        totalCents: 4200,
        currency: "USD",
        currentCategory: "Parts",
        currentJobId: "job-chosen",
        proposedCategory: "Parts",
        proposedJobId: "job-chosen",
      },
      reason: "Already linked",
    });
    assert.ok(again?.proposal.id);
    const failed = await confirmExpenseCategorizeProposal(again!.proposal.id);
    assert.equal(failed.ok, false);
    assert.equal(getBackofficeProposalById(again!.proposal.id)?.status, "pending");
  });

  it("does not let a load that started earlier overwrite a newer receipt", async () => {
    const remote = memoryRemote([sampleExpense("exp-old")]);
    let release: (() => void) | null = null;
    let loads = 0;
    const load = remote.load.bind(remote);
    remote.load = async (orgId, hideAmounts) => {
      loads += 1;
      if (loads === 1) {
        await new Promise<void>((resolve) => {
          release = resolve;
        });
        return [sampleExpense("exp-old")];
      }
      return load(orgId, hideAmounts);
    };
    setExpenseRemoteForTests(remote);
    const pending = ensureExpensesHydrated();
    await waitFor(() => release != null);
    await createExpense({
      id: "exp-new",
      vendor: "New receipt",
      expenseDate: "2026-12-21",
      totalCents: 1500,
    });
    release!();
    await pending;
    assert.equal(
      getExpensesSnapshot().expenses.some((row) => row.id === "exp-new"),
      true,
    );
    assert.ok(loads >= 2);
  });

  it("loads the new shop if the shop changes during a load, and keeps a save out of the new shop", async () => {
    const remote = memoryRemote();
    let releaseLoad: (() => void) | null = null;
    let delayOrgA = true;
    remote.load = async (orgId) => {
      remote.calls.push({ kind: "load", orgId });
      if (orgId === "org-a" && delayOrgA) {
        delayOrgA = false;
        await new Promise<void>((resolve) => {
          releaseLoad = resolve;
        });
        return [sampleExpense("exp-a")];
      }
      return orgId === "org-b"
        ? [sampleExpense("exp-b")]
        : [sampleExpense("exp-a")];
    };
    setExpenseRemoteForTests(remote);
    const loading = ensureExpensesHydrated();
    await waitFor(() => releaseLoad != null);
    setWorkspaceStateForTests({ orgId: "org-b", orgSlug: "shop-b" });
    releaseLoad!();
    await loading;
    assert.deepEqual(
      getExpensesSnapshot().expenses.map((row) => row.id),
      ["exp-b"],
    );
    assert.equal(
      remote.calls.some((call) => call.kind === "load" && call.orgId === "org-b"),
      true,
    );
    let releaseInsert: (() => void) | null = null;
    const insert = remote.insert.bind(remote);
    remote.insert = async (orgId, expense) => {
      await new Promise<void>((resolve) => {
        releaseInsert = resolve;
      });
      await insert(orgId, expense);
    };
    setWorkspaceStateForTests({ orgId: "org-a", orgSlug: "shop-a" });
    await ensureExpensesHydrated();
    const creating = createExpense({
      id: "exp-switch",
      vendor: "Fuel",
      expenseDate: "2026-12-21",
      totalCents: 900,
    });
    await waitFor(() => releaseInsert != null);
    setWorkspaceStateForTests({ orgId: "org-b", orgSlug: "shop-b" });
    releaseInsert!();
    await creating;
    assert.equal(
      getExpensesSnapshot().expenses.some((row) => row.id === "exp-switch"),
      false,
    );

    let releaseUpdate: (() => void) | null = null;
    const update = remote.update.bind(remote);
    remote.update = async (orgId, id, patch) => {
      await new Promise<void>((resolve) => {
        releaseUpdate = resolve;
      });
      return update(orgId, id, patch);
    };
    remote.rows.splice(
      0,
      remote.rows.length,
      sampleExpense("exp-edit", { vendor: "Before" }),
    );
    remote.load = async (orgId) => {
      remote.calls.push({ kind: "load", orgId });
      return orgId === "org-a"
        ? remote.rows.map((row) => ({ ...row }))
        : [sampleExpense("exp-b")];
    };
    setWorkspaceStateForTests({ orgId: "org-a", orgSlug: "shop-a" });
    await ensureExpensesHydrated();
    const editing = updateExpense("exp-edit", { vendor: "After" });
    await waitFor(() => releaseUpdate != null);
    setWorkspaceStateForTests({ orgId: "org-b", orgSlug: "shop-b" });
    releaseUpdate!();
    await editing;
    assert.equal(
      getExpensesSnapshot().expenses.some((row) => row.id === "exp-edit"),
      false,
    );
  });

  it("retries a lost create reply as one receipt and keeps the later values", async () => {
    const remote = memoryRemote();
    let attempts = 0;
    const insert = remote.insert.bind(remote);
    remote.insert = async (orgId, expense) => {
      attempts += 1;
      if (attempts === 1) {
        await insert(orgId, expense);
        throw new Error("reply lost");
      }
      throw new Error("duplicate");
    };
    setExpenseRemoteForTests(remote);
    await createExpense({
      id: "exp-lost",
      vendor: "Fuel",
      expenseDate: "2026-12-21",
      totalCents: 1100,
    }).catch(() => null);
    assert.equal(remote.rows.length, 1);
    const saved = await createExpense({
      id: "exp-lost",
      vendor: "Fuel edited",
      expenseDate: "2026-12-21",
      totalCents: 1400,
      notes: "changed before retry",
    });
    assert.equal(saved.vendor, "Fuel edited");
    assert.equal(remote.rows.filter((row) => row.id === "exp-lost").length, 1);
    assert.equal(remote.rows[0]?.vendor, "Fuel edited");
    assert.equal(remote.rows[0]?.notes, "changed before retry");
    assert.equal(remote.rows[0]?.totalCents, 1400);
  });

  it("does not record a save under a shop that was opened during the save", async () => {
    const remote = memoryRemote([sampleExpense("exp-edit", { vendor: "Before" })]);
    let releaseInsert: (() => void) | null = null;
    let releaseUpdate: (() => void) | null = null;
    const insert = remote.insert.bind(remote);
    const update = remote.update.bind(remote);
    remote.insert = async (orgId, expense) => {
      await new Promise<void>((resolve) => {
        releaseInsert = resolve;
      });
      await insert(orgId, expense);
    };
    remote.update = async (orgId, id, patch) => {
      await new Promise<void>((resolve) => {
        releaseUpdate = resolve;
      });
      return update(orgId, id, patch);
    };
    setExpenseRemoteForTests(remote);
    await ensureExpensesHydrated();
    clearFlowEventLog();

    const creating = createExpense({
      id: "exp-event",
      vendor: "Fuel",
      expenseDate: "2026-12-21",
      totalCents: 900,
    });
    await waitFor(() => releaseInsert != null);
    setWorkspaceStateForTests({ orgId: "org-b", orgSlug: "shop-b" });
    releaseInsert!();
    await creating;
    assert.equal(
      getFlowEventLog().some(
        (event) =>
          event.entityId === "exp-event" && event.organizationId === "org-b",
      ),
      false,
    );

    setWorkspaceStateForTests({ orgId: "org-a", orgSlug: "shop-a" });
    await ensureExpensesHydrated();
    clearFlowEventLog();
    const editing = updateExpense("exp-edit", { vendor: "After" });
    await waitFor(() => releaseUpdate != null);
    setWorkspaceStateForTests({ orgId: "org-b", orgSlug: "shop-b" });
    releaseUpdate!();
    await editing;
    assert.equal(
      getFlowEventLog().some(
        (event) =>
          event.entityId === "exp-edit" && event.organizationId === "org-b",
      ),
      false,
    );
  });

  it("saves a tech retry's new total, lines, and read data without loading amounts", async () => {
    const remote = memoryRemote();
    let attempts = 0;
    const insert = remote.insert.bind(remote);
    remote.insert = async (orgId, expense) => {
      attempts += 1;
      if (attempts === 1) {
        await insert(orgId, expense);
        throw new Error("reply lost");
      }
      throw new Error("duplicate");
    };
    setExpenseRemoteForTests(remote);
    setWorkspaceStateForTests({ membershipRole: "tech" });
    await createExpense({
      id: "exp-tech-retry",
      vendor: "First store",
      expenseDate: "2026-12-21",
      totalCents: 1100,
      lineHints: [
        {
          description: "First line",
          amountCents: 1100,
          quantity: 1,
          productCode: "",
        },
      ],
      rawEntities: [{ type: "total", mentionText: "11.00", confidence: 0.9 }],
    }).catch(() => null);
    assert.equal(remote.rows[0]?.totalCents, 1100);

    const saved = await createExpense({
      id: "exp-tech-retry",
      vendor: "Second store",
      expenseDate: "2026-12-21",
      totalCents: 2500,
      lineHints: [
        {
          description: "Second line",
          amountCents: 2500,
          quantity: 1,
          productCode: "",
        },
      ],
      rawEntities: [{ type: "total", mentionText: "25.00", confidence: 0.8 }],
    });
    assert.equal(saved.id, "exp-tech-retry");
    assert.equal(remote.rows.filter((row) => row.id === "exp-tech-retry").length, 1);
    assert.equal(remote.rows[0]?.totalCents, 2500);
    assert.equal(remote.rows[0]?.lineHints[0]?.description, "Second line");
    assert.equal(remote.rows[0]?.rawEntities?.[0]?.mentionText, "25.00");
    assert.equal(
      remote.calls.some((call) => call.kind === "load" && call.hideAmounts === true),
      true,
    );
    assert.equal(
      remote.calls.some((call) => call.kind === "load" && call.hideAmounts === false),
      false,
    );

    remote.rows[0].totalCents = 2500;
    await ensureExpensesHydrated();
    await updateExpense("exp-tech-retry", { notes: "filters", totalCents: 1 });
    const edit = remote.calls.filter((call) => call.kind === "update").at(-1);
    assert.equal("total_cents" in (edit?.patch || {}), false);
    assert.equal(remote.rows[0]?.totalCents, 2500);
    assert.equal(expenseLoadColumns(true).includes("total_cents"), false);
  });

  it("applies an edit to the latest list after the save", async () => {
    const remote = memoryRemote([sampleExpense("exp-a", { vendor: "A" })]);
    let release: (() => void) | null = null;
    const update = remote.update.bind(remote);
    remote.update = async (orgId, id, patch) => {
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      return update(orgId, id, patch);
    };
    setExpenseRemoteForTests(remote);
    await ensureExpensesHydrated();
    const editing = updateExpense("exp-a", { vendor: "A edited" });
    await waitFor(() => release != null);
    await createExpense({
      id: "exp-b",
      vendor: "B",
      expenseDate: "2026-12-21",
      totalCents: 800,
    });
    release!();
    await editing;
    const ids = getExpensesSnapshot().expenses.map((row) => row.id).sort();
    assert.deepEqual(ids, ["exp-a", "exp-b"]);
    assert.equal(
      getExpensesSnapshot().expenses.find((row) => row.id === "exp-a")?.vendor,
      "A edited",
    );
  });

  it("does not say or record a job when confirming skipped that job", async () => {
    const remote = memoryRemote([
      sampleExpense("exp-skip", {
        vendor: "Johnstone Supply",
        category: "",
        jobId: null,
      }),
    ]);
    setExpenseRemoteForTests(remote);
    await ensureExpensesHydrated();
    window.localStorage.removeItem(BACKOFFICE_STORAGE_KEY);
    await ensureBackofficeHydrated();
    const created = await ensurePendingProposal({
      skill: "expense",
      type: "expense.categorize_propose",
      fingerprint: "expense.categorize:exp-skip",
      payload: {
        title: "Link receipt",
        expenseId: "exp-skip",
        vendor: "Johnstone Supply",
        totalCents: 4200,
        currency: "USD",
        currentCategory: "",
        currentJobId: null,
        currentJobTitle: null,
        proposedCategory: "Parts",
        proposedJobId: "job-suggested",
        proposedJobTitle: "RTU filter + belt PM",
      },
      reason: "Matched receipt text",
    });
    assert.ok(created?.proposal.id);
    await updateExpense("exp-skip", { jobId: "job-chosen" });
    const result = await confirmExpenseCategorizeProposal(created!.proposal.id);
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.message.includes("job"), false);
    assert.equal(result.message.includes("RTU"), false);
    assert.equal(remote.rows[0]?.jobId, "job-chosen");
    const recorded = getBackofficeProposalById(created!.proposal.id);
    assert.equal(recorded?.payload.proposedJobId, "job-chosen");
    assert.notEqual(recorded?.payload.proposedJobId, "job-suggested");
  });

  it("rejects image types the bucket does not accept, and reads a missing type from the extension", async () => {
    assert.equal(
      receiptFileAllowed({ size: 12, type: "image/gif", name: "receipt.gif" }),
      "Use a photo or a PDF.",
    );
    assert.equal(receiptMimeType("receipt.jpg", ""), "image/jpeg");
    assert.equal(
      receiptFileAllowed({ size: 12, type: "", name: "receipt.jpg" }),
      null,
    );
    const remote = memoryRemote();
    setExpenseRemoteForTests(remote);
    const gif = new File([new Uint8Array([1, 2, 3])], "receipt.gif", {
      type: "image/gif",
    });
    await assert.rejects(() =>
      uploadExpenseReceipt({ expenseId: "exp-gif", file: gif }),
    );
    assert.equal(
      remote.calls.some((call) => call.kind === "upload"),
      false,
    );
  });

  it("uploads an untyped receipt with the type from the file name", async () => {
    const remote = memoryRemote();
    setExpenseRemoteForTests(remote);
    const file = new File([new Uint8Array([1, 2, 3])], "receipt.jpg", {
      type: "",
    });
    assert.equal(file.type, "");
    await uploadExpenseReceipt({ expenseId: "exp-untyped", file });
    const upload = remote.calls.find((call) => call.kind === "upload");
    assert.equal(upload?.fileType, "image/jpeg");
  });

  it("saves a receipt as manual when reading found nothing", async () => {
    const scope = globalThis as typeof globalThis & Record<string, unknown>;
    for (const key of [
      "HTMLInputElement",
      "HTMLTextAreaElement",
      "HTMLSelectElement",
      "Node",
      "URL",
      "Blob",
      "File",
    ] as const) {
      if (browserWindow?.[key] != null) scope[key] = browserWindow[key];
    }
    if (browserWindow?.navigator != null) {
      Object.defineProperty(scope, "navigator", {
        configurable: true,
        value: browserWindow.navigator,
      });
    }
    scope.requestAnimationFrame = (run: FrameRequestCallback) =>
      setTimeout(() => run(Date.now()), 0);
    const remote = memoryRemote();
    setExpenseRemoteForTests(remote);
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          ok: true,
          vendor: "",
          expenseDate: null,
          totalCents: null,
          currency: "USD",
          lineHints: [],
          rawEntities: [],
          mode: "live",
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      )) as typeof fetch;
    const React = await import("react");
    const { createRoot } = await import("react-dom/client");
    const { ReceiptDialog, emptyReceiptDraft } = await import(
      "../components/expenses/ReceiptDialog.tsx"
    );
    const { readExpenseReceipt } = await import(
      "../components/expenses/readReceipt.ts"
    );
    const photo = new File([new Uint8Array([1, 2, 3])], "receipt.jpg", {
      type: "image/jpeg",
    });
    const read = await readExpenseReceipt(photo);
    assert.equal(read.error?.includes("couldn't read this receipt"), true);
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    try {
      root.render(
        React.createElement(ReceiptDialog, {
          draft: {
            ...emptyReceiptDraft("exp-manual"),
            file: photo,
            fileName: photo.name,
            mimeType: "image/jpeg",
            previewUrl: "blob:receipt",
            readError: read.error,
            ocrMode: "manual",
          },
          existing: null,
          tech: false,
          onClose() {},
          onSaved() {},
        }),
      );
      await waitFor(() =>
        [...host.querySelectorAll("p")].some((row) =>
          row.textContent?.includes("couldn't read this receipt"),
        ),
      );
      assert.equal(
        [...host.querySelectorAll("p")].some((row) =>
          row.textContent?.includes("couldn't read this receipt"),
        ),
        true,
      );
      const vendor = [...host.querySelectorAll("label")]
        .find((row) => row.textContent?.includes("Store"))
        ?.querySelector("input") as HTMLInputElement;
      const total = [...host.querySelectorAll("input")].find(
        (row) => row.getAttribute("placeholder") === "0.00",
      ) as HTMLInputElement;
      const setValue = (element: HTMLInputElement, value: string) => {
        const proto = Object.getOwnPropertyDescriptor(
          window.HTMLInputElement.prototype,
          "value",
        );
        proto?.set?.call(element, value);
        element.dispatchEvent(new Event("input", { bubbles: true }));
        element.dispatchEvent(new Event("change", { bubbles: true }));
      };
      setValue(vendor, "Fuel stop");
      setValue(total, "12.00");
      const save = [...host.querySelectorAll("button")].find(
        (row) => row.textContent === "Save",
      );
      save?.click();
      for (let tries = 0; tries < 40; tries += 1) {
        if (getExpensesSnapshot().expenses.length === 1) break;
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      assert.equal(getExpensesSnapshot().expenses[0]?.ocrMode, "manual");
    } finally {
      root.unmount();
      globalThis.fetch = originalFetch;
    }
  });

  it("loads expenses for job margins and refreshes when they arrive", () => {
    const source = readFileSync(
      new URL("../components/timesheets/JobMarginsPanel.tsx", import.meta.url),
      "utf8",
    );
    assert.match(source, /ensureExpensesHydrated/);
    assert.match(source, /subscribeExpenses/);
    assert.match(source, /void expenses/);
  });
});

async function waitFor(ready: () => boolean) {
  for (let i = 0; i < 50; i += 1) {
    if (ready()) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("timed out");
}
