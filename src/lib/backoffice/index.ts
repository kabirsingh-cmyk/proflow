export type {
  BackofficeProposal,
  BackofficeProposalSource,
  BackofficeProposalStatus,
  BackofficeProposalType,
  BackofficeSkill,
  EnRouteNotifyPayload,
  InvoiceFollowupPayload,
  InvoiceReplyTriagePayload,
  PartsCatalogizeOrderMode,
  PartsCatalogizePayload,
  PartsJobPickLine,
  PartsJobPickPayload,
  PartsPoHintPayload,
  PartsReturnVisitUnlockPayload,
  PartsTransferPayload,
  QuoteFromAssessmentPayload,
  QuoteLinesAdd,
  QuoteLinesProposePayload,
  QuoteLinesUpdate,
} from "@/lib/backoffice/types";
export { BACKOFFICE_PROPOSAL_TYPE_LABELS } from "@/lib/backoffice/types";

export {
  BACKOFFICE_CHANGE_EVENT,
  BACKOFFICE_STORAGE_KEY,
  countPendingExceptions,
  createProposalId,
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
  listPendingPartsTransfers,
  rejectPartsTransferProposal,
  syncPartsTransferProposals,
  transferFingerprint,
} from "@/lib/backoffice/parts";

export {
  confirmPartsPoHintProposal,
  poHintFingerprint,
  syncPartsPoHintProposals,
} from "@/lib/backoffice/parts-po-hint";

export {
  confirmPartsJobPickProposal,
  jobPickContentRevision,
  jobPickFingerprint,
  syncPartsJobPickProposals,
} from "@/lib/backoffice/parts-job-pick";

export {
  confirmPartsReturnVisitUnlockProposal,
  returnVisitUnlockFingerprint,
  syncPartsReturnVisitUnlockProposals,
} from "@/lib/backoffice/parts-return-visit";

export {
  catalogizeContentRevision,
  catalogizeFingerprint,
  catalogizeNeedsPricing,
  confirmPartsCatalogizeProposal,
  patchPartsCatalogizeProposal,
  proposeSkuFromFreeText,
  syncPartsCatalogizeProposals,
  type CatalogizeConfirmResult,
} from "@/lib/backoffice/parts-catalogize";

export { rejectBackofficeProposal } from "@/lib/backoffice/decide";

export {
  confirmInvoiceFollowupProposal,
  confirmInvoiceReadyProposal,
  confirmInvoiceReplyTriageProposal,
  confirmQuoteFollowupProposal,
  confirmTimesheetNudgeProposal,
  type ConfirmResult,
} from "@/lib/backoffice/confirm";

export {
  confirmQuoteLinesProposal,
  payloadNeedsPricing,
  priceQuoteLinesProposal,
  quoteLinesContentRevision,
  quoteLinesFingerprint,
  syncQuoteLinesProposals,
  type QuoteLinesConfirmResult,
} from "@/lib/backoffice/quote-lines";

export {
  assessmentQuoteContentRevision,
  assessmentQuoteFingerprint,
  buildAssessmentQuoteAdds,
  confirmAssessmentQuoteProposal,
  syncAssessmentQuoteProposals,
  type AssessmentQuoteConfirmResult,
} from "@/lib/backoffice/assessment-quote";

export {
  buildEnRouteLateCandidate,
  confirmEnRouteNotifyProposal,
  enRouteNotifyFingerprint,
  syncEnRouteNotifyProposals,
  type EnRouteConfirmResult,
} from "@/lib/backoffice/en-route";
