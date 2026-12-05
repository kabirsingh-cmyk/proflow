/** Google Routes API — day-route waypoint optimize. */

import {
  getGooglePlacesApiKey,
  isGooglePlacesConfigured,
} from "@/lib/google/env";

export type RouteStop = {
  id: string;
  lat: number | null;
  lng: number | null;
  address?: string;
};

export type OptimizeRouteInput = {
  /** Depot / warehouse / crew start — preferred origin. */
  origin?: { lat?: number | null; lng?: number | null; address?: string };
  /** Optional return depot; defaults to origin when present. */
  destination?: { lat?: number | null; lng?: number | null; address?: string };
  stops: RouteStop[];
};

export type OptimizeRouteResult = {
  orderedIds: string[];
  mode: "routes" | "demo";
  distanceMeters: number | null;
  duration: string | null;
  warning?: string;
};

function waypointFrom(point: {
  lat?: number | null;
  lng?: number | null;
  address?: string;
}): Record<string, unknown> | null {
  if (
    typeof point.lat === "number" &&
    typeof point.lng === "number" &&
    Number.isFinite(point.lat) &&
    Number.isFinite(point.lng)
  ) {
    return {
      location: {
        latLng: { latitude: point.lat, longitude: point.lng },
      },
    };
  }
  const address = (point.address || "").trim();
  if (address) return { address };
  return null;
}

function haversineMeters(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number },
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371000;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

function stopPoint(stop: RouteStop): { lat: number; lng: number } | null {
  if (
    typeof stop.lat === "number" &&
    typeof stop.lng === "number" &&
    Number.isFinite(stop.lat) &&
    Number.isFinite(stop.lng)
  ) {
    return { lat: stop.lat, lng: stop.lng };
  }
  return null;
}

