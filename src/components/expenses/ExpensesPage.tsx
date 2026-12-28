"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useCan } from "@/components/auth/RoleGate";
import { AppDialog } from "@/components/AppDialog";
import {
  emptyReceiptDraft,
  ReceiptDialog,
  type ReceiptDraft,
} from "@/components/expenses/ReceiptDialog";
import { readExpenseReceipt } from "@/components/expenses/readReceipt";
import { displayName, getCustomersSnapshot } from "@/lib/customers";
import { expenseAddedByName, expenseJobFill } from "@/lib/expense-job-fill";
import {
  currentExpenseMonth,
  expenseDateLabel,
  expenseDay,
  expenseHref,
  expenseIsToFix,
  expenseMatchesSearch,
  expenseMonthAmounts,
  expenseMonthCaption,
  expenseMonthHeading,
  expenseMonthLabel,
  expenseNeedsJob,
  expenseNeedsTotal,
  expensesInMonth,
  olderReceiptsLinkLabel,
  olderReceiptsToFix,
  parseExpenseMonthParam,
  receiptNote,
  shiftExpenseMonth,
  techDayHeading,
  techReceipts,
} from "@/lib/expense-month";
import { receiptFileAllowed } from "@/lib/expense-receipt";
import {
  createExpenseId,
  ensureExpensesHydrated,
  formatMoney,
  getExpensesLoadState,
  getExpensesSnapshot,
  getServerExpensesLoadState,
  getServerExpensesSnapshot,
  subscribeExpenses,
  assignSuggestedExpenseJob,
  type Expense,
} from "@/lib/expenses";
import { getJob, getScheduleSnapshot, getServerScheduleSnapshot, subscribeSchedule, todayIsoDate } from "@/lib/schedule";
import {
  getServerTeamSnapshot,
  getTeamSnapshot,
  memberDisplayName,
  subscribeTeam,
} from "@/lib/team";
import { linkedTeamMemberId } from "@/lib/timesheets";
import { getWorkspaceState } from "@/lib/workspace/store";

function customerName(jobId: string | null): string {
  if (!jobId) return "";
  const job = getJob(jobId);
  if (!job?.customerId) return "";
  const customer = getCustomersSnapshot().customers.find(
    (item) => item.id === job.customerId,
  );
  return customer ? displayName(customer) : "";
}

function jobText(jobId: string | null): string {
  if (!jobId) return "";
  const job = getJob(jobId);
  if (!job) return "";
  const customer = customerName(jobId);
  return customer ? `${job.title} ${customer}` : job.title;
}

function memberIdForUser(userId: string | null): string | null {
  if (!userId) return null;
  return (
    getTeamSnapshot().members.find((member) => member.authUserId === userId)?.id ??
    null
  );
}

