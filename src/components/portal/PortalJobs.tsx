"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useSyncExternalStore } from "react";
import { siteAddress } from "@/lib/customers";
import {
  getPortalContext,
  getServerPortalContext,
  portalJobTitle,
  subscribePortal,
} from "@/lib/portal";

export function PortalJobsList() {
  const searchParams = useSearchParams();
  const portal = useSyncExternalStore(
    subscribePortal,
    () => getPortalContext(searchParams.get("as")),
    getServerPortalContext,
  );

  const jobs = [...portal.jobs].sort((a, b) =>
    `${b.date}${b.startTime}`.localeCompare(`${a.date}${a.startTime}`),
  );

  return (
    <section className="portal-panel">
      <p className="section-kicker">Work</p>
      <h2>Jobs</h2>
      <p className="portal-lead">
        Visits and work orders on your account.
      </p>
      {jobs.length === 0 ? (
        <p className="portal-empty">No jobs yet.</p>
      ) : (
        <ul className="portal-list">
          {jobs.map((job) => {
            const site = portal.customer?.sites.find(
              (item) => item.id === job.siteId,
            );
            return (
              <li key={job.id}>
                <Link href={`/portal/jobs/${job.id}`} className="portal-row">
                  <div>
                    <strong>{portalJobTitle(job)}</strong>
                    <span>
                      {job.date} · {job.startTime}
                      {site ? ` · ${siteAddress(site)}` : ""}
                    </span>
                  </div>
                  <span className={`portal-badge status-${job.status}`}>
                    {job.status.replaceAll("_", " ")}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
