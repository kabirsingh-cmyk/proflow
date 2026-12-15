"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import { JobForm } from "@/components/schedule/JobForm";
import { WorkspaceBootStatus } from "@/components/workspace/WorkspaceBootStatus";
import {
  getScheduleSnapshot,
  getServerScheduleSnapshot,
  subscribeSchedule,
} from "@/lib/schedule";
import {
  getWorkspaceState,
  subscribeWorkspace,
} from "@/lib/workspace/store";

export function EditJobClient({ jobId }: { jobId: string }) {
  const workspace = useSyncExternalStore(
    subscribeWorkspace,
    getWorkspaceState,
    getWorkspaceState,
  );
  const schedule = useSyncExternalStore(
    subscribeSchedule,
    getScheduleSnapshot,
    getServerScheduleSnapshot,
  );
  const job = schedule.jobs.find((item) => item.id === jobId);

  // Wait for workspace boot so deep links don't flash "not found".
  if (!workspace.ready) {
    return (
      <div className="profile-page settings-page">
        <section className="panel settings-panel">
          <WorkspaceBootStatus loadingLabel="Loading job…" />
        </section>
      </div>
    );
  }

  if (!job) {
    return (
      <div className="profile-page settings-page is-ready">
        <section className="hero-band">
          <div>
            <p className="section-kicker">Missing</p>
            <h1 className="page-title">Job not found</h1>
          </div>
          <Link href="/schedule" className="btn btn-primary">
            Back to schedule
          </Link>
        </section>
      </div>
    );
  }

  return <JobForm mode="edit" initial={job} />;
}
