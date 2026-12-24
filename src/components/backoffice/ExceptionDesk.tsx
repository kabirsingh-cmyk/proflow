"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import {
  BACKOFFICE_PROPOSAL_TYPE_LABELS,
  confirmAssessmentQuoteProposal,
  confirmEnRouteNotifyProposal,
  confirmExpenseCategorizeProposal,
  confirmInboundUnroutableProposal,
  confirmInvoiceFollowupProposal,
  confirmInvoiceReadyProposal,
  confirmInvoiceReplyTriageProposal,
  confirmQuoteReplyReceivedProposal,
  catalogizeNeedsPricing,
  confirmPartsCatalogizeProposal,
  confirmPartsJobPickProposal,
  confirmPartsPoHintProposal,
  confirmPartsReturnVisitUnlockProposal,
  confirmPartsTransferProposal,
  confirmPriceMarginDriftProposal,
  confirmQuoteFollowupProposal,
  confirmQuoteLinesProposal,
  confirmTimesheetNudgeProposal,
  getBackofficeProposals,
  getBackofficeStoreMode,
  getServerBackofficeProposals,
  patchPartsCatalogizeProposal,
  payloadNeedsPricing,
  priceQuoteLinesProposal,
  rejectBackofficeProposal,
  rejectPartsTransferProposal,
  subscribeBackofficeProposals,
  syncAssessmentQuoteProposals,
  syncEnRouteNotifyProposals,
  syncExpenseCategorizeProposals,
  syncExpenseJobCostGapProposals,
  syncPartsCatalogizeProposals,
  syncPartsJobPickProposals,
  syncPartsPoHintProposals,
  syncPartsReturnVisitUnlockProposals,
  syncPartsTransferProposals,
  syncQuoteLinesProposals,
  patchBackofficeProposal,
  type BackofficeProposal,
  type BackofficeProposalType,
  type ConfirmResult,
  type ExpenseCategorizePayload,
  type ExpenseJobCostGapPayload,
  type InboundUnroutablePayload,
  type InvoiceFollowupPayload,
  type InvoiceReplyTriagePayload,
  type PartsCatalogizePayload,
  type PartsTransferPayload,
  type PriceMarginDriftPayload,
  type QuoteLinesProposePayload,
  type QuoteReplyReceivedPayload,
} from "@/lib/backoffice";
import {
  EXPENSE_CATEGORY_OPTIONS,
} from "@/lib/backoffice/expense-build";
import {
  ensureExpensesHydrated,
  formatMoney as formatExpenseMoney,
  getExpensesSnapshot,
  getServerExpensesSnapshot,
  subscribeExpenses,
} from "@/lib/expenses";
import { formatPriceBookMoney } from "@/lib/price-book";
import {
  ensureInventoryHydrated,
  getInventorySnapshot,
  getServerInventorySnapshot,
  subscribeInventory,
} from "@/lib/inventory";
import {
  getScheduleSnapshot,
  getServerScheduleSnapshot,
  subscribeSchedule,
} from "@/lib/schedule";
import {
  getSettingsSnapshot,
  sellFromPartsMarkup,
} from "@/lib/settings";
import {
  getWorkspaceState,
  subscribeWorkspace,
} from "@/lib/workspace/store";
import { recordAiOutcome } from "@/lib/ai/outcome-client";
import { chasePriorityScore } from "@/lib/ai/invoice-chase-rank";
import {
  formatInvoiceNumber,
  getInvoicesSnapshot,
  getServerInvoicesSnapshot,
  isoDateDiffDays,
  subscribeInvoices,
  todayIsoDate,
  type Invoice,
} from "@/lib/invoices";

type Props = {
  /** Compact strip for Insights; full list elsewhere. */
  compact?: boolean;
  onDecided?: (message: string) => void;
};

function transferCopy(p: BackofficeProposal): {
  title: string;
  detail: string;
} {
  const payload = p.payload as Partial<PartsTransferPayload>;
  const qty = typeof payload.qty === "number" ? payload.qty : "?";
  const sku = payload.sku ?? payload.itemId ?? "SKU";
  const truck = payload.truckName ?? "truck";
  return {
    title: `${qty} × ${sku} → ${truck}`,
    detail: p.shortReason ?? p.reason,
  };
}

/** Days past due from the invoice due date (not proposal createdAt). */
function liveDaysOverdue(
  dueDate: string | undefined,
  timeZone: string,
): number | null {
  if (!dueDate || !/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) return null;
  return Math.max(1, isoDateDiffDays(dueDate, todayIsoDate(timeZone)));
}

function invoiceFollowupLiveDays(
  p: BackofficeProposal,
  invoices: Invoice[],
): number | null {
  if (p.type !== "invoice.followup_propose") return null;
  const payload = p.payload as Partial<InvoiceFollowupPayload>;
  const invoiceId =
    (typeof payload.invoiceId === "string" && payload.invoiceId) ||
    (p.entityType === "invoice" ? p.entityId : null);
  const invoice = invoiceId
    ? invoices.find((row) => row.id === invoiceId)
    : undefined;
  const timeZone = getSettingsSnapshot().timezone || "America/Los_Angeles";
  const live = liveDaysOverdue(invoice?.dueDate ?? payload.dueDate, timeZone);
  if (live != null) return live;
  return typeof payload.daysOverdue === "number" ? payload.daysOverdue : null;
}

function rowCopy(
  p: BackofficeProposal,
  invoices: Invoice[],
): { title: string; detail: string } {
  if (p.type === "parts.transfer_propose") return transferCopy(p);

  if (p.type === "invoice.followup_propose") {
    const payload = p.payload as Partial<InvoiceFollowupPayload>;
    const days = invoiceFollowupLiveDays(p, invoices);
    const customerName =
      typeof payload.customerName === "string" && payload.customerName.trim()
        ? payload.customerName.trim()
        : "Customer";
    const number =
      typeof payload.invoiceNumber === "number"
        ? formatInvoiceNumber(payload.invoiceNumber)
        : "invoice";
    if (days != null) {
      return {
        title: `Follow up ${number} — ${customerName}, ${days}d overdue`,
        detail: `Invoice ${number} to ${customerName} is ${days} day(s) past due.`,
      };
    }
  }

  const title = p.payload.title;
  return {
    title:
      typeof title === "string"
        ? title
        : (BACKOFFICE_PROPOSAL_TYPE_LABELS[p.type] ?? p.type),
    detail: p.reason,
  };
}

