"use client";

import Link from "next/link";
import { useMemo, useState, useSyncExternalStore } from "react";
import {
  applySyncedReviews,
  formatCheckedLabel,
  getGoogleReviewsSnapshot,
  getServerGoogleReviewsSnapshot,
  subscribeGoogleReviews,
  syncCooldownRemainingMs,
} from "@/lib/google/store";
import type { GoogleReview } from "@/lib/google/types";

type Period = "ytd" | "90d" | "30d" | "all";

function periodStart(period: Period, now = new Date()): Date | null {
  if (period === "all") return null;
  if (period === "ytd") return new Date(now.getFullYear(), 0, 1);
  const days = period === "90d" ? 90 : 30;
  const start = new Date(now);
  start.setDate(start.getDate() - days);
  return start;
}

function inPeriod(review: GoogleReview, period: Period): boolean {
  const start = periodStart(period);
  if (!start) return true;
  return new Date(review.createTime).getTime() >= start.getTime();
}

function stars(rating: number) {
  return "★".repeat(Math.max(0, Math.min(5, Math.round(rating)))) +
    "☆".repeat(Math.max(0, 5 - Math.round(rating)));
}

export function ReviewsPage() {
  const snapshot = useSyncExternalStore(
    subscribeGoogleReviews,
    getGoogleReviewsSnapshot,
    getServerGoogleReviewsSnapshot,
  );
  const [period, setPeriod] = useState<Period>("ytd");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const connection = snapshot.connection;
  const connected = connection.status === "connected";
  const cooldown = syncCooldownRemainingMs(connection.lastSyncedAt);

  const filtered = useMemo(() => {
    return [...snapshot.reviews]
      .filter((review) => inPeriod(review, period))
      .sort(
        (a, b) =>
          new Date(b.createTime).getTime() - new Date(a.createTime).getTime(),
      );
  }, [snapshot.reviews, period]);

  const newInPeriod = filtered.filter((r) => r.source === "google").length;

  async function syncNow() {
    if (!connection.placeId && !connection.gbpLocationName) return;
    setBusy(true);
    setMessage("Checking Google…");
    try {
      const res = await fetch("/api/google/reviews/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          placeId: connection.placeId,
          gbpLocationName: connection.gbpLocationName,
          lastSyncedAt: connection.lastSyncedAt,
          force: false,
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        connection?: Partial<typeof connection>;
        reviews?: GoogleReview[];
        message?: string;
        warning?: string;
      };
      if (!json.ok) {
        setMessage(json.message || "Couldn't reach Google. Try again.");
        return;
      }
      applySyncedReviews({
        connection: json.connection ?? {},
        reviews: json.reviews ?? [],
      });
      setMessage(json.warning || "Synced");
      window.setTimeout(() => setMessage(null), 2400);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="reviews-page">
      <section className="hero-band reviews-hero">
        <div>
          <p className="section-kicker">Reputation</p>
          <h1 className="page-title">Reviews</h1>
          <p className="page-lede">
            Google reviews and private Proflow ratings in one list — sync when you
            need a fresher read than the morning check.
          </p>
        </div>
        <div className="reviews-period" role="tablist" aria-label="Period">
          {(
            [
              ["ytd", "Year to Date"],
              ["90d", "90 days"],
              ["30d", "30 days"],
              ["all", "All"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={period === id}
              className={`settings-tab${period === id ? " is-active" : ""}`}
              onClick={() => setPeriod(id)}
            >
              {label}
            </button>
          ))}
        </div>
      </section>

      {!connected ? (
        <section className="panel settings-panel reviews-empty">
          <h2>See your Google reviews here</h2>
          <p className="field-hint">
            Connect Google Business Profile on Integrations to pull featured reviews
            into Proflow.
          </p>
          <Link href="/profile#integrations" className="btn btn-primary">
            Open Integrations
          </Link>
        </section>
      ) : (
        <>
          <section className="panel settings-panel reviews-summary">
            <div className="reviews-summary-grid">
              <div>
                <p className="section-kicker">Google average</p>
                <p className="reviews-stat">
                  {(connection.averageRating ?? 0).toFixed(1)}
                  <span> / 5</span>
                </p>
                <p className="field-hint">
                  {connection.totalReviewCount ?? 0} Google reviews total
                </p>
              </div>
              <div>
                <p className="section-kicker">In this period</p>
                <p className="reviews-stat">{newInPeriod}</p>
                <p className="field-hint">Featured reviews synced into Proflow</p>
              </div>
              <div>
                <p className="section-kicker">Listing</p>
                <p className="link-title">{connection.name}</p>
                <p className="field-hint">
                  {connection.status === "disconnected"
                    ? "No longer updating"
                    : formatCheckedLabel(connection.lastSyncedAt)}
                  {connected && cooldown <= 0 ? (
                    <>
                      {" · "}
                      <button
                        type="button"
                        className="text-link btn-link"
                        disabled={busy}
                        onClick={() => void syncNow()}
                      >
                        {busy ? "Checking Google…" : "Sync now"}
                      </button>
                    </>
                  ) : null}
                  {connected && cooldown > 0 ? (
                    <>
                      {" "}
                      — Proflow can check again in {Math.ceil(cooldown / 60000)}{" "}
                      minutes.
                    </>
                  ) : null}
                </p>
                {message ? <p className="field-hint">{message}</p> : null}
              </div>
            </div>
          </section>

          <section className="panel settings-panel">
            <div className="panel-head">
              <h2>Latest</h2>
              <p>Newest first · Google featured reviews</p>
            </div>
            {filtered.length === 0 ? (
              <p className="field-hint">No reviews in this period yet.</p>
            ) : (
              <ul className="reviews-list">
                {filtered.map((review) => (
                  <li key={review.id} className="review-row">
                    <div className="review-row-top">
                      <span
                        className={`review-source${review.source === "google" ? " is-google" : ""}`}
                      >
                        {review.source === "google" ? "Google" : "Private"}
                      </span>
                      <span className="review-stars" aria-label={`${review.rating} stars`}>
                        {stars(review.rating)}
                      </span>
                      <span className="field-hint">
                        {new Date(review.createTime).toLocaleDateString("en-US", {
                          timeZone: "America/Los_Angeles",
                          month: "short",
                          day: "numeric",
                          year: "numeric",
                        })}
                      </span>
                    </div>
                    <p className="link-title">{review.authorName}</p>
                    {review.comment ? (
                      <p className="body-copy review-comment">{review.comment}</p>
                    ) : (
                      <p className="field-hint">Rating only</p>
                    )}
                    {review.reply ? (
                      <p className="review-reply">
                        <span className="field-label">Owner reply</span>
                        {review.reply}
                      </p>
                    ) : null}
                    {review.source === "google" && review.mapsUrl ? (
                      <a
                        className="text-link"
                        href={review.mapsUrl}
                        target="_blank"
                        rel="noreferrer"
                      >
                        Open on Google
                      </a>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  );
}
