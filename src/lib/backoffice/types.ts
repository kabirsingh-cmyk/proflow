/**
 * Jobsflow Backoffice Agent — propose→confirm contract types (v1 parts-first).
 * AI never silently mutates money/stock; office confirms via Exception desk.
 */

export type BackofficeSkill =
  | "en_route"
  | "parts"
  | "quote"
  | "invoice"
  | "expense"
  | "timesheet"
  | "price";

export type BackofficeProposalType =
  | "en_route.notify_propose"
  | "parts.transfer_propose"
  | "parts.po_hint_propose"
  | "parts.job_pick_propose"
  | "parts.return_visit_unlock_propose"
  | "parts.catalogize_propose"
  | "quote.lines_propose"
  | "quote.from_assessment_propose"
  | "quote.followup_propose"
  | "quote.reply_received"
  | "invoice.ready_propose"
  | "invoice.followup_propose"
  | "invoice.underbill_flag"
  | "invoice.reply_triage"
  | "inbound.unroutable"
  | "expense.categorize_propose"
  | "expense.job_cost_gap_flag"
  | "timesheet.submit_propose"
  | "price.margin_drift";

export type BackofficeProposalStatus =
  | "pending"
  | "confirmed"
  | "rejected"
  | "expired"
  | "superseded";

/** Who created the proposal: browser heuristics (app) or the Render worker (agent). */
export type BackofficeProposalSource = "app" | "agent" | "system";

export type PartsTransferPayload = {
  itemId: string;
  fromLocationId: string;
  toLocationId: string;
  qty: number;
  sku: string;
  itemName: string;
  truckName: string;
  warehouseQty: number;
  truckQty: number;
};

/** Draft PO / reorder hint — Confirm creates draft only (never vendor send). */
export type PartsPoHintPayload = {
  title: string;
  itemId: string;
  sku: string;
  itemName: string;
  qty: number;
  onHand: number;
  reorderAt: number;
  supplierId: string | null;
  supplierName: string;
  locationId: string;
  unitCostCents: number;
  supplierSku: string;
};

export type PartsJobPickLine = {
  itemId: string;
  sku: string;
  itemName: string;
  qty: number;
  reason: string;
};

/** Attach suggested catalog parts to a job's parts request (draft / append). */
export type PartsJobPickPayload = {
  title: string;
  jobId: string;
  jobTitle: string;
  customerId: string;
  customerName: string;
  scheduledDate: string;
  /** Hash of job text + pick line ids — resubmit when notes change. */
  contentRevision: string;
  lines: PartsJobPickLine[];
  problemNotes: string;
};

/**
 * Parts are ready + quote approved → unlock return-visit readiness on the WO.
 * Confirm recomputes ready + sets work_order_phase to parts_ready.
 */
export type PartsReturnVisitUnlockPayload = {
  title: string;
  jobId: string;
  jobTitle: string;
  customerId: string;
  customerName: string;
  partsRequestId: string;
  quoteId: string;
  quoteNumber: number | null;
  requestStatusAtPropose: string;
};

/**
 * Free-text unmatched part → create inventory SKU, price quote line, order stub.
 * Office sets sell (and optional cost) before Confirm; no web scrape.
 */
export type PartsCatalogizeOrderMode = "partner" | "po_draft" | "none";

export type PartsCatalogizePayload = {
  title: string;
  partsRequestId: string;
  lineId: string;
  jobId: string;
  jobTitle: string;
  customerId: string;
  customerName: string;
  freeTextName: string;
  qty: number;
  contentRevision: string;
  sku: string;
  name: string;
  category: string;
  supplierId: string | null;
  supplierName: string;
  supplierSku: string;
  costCents: number;
  priceCents: number;
  /** When true, Confirm allows costCents === 0. */
  costUnknown: boolean;
  reorderAt: number;
  quoteId: string | null;
  quoteServiceId: string | null;
  quoteUpdatedAtAtPropose: string | null;
  orderMode: PartsCatalogizeOrderMode;
  partnerName: string;
  partnerNote: string;
  poLocationId: string | null;
  /** True while priceCents <= 0 (sell required). */
  needsPricing: boolean;
};

