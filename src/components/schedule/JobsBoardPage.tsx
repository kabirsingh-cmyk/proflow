"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useSyncExternalStore } from "react";
import { JobsList } from "@/components/schedule/JobsList";
import { SchedulePage } from "@/components/schedule/SchedulePage";
import {
  canSeeJobsNav,
  HIDDEN_JOBS_VIEW_TABS,
  jobsViewsForRole,
  parseJobsView,
  SCHEDULE_VIEW_TABS,
  type JobsView,
} from "@/lib/jobs-page";
import {
  getServerScheduleView,
  readScheduleView,
  subscribeScheduleView,
  writeScheduleView,
} from "@/lib/schedule-view-prefs";
import {
  getServerWorkspaceState,
  getWorkspaceState,
  subscribeWorkspace,
} from "@/lib/workspace/store";

const VIEW_LABELS: Record<JobsView, string> = {
  list: "List",
  day: "Day",
  week: "Week",
  month: "Month",
  dispatch: "Dispatch",
};

export function JobsBoardPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const workspace = useSyncExternalStore(
    subscribeWorkspace,
    getWorkspaceState,
    getServerWorkspaceState,
  );
  const role = workspace.membershipRole;
  const allowed = jobsViewsForRole(role);
  const rememberedView = useSyncExternalStore(
    subscribeScheduleView,
    readScheduleView,
    getServerScheduleView,
  );
  const requestedView = searchParams.get("view");
  const parsedView = parseJobsView(
    requestedView,
    allowed,
    searchParams.toString(),
  );
  const view =
    !requestedView &&
    parsedView === "day" &&
    allowed.includes(rememberedView)
      ? rememberedView
      : parsedView;

  useEffect(() => {
    if (!canSeeJobsNav(role) || allowed.length === 0) return;
    if (view !== "list") writeScheduleView(view);
    if (searchParams.get("view") === view) return;
    const params = new URLSearchParams(searchParams.toString());
    params.set("view", view);
    router.replace(`/jobs?${params.toString()}`, { scroll: false });
  }, [allowed.length, role, router, searchParams, view]);

  function selectView(next: JobsView) {
    if (next !== "list") writeScheduleView(next);
    const params = new URLSearchParams(searchParams.toString());
    params.set("view", next);
    router.replace(`/jobs?${params.toString()}`, { scroll: false });
  }

  if (!canSeeJobsNav(role)) return null;

  const scheduleTabs = allowed.filter((id) =>
    SCHEDULE_VIEW_TABS.includes(id) || id === "dispatch",
  );

  const viewTabs = (
    <div className="checklists-tabs jobs-view-tabs" role="tablist" aria-label="Schedule views">
      {scheduleTabs.map((id) => (
        <button
          key={id}
          type="button"
          role="tab"
          aria-selected={view === id}
          className={`settings-tab${view === id ? " is-active" : ""}${HIDDEN_JOBS_VIEW_TABS.includes(id) ? " is-hidden-view-tab" : ""}`}
          onClick={() => selectView(id)}
        >
          {VIEW_LABELS[id]}
        </button>
      ))}
    </div>
  );

  return (
    <div className="jobs-board-page">
      {view === "list" ? (
        <JobsList />
      ) : (
        <SchedulePage viewTabs={viewTabs} />
      )}
    </div>
  );
}
