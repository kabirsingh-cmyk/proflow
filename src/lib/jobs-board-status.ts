import type { JobStatus } from "./schedule";

export type BoardStatusRoute =
  | { kind: "noop" }
  | { kind: "complete" }
  | { kind: "en_route" }
  | { kind: "start" }
  | { kind: "resume" }
  | { kind: "pause" }
  | { kind: "cancel" }
  | { kind: "set_status"; status: JobStatus };

/** Map a Jobs board status pick onto the same visit actions the job page uses. */
export function boardStatusRoute(
  current: JobStatus,
  next: JobStatus,
): BoardStatusRoute {
  if (current === next) return { kind: "noop" };
  if (next === "done") return { kind: "complete" };
  if (next === "en_route") return { kind: "en_route" };
  if (next === "in_progress") {
    return { kind: current === "paused" ? "resume" : "start" };
  }
  if (next === "paused") return { kind: "pause" };
  if (next === "cancelled") return { kind: "cancel" };
  return { kind: "set_status", status: next };
}
