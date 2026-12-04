export type GoogleConnectionStatus =
  | "disconnected"
  | "connected"
  | "needs_attention";

export type GoogleConnectMode = "places" | "oauth" | "demo";

export type GoogleBusinessListing = {
  placeId: string;
  name: string;
  address: string;
  phone?: string;
  mapsUrl?: string;
  rating?: number;
  reviewCount?: number;
  /** Town-only when street address is hidden (service-area). */
  hideStreetAddress?: boolean;
  matchedByPhone?: boolean;
};

export type GoogleReview = {
  id: string;
  placeId: string;
  authorName: string;
  rating: number;
  comment: string;
  createTime: string;
  updateTime: string;
  mapsUrl?: string;
  source: "google" | "private";
  reply?: string | null;
};

export type GoogleBusinessConnection = {
  status: GoogleConnectionStatus;
  mode: GoogleConnectMode;
  placeId: string | null;
  name: string | null;
  address: string | null;
  mapsUrl: string | null;
  phone: string | null;
  averageRating: number | null;
  totalReviewCount: number | null;
  lastSyncedAt: string | null;
  lastSyncError: string | null;
  /** GBP OAuth location resource name when using oauth mode. */
  gbpLocationName: string | null;
  updatedAt: string | null;
};

export type GoogleReviewsSnapshot = {
  connection: GoogleBusinessConnection;
  reviews: GoogleReview[];
};

export const DISCONNECTED_CONNECTION: GoogleBusinessConnection = {
  status: "disconnected",
  mode: "demo",
  placeId: null,
  name: null,
  address: null,
  mapsUrl: null,
  phone: null,
  averageRating: null,
  totalReviewCount: null,
  lastSyncedAt: null,
  lastSyncError: null,
  gbpLocationName: null,
  updatedAt: null,
};
