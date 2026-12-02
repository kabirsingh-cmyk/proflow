"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import { JobForm } from "@/components/schedule/JobForm";
import {
  getScheduleSnapshot,
  getServerScheduleSnapshot,
  subscribeSchedule,
} from "@/lib/schedule";

export function EditJobClient({ jobId }: { jobId: string }) {
  const schedule = useSyncExternalStore(
    subscribeSchedule,
    getScheduleSnapshot,
    getServerScheduleSnapshot,
  );
  const job = schedule.jobs.find((item) => item.id === jobId);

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