function usePhone(): boolean {
  const [phone, setPhone] = useState(false);
  useEffect(() => {
    const media = window.matchMedia("(max-width: 720px)");
    const sync = () => setPhone(media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);
  return phone;
}

export function ExpensesPage() {
  const canManage = useCan("action.expensesManage");
  if (!canManage) return <TechReceipts />;
  return <OfficeExpenses />;
}

function OfficeExpenses() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const phone = usePhone();
  const state = useSyncExternalStore(
    subscribeExpenses,
    getExpensesSnapshot,
    getServerExpensesSnapshot,
  );
  const schedule = useSyncExternalStore(
    subscribeSchedule,
    getScheduleSnapshot,
    getServerScheduleSnapshot,
  );
  const team = useSyncExternalStore(subscribeTeam, getTeamSnapshot, getServerTeamSnapshot);
  const today = todayIsoDate();
  const month =
    parseExpenseMonthParam(searchParams.get("month"), today) ||
    currentExpenseMonth(today);
  const toFixOnly = searchParams.get("fix") === "1";
  const [query, setQuery] = useState("");
  const [addOpen, setAddOpen] = useState(false);
  const [reading, setReading] = useState(false);
  const [draft, setDraft] = useState<ReceiptDraft | null>(null);
  const [existing, setExisting] = useState<Expense | null>(null);
  const [pageError, setPageError] = useState<string | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);
  const savingRef = useRef(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const readId = useRef(0);
  const load = useSyncExternalStore(
    subscribeExpenses,
    getExpensesLoadState,
    getServerExpensesLoadState,
  );

  useEffect(() => {
    void ensureExpensesHydrated();
  }, []);

  useEffect(() => {
    const raw = searchParams.get("month");
    if (!raw) return;
    if (parseExpenseMonthParam(raw, today)) return;
    router.replace(expenseHref({ month: currentExpenseMonth(today), today }), {
      scroll: false,
    });
  }, [router, searchParams, today]);

  function showMonth(next: string, history: "push" | "replace", fix = false) {
    const href = expenseHref({
      month: next,
      today,
      toFix: fix,
      search: searchParams.toString(),
    });
    if (history === "push") router.push(href, { scroll: false });
    else router.replace(href, { scroll: false });
  }

  const monthRows = useMemo(() => {
    void state;
    void schedule;
    void team;
    return expensesInMonth(state.expenses, month, undefined, today);
  }, [state, schedule, team, month, today]);

  const visible = monthRows.filter((expense) => {
    if (toFixOnly && !expenseIsToFix(expense)) return false;
    const person = expenseAddedByName(expense.createdByUserId, team.members);
    return expenseMatchesSearch(expense, query, jobText(expense.jobId), person);
  });

  const toFixCount = monthRows.filter(expenseIsToFix).length;
  const needsJob = monthRows.filter(expenseNeedsJob).length;
  const needsTotal = monthRows.filter(expenseNeedsTotal).length;
  const heading = expenseMonthHeading({
    receiptCount: monthRows.length,
    toFixCount,
    needsJob,
    needsTotal,
  });
  const older = olderReceiptsToFix(state.expenses, month, undefined, today);
  const amounts = expenseMonthAmounts(monthRows);
  const footerCents = visible.reduce((sum, row) => sum + row.totalCents, 0);
  const caption = expenseMonthCaption(month, today);
  const currentMonth = currentExpenseMonth(today);
  const firstLoad = load.phase === "loading" && !load.hasSavedCopy;
  const loadFailedEmpty = load.phase === "error" && !load.hasSavedCopy;

  function cancelRead() {
    readId.current += 1;
    setReading(false);
  }

  async function startPhoto(file: File) {
    const blocked = receiptFileAllowed(file);
    if (blocked) {
      setPageError(blocked);
      if (!draft) setAddOpen(true);
      return;
    }
    const id = ++readId.current;
    setAddOpen(false);
    setReading(true);
    setPageError(null);
    const previewUrl = URL.createObjectURL(file);
    const read = await readExpenseReceipt(file);
    if (id !== readId.current) {
      URL.revokeObjectURL(previewUrl);
      return;
    }
    const firstLine = read.lineHints[0]?.description || "";
    setExisting(null);
    setDraft({
      ...emptyReceiptDraft(createExpenseId()),
      vendor: read.vendor,
      expenseDate: read.expenseDate,
      totalCents: read.totalCents,
      currency: read.currency,
      notes: firstLine,
      lineHints: read.lineHints,
      rawEntities: read.rawEntities,
      ocrMode: read.ocrMode,
      file,
      previewUrl,
      mimeType: read.mimeType,
      fileName: read.fileName,
      readError: read.error,
      jobId: null,
      isShopCost: false,
    });
    setReading(false);
  }

  function closeAdd() {
    setAddOpen(false);
    setPageError(null);
  }

  function startManual() {
    closeAdd();
    setExisting(null);
    setDraft(emptyReceiptDraft(createExpenseId()));
  }

  function openReceipt(expense: Expense) {
    setExisting(expense);
    setDraft({
      ...emptyReceiptDraft(expense.id),
      vendor: expense.vendor,
      expenseDate: expense.expenseDate || expenseDay(expense),
      totalCents: expense.totalCents,
      currency: expense.currency,
      notes: expense.notes,
      jobId: expense.jobId,
      isShopCost: expense.isShopCost,
      lineHints: expense.lineHints,
      rawEntities: expense.rawEntities,
      ocrMode: expense.ocrMode,
      mimeType: expense.receiptMime,
      fileName: expense.receiptName,
    });
  }

  async function applyShownJob(expense: Expense, jobId: string) {
    if (savingRef.current) return;
    savingRef.current = true;
    setSavingId(expense.id);
    setPageError(null);
    try {
      await assignSuggestedExpenseJob(expense.id, jobId);
    } catch (err) {
      setPageError(err instanceof Error ? err.message : "This receipt was not saved.");
    } finally {
      // Keep the row actions disabled briefly so a second click cannot hit a button that replaced this one.
      window.setTimeout(() => {
        savingRef.current = false;
        setSavingId(null);
      }, 500);
    }
  }

  const addPrimary = toFixCount === 0;

  return (
    <div className="profile-page settings-page expenses-page expenses-week-page is-ready">
      <header className="expenses-top">
        <div>
          <h1 className="page-title">Expenses</h1>
          <div className="expenses-month-nav">
            <button
              type="button"
              className="btn"
              aria-label="Previous month"
              onClick={() => showMonth(shiftExpenseMonth(month, -1), "push")}
            >
              ←
            </button>
            <div>
              <strong>{expenseMonthLabel(month)}</strong>
              {caption ? <span className="expenses-month-caption">{caption}</span> : null}
            </div>
            <button
              type="button"
              className="btn"
              aria-label="Next month"
              disabled={month >= currentMonth}
              onClick={() => showMonth(shiftExpenseMonth(month, 1), "push")}
            >
              →
            </button>
          </div>
        </div>
        <button
          type="button"
          className={`btn expenses-add-desktop${addPrimary ? " btn-primary" : ""}`}
          onClick={() => setAddOpen(true)}
        >
          Add receipt
        </button>
      </header>

      {load.phase === "error" && load.hasSavedCopy ? (
        <p className="expenses-warn">
          {load.error}. Showing the last copy for this shop.
        </p>
      ) : null}
      {loadFailedEmpty ? (
        <p className="expenses-error" role="alert">
          {load.error}
        </p>
      ) : null}
      {pageError ? (
        <p className="expenses-error" role="alert">
          {pageError}
        </p>
      ) : null}

      <section className="expenses-next">
        <h2>{firstLoad ? "Loading receipts…" : loadFailedEmpty ? "Receipts" : heading.heading}</h2>
        {firstLoad || loadFailedEmpty ? null : <p>{heading.line}</p>}
        {older && !firstLoad && !loadFailedEmpty ? (
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => showMonth(older.month, "push", true)}
          >
            {olderReceiptsLinkLabel(older.count)}
          </button>
        ) : null}
      </section>

      <div className="expenses-filters">
        <label className="field expenses-search">
          <span className="field-label">Search</span>
          <input
            className="field-control"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Store, note, job, or person"
          />
        </label>
        <div className="chip-row" role="group" aria-label="Receipt filter">
          <button
            type="button"
            className={`chip${toFixOnly ? "" : " is-selected"}`}
            onClick={() => showMonth(month, "replace")}
          >
            All
          </button>
          <button
            type="button"
            className={`chip${toFixOnly ? " is-selected" : ""}`}
            onClick={() => showMonth(month, "replace", true)}
          >
            To fix ({toFixCount})
          </button>
        </div>
      </div>

      {firstLoad ? (
        <p className="field-hint">Loading receipts…</p>
      ) : loadFailedEmpty ? null : visible.length === 0 ? (
        <p className="field-hint">
          {query.trim()
            ? "No receipts match your search."
            : toFixOnly
              ? "Nothing to fix. Every receipt is done."
              : monthRows.length === 0
                ? "No receipts this month"
                : "No receipts match your search."}
        </p>
      ) : (
        <>
          <div className="expenses-table-wrap expenses-office-table">
            <table className="inventory-table expenses-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Receipt</th>
                  <th>Job</th>
                  <th>Added by</th>
                  <th>Total</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((expense) => (
                  <OfficeRow
                    key={expense.id}
                    expense={expense}
                    saving={savingId !== null}
                    onOpen={() => openReceipt(expense)}
                    onUseJob={(jobId) => void applyShownJob(expense, jobId)}
                  />
                ))}
              </tbody>
            </table>
          </div>
          <div className="expenses-office-blocks">
            {visible.map((expense) => (
              <OfficeBlock
                key={expense.id}
                expense={expense}
                saving={savingId !== null}
                onOpen={() => openReceipt(expense)}
                onUseJob={(jobId) => void applyShownJob(expense, jobId)}
              />
            ))}
          </div>
          <p className="expenses-footer-total">Showing {formatMoney(footerCents)}</p>
        </>
      )}

      {firstLoad || loadFailedEmpty ? null : (
        <p className="expenses-month-line">
          {formatMoney(amounts.onJobs)} on jobs, {formatMoney(amounts.shopCosts)} shop costs
          {amounts.notOnJob > 0
            ? `, ${formatMoney(amounts.notOnJob)} not on a job yet.`
            : "."}
        </p>
      )}

      <div className="expenses-bottom-bar">
        <button type="button" className="btn btn-primary" onClick={() => setAddOpen(true)}>
          Add receipt
        </button>
      </div>

      <input
        ref={fileRef}
        type="file"
        accept={
          phone
            ? "image/*"
            : "image/jpeg,image/png,image/webp,image/heic,image/heif,application/pdf"
        }
        capture={phone ? "environment" : undefined}
        className="sr-only"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void startPhoto(file);
          event.target.value = "";
        }}
      />

      {addOpen ? (
        <AppDialog
          title="Add receipt"
          onClose={() => {
            if (!reading) closeAdd();
          }}
        >
          {pageError ? (
            <p className="expenses-error" role="alert">
              {pageError}
            </p>
          ) : null}
          <div className="timesheets-dialog-actions">
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => fileRef.current?.click()}
            >
              {phone ? "Take a photo" : "Choose a photo or PDF"}
            </button>
            <button type="button" className="btn" onClick={startManual}>
              Type it in instead
            </button>
            <button type="button" className="btn" onClick={closeAdd}>
              Cancel
            </button>
          </div>
        </AppDialog>
      ) : null}

      {reading ? (
        <AppDialog title="Reading…" onClose={cancelRead}>
          <p>Reading…</p>
        </AppDialog>
      ) : null}

      {draft ? (
        <ReceiptDialog
          draft={draft}
          existing={existing}
          tech={false}
          onClose={() => {
            if (draft.previewUrl) URL.revokeObjectURL(draft.previewUrl);
            setDraft(null);
            setExisting(null);
          }}
          onSaved={() => undefined}
        />
      ) : null}
    </div>
  );
}

