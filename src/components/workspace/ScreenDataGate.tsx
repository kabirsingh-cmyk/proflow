"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useSyncExternalStore } from "react";
import {
  getScreenLoadState,
  getServerScreenLoadState,
  getServerWorkspaceState,
  getWorkspaceState,
  loadScreenData,
  subscribeWorkspace,
} from "@/lib/workspace/store";

/** Waits for the current screen's rows so a page does not render empty. */
export function ScreenDataGate({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const search = searchParams.toString();
  const workspace = useSyncExternalStore(
    subscribeWorkspace,
    getWorkspaceState,
    getServerWorkspaceState,
  );
  const screen = useSyncExternalStore(
    subscribeWorkspace,
    getScreenLoadState,
    getServerScreenLoadState,
  );

  useEffect(() => {
    if (!workspace.ready) return;
    void loadScreenData(pathname, search);
  }, [workspace.ready, workspace.orgId, pathname, search]);

  if (!workspace.ready) return children;

  const expectedKey = `${pathname}?${search}`;
  if (screen.status === "loading" && screen.key === expectedKey) {
    return <p className="body-copy">Loading…</p>;
  }
  if (screen.status === "error" && screen.key === expectedKey) {
    return (
      <div className="empty-state">
        <h2>Couldn&apos;t load this screen</h2>
        <p className="body-copy">{screen.error}</p>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => {
            void loadScreenData(pathname, search);
          }}
        >
          Try again
        </button>
      </div>
    );
  }
  if (screen.key !== expectedKey || screen.status !== "ready") {
    return <p className="body-copy">Loading…</p>;
  }
  return children;
}
