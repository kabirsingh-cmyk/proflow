import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import {
  decodeTokenPayload,
  encodeTokenPayload,
  getOAuthCookieName,
  listGbpReviews,
  refreshAccessToken,
} from "@/lib/google/oauth";
import type { GoogleBusinessConnection } from "@/lib/google/types";

export async function POST(request: Request) {
  let body: {
    locationName?: string;
    title?: string;
    address?: string | null;
    mapsUrl?: string | null;
  } = {};

  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON" }, { status: 400 });
  }

  const locationName = (body.locationName ?? "").trim();
  if (!locationName) {
    return NextResponse.json(
      { ok: false, error: "locationName is required" },
      { status: 400 },
    );
  }

  const jar = await cookies();
  let tokens = decodeTokenPayload(jar.get(getOAuthCookieName())?.value);
  if (!tokens) {
    return NextResponse.json(
      { ok: false, error: "oauth_required", message: "Start Google OAuth first." },
      { status: 401 },
    );
  }

  try {
    if (tokens.expiresAt < Date.now() + 60_000 && tokens.refreshToken) {
      tokens = await refreshAccessToken(tokens.refreshToken);
      jar.set(getOAuthCookieName(), encodeTokenPayload(tokens), {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        path: "/",
        maxAge: 60 * 60 * 24 * 30,
      });
    }

    const fetched = await listGbpReviews(tokens.accessToken, locationName);
    const now = new Date().toISOString();
    const connection: GoogleBusinessConnection = {
      status: "connected",
      mode: "oauth",
      placeId: locationName,
      name: body.title || "Google Business Profile",
      address: body.address || null,
      mapsUrl: body.mapsUrl || null,
      phone: null,
      averageRating: fetched.averageRating,
      totalReviewCount: fetched.totalReviewCount,
      lastSyncedAt: now,
      lastSyncError: null,
      gbpLocationName: locationName,
      updatedAt: now,
    };

    return NextResponse.json({
      ok: true,
      connection,
      reviews: fetched.reviews,
    });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error: "connect_failed",
        message: error instanceof Error ? error.message : "Connect failed",
      },
      { status: 502 },
    );
  }
}
