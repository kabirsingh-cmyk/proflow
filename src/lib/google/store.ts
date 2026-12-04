"use client";

import {
  DISCONNECTED_CONNECTION,
  type GoogleBusinessConnection,
  type GoogleReview,
  type GoogleReviewsSnapshot,
} from "@/lib/google/types";

export const GOOGLE_REVIEWS_STORAGE_KEY = "proflow.google-reviews.v1";
export const GOOGLE_REVIEWS_CHANGE_EVENT = "proflow-google-reviews-change";

const SYNC_COOLDOWN_MS = 15 * 60 * 1000;

let memorySnapshot: GoogleReviewsSnapshot = {
  connection: { ...DISCONNECTED_CONNECTION },
  reviews: [],
};
let cachedRaw: string | null = null;
const serverSnapshot: GoogleReviewsSnapshot = {
  connection: { ...DISCONNECTED_CONNECTION },
  reviews: [],
};

function emptySnapshot(): GoogleReviewsSnapshot {
  return {
    connection: { ...DISCONNECTED_CONNECTION },
    reviews: [],
  };
}

function parseSnapshot(raw: string | null): GoogleReviewsSnapshot {
  if (!raw) return emptySnapshot();
  try {
    const parsed = JSON.parse(raw) as Partial<GoogleReviewsSnapshot>;
    return {
      connection: {
        ...DISCONNECTED_CONNECTION,
        ...(parsed.connection ?? {}),
      },
      reviews: Array.isArray(parsed.reviews) ? parsed.reviews : [],
    };
  } catch {
    return emptySnapshot();
  }
}

function readSnapshot(): GoogleReviewsSnapshot {
  if (typeof window === "undefined") return memorySnapshot;
  const raw = window.localStorage.getItem(GOOGLE_REVIEWS_STORAGE_KEY);
  if (raw === cachedRaw) return memorySnapshot;
  cachedRaw = raw;
  memorySnapshot = parseSnapshot(raw);
  return memorySnapshot;
}

function writeSnapshot(next: GoogleReviewsSnapshot) {
  memorySnapshot = next;
  if (typeof window !== "undefined") {
    const raw = JSON.stringify(next);
    cachedRaw = raw;
    window.localStorage.setItem(GOOGLE_REVIEWS_STORAGE_KEY, raw);
    window.dispatchEvent(new Event(GOOGLE_REVIEWS_CHANGE_EVENT));
  }
}

export function getGoogleReviewsSnapshot(): GoogleReviewsSnapshot {
  return readSnapshot();
}

export function getServerGoogleReviewsSnapshot(): GoogleReviewsSnapshot {
  return serverSnapshot;
}

export function subscribeGoogleReviews(onStoreChange: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  const handler = () => onStoreChange();
  window.addEventListener(GOOGLE_REVIEWS_CHANGE_EVENT, handler);
  window.addEventListener("storage", handler);
  return () => {
    window.removeEventListener(GOOGLE_REVIEWS_CHANGE_EVENT, handler);
    window.removeEventListener("storage", handler);
  };
}

export function setGoogleConnection(
  connection: GoogleBusinessConnection,
  reviews?: GoogleReview[],
) {
  const current = readSnapshot();
  writeSnapshot({
    connection: {
      ...connection,
      updatedAt: new Date().toISOString(),
    },
    reviews: reviews ?? current.reviews,
  });
}

export function replaceGoogleReviews(reviews: GoogleReview[]) {
  const current = readSnapshot();
  writeSnapshot({ ...current, reviews });
}

export function applySyncedReviews(input: {
  connection: Partial<GoogleBusinessConnection>;
  reviews: GoogleReview[];
}) {
  const current = readSnapshot();
  writeSnapshot({
    connection: {
      ...current.connection,
      ...input.connection,
      status: input.connection.status ?? current.connection.status,
      lastSyncedAt: new Date().toISOString(),
      lastSyncError: input.connection.lastSyncError ?? null,
      updatedAt: new Date().toISOString(),
    },
    reviews: input.reviews,
  });
}

export function disconnectGoogleBusiness() {
  const current = readSnapshot();
  writeSnapshot({
    connection: {
      ...current.connection,
      status: "disconnected",
      lastSyncError: null,
      updatedAt: new Date().toISOString(),
    },
    reviews: current.reviews,
  });
}

export function syncCooldownRemainingMs(
  lastSyncedAt: string | null,
  now = Date.now(),
): number {
  if (!lastSyncedAt) return 0;
  const elapsed = now - new Date(lastSyncedAt).getTime();
  return Math.max(0, SYNC_COOLDOWN_MS - elapsed);
}

export function formatCheckedLabel(
  lastSyncedAt: string | null,
  timeZone = "America/Los_Angeles",
): string {
  if (!lastSyncedAt) return "Not checked yet";
  const date = new Date(lastSyncedAt);
  const now = new Date();
  const sameDay =
    date.toLocaleDateString("en-US", { timeZone }) ===
    now.toLocaleDateString("en-US", { timeZone });
  const time = date.toLocaleTimeString("en-US", {
    timeZone,
    hour: "numeric",
    minute: "2-digit",
  });
  return sameDay ? `Checked today ${time}` : `Checked ${date.toLocaleDateString("en-US", { timeZone, month: "short", day: "numeric" })} ${time}`;
}
