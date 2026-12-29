/** Month, to-fix, and total helpers for the Expenses screens. */

import { scheduleTimeZone } from "./schedule";

export type ExpenseMonthRow = {
  id: string;
  vendor: string;
  expenseDate: string | null;
  totalCents: number;
  jobId: string | null;
  isShopCost: boolean;
  status: string;
  notes: string;
  createdByUserId: string | null;
  createdAt: string;
};

export function shopLocalDay(
  iso: string,
  timeZone = scheduleTimeZone(),
): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso.slice(0, 10);
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(date);
  } catch {
    return iso.slice(0, 10);
  }
}

/** The day a receipt belongs to. A missing date uses the shop-local day it was added. */
export function expenseDay(
  expense: Pick<ExpenseMonthRow, "expenseDate" | "createdAt">,
  timeZone = scheduleTimeZone(),
): string {
  if (expense.expenseDate) return expense.expenseDate;
  return shopLocalDay(expense.createdAt, timeZone);
}

/** A new receipt cannot keep a date after today in the shop time zone. */
export function receiptDateForSave(
  date: string | null | undefined,
  today: string,
): string {
  if (!date || date > today) return today;
  return date;
}

/** Show a receipt date as "Dec 22". */
export function expenseDateLabel(day: string): string {
  const [year, month, date] = day.split("-").map(Number);
  if (!year || !month || !date) return day;
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, month - 1, date)));
}

/**
 * Month a receipt is listed in. An existing date after today stays reachable
 * in the current month so office can correct it.
 */
export function expenseListMonth(
  expense: Pick<ExpenseMonthRow, "expenseDate" | "createdAt">,
  today: string,
  timeZone = scheduleTimeZone(),
): string {
  const day = expenseDay(expense, timeZone);
  if (day > today) return currentExpenseMonth(today);
  return day.slice(0, 7);
}

export function expenseMonthKey(
  expense: Pick<ExpenseMonthRow, "expenseDate" | "createdAt">,
  timeZone = scheduleTimeZone(),
): string {
  return expenseDay(expense, timeZone).slice(0, 7);
}

export function currentExpenseMonth(today: string): string {
  return today.slice(0, 7);
}

export function shiftExpenseMonth(month: string, delta: number): string {
  const [year, monthNumber] = month.split("-").map(Number);
  const shifted = new Date(Date.UTC(year, monthNumber - 1 + delta, 1));
  const nextYear = shifted.getUTCFullYear();
  const nextMonth = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  return `${nextYear}-${nextMonth}`;
}

export function expenseMonthLabel(month: string): string {
  const [year, monthNumber] = month.split("-").map(Number);
  if (!year || !monthNumber) return month;
  return new Intl.DateTimeFormat("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, monthNumber - 1, 1)));
}

export function expenseMonthCaption(
  month: string,
  today: string,
): "This month" | "Last month" | null {
  const current = currentExpenseMonth(today);
  if (month === current) return "This month";
  if (month === shiftExpenseMonth(current, -1)) return "Last month";
  return null;
}

/** Invalid or future months are ignored. */
export function parseExpenseMonthParam(
  raw: string | null | undefined,
  today: string,
): string | null {
  if (!raw || !/^\d{4}-\d{2}$/.test(raw)) return null;
  const monthNumber = Number(raw.slice(5, 7));
  if (monthNumber < 1 || monthNumber > 12) return null;
  if (raw > currentExpenseMonth(today)) return null;
  return raw;
}

export function expenseHref(opts: {
  month: string;
  today: string;
  toFix?: boolean;
  search?: string;
}): string {
  const params = new URLSearchParams();
  if (opts.search) {
    for (const [key, value] of new URLSearchParams(opts.search)) {
      if (key === "month" || key === "fix") continue;
      params.append(key, value);
    }
  }
  if (opts.month !== currentExpenseMonth(opts.today)) {
    params.set("month", opts.month);
  }
  if (opts.toFix) params.set("fix", "1");
  const query = params.toString();
  return query ? `/expenses?${query}` : "/expenses";
}

export function expenseNeedsTotal(
  expense: Pick<ExpenseMonthRow, "totalCents" | "status">,
): boolean {
  return expense.status !== "void" && expense.totalCents === 0;
}

export function expenseNeedsJob(
  expense: Pick<ExpenseMonthRow, "jobId" | "isShopCost" | "status">,
): boolean {
  if (expense.status === "void") return false;
  if (expense.jobId) return false;
  return !expense.isShopCost;
}

export function expenseIsToFix(
  expense: Pick<
    ExpenseMonthRow,
    "jobId" | "isShopCost" | "totalCents" | "status"
  >,
): boolean {
  return expenseNeedsJob(expense) || expenseNeedsTotal(expense);
}

function receiptWord(count: number): string {
  return count === 1 ? "receipt" : "receipts";
}

export function expenseMonthHeading(opts: {
  receiptCount: number;
  toFixCount: number;
  needsJob: number;
  needsTotal: number;
}): { heading: string; line: string } {
  if (opts.receiptCount === 0) {
    return {
      heading: "No receipts this month",
      line: "Add one to get started.",
    };
  }
  if (opts.toFixCount === 0) {
    return {
      heading: "All receipts are done",
      line: "Every receipt has a total and a job, or is a shop cost.",
    };
  }
  const parts: string[] = [];
  if (opts.needsJob > 0) {
    parts.push(
      `${opts.needsJob} ${opts.needsJob === 1 ? "needs" : "need"} a job`,
    );
  }
  if (opts.needsTotal > 0) {
    parts.push(
      `${opts.needsTotal} ${opts.needsTotal === 1 ? "needs" : "need"} a total`,
    );
  }
  return {
    heading: `${opts.toFixCount} ${receiptWord(opts.toFixCount)} to fix`,
    line: `${parts.join(", ")}. Job costs may be low until these are done.`,
  };
}

export function olderReceiptsToFix<T extends ExpenseMonthRow>(
  expenses: T[],
  month: string,
  timeZone = scheduleTimeZone(),
  today?: string,
): { count: number; month: string } | null {
  const listMonth = (expense: T) =>
    today
      ? expenseListMonth(expense, today, timeZone)
      : expenseMonthKey(expense, timeZone);
  const older = expenses.filter(
    (expense) => expenseIsToFix(expense) && listMonth(expense) < month,
  );
  if (!older.length) return null;
  const latest = older
    .map((expense) => listMonth(expense))
    .sort()
    .at(-1);
  if (!latest) return null;
  return { count: older.length, month: latest };
}

export function olderReceiptsLinkLabel(count: number): string {
  return `${count} older ${receiptWord(count)} to fix`;
}

export function expensesInMonth<T extends ExpenseMonthRow>(
  expenses: T[],
  month: string,
  timeZone = scheduleTimeZone(),
  today?: string,
): T[] {
  const listMonth = (expense: T) =>
    today
      ? expenseListMonth(expense, today, timeZone)
      : expenseMonthKey(expense, timeZone);
  return expenses
    .filter(
      (expense) => expense.status !== "void" && listMonth(expense) === month,
    )
    .sort((a, b) => {
      const day = expenseDay(b, timeZone).localeCompare(expenseDay(a, timeZone));
      if (day !== 0) return day;
      return b.createdAt.localeCompare(a.createdAt);
    });
}

export function expenseMonthAmounts(
  expenses: Array<
    Pick<ExpenseMonthRow, "totalCents" | "jobId" | "isShopCost" | "status">
  >,
): { onJobs: number; shopCosts: number; notOnJob: number; total: number } {
  let onJobs = 0;
  let shopCosts = 0;
  let notOnJob = 0;
  for (const expense of expenses) {
    if (expense.status === "void") continue;
    if (expense.jobId) onJobs += expense.totalCents;
    else if (expense.isShopCost) shopCosts += expense.totalCents;
    else notOnJob += expense.totalCents;
  }
  return {
    onJobs,
    shopCosts,
    notOnJob,
    total: onJobs + shopCosts + notOnJob,
  };
}

export function expenseMatchesSearch(
  expense: Pick<ExpenseMonthRow, "vendor" | "notes">,
  query: string,
  jobText: string,
  person: string,
): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return (
    expense.vendor.toLowerCase().includes(q) ||
    expense.notes.toLowerCase().includes(q) ||
    jobText.toLowerCase().includes(q) ||
    person.toLowerCase().includes(q)
  );
}

