import {
  getBackofficeProposalById,
  setProposalStatus,
} from "@/lib/backoffice/store";
import type { BackofficeProposal } from "@/lib/backoffice/types";
import { flowEmitBackofficeProposal } from "@/lib/flow/emitters";

/**
 * Reject any pending proposal (no domain side effect). Used for worker
 * proposal types whose confirm path hasn't shipped yet; the worker never
 * re-creates a rejected fingerprint.
 */
export async function rejectBackofficeProposal(
  proposalId: string,
  opts?: { decidedBy?: string; note?: string },
): Promise<
  { ok: true; proposal: BackofficeProposal } | { ok: false; reason: string }
> {
  const proposal = getBackofficeProposalById(proposalId);
  if (!proposal) return { ok: false, reason: "Proposal not found" };
  if (proposal.status !== "pending") {
    return { ok: false, reason: `Proposal is ${proposal.status}` };
  }
  const updated = await setProposalStatus(proposalId, "rejected", {
    decidedBy: opts?.decidedBy ?? "Office",
    note: opts?.note,
  });
  if (!updated) return { ok: false, reason: "Already decided by someone else" };

  const title = updated.payload.title;
  flowEmitBackofficeProposal({
    kind: "backoffice.proposal.rejected",
    proposal: updated,
    summary: `Rejected: ${typeof title === "string" ? title : updated.type}`,
  });
  return { ok: true, proposal: updated };
}
