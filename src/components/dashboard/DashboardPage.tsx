"use client";

import { useSyncExternalStore } from "react";
import { HomeDashboard } from "@/components/home/HomeDashboard";
import { InsightsPage } from "@/components/insights/InsightsPage";
import { useCan } from "@/components/auth/RoleGate";
import {
  getDashboardInsightsState,
  getServerDashboardInsightsState,
  getServerWorkspaceState,
  getWorkspaceState,
  loadDashboardInsights,
  subscribeWorkspace,
} from "@/lib/workspace/store";

export function DashboardPage() {
  const canInsights = useCan("nav.insights");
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
  const insightsReady = localPreview || insights.status === "ready";

  return (
    <div className="dashboard-page">
      <HomeDashboard />
      {canInsights ? (
        insightsReady ? (
          <InsightsPage embedded />
        ) : insights.status === "error" ? (
          <section className="panel settings-panel" aria-live="polite">
            <p className="body-copy">
              {insights.error || "Could not load insights."}
            </p>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                void loadDashboardInsights();
              }}
            >
              Try again
            </button>
          </section>
        ) : (
          <p className="body-copy" aria-live="polite">
            Loading insights…
          </p>
        )
      ) : null}
    </div>
  );
}