/** One new line to append on confirm (never duplicates auto-drafted parts). */
export type QuoteLinesAdd = {
  name: string;
  description: string;
  quantity: number;
  /** Snapshot at propose time; Confirm re-reads book when priceBookItemId set. */
  unitCentsSnapshot: number;
  priceBookItemId: string | null;
  itemType: "labor" | "material" | "other";
  needsPricing: boolean;
  source: "labor_suggest" | "related_part" | "unpriced_stub";
};

/** Patch an existing quote.services[] row (keyed by id). */
export type QuoteLinesUpdate = {
  serviceId: string;
  name: string;
  quantity: number;
  unitCentsSnapshot: number;
  priceBookItemId: string | null;
  itemType: "labor" | "material" | "other";
  needsPricing: boolean;
  /** Why this update (link book / price $0). */
  action: "link_price_book" | "price_zero_line";
};

export type QuoteLinesProposePayload = {
  title: string;
  quoteId: string;
  quoteNumber: number;
  partsRequestId: string;
  jobId: string;
  customerId: string;
  customerName: string;
  /** Stale check — Confirm refuses if quote.updatedAt differs. */
  quoteUpdatedAtAtPropose: string;
  /** Parts-request content hash; fingerprint includes this so resubmits re-propose. */
  contentRevision?: string;
  adds: QuoteLinesAdd[];
  updates: QuoteLinesUpdate[];
};

/** Past-due invoice chase — Confirm emails reminder (optional AI draft). */
export type InvoiceFollowupPayload = {
  title: string;
  invoiceId: string;
  invoiceNumber: number;
  customerId: string;
  customerName: string;
  dueDate: string;
  daysOverdue: number;
  stage: number;
  totalCents?: number;
  /** Rules rank — higher = chase first (#14.1). */
  chasePriority?: number;
  /** LLM / edited subject + body; Confirm sends these when both set. */
  subjectDraft?: string;
  messageDraft?: string;
  chaseTone?: "friendly" | "firm" | "final";
  chaseAiRunId?: string | null;
};

/** Quiet quote follow-up — Confirm emails reminder (Automations template or AI draft). */
export type QuoteFollowupPayload = {
  title: string;
  quoteId: string;
  quoteNumber: number;
  customerId: string;
  customerName: string;
  sentAt: string;
  daysSinceSent: number;
  stage: number;
  /** Settings Automations / edited subject + body; Confirm sends when both set. */
  subjectDraft?: string;
  messageDraft?: string;
};

/**
 * #14.2 inbound reply triage — classify customer email; Confirm may pause
 * reminders. Never auto-pause (D9). Never auto-reply.
 */
export type InvoiceReplyTriagePayload = {
  title: string;
  invoiceId: string;
  invoiceNumber: number;
  customerId: string;
  customerName: string;
  inboundMessageId: string;
  classification:
    | "paid_already"
    | "dispute_amount"
    | "dispute_work"
    | "asks_for_copy"
    | "promise_to_pay"
    | "other";
  summary: string;
  claimedPaidDate?: string | null;
  claimedMethod?: string | null;
  promiseDate?: string | null;
  amountNote?: string | null;
  proposedAction:
    | "pause_reminders"
    | "check_payment"
    | "send_copy"
    | "flag_call"
    | "acknowledge";
  triagePriority?: number;
  subject?: string;
  fromEmail?: string;
};

/**
 * Quote inbound reply (bug #19) — Exception card so office sees it.
 * Confirm acknowledges only; never auto-replies.
 */
export type QuoteReplyReceivedPayload = {
  title: string;
  quoteId: string;
  quoteNumber: number;
  customerId: string | null;
  customerName: string;
  inboundMessageId: string;
  summary: string;
  subject?: string;
  fromEmail?: string;
  bodyPreview?: string;
};

/**
 * Unroutable / unknown-sender inbound (bug #12) — Exception card so office
 * can place the reply. Confirm acknowledges only.
 */
export type InboundUnroutablePayload = {
  title: string;
  inboundMessageId: string;
  customerId: string | null;
  customerName: string | null;
  summary: string;
  subject?: string;
  fromEmail?: string;
  bodyPreview?: string;
  reason:
    | "unknown_sender"
    | "no_open_invoice"
    | "customer_only"
    | "ambiguous";
};

