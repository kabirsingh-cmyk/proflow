import { NextResponse } from "next/server";
import { enforceGoogleRateLimit } from "@/lib/api-rate-limit";
import { resolvePlaceAddress } from "@/lib/google/places";
import { isJsonBodyTooLarge, jsonBodyTooLargePayload, readJsonBody, readJsonBodyOrEmpty } from "@/lib/json-body";

export async function POST(request: Request) {
  const limited = await enforceGoogleRateLimit();
  if (limited) return limited;

  let body: { placeId?: string } = {};
  try {
    body = (await readJsonBody(request)) as typeof body;
  } catch (error) {
    if (isJsonBodyTooLarge(error)) {
      return NextResponse.json(jsonBodyTooLargePayload(), { status: 413 });
    }
    return NextResponse.json({ ok: false, error: "Invalid JSON" }, { status: 400 });
  }

  const placeId = (body.placeId ?? "").trim();
  if (!placeId) {
    return NextResponse.json(
      { ok: false, error: "placeId is required" },
      { status: 400 },
    );
  }

  const resolved = await resolvePlaceAddress(placeId);
  if (!resolved) {
    return NextResponse.json(
      { ok: false, error: "Place not found" },
      { status: 404 },
    );
  }

  return NextResponse.json({
    ok: true,
    place: resolved,
  });
}
