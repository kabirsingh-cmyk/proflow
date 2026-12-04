import { NextResponse } from "next/server";
import { fetchPlaceReviews } from "@/lib/google/places";
import type { GoogleBusinessConnection } from "@/lib/google/types";

export async function POST(request: Request) {
  let body: {
    placeId?: string;
    name?: string;
    address?: string;
    phone?: string | null;
    mapsUrl?: string | null;
  } = {};

  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON" }, { status: 400 });
  }

  const placeId = (body.placeId ?? "").trim();
  if (!placeId) {
    return NextResponse.json(
      { ok: false, error: "placeId is required" },
      { status: 400 },
    );
  }

  // Reject bare street-address selections when the client mis-tags one.
  if (placeId.startsWith("address:")) {
    return NextResponse.json(
      {
        ok: false,
        error: "That's an address, not a business listing. Pick your business from the results.",
      },
      { status: 400 },
    );
  }

  const fetched = await fetchPlaceReviews(placeId);
  const listing = fetched.listing;
  const now = new Date().toISOString();

  const connection: GoogleBusinessConnection = {
    status: "connected",
    mode: fetched.mode,
    placeId,
    name: listing?.name || body.name || "Google Business",
    address: listing?.address || body.address || null,
    mapsUrl: listing?.mapsUrl || body.mapsUrl || null,
    phone: listing?.phone || body.phone || null,
    averageRating: fetched.averageRating,
    totalReviewCount: fetched.totalReviewCount,
    lastSyncedAt: now,
    lastSyncError: fetched.warning ?? null,
    gbpLocationName: null,
    updatedAt: now,
  };

  return NextResponse.json({
    ok: true,
    connection,
    reviews: fetched.reviews,
    warning: fetched.warning,
  });
}
