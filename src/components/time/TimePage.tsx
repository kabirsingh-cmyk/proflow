"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useSyncExternalStore } from "react";
import { ExpensesPage } from "@/components/expenses/ExpensesPage";
import { TimesheetsPage } from "@/components/timesheets/TimesheetsPage";
import {
  canSeeTimeNav,
  parseTimeTab,
  timeTabsForRole,
  type TimeTab,
} from "@/lib/time-page";
import {
  getServerWorkspaceState,
  getWorkspaceState,
  subscribeWorkspace,
} from "@/lib/workspace/store";

const TAB_LABELS: Record<TimeTab, string> = {
  time: "Time",
  period: "Pay period",
  receipts: "Receipts",
};

export function TimePage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const workspace = useSyncExternalStore(
    subscribeWorkspace,
    getWorkspaceState,
    getServerWorkspaceState,
  );
  const role = workspace.membershipRole;
  const allowedTabs = timeTabsForRole(role);
  const tab = parseTimeTab(searchParams.get("tab"), allowedTabs);

  useEffect(() => {
    if (!canSeeTimeNav(role) || allowedTabs.length === 0) return;
    const current = searchParams.get("tab");
    const expected = tab === "time" ? null : tab;
    if (current === expected || (tab === "time" && (current == null || current === "time"))) {
      return;
    }
    const params = new URLSearchParams(searchParams.toString());
    if (tab === "time") params.delete("tab");
    else params.set("tab", tab);
    const query = params.toString();
    router.replace(query ? `/time?${query}` : "/time", { scroll: false });
  }, [allowedTabs.length, role, router, searchParams, tab]);

  function selectTab(next: TimeTab) {
    const params = new URLSearchParams(searchParams.toString());
    if (next === "time") params.delete("tab");
    else params.set("tab", next);
    const query = params.toString();
    router.replace(query ? `/time?${query}` : "/time", { scroll: false });
  }

  if (!canSeeTimeNav(role)) return null;

  return (
    <div className="profile-page settings-page timesheets-page">
      <header className="page-hero timesheets-hero">
        <div>
          <h1 className="page-title">Time & expenses</h1>
        </div>
      </header>

      <div className="checklists-tabs timesheets-tabs" role="tablist" aria-label="Time and expenses">
        {allowedTabs.map((value) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={tab === value}
            className={`chip${tab === value ? " is-active" : ""}`}
            onClick={() => selectTab(value)}
          >
            {TAB_LABELS[value]}
          </button>
        ))}
      </div>

      {tab === "receipts" ? (
        <ExpensesPage embedded />
      ) : (
        <TimesheetsPage
          embedded
          section={tab === "period" ? "period" : "entries"}
        />
      )}
    </div>
  );
}
