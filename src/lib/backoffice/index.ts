export type {
  BackofficeProposal,
  BackofficeProposalStatus,
  BackofficeProposalType,
  BackofficeSkill,
  PartsTransferPayload,
} from "@/lib/backoffice/types";
export { BACKOFFICE_PROPOSAL_TYPE_LABELS } from "@/lib/backoffice/types";

export {
  BACKOFFICE_CHANGE_EVENT,
  BACKOFFICE_STORAGE_KEY,
  createProposalId,
  ensurePendingProposal,
  getBackofficeProposalById,
  getBackofficeProposals,
  getServerBackofficeProposals,
  listPendingProposals,
  patchBackofficeProposal,
  setProposalStatus,
  subscribeBackofficeProposals,
  upsertBackofficeProposal,
} from "@/lib/backoffice/store";

export {
  confirmPartsTransferProposal,
  listPendingPartsTransfers,
  rejectPartsTransferProposal,
  syncPartsTransferProposals,
  transferFingerprint,
} from "@/lib/backoffice/parts";
