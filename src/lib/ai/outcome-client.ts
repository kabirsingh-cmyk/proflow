/** Fire-and-forget: log what the office did with an AI draft (ai_outcomes). */
export function recordAiOutcome(opts: {
  aiRunId: string | null | undefined;
  outcome: "accepted" | "edited" | "discarded";
  reasonCode?: string;
  original?: unknown;
  final?: unknown;
  diffSummary?: unknown;
}): void {
  if (!opts.aiRunId) return;
  void fetch("/api/ai/outcome", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(opts),
  }).catch(() => undefined);
}