/** Nearest-neighbor TSP for demo / offline optimize. */
export function optimizeStopsDemo(
  input: OptimizeRouteInput,
): OptimizeRouteResult {
  const stops = input.stops.filter((stop) => stop.id);
  if (stops.length <= 1) {
    return {
      orderedIds: stops.map((s) => s.id),
      mode: "demo",
      distanceMeters: null,
      duration: null,
      warning: "Need at least two geocoded stops to optimize.",
    };
  }

  const withCoords = stops.filter((s) => stopPoint(s));
  const withoutCoords = stops.filter((s) => !stopPoint(s));

  if (withCoords.length < 2) {
    return {
      orderedIds: stops.map((s) => s.id),
      mode: "demo",
      distanceMeters: null,
      duration: null,
      warning:
        "Demo optimize needs lat/lng on stops. Reorder manually or add Places coords.",
    };
  }

  const originWaypoint = input.origin ? waypointFrom(input.origin) : null;
  let start: { lat: number; lng: number } | null = null;
  if (
    input.origin &&
    typeof input.origin.lat === "number" &&
    typeof input.origin.lng === "number"
  ) {
    start = { lat: input.origin.lat, lng: input.origin.lng };
  } else {
    start = stopPoint(withCoords[0]!)!;
  }

  const remaining = withCoords.slice();
  // If origin is a stop itself, don't duplicate — start from that stop.
  const originIsFirstStop =
    !originWaypoint && withCoords.length === stops.length;
  const ordered: RouteStop[] = [];
  let cursor = start;

  if (originIsFirstStop) {
    ordered.push(remaining.shift()!);
    cursor = stopPoint(ordered[0]!)!;
  }

  while (remaining.length) {
    let bestIdx = 0;
    let bestDist = Number.POSITIVE_INFINITY;
    for (let i = 0; i < remaining.length; i++) {
      const pt = stopPoint(remaining[i]!)!;
      const d = haversineMeters(cursor, pt);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    const next = remaining.splice(bestIdx, 1)[0]!;
    ordered.push(next);
    cursor = stopPoint(next)!;
  }

  let distanceMeters = 0;
  for (let i = 1; i < ordered.length; i++) {
    distanceMeters += haversineMeters(
      stopPoint(ordered[i - 1]!)!,
      stopPoint(ordered[i]!)!,
    );
  }

  return {
    orderedIds: [...ordered.map((s) => s.id), ...withoutCoords.map((s) => s.id)],
    mode: "demo",
    distanceMeters: Math.round(distanceMeters),
    duration: null,
    warning: isGooglePlacesConfigured()
      ? undefined
      : "Routes key not set — used straight-line nearest-neighbor demo optimize.",
  };
}

/**
 * Optimize stop order via Routes computeRoutes (optimizeWaypointOrder).
 * Falls back to demo nearest-neighbor when key missing or API fails.
 */
export async function optimizeStops(
  input: OptimizeRouteInput,
): Promise<OptimizeRouteResult> {
  const stops = input.stops.filter((stop) => stop.id);
  if (stops.length <= 1) {
    return {
      orderedIds: stops.map((s) => s.id),
      mode: "demo",
      distanceMeters: null,
      duration: null,
      warning: "Need at least two stops to optimize.",
    };
  }

  const key = getGooglePlacesApiKey();
  if (!key) {
    return optimizeStopsDemo(input);
  }

  const usable = stops.filter(
    (s) => stopPoint(s) || (s.address || "").trim(),
  );
  if (usable.length < 2) {
    return {
      orderedIds: stops.map((s) => s.id),
      mode: "demo",
      distanceMeters: null,
      duration: null,
      warning: "Stops need coordinates or addresses to optimize.",
    };
  }

  const origin =
    (input.origin && waypointFrom(input.origin)) ||
    waypointFrom(usable[0]!) ||
    null;
  const destination =
    (input.destination && waypointFrom(input.destination)) ||
    (input.origin && waypointFrom(input.origin)) ||
    waypointFrom(usable[usable.length - 1]!) ||
    origin;

  if (!origin || !destination) {
    return optimizeStopsDemo(input);
  }

  // When depot is origin+destination, all stops are intermediates.
  // When first/last are terminals, middle stops are intermediates.
  const originIsDepot = Boolean(
    input.origin &&
      (input.origin.address?.trim() ||
        (typeof input.origin.lat === "number" &&
          typeof input.origin.lng === "number")),
  );

  let intermediates: RouteStop[];
  let terminalFirst: RouteStop | null = null;
  let terminalLast: RouteStop | null = null;

  if (originIsDepot) {
    intermediates = usable;
  } else if (usable.length === 2) {
    // No room to optimize order beyond swap — keep as-is / allow reverse via demo.
    return optimizeStopsDemo({ ...input, stops: usable });
  } else {
    terminalFirst = usable[0]!;
    terminalLast = usable[usable.length - 1]!;
    intermediates = usable.slice(1, -1);
  }

  if (!intermediates.length) {
    return {
      orderedIds: usable.map((s) => s.id),
      mode: "routes",
      distanceMeters: null,
      duration: null,
      warning: "Not enough intermediate stops to optimize.",
    };
  }

  const body = {
    origin,
    destination,
    intermediates: intermediates.map((stop) => waypointFrom(stop)!),
    travelMode: "DRIVE",
    optimizeWaypointOrder: true,
    routingPreference: "TRAFFIC_AWARE",
  };

  try {
    const res = await fetch(
      "https://routes.googleapis.com/directions/v2:computeRoutes",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Goog-Api-Key": key,
          "X-Goog-FieldMask":
            "routes.optimizedIntermediateWaypointIndex,routes.duration,routes.distanceMeters",
        },
        body: JSON.stringify(body),
      },
    );

    if (!res.ok) {
      const text = await res.text().catch(() => "");
      console.warn("[routes] computeRoutes failed", res.status, text.slice(0, 300));
      const demo = optimizeStopsDemo(input);
      return {
        ...demo,
        warning: `Routes API ${res.status} — fell back to demo optimize.`,
      };
    }

    const data = (await res.json()) as {
      routes?: Array<{
        optimizedIntermediateWaypointIndex?: number[];
        duration?: string;
        distanceMeters?: number;
      }>;
    };
    const route = data.routes?.[0];
    const indexOrder = route?.optimizedIntermediateWaypointIndex;

    if (!indexOrder?.length) {
      const demo = optimizeStopsDemo(input);
      return {
        ...demo,
        warning: "Routes returned no optimized order — used demo optimize.",
      };
    }

    const reorderedMids = indexOrder
      .map((idx) => intermediates[idx])
      .filter((s): s is RouteStop => Boolean(s));

    const skipped = stops.filter((s) => !usable.some((u) => u.id === s.id));
    const orderedIds = originIsDepot
      ? [...reorderedMids.map((s) => s.id), ...skipped.map((s) => s.id)]
      : [
          terminalFirst!.id,
          ...reorderedMids.map((s) => s.id),
          terminalLast!.id,
          ...skipped.map((s) => s.id),
        ];

    return {
      orderedIds,
      mode: "routes",
      distanceMeters:
        typeof route?.distanceMeters === "number" ? route.distanceMeters : null,
      duration: typeof route?.duration === "string" ? route.duration : null,
    };
  } catch (err) {
    console.warn("[routes] computeRoutes error", err);
    const demo = optimizeStopsDemo(input);
    return {
      ...demo,
      warning: "Routes request failed — used demo optimize.",
    };
  }
}

