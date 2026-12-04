"use client";

import { useEffect, useState, useTransition } from "react";
import type { GoogleBusinessListing } from "@/lib/google/types";

export function GoogleConnectSheet({
  open,
  businessPhone,
  onClose,
  onConnected,
}: {
  open: boolean;
  businessPhone?: string | null;
  onClose: () => void;
  onConnected: (payload: {
    connection: import("@/lib/google/types").GoogleBusinessConnection;
    reviews: import("@/lib/google/types").GoogleReview[];
    warning?: string;
  }) => void;
}) {
  const [query, setQuery] = useState("");
  const [listings, setListings] = useState<GoogleBusinessListing[]>([]);
  const [mode, setMode] = useState<"places" | "demo">("demo");
  const [warning, setWarning] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [searched, setSearched] = useState(false);
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  function runSearch(nextQuery = query) {
    const q = nextQuery.trim();
    if (!q) return;
    startTransition(async () => {
      setError(null);
      setWarning(null);
      const res = await fetch("/api/google/places/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: q, businessPhone }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        listings?: GoogleBusinessListing[];
        mode?: "places" | "demo";
        warning?: string;
        error?: string;
      };
      setSearched(true);
      if (!json.ok) {
        setError(json.error || "Search failed");
        setListings([]);
        return;
      }
      setListings(json.listings ?? []);
      setMode(json.mode ?? "demo");
      setWarning(json.warning ?? null);
    });
  }

  function connectListing(listing: GoogleBusinessListing) {
    startTransition(async () => {
      setError(null);
      const res = await fetch("/api/google/reviews/connect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          placeId: listing.placeId,
          name: listing.name,
          address: listing.address,
          phone: listing.phone,
          mapsUrl: listing.mapsUrl,
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        connection?: import("@/lib/google/types").GoogleBusinessConnection;
        reviews?: import("@/lib/google/types").GoogleReview[];
        warning?: string;
        error?: string;
      };
      if (!json.ok || !json.connection) {
        setError(json.error || "Could not connect");
        return;
      }
      onConnected({
        connection: json.connection,
        reviews: json.reviews ?? [],
        warning: json.warning,
      });
    });
  }

  return (
    <div className="google-sheet-backdrop" role="presentation" onClick={onClose}>
      <div
        className="google-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="google-sheet-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="google-sheet-head">
          <div>
            <p className="section-kicker">Reviews</p>
            <h2 id="google-sheet-title">Find your business on Google</h2>
            <p className="field-hint">
              Search by the name on Google Maps, your business phone, or paste a
              Google link. No Google password — Proflow reads the public profile.
            </p>
          </div>
          <button type="button" className="btn btn-ghost btn-tiny" onClick={onClose}>
            Close
          </button>
        </div>

        <form
          className="google-search-row"
          onSubmit={(event) => {
            event.preventDefault();
            runSearch();
          }}
        >
          <input
            className="field-control"
            value={query}
            placeholder="Business name, phone, or Google link"
            onChange={(event) => setQuery(event.target.value)}
            autoFocus
          />
          <button
            type="submit"
            className="btn btn-primary"
            disabled={isPending || !query.trim()}
          >
            {isPending ? "Searching…" : "Search"}
          </button>
        </form>

        {warning ? <p className="field-hint integration-warn">{warning}</p> : null}
        {error ? <p className="field-hint integration-warn">{error}</p> : null}

        {searched && listings.length === 0 && !isPending ? (
          <div className="google-empty">
            <p className="link-title">You don&apos;t have a Google Business Profile yet</p>
            <p className="field-hint">
              A profile is how customers find you on Google and Maps. Creating one is
              free. Can&apos;t find it? Search by phone or paste your Google link.
            </p>
            <a
              className="btn btn-ghost"
              href="https://business.google.com/create"
              target="_blank"
              rel="noreferrer"
            >
              Create one on Google
            </a>
          </div>
        ) : null}

        {listings.length > 0 ? (
          <ul className="google-listing-list">
            {listings.map((listing) => (
              <li key={listing.placeId}>
                <button
                  type="button"
                  className="google-listing"
                  disabled={isPending}
                  onClick={() => connectListing(listing)}
                >
                  <span className="google-listing-name">{listing.name}</span>
                  <span className="google-listing-meta">
                    {listing.hideStreetAddress
                      ? listing.address
                      : listing.address || "Address hidden"}
                    {listing.matchedByPhone ? " · Matches your business phone" : ""}
                    {typeof listing.rating === "number"
                      ? ` · ${listing.rating.toFixed(1)}★`
                      : ""}
                  </span>
                  <span className="google-listing-mode">
                    {mode === "demo" ? "Demo listing" : "Google Places"}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : null}

        <p className="field-hint google-sheet-foot">
          Try <strong>Greenline Crew</strong> in demo mode to prove the connect + sync
          loop without Google Cloud keys.
        </p>
      </div>
    </div>
  );
}
