/**
 * Ask JobsFlow (#15+#17) — shared types for the in-app assistant.
 */

export const ASK_JOBSFLOW_FEATURE = "ask_jobsflow";
export const ASK_JOBSFLOW_PROMPT_VERSION = "ask_jobsflow_v3";

/** Default row cap per read tool (plan: capped + paging). */
export const ASK_ROW_CAP = 25;
export const ASK_MAX_TOOL_ROUNDS = 4;

export type AskChatMessage = {
  role: "user" | "assistant";
  content: string;
};

export type AskToolTrace = {
  name: string;
  ok: boolean;
  summary: string;
  /** Optional deep-link for the UI. */
  href?: string | null;
};

export type AskProposalCreated = {
  id: string;
  type: string;
  reason: string;
  href: string;
};

export type AskJobsFlowOk = {
  ok: true;
  answer: string;
  model: string;
  toolsUsed: AskToolTrace[];
  proposals: AskProposalCreated[];
  navigations: string[];
  aiRunIds: string[];
  latencyMs: number;
};

export type AskJobsFlowErr = {
  ok: false;
  reason: string;
  error: string;
  aiRunIds: string[];
  latencyMs: number;
};

export type AskJobsFlowResult = AskJobsFlowOk | AskJobsFlowErr;