function suggestedJobId(expense: Expense): string | null {
  if (!expenseNeedsJob(expense)) return null;
  return expenseJobFill({
    memberId: memberIdForUser(expense.createdByUserId),
    expenseDate: expenseDay(expense),
    today: todayIsoDate(),
    jobs: getScheduleSnapshot().jobs,
  }).jobId;
}

function OfficeRow({
  expense,
  saving,
  onOpen,
  onUseJob,
}: {
  expense: Expense;
  saving: boolean;
  onOpen: () => void;
  onUseJob: (jobId: string) => void;
}) {
  const job = expense.jobId ? getJob(expense.jobId) : null;
  const suggestion = suggestedJobId(expense);
  const suggested = suggestion ? getJob(suggestion) : null;
  const note = receiptNote(expense.notes, expense.lineHints[0]?.description);
  return (
    <tr>
      <td>{expenseDateLabel(expenseDay(expense))}</td>
      <td>
        <button type="button" className="text-link expenses-store" onClick={onOpen}>
          {expense.vendor || "No store"}
        </button>
        {note ? <span className="field-hint">{note}</span> : null}
      </td>
      <td>
        <JobCell expense={expense} jobTitle={job?.title || ""} suggested={suggested?.title || ""} />
      </td>
      <td>{expenseAddedByName(expense.createdByUserId, getTeamSnapshot().members)}</td>
      <td>
        {expense.totalCents > 0 ? (
          formatMoney(expense.totalCents, expense.currency)
        ) : (
          <span className="chip expenses-flag">Missing</span>
        )}
      </td>
      <td>
        <RowAction
          expense={expense}
          suggestion={suggestion}
          saving={saving}
          onOpen={onOpen}
          onUseJob={onUseJob}
        />
      </td>
    </tr>
  );
}

