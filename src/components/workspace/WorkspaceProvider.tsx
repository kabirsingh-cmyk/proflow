"use client";

import { Suspense, useEffect } from "react";
import { ScreenDataGate } from "@/components/workspace/ScreenDataGate";
import {
  ensureWorkspace,
  getWorkspaceState,
  loadOfficeAgreementRows,
  subscribeWorkspace,
} from "@/lib/workspace/store";

/** Boots org, role, and settings. Screens load the rows they show. */
export function WorkspaceProvider({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    const runOfficeAgreementWork = () => {
      void loadOfficeAgreementRows().then(() =>
        import("@/lib/service-agreements").then(
          ({ syncExpiredServiceAgreements, drainOverageInvoiceQueue }) => {
            syncExpiredServiceAgreements();
            void drainOverageInvoiceQueue();
          },
        ),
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

  return (
    <Suspense fallback={children}>
      <ScreenDataGate>{children}</ScreenDataGate>
    </Suspense>
  );
}
