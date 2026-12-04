import type { GoogleBusinessListing, GoogleReview } from "@/lib/google/types";

/** Built-in listings so connect + sync work without Google Cloud keys. */
export const DEMO_LISTINGS: GoogleBusinessListing[] = [
  {
    placeId: "demo-greenline-crew",
    name: "Greenline Crew",
    address: "1840 Mission St, San Francisco, CA 94103",
    phone: "(415) 555-0198",
    mapsUrl: "https://maps.google.com/?cid=demo-greenline-crew",
    rating: 4.8,
    reviewCount: 126,
  },
  {
    placeId: "demo-bay-hvac",
    name: "Bay HVAC Pros",
    address: "Service area · Oakland, CA",
    phone: "(510) 555-0144",
    mapsUrl: "https://maps.google.com/?cid=demo-bay-hvac",
    rating: 4.6,
    reviewCount: 89,
    hideStreetAddress: true,
  },
  {
    placeId: "demo-pacific-lawn",
    name: "Pacific Lawn Co",
    address: "2200 Fillmore St, San Francisco, CA 94115",
    phone: "(415) 555-0177",
    mapsUrl: "https://maps.google.com/?cid=demo-pacific-lawn",
    rating: 4.9,
    reviewCount: 204,
  },
  {
    placeId: "demo-mission-plumbing",
    name: "Mission Plumbing & Drain",
    address: "Service area · San Francisco, CA",
    phone: "(415) 555-0112",
    mapsUrl: "https://maps.google.com/?cid=demo-mission-plumbing",
    rating: 4.4,
    reviewCount: 57,
    hideStreetAddress: true,
  },
];