/** Confirm paths for worker proposal types (claim → write → rollback). */
const CONFIRMERS: Partial<
  Record<BackofficeProposalType, (id: string) => Promise<ConfirmResult>>
> = {
  "invoice.ready_propose": confirmInvoiceReadyProposal,
  "invoice.followup_propose": confirmInvoiceFollowupProposal,
  "invoice.reply_triage": confirmInvoiceReplyTriageProposal,
  "quote.reply_received": confirmQuoteReplyReceivedProposal,
  "inbound.unroutable": confirmInboundUnroutableProposal,
  "quote.followup_propose": confirmQuoteFollowupProposal,
  "quote.lines_propose": confirmQuoteLinesProposal,
  "quote.from_assessment_propose": confirmAssessmentQuoteProposal,
  "en_route.notify_propose": confirmEnRouteNotifyProposal,
  "timesheet.submit_propose": confirmTimesheetNudgeProposal,
  "parts.po_hint_propose": confirmPartsPoHintProposal,
  "parts.job_pick_propose": confirmPartsJobPickProposal,
  "parts.return_visit_unlock_propose": confirmPartsReturnVisitUnlockProposal,
  "parts.catalogize_propose": confirmPartsCatalogizeProposal,
  "price.margin_drift": confirmPriceMarginDriftProposal,
  "expense.categorize_propose": confirmExpenseCategorizeProposal,
};

/** What Confirm does, shown as the button tooltip. */
const CONFIRM_HINTS: Partial<Record<BackofficeProposalType, string>> = {
  "parts.transfer_propose": "Request this transfer (not fulfilled)",
  "parts.po_hint_propose":
    "Create a draft PO — never marks ordered or sends to a vendor",
  "parts.job_pick_propose":
    "Attach suggested parts to a draft parts request (does not submit)",
  "parts.return_visit_unlock_propose":
    "Mark parts ready and unlock return-visit scheduling on the WO",
  "parts.catalogize_propose":
    "Create inventory SKU, price the quote line, and partner/PO stub (never vendor send)",
  "invoice.ready_propose": "Create a draft invoice — nothing is sent",
  "invoice.followup_propose": "Email the customer a past-due reminder",
  "invoice.reply_triage":
    "Apply the proposed next step (pause reminders only when that is the action) — never auto-replies",
  "invoice.underbill_flag":
    "Exception only — open the invoice and fix lines; no auto money write",
  "quote.reply_received":
    "Acknowledge the quote reply (notes activity; never auto-replies)",
  "inbound.unroutable":
    "Clear the unroutable reply card — place it on the right record yourself",
  "quote.followup_propose": "Email the customer a quote follow-up",
  "quote.lines_propose":
    "Add/update draft quote lines (price-book re-read; never auto-sends)",
  "quote.from_assessment_propose":
    "Create a draft quote from this assessment (price-book re-read; never sends)",
  "en_route.notify_propose":
    "Email updated ETA to the customer (SMS waits Twilio; never auto-sends SMS)",
  "timesheet.submit_propose":
    "Email the tech a reminder to submit (does not submit for them)",
  "price.margin_drift":
    "Update the price book unit price to restore target margin (rules; not auto)",
  "expense.categorize_propose":
    "Link this expense to the proposed job + category (never voids or QBO-pushes)",
  "expense.job_cost_gap_flag":
    "Exception only — review job costs vs billable; no auto money write",
};

/** Types with a confirm path today; the rest can only be rejected (dismissed). */
function canConfirm(p: BackofficeProposal): boolean {
  if (
    p.type === "invoice.underbill_flag" ||
    p.type === "expense.job_cost_gap_flag"
  ) {
    return false;
  }
  return p.type === "parts.transfer_propose" || Boolean(CONFIRMERS[p.type]);
}

function entityHref(p: BackofficeProposal): string | null {
  if (p.entityType === "invoice" && p.entityId) {
    return `/invoices/${p.entityId}`;
  }
  if (p.entityType === "job" && p.entityId) {
    return `/jobs/${p.entityId}`;
  }
  if (p.entityType === "quote" && p.entityId) {
    return `/quotes/${p.entityId}`;
  }
  if (p.entityType === "customer" && p.entityId) {
    return `/customers/${p.entityId}`;
  }
  if (p.type === "quote.reply_received") {
    const quoteId = p.payload.quoteId;
    if (typeof quoteId === "string" && quoteId) return `/quotes/${quoteId}`;
  }
  if (p.type === "inbound.unroutable") {
    const customerId = p.payload.customerId;
    if (typeof customerId === "string" && customerId) {
      return `/customers/${customerId}`;
    }
  }
  if (p.entityType === "inventory_item" && p.entityId) {
    return `/inventory/${p.entityId}`;
  }
  if (p.entityType === "price_book_item" && p.entityId) {
    return `/price-book/${p.entityId}`;
  }
  if (p.entityType === "expense" && p.entityId) {
    return "/time?tab=receipts";
  }
  if (p.type === "expense.categorize_propose") {
    return "/time?tab=receipts";
  }
  if (p.type === "expense.job_cost_gap_flag") {
    const jobId = p.payload.jobId;
    if (typeof jobId === "string" && jobId) return `/jobs/${jobId}`;
  }
  if (p.type === "price.margin_drift") {
    const bookId = p.payload.priceBookItemId;
    if (typeof bookId === "string" && bookId) return `/price-book/${bookId}`;
  }
  if (p.entityType === "purchase_order") {
    return "/inventory?tab=orders";
  }
  if (p.entityType === "parts_request") {
    const jobId = p.payload.jobId;
    if (typeof jobId === "string" && jobId) return `/jobs/${jobId}`;
    return "/inventory?tab=parts";
  }
  const invoiceId = p.payload.invoiceId;
  if (typeof invoiceId === "string" && invoiceId) {
    return `/invoices/${invoiceId}`;
  }
  const jobId = p.payload.jobId;
  if (typeof jobId === "string" && jobId) return `/jobs/${jobId}`;
  const itemId = p.payload.itemId;
  if (typeof itemId === "string" && itemId && p.type === "parts.po_hint_propose") {
    return `/inventory/${itemId}`;
  }
  return null;
}

