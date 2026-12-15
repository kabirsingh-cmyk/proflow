/**
 * Pure helpers for expense.categorize_propose + expense.job_cost_gap_flag.
 * Shared by browser sync and AI candidates (no React / store deps).
 */

export const EXPENSE_CATEGORY_OPTIONS = [
  "Parts",
  "Materials",
  "Fuel",
  "Subcontractor",
  "Tools",
  "Office",
  "Other",
] as const;

export type ExpenseCategoryOption = (typeof EXPENSE_CATEGORY_OPTIONS)[number];

/** Minimum billable / gap for job-cost flag (mirrors underbill floors). */
export const JOB_COST_GAP_MIN_BILLABLE_CENTS = 1000;
export const JOB_COST_GAP_MIN_GAP_CENTS = 1000;
/** Flag when costs exceed billable by ≥5% (and absolute min). */
export const JOB_COST_GAP_MIN_PCT = 0.05;

export type ExpenseLineHintLike = {
  description?: string | null;
  productCode?: string | null;
};

export type ExpenseJobCandidate = {
  id: string;
  title: string;
  service: string | null;
  notes: string | null;
  internalNotes: string | null;
  status: string;
  customerId: string | null;
  customerName: string | null;
  date: string | null;
};

export function expenseCategorizeFingerprint(expenseId: string): string {
  return `expense.categorize:${expenseId}`;
}

export function expenseJobCostGapFingerprint(jobId: string): string {
  return `expense.job_cost_gap:${jobId}`;
}

function money(cents: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
  }).format((cents || 0) / 100);
}

function haystack(parts: Array<string | null | undefined>): string {
  return parts
    .filter((p): p is string => Boolean(p && p.trim()))
    .join(" ")
    .toLowerCase();
}

/**
 * Suggest a category from vendor / line text. Returns null when already set
 * to a non-empty value (caller decides whether to re-propose).
 */
export function suggestExpenseCategory(opts: {
  vendor: string;
  notes?: string | null;
  lineHints?: ExpenseLineHintLike[];
  currentCategory?: string | null;
}): ExpenseCategoryOption | null {
  const current = (opts.currentCategory || "").trim();
  if (current) return null;

  const hay = haystack([
    opts.vendor,
    opts.notes,
    ...(opts.lineHints || []).flatMap((l) => [
      l.description || "",
      l.productCode || "",
    ]),
  ]);

  if (
    /johnstone|ferguson|carrier|trane|lennox|york|daikin|filter|belt|txv|contactor|capacitor|refrigerant|r-?410|r-?22|coil|compressor|valve|sku|part\b/.test(
      hay,
    )
  ) {
    return "Parts";
  }
  if (
    /home depot|lowe'?s|ace hardware|supply house|pipe|fitting|copper|pvc|duct|insulation|screw|fastener/.test(
      hay,
    )
  ) {
    return "Materials";
  }
  if (/shell|chevron|exxon|mobil|fuel|gas station|diesel|gasoline|petrol/.test(hay)) {
    return "Fuel";
  }
  if (/subcontract|sub-?contractor|labor only|temp labor|crew hire/.test(hay)) {
    return "Subcontractor";
  }
  if (/tool|harbor freight|milwaukee|dewalt|rental|lease/.test(hay)) {
    return "Tools";
  }
  if (/office|staples|amazon|software|saas|postage|shipping label/.test(hay)) {
    return "Office";
  }
  if (hay.trim()) return "Other";
  return null;
}

/**
 * Score open jobs whose title/service/notes tokens appear in receipt text.
 * Higher score = better match. Returns null when nothing scores.
 */
