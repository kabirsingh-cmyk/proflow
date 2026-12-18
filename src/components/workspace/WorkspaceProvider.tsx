"use client";

import { useEffect } from "react";
import {
  ensureWorkspace,
  getWorkspaceState,
  subscribeWorkspace,
} from "@/lib/workspace/store";

/** Boots org cache (or local-preview seeds when Supabase/auth is unavailable). */
export function WorkspaceProvider({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    void ensureWorkspace().then(() => {
      void import("@/lib/service-agreements").then(
        ({ syncExpiredServiceAgreements }) => {
          syncExpiredServiceAgreements();
        },
      );
    });
    return subscribeWorkspace(() => {
      // Keep provider mounted; domain hooks already subscribe.
      void getWorkspaceState();
    });
  }, []);

  return children;
}
