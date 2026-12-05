"use client";

import { useEffect, useRef, useState } from "react";
import type { Job } from "@/lib/schedule";
import { compareJobs, isGhostStatus } from "@/lib/schedule";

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

type MapsNamespace = {
  maps: {
    Map: new (
      el: HTMLElement,
      opts: Record<string, unknown>,
    ) => {
      fitBounds: (b: unknown, padding?: number) => void;
      setCenter: (c: { lat: number; lng: number }) => void;
      setZoom: (z: number) => void;
    };
    LatLngBounds: new () => {
      extend: (c: { lat: number; lng: number }) => void;
    };
    Marker: new (opts: Record<string, unknown>) => { setMap: (m: unknown) => void };
    Point: new (x: number, y: number) => unknown;
    Size: new (w: number, h: number) => unknown;
  };
};

declare global {
  interface Window {
    google?: MapsNamespace;
    __proflowMapsPromise?: Promise<MapsNamespace | null>;
  }
}

function browserMapsKey(): string | undefined {
  return (
    process.env.NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY?.trim() ||
    process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY?.trim() ||
    undefined
  );
}

function loadGoogleMaps(key: string): Promise<MapsNamespace | null> {
  if (typeof window === "undefined") return Promise.resolve(null);
  if (window.google?.maps) return Promise.resolve(window.google);
  if (window.__proflowMapsPromise) return window.__proflowMapsPromise;

  window.__proflowMapsPromise = new Promise((resolve) => {
    const existing = document.querySelector<HTMLScriptElement>(
      "script[data-proflow-maps]",
    );
    if (existing) {
      existing.addEventListener("load", () => resolve(window.google ?? null));
      existing.addEventListener("error", () => resolve(null));
      return;
    }
    const script = document.createElement("script");
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(key)}&v=weekly`;
    script.async = true;
    script.defer = true;
    script.dataset.proflowMaps = "1";
    script.onload = () => resolve(window.google ?? null);
    script.onerror = () => resolve(null);
    document.head.appendChild(script);
  });

  return window.__proflowMapsPromise;
}

/** Muse / Grok teal-mist map styling — not generic purple SaaS. */
const PROFLOW_MAP_STYLES = [
  { elementType: "geometry", stylers: [{ color: "#e8f1ec" }] },
  { elementType: "labels.text.fill", stylers: [{ color: "#2a403a" }] },
  { elementType: "labels.text.stroke", stylers: [{ color: "#f5f8f6" }] },
  {
    featureType: "administrative",
    elementType: "geometry.stroke",
    stylers: [{ color: "#b7e4d6" }],
  },
  {
    featureType: "poi",
    elementType: "geometry",
    stylers: [{ color: "#d7e8e1" }],
  },
  {
    featureType: "poi.park",
    elementType: "geometry",
    stylers: [{ color: "#c5ddd2" }],
  },
  {
    featureType: "road",
    elementType: "geometry",
    stylers: [{ color: "#ffffff" }],
  },
  {
    featureType: "road",
    elementType: "geometry.stroke",
    stylers: [{ color: "#c9ddd4" }],
  },
  {
    featureType: "road.highway",
    elementType: "geometry",
    stylers: [{ color: "#d6ff3f" }],
  },
  {
    featureType: "road.highway",
    elementType: "geometry.stroke",
    stylers: [{ color: "#1f7a68" }],
  },
  {
    featureType: "transit",
    stylers: [{ visibility: "off" }],
  },
  {
    featureType: "water",
    elementType: "geometry",
    stylers: [{ color: "#9fd7c8" }],
  },
];

const PROFLOW_SATELLITE_STYLES = [
  { elementType: "labels.text.fill", stylers: [{ color: "#d6ff3f" }] },
  { elementType: "labels.text.stroke", stylers: [{ color: "#0c1f1c" }] },
];

function pinColor(tone: string): string {
  if (tone === "pin-live") return "#c45c26";
  if (tone === "pin-done") return "#1f7a68";
  return "#0c1f1c";
}

function StylizedDayMap({ pins, satellite = false }: Props) {
  const usable = pins.filter(
    (pin) => Number.isFinite(pin.lat) && Number.isFinite(pin.lng),
  );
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
    return {
      left: `${Math.min(96, Math.max(4, x))}%`,
      top: `${Math.min(94, Math.max(6, y))}%`,
    };
  }

  const path = usable
    .slice()
    .sort((a, b) => a.order - b.order)
    .map((pin) => {
      const { left, top } = pos(pin.lat, pin.lng);
      return `${left.replace("%", "")},${top.replace("%", "")}`;
    });

  return (
    <div
      className={`day-map ${satellite ? "is-satellite" : ""}`}
      role="img"
      aria-label="Route map"
    >
      <div className="day-map-grid" aria-hidden />
      {usable.length > 1 ? (
        <svg
          className="day-map-route"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          aria-hidden
        >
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

function GoogleDayMap({ pins, satellite = false }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  const key = browserMapsKey();

  useEffect(() => {
    if (!key || !containerRef.current) return;
    let cancelled = false;
    const markers: Array<{ setMap: (m: unknown) => void }> = [];

    void (async () => {
      const google = await loadGoogleMaps(key);
      if (cancelled || !google?.maps || !containerRef.current) {
        if (!cancelled) setFailed(true);
        return;
      }

      const usable = pins.filter(
        (pin) => Number.isFinite(pin.lat) && Number.isFinite(pin.lng),
      );
      if (!usable.length) return;

      const map = new google.maps.Map(containerRef.current, {
        disableDefaultUI: true,
        zoomControl: true,
        mapTypeControl: false,
        streetViewControl: false,
        fullscreenControl: false,
        clickableIcons: false,
        mapTypeId: satellite ? "hybrid" : "roadmap",
        styles: satellite ? PROFLOW_SATELLITE_STYLES : PROFLOW_MAP_STYLES,
        backgroundColor: satellite ? "#15241f" : "#e8f1ec",
      });

      const bounds = new google.maps.LatLngBounds();
      usable
        .slice()
        .sort((a, b) => a.order - b.order)
        .forEach((pin) => {
          const position = { lat: pin.lat, lng: pin.lng };
          bounds.extend(position);
          const color = pinColor(pin.tone);
          const marker = new google.maps.Marker({
            map,
            position,
            title: pin.label,
            label: {
              text: String(pin.order),
              color: pin.tone === "pin-scheduled" ? "#d6ff3f" : "#ffffff",
              fontWeight: "700",
              fontSize: "11px",
            },
            icon: {
              path: "M12 2C8.1 2 5 5.1 5 9c0 5.2 7 13 7 13s7-7.8 7-13c0-3.9-3.1-7-7-7z",
              fillColor: color,
              fillOpacity: 1,
              strokeColor: "#ffffff",
              strokeWeight: 2,
              scale: 1.35,
              anchor: new google.maps.Point(12, 22),
              labelOrigin: new google.maps.Point(12, 9),
            },
          });
          markers.push(marker);
        });

      if (usable.length === 1) {
        map.setCenter({ lat: usable[0]!.lat, lng: usable[0]!.lng });
        map.setZoom(13);
      } else {
        map.fitBounds(bounds, 48);
      }
    })();

    return () => {
      cancelled = true;
      markers.forEach((marker) => marker.setMap(null));
    };
  }, [key, pins, satellite]);

  if (failed) {
    return <StylizedDayMap pins={pins} satellite={satellite} />;
  }

  const usable = pins.filter(
    (pin) => Number.isFinite(pin.lat) && Number.isFinite(pin.lng),
  );
  if (!usable.length) {
    return (
      <div className={`day-map ${satellite ? "is-satellite" : ""}`}>
        <p className="day-map-empty">No locations to display</p>
      </div>
    );
  }

  return (
    <div
      className={`day-map day-map-google ${satellite ? "is-satellite" : ""}`}
      ref={containerRef}
      role="img"
      aria-label="Route map"
    />
  );
}

/** Day / dispatch map — Maps JS when browser key present, stylized fallback otherwise. */
export function DayMap({ pins, satellite = false }: Props) {
  const key = browserMapsKey();
  if (key) {
    return <GoogleDayMap pins={pins} satellite={satellite} />;
  }
  return <StylizedDayMap pins={pins} satellite={satellite} />;
}

export function pinsFromJobs(
  jobs: Job[],
  labelFor: (job: Job) => string,
): Pin[] {
  return jobs
    .filter(
      (job) =>
        !isGhostStatus(job.status) && job.lat != null && job.lng != null,
    )
    .slice()
    .sort(compareJobs)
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

export function mapEngineHint(): string {
  return browserMapsKey()
    ? "Google Maps (browser key)"
    : "Stylized fallback — set NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY for live tiles";
}