export function jobChoice(value: string): {
  jobId: string | null;
  isShopCost: boolean;
} {
  if (value === "shop") return { jobId: null, isShopCost: true };
  if (!value) return { jobId: null, isShopCost: false };
  return { jobId: value, isShopCost: false };
}

export function jobChoiceValue(
  jobId: string | null,
  isShopCost: boolean,
): string {
  if (jobId) return jobId;
  if (isShopCost) return "shop";
  return "";
}

export type ExpenseJobOption = {
  id: string;
  title: string;
  customerId: string | null;
  kind: string;
  status: string;
  date: string;
  visits?: Array<{ date?: string | null }> | null;
};

function jobTouchesRange(
  job: ExpenseJobOption,
  start: string,
  end: string,
): boolean {
  if (job.date >= start && job.date <= end) return true;
  return (job.visits || []).some(
    (visit) => visit.date && visit.date >= start && visit.date <= end,
  );
}

/** Open jobs and jobs from the last 60 days, newest first, plus the current job. */
export function expenseJobOptions(
  jobs: ExpenseJobOption[],
  today: string,
  currentJobId: string | null,
  daysBack = 60,
): ExpenseJobOption[] {
  const start = shiftIsoDate(today, -daysBack);
  const picked = jobs.filter((job) => {
    if (job.kind !== "job") return false;
    if (currentJobId && job.id === currentJobId) return true;
    if (job.status === "cancelled") return false;
    const open = job.status !== "done";
    if (open) return true;
    return jobTouchesRange(job, start, today);
  });
  return picked.sort((a, b) => {
    const byDate = b.date.localeCompare(a.date);
    if (byDate !== 0) return byDate;
    return a.title.localeCompare(b.title);
  });
}

export function shiftIsoDate(isoDate: string, days: number): string {
  const [year, month, day] = isoDate.split("-").map(Number);
  const shifted = new Date(Date.UTC(year, month - 1, day + days));
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const d = String(shifted.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function techReceipts<T extends ExpenseMonthRow>(
  expenses: T[],
  today: string,
  timeZone = scheduleTimeZone(),
): T[] {
  const start = shiftIsoDate(today, -60);
  return expenses
    .filter((expense) => {
      if (expense.status === "void") return false;
      const day = expenseDay(expense, timeZone);
      return day >= start && day <= today;
    })
    .sort((a, b) => {
      const day = expenseDay(b, timeZone).localeCompare(expenseDay(a, timeZone));
      if (day !== 0) return day;
      return b.createdAt.localeCompare(a.createdAt);
    });
}

export function techDayHeading(day: string, today: string): string {
  if (day === today) return "Today";
  if (day === shiftIsoDate(today, -1)) return "Yesterday";
  const [year, month, date] = day.split("-").map(Number);
  if (!year || !month || !date) return day;
  return new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, month - 1, date)));
}

export function receiptNote(
  notes: string,
  firstLine: string | null | undefined,
): string {
  if (notes.trim()) return notes;
  return (firstLine || "").trim();
}
