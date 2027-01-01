"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import { useSuggestionSync } from "@/components/backoffice/ExceptionDesk";
import { HomeDashboard } from "@/components/home/HomeDashboard";
import { InsightsPage } from "@/components/insights/InsightsPage";
import { useCan } from "@/components/auth/RoleGate";
import { todayIsoDate } from "@/lib/schedule";
import {
  getDashboardInsightsState,
  getServerDashboardInsightsState,
  getServerWorkspaceState,
  getWorkspaceState,
  loadDashboardInsights,
  refreshDashboardInsightsIfStale,
  subscribeWorkspace,
} from "@/lib/workspace/store";

/** Finds new suggestions once the shop's rows are in, whichever tab is open. */
function SuggestionSync() {
  useSuggestionSync();
  return null;
}

/** Old links point at /#exception-desk, which now sits on the Insights tab. */
function useOldExceptionDeskLinks(enabled: boolean) {
  const router = useRouter();
  useEffect(() => {
    if (!enabled) return;
    const open = () => {
      if (window.location.hash === "#exception-desk") {
        router.replace("/?tab=insights#exception-desk");
      }
    };
    open();
    window.addEventListener("hashchange", open);
    return () => window.removeEventListener("hashchange", open);
  }, [enabled, router]);
}

function longDate(isoDate: string): string {
  return new Intl.DateTimeFormat("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${isoDate}T00:00:00Z`));
}

export function DashboardPage() {
  const canInsights = useCan("nav.insights");
  const tab = useSearchParams().get("tab");
  const showInsights = canInsights && (tab === "insights" || tab === "margins");
  const workspace = useSyncExternalStore(
    subscribeWorkspace,
    getWorkspaceState,
    getServerWorkspaceState,
  );
  const insights = useSyncExternalStore(
    subscribeWorkspace,
    getDashboardInsightsState,
    getServerDashboardInsightsState,
  );
  const localPreview = workspace.ready && !workspace.orgId;
  const shopRowsReady = localPreview || insights.status === "ready";
  const [, setShopDayTick] = useState(0);
  useOldExceptionDeskLinks(canInsights && !showInsights);

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      setShopDayTick((tick) => tick + 1);
      if (canInsights) void refreshDashboardInsightsIfStale();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [canInsights]);

  const shopRowsStatus = shopRowsReady ? null : insights.status === "error" ? (
    <div className="dash-card dash-status" aria-live="polite">
      <p className="body-copy">Could not load the shop&apos;s numbers.</p>
      <button
        type="button"
        className="btn btn-primary"
        onClick={() => {
          void loadDashboardInsights();
        }}
      >
        Try again
      </button>
    </div>
  ) : (
    <p className="body-copy" aria-live="polite">
      Loading the shop&apos;s numbers…
    </p>
  );

  return (
    <div className="profile-page settings-page dashboard-page">
      <header className="page-hero">
        <div>
          <h1 className="page-title">Dashboard</h1>
          <p className="page-summary">{longDate(todayIsoDate())}</p>
        </div>
      </header>

      {canInsights ? (
        <nav className="dash-tabs" aria-label="Dashboard">
          <Link href="/" aria-current={showInsights ? undefined : "page"}>
            Today
          </Link>
          <Link
            href="/?tab=insights"
            aria-current={showInsights ? "page" : undefined}
          >
            Insights
          </Link>
        </nav>
      ) : null}

      {canInsights && shopRowsReady ? <SuggestionSync /> : null}

      {showInsights ? (
        (shopRowsStatus ?? <InsightsPage />)
      ) : (
        <HomeDashboard showShop={canInsights} shopStatus={shopRowsStatus} />
      )}
    </div>
  );
}