export function isGoogleRoutesConfigured(): boolean {
  return isGooglePlacesConfigured();
}

export type LiveEtaInput = {
  origin: { lat: number; lng: number };
  destination: {
    lat?: number | null;
    lng?: number | null;
    address?: string;
  };
};

export type LiveEtaResult = {
  ok: boolean;
  mode: "routes" | "unavailable";
  /** Whole minutes (rounded up); null when unavailable. */
  etaMinutes: number | null;
  duration: string | null;
  distanceMeters: number | null;
  message?: string;
};

/** Parse Routes API duration strings like "123s" or "1.5s". */
export function parseDurationSeconds(duration: string | null | undefined): number | null {
  if (!duration || typeof duration !== "string") return null;
  const match = duration.trim().match(/^([0-9]+(?:\.[0-9]+)?)s$/i);
  if (!match) return null;
  const seconds = Number(match[1]);
  return Number.isFinite(seconds) ? seconds : null;
}

export function secondsToEtaMinutes(seconds: number): number {
  if (!Number.isFinite(seconds) || seconds <= 0) return 0;
  return Math.max(1, Math.ceil(seconds / 60));
}

/**
 * Live drive ETA from tech lat/lng to the next stop via Routes computeRoutes.
 * Graceful without a server key — returns unavailable (no invented ETA).
 */
export async function computeLiveEta(
  input: LiveEtaInput,
): Promise<LiveEtaResult> {
  const originLat = input.origin?.lat;
  const originLng = input.origin?.lng;
  if (
    typeof originLat !== "number" ||
    typeof originLng !== "number" ||
    !Number.isFinite(originLat) ||
    !Number.isFinite(originLng)
  ) {
    return {
      ok: false,
      mode: "unavailable",
      etaMinutes: null,
      duration: null,
      distanceMeters: null,
      message: "location unavailable",
    };
  }

  const dest = waypointFrom(input.destination);
  if (!dest) {
    return {
      ok: false,
      mode: "unavailable",
      etaMinutes: null,
      duration: null,
      distanceMeters: null,
      message: "location unavailable",
    };
  }

  const key = getGooglePlacesApiKey();
  if (!key) {
    return {
      ok: false,
      mode: "unavailable",
      etaMinutes: null,
      duration: null,
      distanceMeters: null,
      message: "location unavailable",
    };
  }

  const body = {
    origin: {
      location: {
        latLng: { latitude: originLat, longitude: originLng },
      },
    },
    destination: dest,
    travelMode: "DRIVE",
    routingPreference: "TRAFFIC_AWARE",
  };

  try {
    const res = await fetch(
      "https://routes.googleapis.com/directions/v2:computeRoutes",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Goog-Api-Key": key,
          "X-Goog-FieldMask": "routes.duration,routes.distanceMeters",
        },
        body: JSON.stringify(body),
      },
    );

    if (!res.ok) {
      const text = await res.text().catch(() => "");
      console.warn("[routes] live ETA failed", res.status, text.slice(0, 300));
      return {
        ok: false,
        mode: "unavailable",
        etaMinutes: null,
        duration: null,
        distanceMeters: null,
        message: "location unavailable",
      };
    }

    const data = (await res.json()) as {
      routes?: Array<{
        duration?: string;
        distanceMeters?: number;
      }>;
    };
    const route = data.routes?.[0];
    const duration =
      typeof route?.duration === "string" ? route.duration : null;
    const seconds = parseDurationSeconds(duration);
    if (seconds == null) {
      return {
        ok: false,
        mode: "unavailable",
        etaMinutes: null,
        duration: null,
        distanceMeters: null,
        message: "location unavailable",
      };
    }

    return {
      ok: true,
      mode: "routes",
      etaMinutes: secondsToEtaMinutes(seconds),
      duration,
      distanceMeters:
        typeof route?.distanceMeters === "number"
          ? route.distanceMeters
          : null,
    };
  } catch (err) {
    console.warn("[routes] live ETA error", err);
    return {
      ok: false,
      mode: "unavailable",
      etaMinutes: null,
      duration: null,
      distanceMeters: null,
      message: "location unavailable",
    };
  }
}
