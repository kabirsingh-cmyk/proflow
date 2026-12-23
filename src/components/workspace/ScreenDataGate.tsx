"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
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
  const [readyPathname, setReadyPathname] = useState<string | null>(null);

  useEffect(() => {
    if (!workspace.ready) return;
    void loadScreenData(pathname, search);
  }, [workspace.ready, workspace.orgId, pathname, search]);

  if (!workspace.ready) return children;

  const expectedKey = `${pathname}?${search}`;
  const queryOnlyReload =
    readyPathname === pathname &&
    (screen.status === "loading" || screen.key !== expectedKey);

  if (screen.status === "ready" && screen.key === expectedKey) {
    if (readyPathname !== pathname) {
      setReadyPathname(pathname);
    }
    return children;
  }

  if (queryOnlyReload) return children;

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

  return <p className="body-copy">Loading…</p>;
}
