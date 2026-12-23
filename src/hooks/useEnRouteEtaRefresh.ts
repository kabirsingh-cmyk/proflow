"use client";

import { useEffect, useRef } from "react";
import { updateJobLiveEta, type Job } from "@/lib/schedule";

const REFRESH_MS = 45_000;

type GeoState =
  | { kind: "ok"; lat: number; lng: number }
  | { kind: "denied" }
  | { kind: "insecure" }
  | { kind: "unsupported" }
  | { kind: "pending" };

function readPosition(): Promise<GeoState> {
  if (typeof window === "undefined") {
    return Promise.resolve({ kind: "unsupported" });
  }
  if (!window.isSecureContext) {
    return Promise.resolve({ kind: "insecure" });
  }
  if (!navigator.geolocation) {
    return Promise.resolve({ kind: "unsupported" });
  }

  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolve({
          kind: "ok",
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
        });
      },
      (err) => {
        // PERMISSION_DENIED = 1
        if (err.code === 1) resolve({ kind: "denied" });
        else resolve({ kind: "denied" });
      },
      {
        enableHighAccuracy: true,
        maximumAge: 30_000,
        timeout: 15_000,
      },
    );
  });
}

async function postEta(job: Job, lat: number, lng: number): Promise<void> {
  try {
    const res = await fetch("/api/google/routes/eta", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jobId: job.id,
        lat,
        lng,
        destLat: job.lat,
        destLng: job.lng,
        destAddress: job.address || undefined,
      }),
    });
    const data = (await res.json().catch(() => null)) as {
      ok?: boolean;
      etaMinutes?: number | null;
      message?: string;
      mode?: string;
    } | null;

    if (
      data &&
      data.ok &&
      typeof data.etaMinutes === "number" &&
      Number.isFinite(data.etaMinutes)
    ) {
      updateJobLiveEta(job.id, {
        liveEtaMinutes: Math.max(0, Math.round(data.etaMinutes)),
        liveEtaStatus: "ok",
      });
      return;
    }

    updateJobLiveEta(job.id, {
      liveEtaMinutes: null,
      liveEtaStatus: "unavailable",
    });
  } catch {
    updateJobLiveEta(job.id, {
      liveEtaMinutes: null,
      liveEtaStatus: "unavailable",
    });
  }
}

/**
 * While a job is En route: request geolocation (once for permission), then
 * refresh ETA ~every 45s while the document is visible. Stops when status
 * leaves en_route (Arrive / Complete / Pause / leave).
 */
export function useEnRouteEtaRefresh(job: Job | null | undefined): void {
  const jobRef = useRef(job);
  const jobId = job?.id;
  const jobStatus = job?.status;

  useEffect(() => {
    jobRef.current = job;
  }, [job]);

  useEffect(() => {
    const current = jobRef.current;
    if (!current || current.status !== "en_route") {
      return;
    }

    let cancelled = false;
    let timer: number | null = null;
    let lastGeo: GeoState = { kind: "pending" };

    async function tick() {
      if (cancelled) return;
      const current = jobRef.current;
      if (!current || current.status !== "en_route") return;
      if (typeof document !== "undefined" && document.visibilityState === "hidden") {
        return;
      }

      if (lastGeo.kind !== "ok") {
        lastGeo = await readPosition();
      } else {
        // Refresh coords each tick (permission already granted).
        const next = await readPosition();
        if (next.kind === "ok") lastGeo = next;
      }

      if (cancelled) return;
      const still = jobRef.current;
      if (!still || still.status !== "en_route") return;

      if (lastGeo.kind === "ok") {
        await postEta(still, lastGeo.lat, lastGeo.lng);
      } else {
        updateJobLiveEta(still.id, {
          liveEtaMinutes: null,
          liveEtaStatus: "unavailable",
        });
      }
    }

    function schedule() {
      if (timer != null) window.clearInterval(timer);
      timer = window.setInterval(() => {
        void tick();
      }, REFRESH_MS);
    }

    function onVisibility() {
      if (document.visibilityState === "visible") {
        void tick();
        schedule();
      } else if (timer != null) {
        window.clearInterval(timer);
        timer = null;
      }
    }

    void tick();
    if (typeof document !== "undefined" && document.visibilityState === "visible") {
      schedule();
    }
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      cancelled = true;
      if (timer != null) window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [jobId, jobStatus]);
}
