import { NextResponse } from "next/server";
import { enforceGoogleRateLimit } from "@/lib/api-rate-limit";
import { isJsonBodyTooLarge, jsonBodyTooLargePayload, readJsonBody, readJsonBodyOrEmpty } from "@/lib/json-body";
import {
  optimizeStops,
  type OptimizeRouteInput,
  type RouteStop,
} from "@/lib/google/routes";

export async function POST(request: Request) {
  const limited = await enforceGoogleRateLimit();
  if (limited) return limited;

  let body: OptimizeRouteInput = { stops: [] };
  try {
    body = (await readJsonBody(request)) as OptimizeRouteInput;
  } catch (error) {
    if (isJsonBodyTooLarge(error)) {
      return NextResponse.json(jsonBodyTooLargePayload(), { status: 413 });
    }
    return NextResponse.json({ ok: false, error: "Invalid JSON" }, { status: 400 });
  }

  const stops = Array.isArray(body.stops)
    ? body.stops
        .map((stop): RouteStop | null => {
          if (!stop || typeof stop !== "object") return null;
          const id = typeof stop.id === "string" ? stop.id.trim() : "";
          if (!id) return null;
          return {
            id,
            lat: typeof stop.lat === "number" ? stop.lat : null,
            lng: typeof stop.lng === "number" ? stop.lng : null,
            address: typeof stop.address === "string" ? stop.address : undefined,
          };
        })
        .filter((stop): stop is RouteStop => Boolean(stop))
    : [];

  if (stops.length < 2) {
    return NextResponse.json(
      {
        ok: false,
        error: "Need at least two stops to optimize.",
      },
      { status: 400 },
    );
  }

  const result = await optimizeStops({
    origin: body.origin,
    destination: body.destination,
    stops,
  });

  return NextResponse.json({
    ok: true,
    ...result,
  });
}
