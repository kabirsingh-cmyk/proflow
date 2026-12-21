/**
 * Flow action levels for the spike. Real per-org storage comes later.
 * TODO: load Suggest / Approve / Auto per tool from the org, not this table.
 * The model never chooses the level.
 */

export type FlowLevel = "suggest" | "approve" | "auto";

export const FLOW_LEVELS = {
  check_stock: "auto",
  /** Draft quote only. Sending stays out of this spike. */
  create_quote: "auto",
  draft_purchase_order: "approve",
} as const satisfies Record<string, FlowLevel>;

export type FlowToolName = keyof typeof FLOW_LEVELS;

export function getFlowLevel(tool: FlowToolName): FlowLevel {
  return FLOW_LEVELS[tool];
}

/** Approve-level tools must not write until a person approves the paused run. */
export function flowToolRequiresApproval(tool: FlowToolName): boolean {
  return getFlowLevel(tool) === "approve";
}