function OfficeBlock({
  expense,
  saving,
  onOpen,
  onUseJob,
}: {
  expense: Expense;
  saving: boolean;
  onOpen: () => void;
  onUseJob: (jobId: string) => void;
}) {
  const job = expense.jobId ? getJob(expense.jobId) : null;
  const suggestion = suggestedJobId(expense);
  const suggested = suggestion ? getJob(suggestion) : null;
  const note = receiptNote(expense.notes, expense.lineHints[0]?.description);
  return (
    <article className="expenses-block">
      <button type="button" className="text-link expenses-store" onClick={onOpen}>
        {expense.vendor || "No store"}
      </button>
      {note ? <p className="field-hint">{note}</p> : null}
      <p>
        {expenseDateLabel(expenseDay(expense))} ·{" "}
        {expenseAddedByName(expense.createdByUserId, getTeamSnapshot().members)}
      </p>
      <p>
        {expense.totalCents > 0 ? (
          formatMoney(expense.totalCents, expense.currency)
        ) : (
          <span className="expenses-flag">Missing</span>
        )}
      </p>
      <JobCell expense={expense} jobTitle={job?.title || ""} suggested={suggested?.title || ""} />
      <RowAction
        expense={expense}
        suggestion={suggestion}
        saving={saving}
        onOpen={onOpen}
        onUseJob={onUseJob}
      />
    </article>
  );
}