const DEMO_REVIEWS_BY_PLACE: Record<string, GoogleReview[]> = {
  "demo-greenline-crew": [
    {
      id: "demo-rev-1",
      placeId: "demo-greenline-crew",
      authorName: "Maya Chen",
      rating: 5,
      comment:
        "Crew showed up on time, cleaned up after, and the lawn looks sharp. Booking in Proflow was easy.",
      createTime: "2026-11-28T18:22:00.000Z",
      updateTime: "2026-11-28T18:22:00.000Z",
      mapsUrl: "https://maps.google.com/?cid=demo-greenline-crew&review=1",
      source: "google",
    },
    {
      id: "demo-rev-2",
      placeId: "demo-greenline-crew",
      authorName: "Jordan Blake",
      rating: 5,
      comment:
        "Second season with Greenline. Dispatch always confirms the window and the techs know the property.",
      createTime: "2026-11-12T15:01:00.000Z",
      updateTime: "2026-11-12T15:01:00.000Z",
      mapsUrl: "https://maps.google.com/?cid=demo-greenline-crew&review=2",
      source: "google",
    },
    {
      id: "demo-rev-3",
      placeId: "demo-greenline-crew",
      authorName: "Priya Nair",
      rating: 4,
      comment:
        "Solid work. Wish the invoice link arrived a bit sooner, but the yard looks great.",
      createTime: "2026-10-30T21:40:00.000Z",
      updateTime: "2026-10-30T21:40:00.000Z",
      mapsUrl: "https://maps.google.com/?cid=demo-greenline-crew&review=3",
      source: "google",
      reply: "Thanks Priya — we tightened invoice timing this month.",
    },
    {
      id: "demo-rev-4",
      placeId: "demo-greenline-crew",
      authorName: "Sam Ortiz",
      rating: 5,
      comment: "Fast quote, fair price, no surprise fees.",
      createTime: "2026-10-08T12:15:00.000Z",
      updateTime: "2026-10-08T12:15:00.000Z",
      mapsUrl: "https://maps.google.com/?cid=demo-greenline-crew&review=4",
      source: "google",
    },
    {
      id: "demo-rev-5",
      placeId: "demo-greenline-crew",
      authorName: "Elena Vogt",
      rating: 5,
      comment:
        "They handled a last-minute irrigation fix before a party. Lifesavers.",
      createTime: "2026-09-19T16:55:00.000Z",
      updateTime: "2026-09-19T16:55:00.000Z",
      mapsUrl: "https://maps.google.com/?cid=demo-greenline-crew&review=5",
      source: "google",
    },
  ],
  "demo-bay-hvac": [
    {
      id: "demo-rev-h1",
      placeId: "demo-bay-hvac",
      authorName: "Chris Park",
      rating: 5,
      comment: "Diagnosed a failing blower same day. Clear pricing.",
      createTime: "2026-11-20T14:00:00.000Z",
      updateTime: "2026-11-20T14:00:00.000Z",
      source: "google",
    },
    {
      id: "demo-rev-h2",
      placeId: "demo-bay-hvac",
      authorName: "Riley Adams",
      rating: 4,
      comment: "Good service. Tech was polite and left everything tidy.",
      createTime: "2026-10-02T19:30:00.000Z",
      updateTime: "2026-10-02T19:30:00.000Z",
      source: "google",
    },
  ],
  "demo-pacific-lawn": [
    {
      id: "demo-rev-p1",
      placeId: "demo-pacific-lawn",
      authorName: "Nina Soto",
      rating: 5,
      comment: "Weekly mows are consistent and the crew is careful with the garden beds.",
      createTime: "2026-11-05T17:10:00.000Z",
      updateTime: "2026-11-05T17:10:00.000Z",
      source: "google",
    },
  ],
  "demo-mission-plumbing": [
    {
      id: "demo-rev-m1",
      placeId: "demo-mission-plumbing",
      authorName: "Owen Lee",
      rating: 5,
      comment: "Cleared a stubborn main line on a Saturday. Fair emergency rate.",
      createTime: "2026-11-15T22:05:00.000Z",
      updateTime: "2026-11-15T22:05:00.000Z",
      source: "google",
    },
  ],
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

export function searchDemoListings(
  query: string,
  businessPhone?: string | null,
): GoogleBusinessListing[] {
  const q = query.trim().toLowerCase();
  const phoneDigits = businessPhone ? normalizePhone(businessPhone) : "";
  const phoneOk = phoneDigits && !isPlaceholderPhone(phoneDigits);

  let results = DEMO_LISTINGS.filter((listing) => {
    if (!q) return true;
    const hay = `${listing.name} ${listing.address} ${listing.phone ?? ""}`.toLowerCase();
    const qDigits = normalizePhone(q);
    if (qDigits.length >= 7) {
      return normalizePhone(listing.phone ?? "").includes(qDigits);
    }
    if (q.startsWith("http") || q.includes("maps.google") || q.includes("goo.gl")) {
      return (
        listing.mapsUrl?.includes(q) ||
        listing.placeId === q ||
        listing.name.toLowerCase().includes("greenline")
      );
    }
    return hay.includes(q);
  });

  if (phoneOk) {
    results = results
      .map((listing) => ({
        ...listing,
        matchedByPhone: normalizePhone(listing.phone ?? "").endsWith(
          phoneDigits.slice(-10),
        ),
      }))
      .sort((a, b) => Number(b.matchedByPhone) - Number(a.matchedByPhone));
  }

  return results;
}

export function demoReviewsForPlace(placeId: string): {
  reviews: GoogleReview[];
  averageRating: number;
  totalReviewCount: number;
} {
  const listing = DEMO_LISTINGS.find((row) => row.placeId === placeId);
  const reviews = DEMO_REVIEWS_BY_PLACE[placeId] ?? [];
  return {
    reviews,
    averageRating: listing?.rating ?? average(reviews.map((r) => r.rating)),
    totalReviewCount: listing?.reviewCount ?? reviews.length,
  };
}

function average(values: number[]): number {
  if (!values.length) return 0;
  return Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 10) / 10;
}
