import { NextResponse } from "next/server";
import {
  decodeTokenPayload,
  listGbpReviews,
  refreshAccessToken,
  getOAuthCookieName,
  encodeTokenPayload,
} from "@/lib/google/oauth";
import { isGoogleOAuthConfigured } from "@/lib/google/env";
import { fetchPlaceReviews } from "@/lib/google/places";
import type { GoogleBusinessConnection } from "@/lib/google/types";
import { cookies } from "next/headers";

const COOLDOWN_MS = 15 * 60 * 1000;

export async function POST(request: Request) {
  let body: {
    placeId?: string;
    gbpLocationName?: string | null;
    lastSyncedAt?: string | null;
    force?: boolean;
    mode?: string;
  } = {};

  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON" }, { status: 400 });
  }

  if (!body.force && body.lastSyncedAt) {
    const remaining =
      COOLDOWN_MS - (Date.now() - new Date(body.lastSyncedAt).getTime());
    if (remaining > 0) {
      return NextResponse.json(
        {
          ok: false,
          error: "cooldown",
          retryAfterMs: remaining,
          message: `Proflow can check again in ${Math.ceil(remaining / 60000)} minutes.`,
        },
        { status: 429 },
      );
    }
  }

  const placeId = (body.placeId ?? "").trim();
  const gbpLocationName = (body.gbpLocationName ?? "").trim();

  if (!placeId && !gbpLocationName) {
    return NextResponse.json(
      { ok: false, error: "placeId or gbpLocationName is required" },
      { status: 400 },
    );
  }

  // Prefer GBP OAuth sync when tokens + location are present.
  if (gbpLocationName && isGoogleOAuthConfigured()) {
    try {
      const jar = await cookies();
      let tokens = decodeTokenPayload(jar.get(getOAuthCookieName())?.value);
      if (!tokens) {
        return NextResponse.json(
          {
            ok: false,
            error: "oauth_required",
            message: "Connect with Google (OAuth) again to sync Business Profile reviews.",
          },
          { status: 401 },
        );
      }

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

      const fetched = await listGbpReviews(tokens.accessToken, gbpLocationName);
      const now = new Date().toISOString();
      const connectionPatch: Partial<GoogleBusinessConnection> = {
        status: "connected",
        mode: "oauth",
        averageRating: fetched.averageRating,
        totalReviewCount: fetched.totalReviewCount,
        lastSyncedAt: now,
        lastSyncError: null,
        gbpLocationName,
        updatedAt: now,
      };

      return NextResponse.json({
        ok: true,
        connection: connectionPatch,
        reviews: fetched.reviews,
        mode: "oauth",
      });
    } catch (error) {
      return NextResponse.json(
        {
          ok: false,
          error: "gbp_sync_failed",
          message: error instanceof Error ? error.message : "GBP sync failed",
        },
        { status: 502 },
      );
    }
  }

  if (!placeId) {
    return NextResponse.json(
      { ok: false, error: "placeId is required for Places sync" },
      { status: 400 },
    );
  }

  const fetched = await fetchPlaceReviews(placeId);
  const now = new Date().toISOString();

  return NextResponse.json({
    ok: true,
    connection: {
      status: "connected",
      mode: fetched.mode,
      placeId,
      name: fetched.listing?.name,
      address: fetched.listing?.address ?? null,
      mapsUrl: fetched.listing?.mapsUrl ?? null,
      phone: fetched.listing?.phone ?? null,
      averageRating: fetched.averageRating,
      totalReviewCount: fetched.totalReviewCount,
      lastSyncedAt: now,
      lastSyncError: fetched.warning ?? null,
      updatedAt: now,
    } satisfies Partial<GoogleBusinessConnection>,
    reviews: fetched.reviews,
    mode: fetched.mode,
    warning: fetched.warning,
  });
}
