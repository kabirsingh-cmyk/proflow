"use client";

import { useSyncExternalStore } from "react";
import { useEnRouteEtaRefresh } from "@/hooks/useEnRouteEtaRefresh";
import { formatLiveEta, type Job } from "@/lib/schedule";

/**
 * Tech/device browser: while En route, request geolocation and refresh ETA.
 * Mount on visit execution / day board — dispatch still displays persisted ETA
 * from the tech's posts without starting a second geo loop.
 */
export function EnRouteEtaTracker({ job }: { job: Job }) {
  useEnRouteEtaRefresh(job.status === "en_route" ? job : null);
  return null;
}

/** Optional inline note for insecure contexts (HTTP without localhost). */
function subscribeSecureContext() {
  return () => undefined;
}

function getSecureContextSnapshot() {
  return window.isSecureContext;
}

function getServerSecureContextSnapshot() {
  return true;
}

export function EnRouteEtaSecureContextNote({ job }: { job: Job }) {
  const isSecureContext = useSyncExternalStore(
    subscribeSecureContext,
    getSecureContextSnapshot,
    getServerSecureContextSnapshot,
  );
  const showNote = job.status === "en_route" && !isSecureContext;

  if (!showNote) return null;
  return (
    <p className="eta-secure-note" role="note">
      Location needs HTTPS (or localhost) — ETA can&apos;t refresh on this
      connection.
    </p>
  );
}

export function LiveEtaBadge({ job }: { job: Job }) {
  const label = formatLiveEta(job);
  if (!label) return null;
  const unavailable = job.liveEtaStatus === "unavailable";
  return (
    <span
      className={`job-live-eta${unavailable ? " is-unavailable" : ""}${job.liveEtaStatus === "ok" ? " is-live" : ""}`}
    >
      {label}
    </span>
  );
}