function JobCell({
  expense,
  jobTitle,
  suggested,
}: {
  expense: Expense;
  jobTitle: string;
  suggested: string;
}) {
  if (expense.jobId) {
    const customer = customerName(expense.jobId);
    return (
      <Link href={`/jobs/${expense.jobId}`}>
        {jobTitle}
        {customer ? ` · ${customer}` : ""}
      </Link>
    );
  }
  if (expense.isShopCost) return <span>Shop cost</span>;
  return (
    <span className="expenses-job-need">
      <span className="chip expenses-flag">Needs a job</span>
      {suggested ? <span className="field-hint">Suggested: {suggested}</span> : null}
    </span>
  );
}

function RowAction({
  expense,
  suggestion,
  saving,
  onOpen,
  onUseJob,
}: {
  expense: Expense;
  suggestion: string | null;
  saving: boolean;
  onOpen: () => void;
  onUseJob: (jobId: string) => void;
}) {
  if (expenseNeedsJob(expense) && expense.totalCents > 0 && suggestion) {
    return (
      <div className="expenses-row-actions">
        <button
          type="button"
          className="btn btn-primary"
          disabled={saving}
          onClick={() => onUseJob(suggestion)}
        >
          Use this job
        </button>
        <button type="button" className="btn btn-ghost" disabled={saving} onClick={onOpen}>
          Pick another
        </button>
      </div>
    );
  }
  if (expenseNeedsJob(expense)) {
    return (
      <button type="button" className="btn btn-primary" disabled={saving} onClick={onOpen}>
        Choose job
      </button>
    );
  }
  if (expenseNeedsTotal(expense)) {
    return (
      <button type="button" className="btn btn-primary" disabled={saving} onClick={onOpen}>
        Add total
      </button>
    );
  }
  return null;
}