function followupPriority(p: BackofficeProposal, invoices: Invoice[]): number {
  if (p.type === "invoice.reply_triage") {
    const payload = p.payload as Partial<InvoiceReplyTriagePayload>;
    if (typeof payload.triagePriority === "number") return payload.triagePriority;
    if (payload.classification === "paid_already") return 100;
    return 50;
  }
  if (p.type === "quote.reply_received") return 70;
  if (p.type === "inbound.unroutable") return 85;
  if (p.type !== "invoice.followup_propose") return 0;
  const payload = p.payload as Partial<InvoiceFollowupPayload>;
  // Prefer live overdue days over frozen payload / AI chasePriority.
  const liveDays = invoiceFollowupLiveDays(p, invoices);
  if (liveDays != null) {
    return chasePriorityScore({
      daysOverdue: liveDays,
      balanceCents:
        typeof payload.totalCents === "number" ? payload.totalCents : 0,
      stage: typeof payload.stage === "number" ? payload.stage : 1,
    });
  }
  if (typeof payload.chasePriority === "number") return payload.chasePriority;
  return chasePriorityScore({
    daysOverdue:
      typeof payload.daysOverdue === "number" ? payload.daysOverdue : 1,
    balanceCents: typeof payload.totalCents === "number" ? payload.totalCents : 0,
    stage: typeof payload.stage === "number" ? payload.stage : 1,
  });
}

function pendingForOrg(
  proposals: BackofficeProposal[],
  orgId: string | null,
  invoices: Invoice[],
): BackofficeProposal[] {
  return proposals
    .filter((p) => {
      if (p.status !== "pending") return false;
      if (orgId && p.orgId && p.orgId !== orgId) return false;
      if (!orgId && p.orgId) return false;
      return true;
    })
    .sort((a, b) => {
      const pri = followupPriority(b, invoices) - followupPriority(a, invoices);
      if (pri !== 0) return pri;
      return b.createdAt.localeCompare(a.createdAt);
    });
}

/** Looks for new suggestions in stock, quotes, visits, and receipts as they change. */
export function useSuggestionSync() {
  const workspace = useSyncExternalStore(
    subscribeWorkspace,
    getWorkspaceState,
    getWorkspaceState,
  );
  const inventory = useSyncExternalStore(
    subscribeInventory,
    getInventorySnapshot,
    getServerInventorySnapshot,
  );
  const schedule = useSyncExternalStore(
    subscribeSchedule,
    getScheduleSnapshot,
    getServerScheduleSnapshot,
  );
  const expenses = useSyncExternalStore(
    subscribeExpenses,
    getExpensesSnapshot,
    getServerExpensesSnapshot,
  );

  useEffect(() => {
    void ensureInventoryHydrated().then(() => {
      const snap = getInventorySnapshot();
      void syncPartsTransferProposals(snap, { limit: 6 });
      void syncPartsPoHintProposals(snap, { limit: 6 });
    });
  }, [workspace.orgId]);

  useEffect(() => {
    void syncPartsTransferProposals(inventory, { limit: 6 });
    void syncPartsPoHintProposals(inventory, { limit: 6 });
  }, [inventory]);

  useEffect(() => {
    void syncQuoteLinesProposals();
    void syncAssessmentQuoteProposals();
    void syncEnRouteNotifyProposals();
    void syncPartsJobPickProposals({ limit: 6 });
    void syncPartsReturnVisitUnlockProposals({ limit: 6 });
    void syncPartsCatalogizeProposals({ limit: 6 });
    void ensureExpensesHydrated().then(() => {
      void syncExpenseCategorizeProposals({ limit: 6 });
      void syncExpenseJobCostGapProposals({ limit: 6 });
    });
  }, [workspace.orgId]);

  useEffect(() => {
    void syncEnRouteNotifyProposals();
    void syncPartsJobPickProposals({ limit: 6 });
    void syncPartsReturnVisitUnlockProposals({ limit: 6 });
    void syncPartsCatalogizeProposals({ limit: 6 });
    void syncExpenseJobCostGapProposals({ limit: 6 });
  }, [schedule]);

  useEffect(() => {
    void syncExpenseCategorizeProposals({ limit: 6 });
    void syncExpenseJobCostGapProposals({ limit: 6 });
  }, [expenses]);
}

