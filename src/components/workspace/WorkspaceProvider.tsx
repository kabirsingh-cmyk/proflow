"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import {
  ensureWorkspace,
  getWorkspaceState,
  loadOfficeAgreementRows,
  subscribeWorkspace,
} from "@/lib/workspace/store";

/** Boots org, role, and settings. Screens load the rows they show. */
export function WorkspaceProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  useEffect(() => {
    if (pathname.startsWith("/c/")) return;
    const runOfficeAgreementWork = () => {
      void loadOfficeAgreementRows()
        .then(() =>
          import("@/lib/service-agreements").then(
            ({ syncExpiredServiceAgreements, drainOverageInvoiceQueue }) => {
              syncExpiredServiceAgreements();
              void drainOverageInvoiceQueue();
            },
          ),
        )
        .catch(() => {
          // A failed agreement load stays retryable on the next workspace change.
        });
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
  }, [pathname]);

  return children;
}
