import { NextResponse } from "next/server";
import { enforceGoogleRateLimit } from "@/lib/api-rate-limit";
import { computeLiveEta } from "@/lib/google/routes";
import { isJsonBodyTooLarge, jsonBodyTooLargePayload, readJsonBody, readJsonBodyOrEmpty } from "@/lib/json-body";

type EtaBody = {
  lat?: unknown;
  lng?: unknown;
  destLat?: unknown;
  destLng?: unknown;
  destAddress?: unknown;
  jobId?: unknown;
};

function asFiniteNumber(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return value;
}

export async function POST(request: Request) {
  const limited = await enforceGoogleRateLimit();
  if (limited) return limited;

  let body: EtaBody = {};
  try {
    body = (await readJsonBody(request)) as EtaBody;
  } catch (error) {
    if (isJsonBodyTooLarge(error)) {
      return NextResponse.json(jsonBodyTooLargePayload(), { status: 413 });
    }
    return NextResponse.json({ ok: false, error: "Invalid JSON" }, { status: 400 });
  }

  const lat = asFiniteNumber(body.lat);
  const lng = asFiniteNumber(body.lng);
  if (lat == null || lng == null) {
    return NextResponse.json(
      {
        ok: false,
        mode: "unavailable",
        etaMinutes: null,
        message: "location unavailable",
        error: "lat/lng required",
      },
      { status: 400 },
    );
  }

  const destLat = asFiniteNumber(body.destLat);
  const destLng = asFiniteNumber(body.destLng);
  const destAddress =
    typeof body.destAddress === "string" ? body.destAddress.trim() : "";

  if (
    (destLat == null || destLng == null) &&
    !destAddress
  ) {
    return NextResponse.json(
      {
        ok: false,
        mode: "unavailable",
        etaMinutes: null,
        message: "location unavailable",
        error: "destination required",
      },
      { status: 400 },
    );
  }

  const result = await computeLiveEta({
    origin: { lat, lng },
    destination: {
      lat: destLat,
      lng: destLng,
      address: destAddress || undefined,
    },
  });

  return NextResponse.json({
    ...result,
    jobId: typeof body.jobId === "string" ? body.jobId : undefined,
  });
}
