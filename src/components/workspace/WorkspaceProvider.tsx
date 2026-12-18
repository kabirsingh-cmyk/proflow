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
    const runOfficeAgreementWork = () => {
      void import("@/lib/service-agreements").then(
        ({ syncExpiredServiceAgreements, drainOverageInvoiceQueue }) => {
          syncExpiredServiceAgreements();
          void drainOverageInvoiceQueue();
        },
      );
    };
    void ensureWorkspace().then(runOfficeAgreementWork);
    let timer: number | undefined;
    const unsubscribe = subscribeWorkspace(() => {
      // Keep provider mounted; domain hooks already subscribe.
      void getWorkspaceState();
      window.clearTimeout(timer);
      timer = window.setTimeout(runOfficeAgreementWork, 400);
    });
    return () => {
      window.clearTimeout(timer);
      unsubscribe();
    };
  }, []);

  return children;
}