export function suggestJobForExpense(opts: {
  vendor: string;
  notes?: string | null;
  lineHints?: ExpenseLineHintLike[];
  jobs: ExpenseJobCandidate[];
}): { job: ExpenseJobCandidate; score: number; reason: string } | null {
  const hay = haystack([
    opts.vendor,
    opts.notes,
    ...(opts.lineHints || []).flatMap((l) => [
      l.description || "",
      l.productCode || "",
    ]),
  ]);
  if (!hay.trim() || !opts.jobs.length) return null;

  let best: { job: ExpenseJobCandidate; score: number; reason: string } | null =
    null;

  for (const job of opts.jobs) {
    if (job.status === "cancelled") continue;
    const label = job.title?.trim() || job.service?.trim() || "Visit";
    const tokens = [job.title, job.service, job.notes, job.internalNotes]
      .filter(Boolean)
      .join(" ")
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length >= 5);
    let score = 0;
    const hits: string[] = [];
    for (const t of tokens) {
      if (hay.includes(t)) {
        score += t.length >= 8 ? 3 : 2;
        hits.push(t);
      }
    }
    const customer = (job.customerName || "").toLowerCase().trim();
    if (customer.length >= 4 && hay.includes(customer)) {
      score += 4;
      hits.push(customer);
    }
    // Prefer open / recent over completed when tied.
    if (job.status !== "done") score += 1;
    if (score <= 0) continue;
    if (!best || score > best.score) {
      best = {
        job,
        score,
        reason: hits.length
          ? `Matched “${hits[0]}” on ${label}`
          : `Matched receipt text to ${label}`,
      };
    }
  }

  // HVAC supply-house fallback: prefer an open HVAC job when vendor is known.
  if (
    !best &&
    /johnstone|ferguson|carrier|trane|lennox|york|daikin/.test(hay)
  ) {
    const openHvac = opts.jobs.find(
      (j) =>
        j.status !== "cancelled" &&
        j.status !== "done" &&
        /hvac|rtu|filter|belt|chiller|split/i.test(
          `${j.title} ${j.service || ""} ${j.notes || ""}`,
        ),
    );
    if (openHvac) {
      return {
        job: openHvac,
        score: 2,
        reason: `Supply-house receipt → open HVAC job (${openHvac.title})`,
      };
    }
    const anyHvac = opts.jobs.find(
      (j) =>
        j.status !== "cancelled" &&
        /hvac|rtu|filter|belt|chiller|split/i.test(
          `${j.title} ${j.service || ""}`,
        ),
    );
    if (anyHvac) {
      return {
        job: anyHvac,
        score: 1,
        reason: `Supply-house receipt → HVAC job (${anyHvac.title})`,
      };
    }
  }

  return best;
}

export type ExpenseCategorizeBuildInput = {
  expenseId: string;
  vendor: string;
  totalCents: number;
  currency?: string;
  notes?: string | null;
  lineHints?: ExpenseLineHintLike[];
  currentCategory: string;
  currentJobId: string | null;
  currentJobTitle?: string | null;
  proposedCategory: string | null;
  proposedJobId: string | null;
  proposedJobTitle: string | null;
  proposedCustomerId?: string | null;
  proposedCustomerName?: string | null;
  matchReason?: string | null;
};

export type ExpenseCategorizeBuilt = {
  fingerprint: string;
  title: string;
  reasonHint: string;
  confidence: number;
  payload: {
    title: string;
    expenseId: string;
    vendor: string;
    totalCents: number;
    currency: string;
    currentCategory: string;
    currentJobId: string | null;
    currentJobTitle: string | null;
    proposedCategory: string;
    proposedJobId: string | null;
    proposedJobTitle: string | null;
    proposedCustomerId: string | null;
    proposedCustomerName: string | null;
    matchReason: string | null;
  };
};

/** Build a categorize candidate when at least one of job / category would change. */
export function buildExpenseCategorizeCandidate(
  input: ExpenseCategorizeBuildInput,
): ExpenseCategorizeBuilt | null {
  const proposedCategory = (input.proposedCategory || "").trim();
  const proposedJobId = input.proposedJobId?.trim() || null;
  const currentCategory = (input.currentCategory || "").trim();
  const currentJobId = input.currentJobId?.trim() || null;

  const categoryChanges =
    Boolean(proposedCategory) && proposedCategory !== currentCategory;
  const jobChanges = Boolean(proposedJobId) && proposedJobId !== currentJobId;
  if (!categoryChanges && !jobChanges) return null;

  const vendor = input.vendor.trim() || "Vendor";
  const totalLabel = money(input.totalCents);
  const parts: string[] = [];
  if (jobChanges) {
    parts.push(
      `link to ${input.proposedJobTitle?.trim() || proposedJobId}`,
    );
  }
  if (categoryChanges) {
    parts.push(
      currentCategory
        ? `recategorize → ${proposedCategory}`
        : `category ${proposedCategory}`,
    );
  }
  const action = parts.join("; ");
  const title = `${vendor} ${totalLabel} — ${action}`;
  const reasonHint = [
    input.matchReason?.trim(),
    !currentJobId && jobChanges ? "Receipt has no job yet." : null,
    !currentCategory && categoryChanges ? "Category is blank." : null,
  ]
    .filter(Boolean)
    .join(" ");

  let confidence = 0.7;
  if (jobChanges && categoryChanges) confidence = 0.78;
  if (input.matchReason?.toLowerCase().includes("matched")) confidence = 0.82;

  return {
    fingerprint: expenseCategorizeFingerprint(input.expenseId),
    title,
    reasonHint: reasonHint || `Propose: ${action}.`,
    confidence,
    payload: {
      title,
      expenseId: input.expenseId,
      vendor,
      totalCents: input.totalCents,
      currency: input.currency || "USD",
      currentCategory,
      currentJobId,
      currentJobTitle: input.currentJobTitle?.trim() || null,
      proposedCategory: proposedCategory || currentCategory,
      proposedJobId: proposedJobId || currentJobId,
      proposedJobTitle:
        input.proposedJobTitle?.trim() ||
        input.currentJobTitle?.trim() ||
        null,
      proposedCustomerId: input.proposedCustomerId ?? null,
      proposedCustomerName: input.proposedCustomerName ?? null,
      matchReason: input.matchReason ?? null,
    },
  };
}

