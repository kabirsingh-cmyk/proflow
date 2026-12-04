export const WORKSPACE_CHANGE_EVENT = "proflow-workspace-change";
export const WORKSPACE_READY_EVENT = "proflow-workspace-ready";

export function emitWorkspaceChange(detail?: string) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent(WORKSPACE_CHANGE_EVENT, { detail: detail ?? "all" }),
  );
}

export function emitWorkspaceReady() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(WORKSPACE_READY_EVENT));
}
