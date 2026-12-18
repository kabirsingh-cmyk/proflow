"use client";

import { useSyncExternalStore } from "react";
import {
  ensureWorkspace,
  getServerWorkspaceState,
  getWorkspaceState,
  subscribeWorkspace,
} from "@/lib/workspace/store";

/** Loading / error UI while ensureWorkspace has not flipped ready. */
export function WorkspaceBootStatus({
  loadingLabel,
}: {
  loadingLabel: string;
}) {
  const workspace = useSyncExternalStore(
    subscribeWorkspace,
    getWorkspaceState,
    getServerWorkspaceState,
  );

  if (workspace.ready) return null;

  if (workspace.error && !workspace.loading) {
    return (
      <div className="empty-state">
        <h2>Couldn&apos;t load workspace</h2>
        <p className="body-copy">{workspace.error}</p>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => {
            void ensureWorkspace({ force: true });
          }}
        >
          Try again
        </button>
      </div>
    );
  }

  return <p className="body-copy">{loadingLabel}</p>;
}