export type JobCostGapBuildInput = {
  jobId: string;
  jobTitle: string;
  customerId: string | null;
  customerName: string;
  billableCents: number;
  billableSource: "invoice" | "job_price" | "quote";
  expensesCostCents: number;
  laborCostCents: number;
  partsCostCents?: number;
  invoiceId?: string | null;
  invoiceNumber?: number | null;
  quoteId?: string | null;
};

export type JobCostGapBuilt = {
  fingerprint: string;
  title: string;
  reasonHint: string;
  confidence: number;
  payload: {
    title: string;
    jobId: string;
    jobTitle: string;
    customerId: string | null;
    customerName: string;
    billableCents: number;
    billableSource: "invoice" | "job_price" | "quote";
    expensesCostCents: number;
    laborCostCents: number;
    partsCostCents: number;
    totalCostCents: number;
    gapCents: number;
    invoiceId: string | null;
    invoiceNumber: number | null;
    quoteId: string | null;
  };
};

/**
 * Exception-only flag when linked costs exceed billable by min $ and %.
 * Requires expenses on the job so this stays an expense skill.
 */
export function buildJobCostGapCandidate(
  input: JobCostGapBuildInput,
): JobCostGapBuilt | null {
  const billable = Math.max(0, Math.round(input.billableCents || 0));
  const expenses = Math.max(0, Math.round(input.expensesCostCents || 0));
  const labor = Math.max(0, Math.round(input.laborCostCents || 0));
  const parts = Math.max(0, Math.round(input.partsCostCents || 0));
  if (expenses <= 0) return null;
  if (billable < JOB_COST_GAP_MIN_BILLABLE_CENTS) return null;

  const totalCost = expenses + labor + parts;
  const gap = totalCost - billable;
  if (gap < JOB_COST_GAP_MIN_GAP_CENTS) return null;
  if (gap < billable * JOB_COST_GAP_MIN_PCT) return null;

  const label = input.jobTitle.trim() || "Visit";
  const customer = input.customerName.trim() || "Customer";
  const title = `Job-cost gap — ${label} over by ${money(gap)}`;
  const sourceLabel =
    input.billableSource === "invoice"
      ? "invoice"
      : input.billableSource === "quote"
        ? "quote"
        : "job price";
  const reasonHint = `Costs ${money(totalCost)} (expenses ${money(expenses)}${
    labor > 0 ? ` + labor ${money(labor)}` : ""
  }${parts > 0 ? ` + parts ${money(parts)}` : ""}) vs ${sourceLabel} ${money(billable)}.`;

  return {
    fingerprint: expenseJobCostGapFingerprint(input.jobId),
    title,
    reasonHint,
    confidence: 0.85,
    payload: {
      title,
      jobId: input.jobId,
      jobTitle: label,
      customerId: input.customerId,
      customerName: customer,
      billableCents: billable,
      billableSource: input.billableSource,
      expensesCostCents: expenses,
      laborCostCents: labor,
      partsCostCents: parts,
      totalCostCents: totalCost,
      gapCents: gap,
      invoiceId: input.invoiceId ?? null,
      invoiceNumber: input.invoiceNumber ?? null,
      quoteId: input.quoteId ?? null,
    },
  };
}