export function ExceptionDesk({ compact = false, onDecided }: Props) {
  const workspace = useSyncExternalStore(
    subscribeWorkspace,
    getWorkspaceState,
    getWorkspaceState,
  );
  const proposals = useSyncExternalStore(
    subscribeBackofficeProposals,
    getBackofficeProposals,
    getServerBackofficeProposals,
  );
  const schedule = useSyncExternalStore(
    subscribeSchedule,
    getScheduleSnapshot,
    getServerScheduleSnapshot,
  );
  const invoices = useSyncExternalStore(
    subscribeInvoices,
    getInvoicesSnapshot,
    getServerInvoicesSnapshot,
  );
  const [busyId, setBusyId] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiConfigured, setAiConfigured] = useState<boolean | null>(null);
  const [aiModel, setAiModel] = useState<string | null>(null);
  const [chaseEdits, setChaseEdits] = useState<
    Record<string, { subject: string; body: string }>
  >({});
  const [expenseEdits, setExpenseEdits] = useState<
    Record<string, { category: string; jobId: string }>
  >({});

  useEffect(() => {
    let cancelled = false;
    void fetch("/api/backoffice/ai-status")
      .then((res) => res.json())
      .then((json: { configured?: boolean; model?: string | null }) => {
        if (cancelled) return;
        setAiConfigured(Boolean(json.configured));
        setAiModel(
          typeof json.model === "string" && json.model ? json.model : null,
        );
      })
      .catch(() => {
        if (!cancelled) setAiConfigured(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const pending = useMemo(
    () => pendingForOrg(proposals, workspace.orgId, invoices.invoices),
    [proposals, workspace.orgId, invoices.invoices],
  );

  const rows = compact && !showAll ? pending.slice(0, 5) : pending;

  function flash(message: string) {
    onDecided?.(message);
  }

  async function runAiPropose() {
    if (!workspace.orgId) {
      flash("Sign in to a workspace to run AI propose.");
      return;
    }
    setAiBusy(true);
    try {
      const res = await fetch("/api/backoffice/propose", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ organizationId: workspace.orgId }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        mode?: string;
        model?: string | null;
        created?: number;
        skipped?: number;
        blocked?: number;
        message?: string;
        error?: string;
        reason?: string;
        assistantNote?: string | null;
      };
      if (!res.ok || json.ok === false) {
        flash(json.error || json.reason || "AI propose failed");
        return;
      }
      if (json.mode === "offline") {
        setAiConfigured(false);
        flash(json.message || "AI propose offline — no OPENAI_API_KEY");
        return;
      }
      setAiConfigured(true);
      if (typeof json.model === "string") setAiModel(json.model);
      const created = json.created ?? 0;
      flash(
        created > 0
          ? `AI proposed ${created} exception${created === 1 ? "" : "s"}${json.model ? ` (${json.model})` : ""}.`
          : `AI ran${json.model ? ` (${json.model})` : ""} — nothing new to propose${json.blocked ? ` (${json.blocked} already decided)` : ""}.`,
      );
    } catch (err) {
      flash(err instanceof Error ? err.message : "AI propose failed");
    } finally {
      setAiBusy(false);
    }
  }

  const aiStatusLabel =
    aiConfigured === null
      ? null
      : aiConfigured
        ? `OpenAI${aiModel ? ` · ${aiModel}` : ""}`
        : "heuristics only — no OPENAI_API_KEY";

  async function editCatalogizeDetails(p: BackofficeProposal) {
    const payload = p.payload as Partial<PartsCatalogizePayload>;
    const freeText =
      typeof payload.freeTextName === "string" ? payload.freeTextName : "part";
    const skuRaw = window.prompt(
      `SKU for “${freeText}”:`,
      typeof payload.sku === "string" ? payload.sku : "",
    );
    if (skuRaw == null) return;
    const sku = skuRaw.trim();
    if (!sku) {
      flash("SKU is required.");
      return;
    }

    const costRaw = window.prompt(
      `Cost for “${freeText}” (dollars; blank = unknown):`,
      typeof payload.costCents === "number" && payload.costCents > 0
        ? (payload.costCents / 100).toFixed(2)
        : "",
    );
    if (costRaw == null) return;
    const costTrim = costRaw.trim();
    let costCents = 0;
    let costUnknown = true;
    if (costTrim) {
      const costDollars = Number.parseFloat(costTrim);
      if (!Number.isFinite(costDollars) || costDollars < 0) {
        flash("Enter a valid cost or leave blank.");
        return;
      }
      costCents = Math.round(costDollars * 100);
      costUnknown = costCents === 0;
    }

    const settings = getSettingsSnapshot();
    const suggested =
      costCents > 0
        ? sellFromPartsMarkup(costCents, {
            enabled: settings.partsMarkupEnabled,
            tiers: settings.partsMarkupTiers,
          })
        : null;
    const sellDefault =
      typeof payload.priceCents === "number" && payload.priceCents > 0
        ? (payload.priceCents / 100).toFixed(2)
        : suggested
          ? (suggested.priceCents / 100).toFixed(2)
          : "0";
    const sellRaw = window.prompt(
      suggested
        ? `Sell price for “${freeText}” (dollars; rate card +${suggested.tier.markupPercent}% suggests ${sellDefault}):`
        : `Sell price for “${freeText}” (dollars, e.g. 45.00):`,
      sellDefault,
    );
    if (sellRaw == null) return;
    const sellDollars = Number.parseFloat(sellRaw);
    if (!Number.isFinite(sellDollars) || sellDollars <= 0) {
      flash("Enter a sell price greater than zero.");
      return;
    }

    const partnerRaw = window.prompt(
      `Partner to order from (required for partner stub; blank = no order stub):`,
      typeof payload.partnerName === "string" ? payload.partnerName : "",
    );
    if (partnerRaw == null) return;
    const partnerName = partnerRaw.trim();

    setBusyId(p.id);
    try {
      const result = await patchPartsCatalogizeProposal(p.id, {
        sku,
        priceCents: Math.round(sellDollars * 100),
        costCents,
        costUnknown,
        orderMode: partnerName ? "partner" : "none",
        partnerName,
      });
      if (!result.ok) {
        flash(result.reason);
        return;
      }
      flash(
        catalogizeNeedsPricing(result.proposal.payload)
          ? "Still needs a sell price."
          : partnerName
            ? "Details saved — Confirm will create SKU, price quote, and partner stub."
            : "Details saved — Confirm will create SKU and price quote (no order stub).",
      );
    } finally {
      setBusyId(null);
    }
  }

  async function priceUnpricedQuoteLines(p: BackofficeProposal) {
    const payload = p.payload as Partial<QuoteLinesProposePayload>;
    const updates = Array.isArray(payload.updates) ? payload.updates : [];
    const adds = Array.isArray(payload.adds) ? payload.adds : [];
    const updatePatch: Array<{ serviceId: string; unitCents: number }> = [];
    for (const u of updates) {
      if (!u.needsPricing) continue;
      const raw = window.prompt(
        `Price for “${u.name}” (dollars, e.g. 95.00):`,
        "0",
      );
      if (raw == null) return;
      const dollars = Number.parseFloat(raw);
      if (!Number.isFinite(dollars) || dollars < 0) {
        flash("Enter a valid dollar amount.");
        return;
      }
      updatePatch.push({
        serviceId: u.serviceId,
        unitCents: Math.round(dollars * 100),
      });
    }
    const addPatch: Array<{ index: number; unitCents: number }> = [];
    for (let index = 0; index < adds.length; index += 1) {
      const a = adds[index]!;
      if (!a.needsPricing) continue;
      const raw = window.prompt(
        `Price for new line “${a.name}” (dollars, e.g. 95.00):`,
        "0",
      );
      if (raw == null) return;
      const dollars = Number.parseFloat(raw);
      if (!Number.isFinite(dollars) || dollars < 0) {
        flash("Enter a valid dollar amount.");
        return;
      }
      addPatch.push({ index, unitCents: Math.round(dollars * 100) });
    }
    setBusyId(p.id);
    try {
      const result = await priceQuoteLinesProposal(p.id, {
        updates: updatePatch,
        adds: addPatch,
      });
      if (!result.ok) {
        flash(result.reason);
        return;
      }
      flash(
        payloadNeedsPricing(result.proposal.payload)
          ? "Some lines still need pricing."
          : "Prices set — Confirm is unlocked.",
      );
    } finally {
      setBusyId(null);
    }
  }

  async function draftChaseCopy(p: BackofficeProposal) {
    if (p.type !== "invoice.followup_propose") return;
    if (!workspace.orgId) {
      flash("Sign in to a workspace to draft chase copy");
      return;
    }
    const payload = p.payload as Partial<InvoiceFollowupPayload>;
    const invoiceId =
      typeof payload.invoiceId === "string" ? payload.invoiceId : "";
    const invoice = invoices.invoices.find((i) => i.id === invoiceId);
    if (!invoice) {
      flash("Invoice not found — open it or dismiss this proposal");
      return;
    }
    setBusyId(p.id);
    try {
      const res = await fetch("/api/ai/invoice-chase", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          organizationId: workspace.orgId,
          invoice,
          daysOverdue:
            invoiceFollowupLiveDays(p, invoices.invoices) ??
            payload.daysOverdue,
          stage: payload.stage,
          customerName: payload.customerName,
          businessName: getSettingsSnapshot().businessName,
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
        subject?: string;
        body?: string;
        tone?: string;
        priority?: number;
        aiRunId?: string | null;
      } | null;
      if (!res.ok || !json?.ok || !json.subject || !json.body) {
        flash(json?.error || "Could not draft chase copy");
        return;
      }
      const nextPayload: Record<string, unknown> = {
        ...p.payload,
        subjectDraft: json.subject,
        messageDraft: json.body,
        chaseTone: json.tone,
        chasePriority: json.priority,
        chaseAiRunId: json.aiRunId ?? null,
      };
      const updated = await patchBackofficeProposal(p.id, {
        payload: nextPayload,
        // F2: keep the AI's untouched draft so Confirm can log accepted vs edited.
        aiRunId: p.aiRunId ?? json.aiRunId ?? null,
        originalPayload: {
          subjectDraft: json.subject,
          messageDraft: json.body,
          chaseAiRunId: json.aiRunId ?? null,
        },
      });
      if (!updated) {
        flash("Could not save draft on proposal");
        return;
      }
      setChaseEdits((prev) => ({
        ...prev,
        [p.id]: { subject: json.subject!, body: json.body! },
      }));
      flash("Chase copy drafted — edit if needed, then Confirm to send");
    } catch {
      flash("Could not draft chase copy");
    } finally {
      setBusyId(null);
    }
  }

  /** F2: accepted / edited / discarded for an AI-drafted chase. */
  function logChaseOutcome(p: BackofficeProposal, action: "confirm" | "dismiss") {
    const original = p.originalPayload ?? {};
    const aiRunId =
      typeof original.chaseAiRunId === "string"
        ? original.chaseAiRunId
        : typeof p.payload.chaseAiRunId === "string"
          ? p.payload.chaseAiRunId
          : null;
    if (!aiRunId) return;
    const draft = {
      subject: typeof original.subjectDraft === "string" ? original.subjectDraft : "",
      body: typeof original.messageDraft === "string" ? original.messageDraft : "",
    };
    if (action === "dismiss") {
      recordAiOutcome({
        aiRunId,
        outcome: "discarded",
        reasonCode: "chase_dismiss",
        original: draft,
      });
      return;
    }
    const edit = chaseEdits[p.id];
    const sent = {
      subject:
        edit?.subject.trim() ||
        (typeof p.payload.subjectDraft === "string" ? p.payload.subjectDraft : ""),
      body:
        edit?.body.trim() ||
        (typeof p.payload.messageDraft === "string" ? p.payload.messageDraft : ""),
    };
    const edited =
      sent.subject.trim() !== draft.subject.trim() ||
      sent.body.trim() !== draft.body.trim();
    recordAiOutcome({
      aiRunId,
      outcome: edited ? "edited" : "accepted",
      reasonCode: "chase_confirm",
      original: draft,
      final: sent,
      diffSummary: {
        subjectChanged: sent.subject.trim() !== draft.subject.trim(),
        bodyChanged: sent.body.trim() !== draft.body.trim(),
      },
    });
  }

  async function saveChaseEdits(p: BackofficeProposal) {
    const edit = chaseEdits[p.id];
    if (!edit?.subject.trim() || !edit?.body.trim()) {
      flash("Subject and body required");
      return;
    }
    setBusyId(p.id);
    try {
      const updated = await patchBackofficeProposal(p.id, {
        payload: {
          ...p.payload,
          subjectDraft: edit.subject.trim(),
          messageDraft: edit.body.trim(),
        },
      });
      if (!updated) {
        flash("Could not save edits");
        return;
      }
      flash("Chase copy updated");
    } finally {
      setBusyId(null);
    }
  }

  async function confirm(p: BackofficeProposal) {
    setBusyId(p.id);
    try {
      if (p.type === "parts.transfer_propose") {
        const result = await confirmPartsTransferProposal(p.id);
        if (!result.ok) {
          flash(result.reason);
          return;
        }
        flash("Confirmed — transfer requested (not fulfilled). See Transfers.");
        return;
      }
      // Persist in-progress chase edits before send.
      if (p.type === "invoice.followup_propose" && chaseEdits[p.id]) {
        const edit = chaseEdits[p.id]!;
        if (edit.subject.trim() && edit.body.trim()) {
          await patchBackofficeProposal(p.id, {
            payload: {
              ...p.payload,
              subjectDraft: edit.subject.trim(),
              messageDraft: edit.body.trim(),
            },
          });
        }
      }
      if (p.type === "expense.categorize_propose") {
        const edit = expenseEdits[p.id];
        const payload = p.payload as Partial<ExpenseCategorizePayload>;
        const category =
          edit?.category.trim() ||
          (typeof payload.proposedCategory === "string"
            ? payload.proposedCategory
            : "");
        const jobId =
          edit && "jobId" in edit
            ? edit.jobId.trim() || null
            : typeof payload.proposedJobId === "string"
              ? payload.proposedJobId
              : payload.proposedJobId === null
                ? null
                : null;
        const jobTitle =
          jobId && schedule.jobs.find((j) => j.id === jobId)?.title
            ? schedule.jobs.find((j) => j.id === jobId)!.title
            : typeof payload.proposedJobTitle === "string"
              ? payload.proposedJobTitle
              : null;
        if (edit) {
          await patchBackofficeProposal(p.id, {
            payload: {
              ...p.payload,
              proposedCategory: category,
              proposedJobId: jobId,
              proposedJobTitle: jobTitle,
            },
          });
        }
        const result = await confirmExpenseCategorizeProposal(p.id, {
          proposedCategory: category,
          proposedJobId: jobId,
        });
        if (!result.ok) {
          flash(result.reason);
          return;
        }
        flash(result.message);
        return;
      }
      const confirmer = CONFIRMERS[p.type];
      if (!confirmer) {
        flash("Confirm path for this proposal type ships in a later slice.");
        return;
      }
      const result = await confirmer(p.id);
      if (result.ok && p.type === "invoice.followup_propose") {
        logChaseOutcome(p, "confirm");
      }
      flash(result.ok ? `Confirmed — ${result.message}` : result.reason);
    } finally {
      setBusyId(null);
    }
  }

  async function reject(p: BackofficeProposal) {
    setBusyId(p.id);
    try {
      if (p.type === "parts.transfer_propose") {
        const result = await rejectPartsTransferProposal(p.id);
        if (!result.ok) {
          flash(result.reason);
          return;
        }
        flash("Rejected — proposal closed.");
        return;
      }
      if (p.type === "invoice.reply_triage") {
        void fetch("/api/ai/invoice-reply-triage/decide", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            proposalId: p.id,
            outcome: "discarded",
            organizationId: p.orgId,
            aiRunId: p.aiRunId ?? null,
            classification: p.payload.classification,
            proposedAction: p.payload.proposedAction,
            decidedBy: "Office",
          }),
        }).catch(() => undefined);
      }
      const result = await rejectBackofficeProposal(p.id);
      if (!result.ok) {
        flash(result.reason);
        return;
      }
      if (p.type === "invoice.followup_propose") logChaseOutcome(p, "dismiss");
      flash("Dismissed — the agent won't propose this again.");
    } finally {
      setBusyId(null);
    }
  }

  if (!rows.length) {
    if (compact) {
      return (
        <section
          id="exception-desk"
          className="panel exception-desk exception-desk-empty"
          aria-label="Exception desk"
        >
          <header className="panel-head exception-desk-head">
            <div>
              <h2 className="panel-title">Exception desk</h2>
              <p className="field-hint">
                No exceptions — Backoffice Agent clear
                {aiStatusLabel ? ` · ${aiStatusLabel}` : ""}.{" "}
                <Link href="/inventory" className="text-link">
                  Inventory suggestions
                </Link>{" "}
                ·{" "}
                <Link href="/activity" className="text-link">
                  Activity
                </Link>
              </p>
            </div>
            {getBackofficeStoreMode() === "remote" ? (
              <button
                type="button"
                className="btn btn-ghost btn-tiny"
                disabled={aiBusy || aiConfigured === false}
                title={
                  aiConfigured === false
                    ? "Set OPENAI_API_KEY on Vercel to enable AI propose"
                    : "Ask OpenAI to propose pending exceptions for this org"
                }
                onClick={() => void runAiPropose()}
              >
                {aiBusy ? "AI proposing…" : "Ask AI"}
              </button>
            ) : null}
          </header>
        </section>
      );
    }
    return null;
  }

  return (
    <section
      id="exception-desk"
      className={`panel exception-desk${compact ? " exception-desk-compact" : ""}`}
      aria-label="Exception desk"
    >
      <header className="panel-head exception-desk-head">
        <div>
          <h2 className="panel-title">Exception desk</h2>
          <p className="field-hint">{pending.length} pending</p>
        </div>
        <div className="exception-desk-head-actions">
          {getBackofficeStoreMode() === "remote" ? (
            <button
              type="button"
              className="btn btn-ghost btn-tiny"
              disabled={aiBusy || aiConfigured === false}
              title={
                aiConfigured === false
                  ? "Set OPENAI_API_KEY on Vercel to enable AI propose"
                  : "Ask OpenAI to propose pending exceptions for this org"
              }
              onClick={() => void runAiPropose()}
            >
              {aiBusy ? "AI proposing…" : "Ask AI"}
            </button>
          ) : null}
          {compact && pending.length > 5 ? (
            <button
              type="button"
              className="btn btn-ghost btn-tiny"
              aria-expanded={showAll}
              onClick={() => setShowAll((open) => !open)}
            >
              {showAll ? "Show less" : `View all ${pending.length}`}
            </button>
          ) : (
            <Link
              href="/activity?kind=backoffice.proposal.created"
              className="text-link"
            >
              Activity
            </Link>
          )}
        </div>
      </header>
      <ul className="exception-desk-list">
        {rows.map((p) => {
          const copy = rowCopy(p, invoices.invoices);
          const href = entityHref(p);
          const flagOnly =
            p.type === "invoice.underbill_flag" ||
            p.type === "expense.job_cost_gap_flag";
          return (
            <li key={p.id} className="exception-desk-row">
              <div className="exception-desk-copy">
                <span className="status-badge exception-desk-type">
                  {BACKOFFICE_PROPOSAL_TYPE_LABELS[p.type]}
                </span>
                <p className="exception-desk-summary">
                  {copy.title}
                  {copy.detail ? ` · ${copy.detail}` : ""}
                </p>
                {flagOnly ? (
                  <p className="field-hint">
                    {p.type === "expense.job_cost_gap_flag"
                      ? "Exception only — review job costs vs billable; Confirm never writes money for this flag."
                      : "Exception only — fix the invoice yourself; Confirm never writes money for this flag."}
                  </p>
                ) : null}
                {p.type === "expense.categorize_propose" ? (
                  <div className="exception-expense-categorize">
                    {(() => {
                      const payload =
                        p.payload as Partial<ExpenseCategorizePayload>;
                      const edit = expenseEdits[p.id] ?? {
                        category:
                          typeof payload.proposedCategory === "string"
                            ? payload.proposedCategory
                            : "",
                        jobId:
                          typeof payload.proposedJobId === "string"
                            ? payload.proposedJobId
                            : "",
                      };
                      const jobs = schedule.jobs.filter(
                        (j) => j.kind === "job" && j.status !== "cancelled",
                      );
                      return (
                        <>
                          <p className="field-hint">
                            {typeof payload.vendor === "string"
                              ? payload.vendor
                              : "Vendor"}
                            {typeof payload.totalCents === "number"
                              ? ` · ${formatExpenseMoney(payload.totalCents, typeof payload.currency === "string" ? payload.currency : "USD")}`
                              : null}
                            {typeof payload.matchReason === "string" &&
                            payload.matchReason
                              ? ` · ${payload.matchReason}`
                              : null}
                          </p>
                          <label className="field">
                            <span className="field-label">Category</span>
                            <select
                              className="field-control"
                              value={edit.category}
                              disabled={busyId === p.id}
                              onChange={(event) =>
                                setExpenseEdits((prev) => ({
                                  ...prev,
                                  [p.id]: {
                                    category: event.target.value,
                                    jobId: edit.jobId,
                                  },
                                }))
                              }
                            >
                              <option value="">Select category</option>
                              {EXPENSE_CATEGORY_OPTIONS.map((opt) => (
                                <option key={opt} value={opt}>
                                  {opt}
                                </option>
                              ))}
                              {edit.category &&
                              !(
                                EXPENSE_CATEGORY_OPTIONS as readonly string[]
                              ).includes(edit.category) ? (
                                <option value={edit.category}>
                                  {edit.category}
                                </option>
                              ) : null}
                            </select>
                          </label>
                          <label className="field">
                            <span className="field-label">Job</span>
                            <select
                              className="field-control"
                              value={edit.jobId}
                              disabled={busyId === p.id}
                              onChange={(event) =>
                                setExpenseEdits((prev) => ({
                                  ...prev,
                                  [p.id]: {
                                    category: edit.category,
                                    jobId: event.target.value,
                                  },
                                }))
                              }
                            >
                              <option value="">No job</option>
                              {jobs.map((job) => (
                                <option key={job.id} value={job.id}>
                                  {job.title}
                                  {job.date ? ` · ${job.date}` : ""}
                                </option>
                              ))}
                            </select>
                          </label>
                        </>
                      );
                    })()}
                  </div>
                ) : null}
                {p.type === "expense.job_cost_gap_flag" ? (
                  <div className="exception-job-cost-gap">
                    {(() => {
                      const payload =
                        p.payload as Partial<ExpenseJobCostGapPayload>;
                      const gap =
                        typeof payload.gapCents === "number"
                          ? payload.gapCents
                          : 0;
                      const total =
                        typeof payload.totalCostCents === "number"
                          ? payload.totalCostCents
                          : 0;
                      const billable =
                        typeof payload.billableCents === "number"
                          ? payload.billableCents
                          : 0;
                      const expensesCents =
                        typeof payload.expensesCostCents === "number"
                          ? payload.expensesCostCents
                          : 0;
                      return (
                        <p className="field-hint">
                          Costs {formatExpenseMoney(total)} (expenses{" "}
                          {formatExpenseMoney(expensesCents)}) vs billable{" "}
                          {formatExpenseMoney(billable)} — short{" "}
                          {formatExpenseMoney(gap)} on margin.
                        </p>
                      );
                    })()}
                  </div>
                ) : null}
                {p.type === "invoice.followup_propose" ? (
                  <div className="exception-chase-draft">
                    {(() => {
                      const payload =
                        p.payload as Partial<InvoiceFollowupPayload>;
                      const edit = chaseEdits[p.id] ?? {
                        subject:
                          typeof payload.subjectDraft === "string"
                            ? payload.subjectDraft
                            : "",
                        body:
                          typeof payload.messageDraft === "string"
                            ? payload.messageDraft
                            : "",
                      };
                      const hasDraft = Boolean(
                        edit.subject.trim() && edit.body.trim(),
                      );
                      return (
                        <>
                          {hasDraft ? (
                            <>
                              <label className="field">
                                <span className="field-label">
                                  Chase subject
                                </span>
                                <input
                                  className="field-control"
                                  value={edit.subject}
                                  disabled={busyId === p.id}
                                  onChange={(event) =>
                                    setChaseEdits((prev) => ({
                                      ...prev,
                                      [p.id]: {
                                        subject: event.target.value,
                                        body: edit.body,
                                      },
                                    }))
                                  }
                                />
                              </label>
                              <label className="field">
                                <span className="field-label">
                                  Chase body
                                </span>
                                <textarea
                                  className="field-control"
                                  rows={4}
                                  value={edit.body}
                                  disabled={busyId === p.id}
                                  onChange={(event) =>
                                    setChaseEdits((prev) => ({
                                      ...prev,
                                      [p.id]: {
                                        subject: edit.subject,
                                        body: event.target.value,
                                      },
                                    }))
                                  }
                                />
                              </label>
                            </>
                          ) : (
                            <p className="field-hint">
                              No chase copy yet — draft with AI, then Confirm
                              sends it (or the fixed template if you skip).
                            </p>
                          )}
                        </>
                      );
                    })()}
                  </div>
                ) : null}
                {p.type === "invoice.reply_triage" ? (
                  <div className="exception-reply-triage">
                    {(() => {
                      const payload =
                        p.payload as Partial<InvoiceReplyTriagePayload>;
                      const cls = payload.classification ?? "other";
                      const action = payload.proposedAction ?? "acknowledge";
                      return (
                        <>
                          <p className="field-hint">
                            Class: <strong>{cls}</strong>
                            {payload.claimedPaidDate
                              ? ` · paid ${payload.claimedPaidDate}`
                              : null}
                            {payload.claimedMethod
                              ? ` via ${payload.claimedMethod}`
                              : null}
                            {payload.promiseDate
                              ? ` · promises ${payload.promiseDate}`
                              : null}
                            {" · "}
                            next step: <strong>{action}</strong>
                          </p>
                          {typeof payload.summary === "string" &&
                          payload.summary.trim() ? (
                            <p className="exception-desk-reason">
                              {payload.summary}
                            </p>
                          ) : null}
                          {cls === "paid_already" ? (
                            <p className="field-hint">
                              Customer says paid — reminders keep going until
                              you Confirm pause (never automatic).
                            </p>
                          ) : null}
                        </>
                      );
                    })()}
                  </div>
                ) : null}
                {p.type === "quote.reply_received" ? (
                  <div className="exception-reply-triage">
                    {(() => {
                      const payload =
                        p.payload as Partial<QuoteReplyReceivedPayload>;
                      return (
                        <>
                          <p className="field-hint">
                            From{" "}
                            <strong>
                              {typeof payload.fromEmail === "string" &&
                              payload.fromEmail
                                ? payload.fromEmail
                                : "customer"}
                            </strong>
                            {typeof payload.subject === "string" &&
                            payload.subject.trim()
                              ? ` · ${payload.subject.trim()}`
                              : null}
                          </p>
                          {typeof payload.bodyPreview === "string" &&
                          payload.bodyPreview.trim() ? (
                            <p className="exception-desk-reason">
                              {payload.bodyPreview}
                            </p>
                          ) : typeof payload.summary === "string" &&
                            payload.summary.trim() ? (
                            <p className="exception-desk-reason">
                              {payload.summary}
                            </p>
                          ) : null}
                        </>
                      );
                    })()}
                  </div>
                ) : null}
                {p.type === "inbound.unroutable" ? (
                  <div className="exception-reply-triage">
                    {(() => {
                      const payload =
                        p.payload as Partial<InboundUnroutablePayload>;
                      return (
                        <>
                          <p className="field-hint">
                            From{" "}
                            <strong>
                              {typeof payload.fromEmail === "string" &&
                              payload.fromEmail
                                ? payload.fromEmail
                                : "unknown"}
                            </strong>
                            {payload.reason
                              ? ` · ${String(payload.reason).replace(/_/g, " ")}`
                              : null}
                            {typeof payload.subject === "string" &&
                            payload.subject.trim()
                              ? ` · ${payload.subject.trim()}`
                              : null}
                          </p>
                          {typeof payload.bodyPreview === "string" &&
                          payload.bodyPreview.trim() ? (
                            <p className="exception-desk-reason">
                              {payload.bodyPreview}
                            </p>
                          ) : typeof payload.summary === "string" &&
                            payload.summary.trim() ? (
                            <p className="exception-desk-reason">
                              {payload.summary}
                            </p>
                          ) : null}
                        </>
                      );
                    })()}
                  </div>
                ) : null}
                {p.type === "price.margin_drift" ? (
                  <div className="exception-margin-drift">
                    {(() => {
                      const payload =
                        p.payload as Partial<PriceMarginDriftPayload>;
                      const current =
                        typeof payload.currentUnitCents === "number"
                          ? payload.currentUnitCents
                          : 0;
                      const proposed =
                        typeof payload.proposedUnitCents === "number"
                          ? payload.proposedUnitCents
                          : 0;
                      const cost =
                        typeof payload.costCents === "number"
                          ? payload.costCents
                          : 0;
                      const curBps =
                        typeof payload.currentMarginBps === "number"
                          ? payload.currentMarginBps
                          : null;
                      const tgtBps =
                        typeof payload.targetMarginBps === "number"
                          ? payload.targetMarginBps
                          : null;
                      return (
                        <p className="field-hint">
                          Cost {formatPriceBookMoney(cost)}
                          {payload.inventorySku
                            ? ` · ${payload.inventorySku}`
                            : ""}
                          {" · "}
                          {formatPriceBookMoney(current)}
                          {curBps != null
                            ? ` (${(curBps / 100).toFixed(0)}%)`
                            : ""}
                          {" → "}
                          <strong>{formatPriceBookMoney(proposed)}</strong>
                          {tgtBps != null
                            ? ` (${(tgtBps / 100).toFixed(0)}% target)`
                            : ""}
                          {payload.matchMethod === "ai_match"
                            ? " · AI line match"
                            : payload.matchMethod === "sku"
                              ? " · SKU match"
                              : " · linked SKU"}
                          {" · rules math"}
                        </p>
                      );
                    })()}
                  </div>
                ) : null}
              </div>
              <div className="exception-desk-actions">
                {href ? (
                  <Link href={href} className="btn btn-ghost btn-tiny">
                    Open
                  </Link>
                ) : null}
                {p.type === "invoice.followup_propose" ? (
                  <>
                    <button
                      type="button"
                      className="btn btn-ghost btn-tiny"
                      disabled={
                        busyId === p.id || aiConfigured === false
                      }
                      title={
                        aiConfigured === false
                          ? "Set OPENAI_API_KEY to draft chase copy"
                          : "Draft past-due reminder with AI"
                      }
                      onClick={() => void draftChaseCopy(p)}
                    >
                      {busyId === p.id ? "Drafting…" : "Draft chase"}
                    </button>
                    {(chaseEdits[p.id] ||
                      (typeof p.payload.subjectDraft === "string" &&
                        typeof p.payload.messageDraft === "string")) && (
                      <button
                        type="button"
                        className="btn btn-ghost btn-tiny"
                        disabled={busyId === p.id || !chaseEdits[p.id]}
                        onClick={() => void saveChaseEdits(p)}
                      >
                        Save edits
                      </button>
                    )}
                  </>
                ) : null}
                {p.type === "quote.lines_propose" &&
                payloadNeedsPricing(p.payload) ? (
                  <button
                    type="button"
                    className="btn btn-ghost btn-tiny"
                    disabled={busyId === p.id}
                    title="Set a dollar amount on unpriced suggested lines"
                    onClick={() => void priceUnpricedQuoteLines(p)}
                  >
                    Set prices
                  </button>
                ) : null}
                {p.type === "parts.catalogize_propose" ? (
                  <button
                    type="button"
                    className="btn btn-ghost btn-tiny"
                    disabled={busyId === p.id}
                    title="Set SKU, sell price, optional cost, and partner"
                    onClick={() => void editCatalogizeDetails(p)}
                  >
                    Set details
                  </button>
                ) : null}
                {!flagOnly ? (
                  <button
                    type="button"
                    className="btn btn-primary btn-tiny"
                    disabled={
                      busyId === p.id ||
                      !canConfirm(p) ||
                      ((p.type === "quote.lines_propose" ||
                        p.type === "quote.from_assessment_propose") &&
                        payloadNeedsPricing(p.payload)) ||
                      (p.type === "parts.catalogize_propose" &&
                        catalogizeNeedsPricing(p.payload))
                    }
                    title={
                      p.type === "parts.catalogize_propose" &&
                      catalogizeNeedsPricing(p.payload)
                        ? "Set sell price first (Set details)"
                        : (p.type === "quote.lines_propose" ||
                              p.type === "quote.from_assessment_propose") &&
                            payloadNeedsPricing(p.payload)
                          ? p.type === "quote.lines_propose"
                            ? "Price unlinked lines first (Set prices)"
                            : "Unpriced lines — dismiss for a fresh book-backed suggestion"
                          : canConfirm(p)
                            ? CONFIRM_HINTS[p.type]
                            : "Confirm for this proposal type ships in the next slice"
                    }
                    onClick={() => confirm(p)}
                  >
                    Confirm
                  </button>
                ) : null}
                <button
                  type="button"
                  className="btn btn-ghost btn-tiny"
                  disabled={busyId === p.id}
                  onClick={() => reject(p)}
                >
                  Dismiss
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