function TechReceipts() {
  const phone = usePhone();
  const state = useSyncExternalStore(
    subscribeExpenses,
    getExpensesSnapshot,
    getServerExpensesSnapshot,
  );
  const schedule = useSyncExternalStore(
    subscribeSchedule,
    getScheduleSnapshot,
    getServerScheduleSnapshot,
  );
  const today = todayIsoDate();
  const [reading, setReading] = useState(false);
  const [draft, setDraft] = useState<ReceiptDraft | null>(null);
  const [existing, setExisting] = useState<Expense | null>(null);
  const [pageError, setPageError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const readId = useRef(0);
  const load = useSyncExternalStore(
    subscribeExpenses,
    getExpensesLoadState,
    getServerExpensesLoadState,
  );

  useEffect(() => {
    void ensureExpensesHydrated();
  }, []);

  const rows = useMemo(() => {
    void state;
    void schedule;
    const workspace = getWorkspaceState();
    const own = workspace.userId
      ? state.expenses.filter(
          (expense) => expense.createdByUserId === workspace.userId,
        )
      : state.expenses.filter((expense) => {
          // Local preview has no signed-in user. A tech's own saves carry their roster name.
          const memberId = linkedTeamMemberId();
          const member = getTeamSnapshot().members.find((row) => row.id === memberId);
          const name = member ? memberDisplayName(member) : "";
          return Boolean(name) && expense.createdByName === name;
        });
    return techReceipts(own, today);
  }, [state, schedule, today]);

  const firstLoad = load.phase === "loading" && !load.hasSavedCopy;
  const loadFailedEmpty = load.phase === "error" && !load.hasSavedCopy;

  function cancelRead() {
    readId.current += 1;
    setReading(false);
  }

  const groups: Array<{ day: string; rows: Expense[] }> = [];
  for (const expense of rows) {
    const day = expenseDay(expense);
    const last = groups[groups.length - 1];
    if (!last || last.day !== day) groups.push({ day, rows: [expense] });
    else last.rows.push(expense);
  }

  async function startPhoto(file: File) {
    const blocked = receiptFileAllowed(file);
    if (blocked) {
      setPageError(blocked);
      return;
    }
    const id = ++readId.current;
    setReading(true);
    setPageError(null);
    const previewUrl = URL.createObjectURL(file);
    const read = await readExpenseReceipt(file);
    if (id !== readId.current) {
      URL.revokeObjectURL(previewUrl);
      return;
    }
    const fill = expenseJobFill({
      memberId: linkedTeamMemberId(),
      expenseDate: read.expenseDate,
      today,
      jobs: getScheduleSnapshot().jobs,
    });
    setExisting(null);
    setDraft({
      ...emptyReceiptDraft(createExpenseId()),
      vendor: read.vendor,
      expenseDate: read.expenseDate,
      totalCents: read.totalCents,
      currency: read.currency,
      notes: read.lineHints[0]?.description || "",
      lineHints: read.lineHints,
      rawEntities: read.rawEntities,
      ocrMode: read.ocrMode,
      file,
      previewUrl,
      mimeType: read.mimeType,
      fileName: read.fileName,
      readError: read.error,
      jobId: fill.jobId,
      runningVisit: fill.running,
    });
    setReading(false);
  }

  function openReceipt(expense: Expense) {
    setExisting(expense);
    setDraft({
      ...emptyReceiptDraft(expense.id),
      vendor: expense.vendor,
      expenseDate: expense.expenseDate || expenseDay(expense),
      totalCents: 0,
      notes: expense.notes,
      jobId: expense.jobId,
      isShopCost: expense.isShopCost,
      mimeType: expense.receiptMime,
      fileName: expense.receiptName,
    });
  }

  return (
    <div className="profile-page settings-page expenses-page expenses-tech-page is-ready">
      <header className="expenses-top">
        <h1 className="page-title">My receipts</h1>
        <button
          type="button"
          className="btn btn-primary expenses-scan-desktop"
          onClick={() => fileRef.current?.click()}
        >
          Scan receipt
        </button>
      </header>
      {load.phase === "error" && load.hasSavedCopy ? (
        <p className="expenses-warn">
          {load.error}. Showing the last copy for this shop.
        </p>
      ) : null}
      {loadFailedEmpty ? (
        <p className="expenses-error" role="alert">
          {load.error}
        </p>
      ) : null}
      {pageError ? (
        <p className="expenses-error" role="alert">
          {pageError}
        </p>
      ) : null}
      {firstLoad ? (
        <p className="field-hint">Loading receipts…</p>
      ) : loadFailedEmpty ? null : rows.length === 0 ? (
        <p className="field-hint">No receipts yet. Scan one to add it.</p>
      ) : (
        groups.map((group) => (
          <section key={group.day} className="expenses-tech-day">
            <h2>{techDayHeading(group.day, today)}</h2>
            <ul>
              {group.rows.map((expense) => (
                <li key={expense.id}>
                  <button
                    type="button"
                    className="expenses-tech-receipt"
                    onClick={() => openReceipt(expense)}
                  >
                    <strong>{expense.vendor || "No store"}</strong>
                    {expense.notes ? <span>{expense.notes}</span> : null}
                    <span>
                      {expense.jobId
                        ? getJob(expense.jobId)?.title || "Job"
                        : expense.isShopCost
                          ? "Shop cost"
                          : "Pick a job"}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
      <div className="expenses-bottom-bar">
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => fileRef.current?.click()}
        >
          Scan receipt
        </button>
      </div>
      <input
        ref={fileRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/heic,image/heif,application/pdf"
        capture={phone ? "environment" : undefined}
        className="sr-only"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void startPhoto(file);
          event.target.value = "";
        }}
      />
      {reading ? (
        <AppDialog title="Reading…" onClose={cancelRead}>
          <p>Reading…</p>
        </AppDialog>
      ) : null}
      {draft ? (
        <ReceiptDialog
          draft={draft}
          existing={existing}
          tech
          onClose={() => {
            if (draft.previewUrl) URL.revokeObjectURL(draft.previewUrl);
            setDraft(null);
            setExisting(null);
          }}
          onSaved={() => undefined}
        />
      ) : null}
    </div>
  );
}
