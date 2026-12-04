import { demoReviewsForPlace, searchDemoListings } from "@/lib/google/demo";
import { getGooglePlacesApiKey, isGooglePlacesConfigured } from "@/lib/google/env";
import type {
  GoogleBusinessListing,
  GoogleReview,
} from "@/lib/google/types";

type PlacesSearchResult = {
  listings: GoogleBusinessListing[];
  mode: "places" | "demo";
  warning?: string;
};

type PlaceReviewsResult = {
  reviews: GoogleReview[];
  averageRating: number;
  totalReviewCount: number;
  mode: "places" | "demo";
  listing?: GoogleBusinessListing;
  warning?: string;
};

function normalizePhone(value: string): string {
  return value.replace(/\D/g, "");
}

function isPlaceholderPhone(digits: string): boolean {
  if (digits.length < 10) return true;
  const last10 = digits.slice(-10);
  if (/^(\d)\1{9}$/.test(last10)) return true;
  if (last10 === "5555555555" || last10 === "1234567890") return true;
  if (last10.startsWith("555")) return true;
  return false;
}

export async function searchBusinessListings(input: {
  query: string;
  businessPhone?: string | null;
}): Promise<PlacesSearchResult> {
  const query = input.query.trim();
  if (!query) {
    return { listings: [], mode: isGooglePlacesConfigured() ? "places" : "demo" };
  }

  if (!isGooglePlacesConfigured()) {
    return {
      listings: searchDemoListings(query, input.businessPhone),
      mode: "demo",
      warning:
        "Using built-in demo listings. Add GOOGLE_PLACES_API_KEY for live Google Places search.",
    };
  }

  try {
    const key = getGooglePlacesApiKey()!;
    const res = await fetch("https://places.googleapis.com/v1/places:searchText", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": key,
        "X-Goog-FieldMask":
          "places.id,places.displayName,places.formattedAddress,places.nationalPhoneNumber,places.internationalPhoneNumber,places.googleMapsUri,places.rating,places.userRatingCount",
      },
      body: JSON.stringify({
        textQuery: query,
        pageSize: 8,
      }),
    });

    if (!res.ok) {
      const body = await res.text();
      return {
        listings: searchDemoListings(query, input.businessPhone),
        mode: "demo",
        warning: `Places search failed (${res.status}). Falling back to demo. ${body.slice(0, 180)}`,
      };
    }

    const json = (await res.json()) as {
      places?: Array<{
        id?: string;
        displayName?: { text?: string };
        formattedAddress?: string;
        nationalPhoneNumber?: string;
        internationalPhoneNumber?: string;
        googleMapsUri?: string;
        rating?: number;
        userRatingCount?: number;
      }>;
    };

    const phoneDigits = input.businessPhone
      ? normalizePhone(input.businessPhone)
      : "";
    const phoneOk = phoneDigits && !isPlaceholderPhone(phoneDigits);

    let listings: GoogleBusinessListing[] = (json.places ?? []).map((place) => {
      const phone =
        place.nationalPhoneNumber || place.internationalPhoneNumber || undefined;
      return {
        placeId: place.id || "",
        name: place.displayName?.text || "Untitled business",
        address: place.formattedAddress || "",
        phone,
        mapsUrl: place.googleMapsUri,
        rating: place.rating,
        reviewCount: place.userRatingCount,
        matchedByPhone: false,
      };
    }).filter((row) => row.placeId);

    if (phoneOk) {
      listings = listings
        .map((listing) => ({
          ...listing,
          matchedByPhone: normalizePhone(listing.phone ?? "").endsWith(
            phoneDigits.slice(-10),
          ),
        }))
        .sort((a, b) => Number(b.matchedByPhone) - Number(a.matchedByPhone));
    }

    return { listings, mode: "places" };
  } catch (error) {
    return {
      listings: searchDemoListings(query, input.businessPhone),
      mode: "demo",
      warning: `Places unreachable (${error instanceof Error ? error.message : "error"}). Demo listings shown.`,
    };
  }
}

export async function fetchPlaceReviews(
  placeId: string,
): Promise<PlaceReviewsResult> {
  if (placeId.startsWith("demo-") || !isGooglePlacesConfigured()) {
    const demo = demoReviewsForPlace(placeId);
    return { ...demo, mode: "demo" };
  }

  try {
    const key = getGooglePlacesApiKey()!;
    const res = await fetch(
      `https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}`,
      {
        headers: {
          "X-Goog-Api-Key": key,
          "X-Goog-FieldMask":
            "id,displayName,formattedAddress,nationalPhoneNumber,googleMapsUri,rating,userRatingCount,reviews",
        },
      },
    );

    if (!res.ok) {
      const demo = demoReviewsForPlace(placeId);
      return {
        ...demo,
        mode: "demo",
        warning: `Place details failed (${res.status}).`,
      };
    }

    const json = (await res.json()) as {
      id?: string;
      displayName?: { text?: string };
      formattedAddress?: string;
      nationalPhoneNumber?: string;
      googleMapsUri?: string;
      rating?: number;
      userRatingCount?: number;
      reviews?: Array<{
        name?: string;
        rating?: number;
        text?: { text?: string };
        authorAttribution?: { displayName?: string; uri?: string };
        publishTime?: string;
      }>;
    };

    const reviews: GoogleReview[] = (json.reviews ?? []).map((review, index) => {
      const id =
        review.name?.split("/").pop() ||
        `${placeId}-review-${index}`;
      return {
        id,
        placeId,
        authorName: review.authorAttribution?.displayName || "Google user",
        rating: review.rating ?? 0,
        comment: review.text?.text || "",
        createTime: review.publishTime || new Date().toISOString(),
        updateTime: review.publishTime || new Date().toISOString(),
        mapsUrl: review.authorAttribution?.uri || json.googleMapsUri,
        source: "google" as const,
      };
    });

    return {
      reviews,
      averageRating: json.rating ?? average(reviews.map((r) => r.rating)),
      totalReviewCount: json.userRatingCount ?? reviews.length,
      mode: "places",
      listing: {
        placeId: json.id || placeId,
        name: json.displayName?.text || "Google Business",
        address: json.formattedAddress || "",
        phone: json.nationalPhoneNumber,
        mapsUrl: json.googleMapsUri,
        rating: json.rating,
        reviewCount: json.userRatingCount,
      },
    };
  } catch (error) {
    const demo = demoReviewsForPlace(placeId);
    return {
      ...demo,
      mode: "demo",
      warning: `Place details unreachable (${error instanceof Error ? error.message : "error"}).`,
    };
  }
}

function average(values: number[]): number {
  if (!values.length) return 0;
  return Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 10) / 10;
}