/** ETA slipped vs scheduled window — Confirm emails update (SMS waits Twilio). */
export type EnRouteNotifyPayload = {
  title: string;
  jobId: string;
  jobTitle: string;
  customerId: string;
  customerName: string;
  scheduledDate: string;
  scheduledStart: string;
  scheduledEnd: string;
  /** Live Routes ETA minutes at propose time. */
  etaMinutesSnapshot: number;
  /** Projected arrival minutes past scheduled window start. */
  minutesLate: number;
  /** One-shot stage bucket (10 / 20 / 40). */
  lateStage: number;
  /** Customer-facing draft (Confirm re-reads live ETA into a fresh body). */
  messageDraft: string;
  liveEtaUpdatedAtAtPropose: string;
};

/** Create a draft quote from a completed assessment (Confirm creates the quote). */
export type QuoteFromAssessmentPayload = {
  title: string;
  assessmentId: string;
  customerId: string;
  customerName: string;
  siteId: string;
  method: "photos" | "onsite" | null;
  notesSnapshot: string;
  /** Stale check — Confirm refuses if assessment.updatedAt differs. */
  assessmentUpdatedAtAtPropose: string;
  contentRevision: string;
  /** Suggested book-backed lines to place on the new draft quote. */
  adds: QuoteLinesAdd[];
};

/**
 * expense.categorize_propose — link receipt to job + category after OCR.
 * Confirm patches the expense; never voids or pushes QBO.
 */
export type ExpenseCategorizePayload = {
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

/**
 * expense.job_cost_gap_flag — Exception only (no Confirm money write).
 * Costs (expenses + labor + parts) exceed billable invoice/job/quote.
 */
export type ExpenseJobCostGapPayload = {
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

/**
 * #6 Margin drift — material cost vs book sell below target.
 * Confirm raises price_book_items.unit_cents (mostly rules; LLM only for match).
 */
export type PriceMarginDriftPayload = {
  title: string;
  priceBookItemId: string;
  priceBookItemName: string;
  inventoryItemId: string | null;
  inventorySku: string;
  currentUnitCents: number;
  costCents: number;
  currentMarginBps: number;
  targetMarginBps: number;
  proposedUnitCents: number;
  costDeltaPct: number | null;
  costSource: "inventory_last_cost" | "expense_line";
  expenseId: string | null;
  expenseLineDescription: string | null;
  matchMethod: "inventory_link" | "sku" | "ai_match";
};

export type BackofficeProposal = {
  id: string;
  orgId: string | null;
  skill: BackofficeSkill;
  type: BackofficeProposalType;
  status: BackofficeProposalStatus;
  /** Stable dedupe key within org (e.g. transfer fingerprint). */
  fingerprint: string;
  payload: Record<string, unknown>;
  reason: string;
  /** Desk-only parts-transfer detail. `reason` stays the full sentence. */
  shortReason?: string;
  confidence: number;
  source: BackofficeProposalSource;
  sourceFlowEventId: string | null;
  entityType: string | null;
  entityId: string | null;
  createdAt: string;
  decidedAt: string | null;
  decidedBy: string | null;
  decisionNote: string | null;
  /** Set when F2 migration is applied and the proposal came from runAi. */
  aiRunId?: string | null;
  rejectReason?: string | null;
  originalPayload?: Record<string, unknown> | null;
};

export const BACKOFFICE_PROPOSAL_TYPE_LABELS: Record<
  BackofficeProposalType,
  string
> = {
  "en_route.notify_propose": "En-route notify",
  "parts.transfer_propose": "Parts transfer",
  "parts.po_hint_propose": "PO / reorder hint",
  "parts.job_pick_propose": "Job part pick",
  "parts.return_visit_unlock_propose": "Return-visit unlock",
  "parts.catalogize_propose": "Catalogize unknown part",
  "quote.lines_propose": "Quote lines",
  "quote.from_assessment_propose": "Quote from assessment",
  "quote.followup_propose": "Quote follow-up",
  "quote.reply_received": "Quote reply",
  "invoice.ready_propose": "Ready to invoice",
  "invoice.followup_propose": "Invoice follow-up",
  "invoice.underbill_flag": "Underbill flag",
  "invoice.reply_triage": "Invoice reply triage",
  "inbound.unroutable": "Unroutable reply",
  "expense.categorize_propose": "Expense categorize",
  "expense.job_cost_gap_flag": "Job-cost gap",
  "timesheet.submit_propose": "Timesheet not submitted",
  "price.margin_drift": "Margin drift",
};
