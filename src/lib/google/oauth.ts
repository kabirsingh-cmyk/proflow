import {
  GOOGLE_BUSINESS_SCOPE,
  getGoogleOAuthClientId,
  getGoogleOAuthClientSecret,
  isGoogleOAuthConfigured,
} from "@/lib/google/env";
import type { GoogleReview } from "@/lib/google/types";

export type GoogleOAuthTokens = {
  accessToken: string;
  refreshToken?: string;
  expiresAt: number;
  scope?: string;
};

const TOKEN_COOKIE = "proflow_gbp_oauth";

export function getOAuthCookieName() {
  return TOKEN_COOKIE;
}

export function buildGoogleOAuthUrl(input: {
  redirectUri: string;
  state: string;
}): string | null {
  if (!isGoogleOAuthConfigured()) return null;
  const clientId = getGoogleOAuthClientId()!;
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: input.redirectUri,
    response_type: "code",
    scope: GOOGLE_BUSINESS_SCOPE,
    access_type: "offline",
    prompt: "consent",
    state: input.state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

export async function exchangeCodeForTokens(input: {
  code: string;
  redirectUri: string;
}): Promise<GoogleOAuthTokens> {
  const clientId = getGoogleOAuthClientId();
  const clientSecret = getGoogleOAuthClientSecret();
  if (!clientId || !clientSecret) {
    throw new Error("Google OAuth is not configured");
  }

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code: input.code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: input.redirectUri,
      grant_type: "authorization_code",
    }),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Token exchange failed: ${text.slice(0, 240)}`);
  }

  const json = (await res.json()) as {
    access_token: string;
    refresh_token?: string;
    expires_in: number;
    scope?: string;
  };

  return {
    accessToken: json.access_token,
    refreshToken: json.refresh_token,
    expiresAt: Date.now() + json.expires_in * 1000,
    scope: json.scope,
  };
}

export async function refreshAccessToken(
  refreshToken: string,
): Promise<GoogleOAuthTokens> {
  const clientId = getGoogleOAuthClientId();
  const clientSecret = getGoogleOAuthClientSecret();
  if (!clientId || !clientSecret) {
    throw new Error("Google OAuth is not configured");
  }

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    }),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Token refresh failed: ${text.slice(0, 240)}`);
  }

  const json = (await res.json()) as {
    access_token: string;
    expires_in: number;
    scope?: string;
  };

  return {
    accessToken: json.access_token,
    refreshToken,
    expiresAt: Date.now() + json.expires_in * 1000,
    scope: json.scope,
  };
}

export async function listGbpAccounts(accessToken: string): Promise<
  Array<{ name: string; accountName: string }>
> {
  const res = await fetch("https://mybusinessaccountmanagement.googleapis.com/v1/accounts", {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`GBP accounts failed: ${text.slice(0, 240)}`);
  }
  const json = (await res.json()) as {
    accounts?: Array<{ name?: string; accountName?: string }>;
  };
  return (json.accounts ?? [])
    .filter((row) => row.name)
    .map((row) => ({
      name: row.name!,
      accountName: row.accountName || row.name!,
    }));
}

export async function listGbpLocations(
  accessToken: string,
  accountName: string,
): Promise<
  Array<{
    name: string;
    title: string;
    storefrontAddress?: string;
    mapsUri?: string;
  }>
> {
  const parent = accountName.startsWith("accounts/")
    ? accountName
    : `accounts/${accountName}`;
  const url = new URL(
    `https://mybusinessbusinessinformation.googleapis.com/v1/${parent}/locations`,
  );
  url.searchParams.set("readMask", "name,title,storefrontAddress,metadata");
  url.searchParams.set("pageSize", "50");

  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`GBP locations failed: ${text.slice(0, 240)}`);
  }

  const json = (await res.json()) as {
    locations?: Array<{
      name?: string;
      title?: string;
      storefrontAddress?: {
        addressLines?: string[];
        locality?: string;
        administrativeArea?: string;
      };
      metadata?: { mapsUri?: string };
    }>;
  };

  return (json.locations ?? [])
    .filter((row) => row.name)
    .map((row) => {
      const parts = [
        ...(row.storefrontAddress?.addressLines ?? []),
        row.storefrontAddress?.locality,
        row.storefrontAddress?.administrativeArea,
      ].filter(Boolean);
      const locationId = row.name!.replace(/^locations\//, "");
      // Reviews v4 expects accounts/{accountId}/locations/{locationId}.
      const reviewsParent = `${parent}/locations/${locationId}`;
      return {
        name: reviewsParent,
        title: row.title || "Untitled location",
        storefrontAddress: parts.join(", "),
        mapsUri: row.metadata?.mapsUri,
      };
    });
}

/** v4 reviews list — requires accounts/{accountId}/locations/{locationId} form. */
export async function listGbpReviews(
  accessToken: string,
  locationName: string,
): Promise<{
  reviews: GoogleReview[];
  averageRating: number;
  totalReviewCount: number;
}> {
  // Business Information API uses locations/{id}; reviews v4 expects accounts/*/locations/*
  const parent = locationName;
  if (parent.startsWith("locations/") && !parent.includes("accounts/")) {
    throw new Error(
      "GBP location must be accounts/{accountId}/locations/{locationId} for reviews.list",
    );
  }

  const url = new URL(
    `https://mybusiness.googleapis.com/v4/${parent}/reviews`,
  );
  url.searchParams.set("pageSize", "50");
  url.searchParams.set("orderBy", "updateTime desc");

  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`GBP reviews failed: ${text.slice(0, 240)}`);
  }

  const json = (await res.json()) as {
    reviews?: Array<{
      reviewId?: string;
      name?: string;
      starRating?: string;
      comment?: string;
      createTime?: string;
      updateTime?: string;
      reviewer?: { displayName?: string };
      reviewReply?: { comment?: string };
    }>;
    averageRating?: number;
    totalReviewCount?: number;
  };

  const starMap: Record<string, number> = {
    ONE: 1,
    TWO: 2,
    THREE: 3,
    FOUR: 4,
    FIVE: 5,
  };

  const reviews: GoogleReview[] = (json.reviews ?? []).map((row, index) => ({
    id: row.reviewId || row.name || `gbp-${index}`,
    placeId: parent,
    authorName: row.reviewer?.displayName || "Google user",
    rating: starMap[row.starRating || ""] ?? 0,
    comment: row.comment || "",
    createTime: row.createTime || new Date().toISOString(),
    updateTime: row.updateTime || row.createTime || new Date().toISOString(),
    source: "google" as const,
    reply: row.reviewReply?.comment ?? null,
  }));

  return {
    reviews,
    averageRating: json.averageRating ?? 0,
    totalReviewCount: json.totalReviewCount ?? reviews.length,
  };
}

export function encodeTokenPayload(tokens: GoogleOAuthTokens): string {
  return Buffer.from(JSON.stringify(tokens), "utf8").toString("base64url");
}

export function decodeTokenPayload(raw: string | undefined): GoogleOAuthTokens | null {
  if (!raw) return null;
  try {
    return JSON.parse(Buffer.from(raw, "base64url").toString("utf8")) as GoogleOAuthTokens;
  } catch {
    return null;
  }
}
