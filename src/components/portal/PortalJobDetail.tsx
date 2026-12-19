"use client";

import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { useSyncExternalStore } from "react";
import { siteAddress } from "@/lib/customers";
import {
  findPortalJob,
  getPortalContext,
  getServerPortalContext,
  portalJobTitle,
  subscribePortal,
} from "@/lib/portal";
import {
  getServerWorkspaceState,
  getWorkspaceState,
  subscribeWorkspace,
} from "@/lib/workspace/store";

export function PortalJobDetail() {
  const params = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const workspace = useSyncExternalStore(
    subscribeWorkspace,
    getWorkspaceState,
    getServerWorkspaceState,
  );
  const portal = useSyncExternalStore(
    subscribePortal,
    () => getPortalContext(searchParams.get("as")),
    getServerPortalContext,
  );
  const job = findPortalJob(params.id);

  if (!workspace.ready) {
    return (
      <section className="portal-panel">
        <p>Loading job…</p>
      </section>
    );
  }

  if (!job || job.customerId !== portal.customer?.id) {
    return (
      <section className="portal-panel">
        <h2>Job unavailable</h2>
        <p>This job is not on your account.</p>
        <Link href="/portal/jobs" className="btn btn-ghost">
          Back to jobs
        </Link>
      </section>
    );
  }

  const site = portal.customer?.sites.find((item) => item.id === job.siteId);
  const reportNotes = job.customerReportNotes?.trim() || "";
  const afterPhotos = job.afterPhotos || [];
  const isDone = job.status === "done";
  const showReport = isDone && (reportNotes || afterPhotos.length > 0);

  return (
    <div className="portal-detail">
      <Link href="/portal/jobs" className="portal-back">
        ← Jobs
      </Link>
      <section className="portal-panel">
        <p className="section-kicker">{portal.businessName}</p>
        <div className="portal-detail-head">
          <h2>{portalJobTitle(job)}</h2>
          <span className={`portal-badge status-${job.status}`}>
            {job.status.replaceAll("_", " ")}
          </span>
        </div>
        <p className="portal-meta">
          {job.date} · {job.startTime}
          {site ? ` · ${siteAddress(site)}` : job.address ? ` · ${job.address}` : ""}
        </p>
        {job.service ? <p>{job.service}</p> : null}

        {showReport ? (
          <div className="portal-notes portal-service-report">
            <h3>Service report</h3>
            {reportNotes ? (
              <p className="pre-wrap">{reportNotes}</p>
            ) : (
              <p className="field-hint">Photos from your visit.</p>
            )}
            {afterPhotos.length > 0 ? (
              <ul className="portal-report-photos">
                {afterPhotos.map((photo) => (
                  <li key={photo.id}>
                    {photo.url ? (
                      <a href={photo.url} target="_blank" rel="noreferrer">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={photo.url} alt={photo.label} />
                      </a>
                    ) : (
                      <span className="portal-report-photo-label">
                        {photo.label}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}

        <div className="portal-actions">
          {job.invoiceId ? (
            <Link
              href={`/portal/invoices/${job.invoiceId}`}
              className="btn btn-ghost"
            >
              Related invoice
            </Link>
          ) : null}
          <Link href="/portal/quotes" className="btn btn-ghost">
            Quotes
          </Link>
        </div>
      </section>
    </div>
  );
}
