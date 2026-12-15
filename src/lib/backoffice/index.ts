export type {
  BackofficeProposal,
  BackofficeProposalSource,
  BackofficeProposalStatus,
  BackofficeProposalType,
  BackofficeSkill,
  EnRouteNotifyPayload,
  ExpenseCategorizePayload,
  ExpenseJobCostGapPayload,
  InboundUnroutablePayload,
  InvoiceFollowupPayload,
  InvoiceReplyTriagePayload,
  QuoteFollowupPayload,
  PartsCatalogizeOrderMode,
  QuoteReplyReceivedPayload,
  PartsCatalogizePayload,
  PartsJobPickLine,
  PartsJobPickPayload,
  PartsPoHintPayload,
  PartsReturnVisitUnlockPayload,
  PartsTransferPayload,
  PriceMarginDriftPayload,
  QuoteFromAssessmentPayload,
  QuoteLinesAdd,
  QuoteLinesProposePayload,
  QuoteLinesUpdate,
} from "@/lib/backoffice/types";
export { BACKOFFICE_PROPOSAL_TYPE_LABELS } from "@/lib/backoffice/types";

export {
  ensureBackofficeHydrated,
  ensurePendingProposal,
  getBackofficeStoreMode,
  getBackofficeProposalById,
  getBackofficeProposals,
  getServerBackofficeProposals,
  listPendingProposals,
  patchBackofficeProposal,
  setProposalStatus,
  subscribeBackofficeProposals,
  type BackofficeStoreMode,
} from "@/lib/backoffice/store";

export {
  confirmPartsTransferProposal,
  rejectPartsTransferProposal,
  syncPartsTransferProposals,
} from "@/lib/backoffice/parts";

export {
  confirmPartsPoHintProposal,
  syncPartsPoHintProposals,
} from "@/lib/backoffice/parts-po-hint";

export {
  confirmPartsJobPickProposal,
  syncPartsJobPickProposals,
} from "@/lib/backoffice/parts-job-pick";

export {
  confirmPartsReturnVisitUnlockProposal,
  syncPartsReturnVisitUnlockProposals,
} from "@/lib/backoffice/parts-return-visit";

export {
  catalogizeNeedsPricing,
  confirmPartsCatalogizeProposal,
  patchPartsCatalogizeProposal,
  syncPartsCatalogizeProposals,
  type CatalogizeConfirmResult,
} from "@/lib/backoffice/parts-catalogize";

export { rejectBackofficeProposal } from "@/lib/backoffice/decide";

export {
  confirmInboundUnroutableProposal,
  confirmInvoiceFollowupProposal,
  confirmInvoiceReadyProposal,
  confirmInvoiceReplyTriageProposal,
  confirmQuoteFollowupProposal,
  confirmQuoteReplyReceivedProposal,
  confirmTimesheetNudgeProposal,
  type ConfirmResult,
} from "@/lib/backoffice/confirm";

export {
  confirmQuoteLinesProposal,
  payloadNeedsPricing,
  priceQuoteLinesProposal,
  syncQuoteLinesProposals,
  type QuoteLinesConfirmResult,
} from "@/lib/backoffice/quote-lines";

export {
  confirmAssessmentQuoteProposal,
  syncAssessmentQuoteProposals,
  type AssessmentQuoteConfirmResult,
} from "@/lib/backoffice/assessment-quote";

export {
  confirmEnRouteNotifyProposal,
  syncEnRouteNotifyProposals,
  type EnRouteConfirmResult,
} from "@/lib/backoffice/en-route";

export {
  confirmPriceMarginDriftProposal,
  type MarginDriftConfirmResult,
} from "@/lib/backoffice/margin-drift";

export {
  confirmExpenseCategorizeProposal,
  syncExpenseCategorizeProposals,
  syncExpenseJobCostGapProposals,
  type ExpenseConfirmResult,
} from "@/lib/backoffice/expense";
