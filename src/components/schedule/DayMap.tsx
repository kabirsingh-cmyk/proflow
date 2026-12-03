"use client";

import type { Job } from "@/lib/schedule";
import { isGhostStatus } from "@/lib/schedule";

type Pin = {
  id: string;
  label: string;
  lat: number;
  lng: number;
  tone: string;
  order: number;
};

type Props = {
  pins: Pin[];
  satellite?: boolean;
};

/** Stylized Bay Area map with stop pins — no external map SDK. */
export function DayMap({ pins, satellite = false }: Props) {
  const usable = pins.filter((pin) => Number.isFinite(pin.lat) && Number.isFinite(pin.lng));
  if (!usable.length) {
    return (
      <div className={`day-map ${satellite ? "is-satellite" : ""}`}>
        <p className="day-map-empty">No locations to display</p>
      </div>
    );
  }

  const lats = usable.map((p) => p.lat);
  const lngs = usable.map((p) => p.lng);
  const minLat = Math.min(...lats) - 0.02;
  const maxLat = Math.max(...lats) + 0.02;
  const minLng = Math.min(...lngs) - 0.03;
  const maxLng = Math.max(...lngs) + 0.03;

  function pos(lat: number, lng: number) {
    const x = ((lng - minLng) / (maxLng - minLng || 1)) * 100;
    const y = (1 - (lat - minLat) / (maxLat - minLat || 1)) * 100;
    return { left: `${Math.min(96, Math.max(4, x))}%`, top: `${Math.min(94, Math.max(6, y))}%` };
  }

  const path = usable
    .slice()
    .sort((a, b) => a.order - b.order)
    .map((pin) => {
      const { left, top } = pos(pin.lat, pin.lng);
      return `${left.replace("%", "")},${top.replace("%", "")}`;
    });

  return (
    <div className={`day-map ${satellite ? "is-satellite" : ""}`} role="img" aria-label="Route map">
      <div className="day-map-grid" aria-hidden />
      {usable.length > 1 ? (
        <svg className="day-map-route" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
          <polyline
            fill="none"
            stroke="currentColor"
            strokeWidth="0.8"
            strokeDasharray="2 1.5"
            points={path.join(" ")}
          />
        </svg>
      ) : null}
      {usable.map((pin) => {
        const style = pos(pin.lat, pin.lng);
        return (
          <div
            key={pin.id}
            className={`day-map-pin ${pin.tone}`}
            style={style}
            title={pin.label}
          >
            <span>{pin.order}</span>
          </div>
        );
      })}
    </div>
  );
}

export function pinsFromJobs(
  jobs: Job[],
  labelFor: (job: Job) => string,
): Pin[] {
  return jobs
    .filter((job) => !isGhostStatus(job.status) && job.lat != null && job.lng != null)
    .map((job, index) => ({
      id: job.id,
      label: labelFor(job),
      lat: job.lat as number,
      lng: job.lng as number,
      tone:
        job.status === "done"
          ? "pin-done"
          : job.status === "en_route" ||
              job.status === "in_progress" ||
              job.status === "paused"
            ? "pin-live"
            : "pin-scheduled",
      order: index + 1,
    }));
}
