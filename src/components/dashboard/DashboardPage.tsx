"use client";

import { HomeDashboard } from "@/components/home/HomeDashboard";
import { InsightsPage } from "@/components/insights/InsightsPage";
import { useCan } from "@/components/auth/RoleGate";

export function DashboardPage() {
  const canInsights = useCan("nav.insights");
  return (
    <div className="dashboard-page">
      <HomeDashboard />
      {canInsights ? <InsightsPage embedded /> : null}
    </div>
  );
}
