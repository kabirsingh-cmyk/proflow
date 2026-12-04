"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { GoogleConnectSheet } from "@/components/integrations/GoogleConnectSheet";
import { QuickBooksPanel } from "@/components/integrations/QuickBooksPanel";
import { SectionCard, Toast } from "@/components/settings/ui";
import {
  applySyncedReviews,
  disconnectGoogleBusiness,
  formatCheckedLabel,
  getGoogleReviewsSnapshot,
  getServerGoogleReviewsSnapshot,
  setGoogleConnection,
  subscribeGoogleReviews,
  syncCooldownRemainingMs,
} from "@/lib/google/store";
import { getSettingsSnapshot, subscribeSettings } from "@/lib/settings";

type Capabilities = {
  places: boolean;
  oauth: boolean;
  demo: boolean;
};

export function IntegrationsTab() {
  const snapshot = useSyncExternalStore(
    subscribeGoogleReviews,
    getGoogleReviewsSnapshot,
    getServerGoogleReviewsSnapshot,
  );
  const settings = useSyncExternalStore(
    subscribeSettings,
    getSettingsSnapshot,
    getSettingsSnapshot,
  );
  const [toast, setToast] = useState<string | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [caps, setCaps] = useState<Capabilities>({
    places: false,
    oauth: false,
    demo: true,
  });
  const [disconnectOpen, setDisconnectOpen] = useState(false);

  const flash = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(null), 2600);
  }, []);

  useEffect(() => {
    void fetch("/api/google/status")
      .then((res) => res.json())
      .then((json: { capabilities?: Capabilities }) => {
        if (json.capabilities) setCaps(json.capabilities);
      })
      .catch(() => undefined);
  }, []);

  // Finish OAuth redirect: ?google_oauth=ok&location=...
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const status = params.get("google_oauth");
    if (!status) return;

    const clean = () => {
      const url = new URL(window.location.href);
      [
        "google_oauth",
        "account",
        "location",
        "location_title",
        "location_address",
        "maps_uri",
        "detail",
      ].forEach((key) => url.searchParams.delete(key));
      window.history.replaceState({}, "", `${url.pathname}${url.hash}`);
    };

    if (status === "missing") {
      window.setTimeout(
        () =>
          flash(
            "Google OAuth env vars are not set yet — use Places/demo connect.",
          ),
        0,
      );
      clean();
      return;
    }
    if (status === "denied" || status === "error" || status === "no_accounts") {
      window.setTimeout(
        () =>
          flash(
            status === "no_accounts"
              ? "Google account has no Business Profile accounts."
              : "Google OAuth did not complete.",
          ),
        0,
      );
      clean();
      return;
    }
    if (status !== "ok") {
      clean();
      return;
    }

    const location = params.get("location");
    if (!location) {
      window.setTimeout(
        () =>
          flash(
            "Google signed in — pick a location after enabling Business Profile API.",
          ),
        0,
      );
      clean();
      return;
    }

    void (async () => {
      setBusy(true);
      try {
        const res = await fetch("/api/google/oauth/connect-location", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            locationName: location,
            title: params.get("location_title"),
            address: params.get("location_address"),
            mapsUrl: params.get("maps_uri"),
          }),
        });
        const json = (await res.json()) as {
          ok?: boolean;
          connection?: import("@/lib/google/types").GoogleBusinessConnection;
          reviews?: import("@/lib/google/types").GoogleReview[];
          message?: string;
        };
        if (!json.ok || !json.connection) {
          flash(json.message || "OAuth connect failed — try Places search.");
          return;
        }
        setGoogleConnection(json.connection, json.reviews ?? []);
        flash(`Connected to ${json.connection.name}`);
      } finally {
        setBusy(false);
        clean();
      }
    })();
  }, [flash]);

  const connection = snapshot.connection;
  const connected = connection.status === "connected";
  const cooldown = syncCooldownRemainingMs(connection.lastSyncedAt);

  async function syncNow(force = false) {
    if (!connection.placeId && !connection.gbpLocationName) return;
    setBusy(true);
    try {
      const res = await fetch("/api/google/reviews/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          placeId: connection.placeId,
          gbpLocationName: connection.gbpLocationName,
          lastSyncedAt: connection.lastSyncedAt,
          force,
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        connection?: Partial<import("@/lib/google/types").GoogleBusinessConnection>;
        reviews?: import("@/lib/google/types").GoogleReview[];
        message?: string;
        warning?: string;
      };
      if (!json.ok) {
        flash(json.message || "Couldn’t reach Google. Try again.");
        return;
      }
      applySyncedReviews({
        connection: json.connection ?? {},
        reviews: json.reviews ?? [],
      });
      flash(json.warning || "Reviews synced");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="tab-stack integrations-tab">
      {toast ? <Toast>{toast}</Toast> : null}

      <SectionCard
        id="reviews"
        title="Reviews"
        description="Ask happy customers for a Google review right after they rate a visit, and read your reviews in Proflow."
      >
        <div className="integration-hero google-card">
          <div>
            <p className="integration-status">
              {connected ? (
                <>
                  <span className="integration-dot is-on" aria-hidden="true" />
                  Connected
                </>
              ) : connection.status === "needs_attention" ? (
                <>
                  <span className="integration-dot is-warn" aria-hidden="true" />
                  Needs attention
                </>
              ) : (
                <>
                  <span className="integration-dot" aria-hidden="true" />
                  Disconnected
                </>
              )}
            </p>
            <p className="link-title">Google Business Profile</p>
            {connected ? (
              <>
                <p className="body-copy">
                  {connection.name}
                  {connection.address ? (
                    <>
                      <br />
                      <span className="field-hint">{connection.address}</span>
                    </>
                  ) : null}
                </p>
                <p className="field-hint">
                  {formatCheckedLabel(connection.lastSyncedAt)}
                  {cooldown > 0
                    ? ` — Proflow can check again in ${Math.ceil(cooldown / 60000)} minutes.`
                    : null}{" "}
                  {cooldown <= 0 ? (
                    <button
                      type="button"
                      className="text-link btn-link"
                      disabled={busy}
                      onClick={() => void syncNow(false)}
                    >
                      Sync now
                    </button>
                  ) : null}
                </p>
              </>
            ) : (
              <p className="field-hint">
                Connect your listing so 5-star customers get a Leave a Google review
                button and the Reviews page stays current.
              </p>
            )}
          </div>
          <div className="integration-actions">
            {connected ? (
              <>
                <Link href="/reviews" className="btn btn-primary">
                  View reviews
                </Link>
                <button
                  type="button"
                  className="btn btn-ghost"
                  disabled={busy}
                  onClick={() => setDisconnectOpen(true)}
                >
                  Disconnect
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={busy}
                  onClick={() => setSheetOpen(true)}
                >
                  Connect Google Business Profile
                </button>
                {caps.oauth ? (
                  <a
                    className="btn btn-ghost"
                    href="/api/google/oauth/start?next=/profile%23integrations"
                  >
                    Connect with Google (OAuth)
                  </a>
                ) : null}
              </>
            )}
          </div>
        </div>

        <div className="integration-demo-chip">
          <span>Connect modes</span>
          <code>
            demo{caps.places ? " · places" : ""}
            {caps.oauth ? " · oauth" : ""}
          </code>
          {!caps.places && !caps.oauth ? (
            <span className="field-hint">
              Live Places/OAuth need Google Cloud keys — Kabir console steps in the
              handoff.
            </span>
          ) : null}
        </div>
      </SectionCard>

      <QuickBooksPanel variant="settings" />

      <SectionCard
        id="accounting-later"
        title="Other accounting"
        description="Xero and Sage stay later in the backlog — same thin sync shape once QuickBooks lands."
      >
        <ul className="integration-endpoint-list">
          <li>
            <strong>Xero</strong> — later
          </li>
          <li>
            <strong>Sage</strong> — later
          </li>
        </ul>
      </SectionCard>

      <SectionCard
        id="receptionists"
        title="AI receptionists & marketplaces"
        description="Plug-in voice/chat agents and lead marketplaces call into Proflow — GetBecca ships in a separate PR. Priority stays: receptionists → marketplaces → accounting → payments → reputation."
      >
        <p className="field-hint">
          Business phone on file: <strong>{settings.businessPhone || "—"}</strong>.
          Used to boost matching listings when you search Google Business.
        </p>
      </SectionCard>

      <GoogleConnectSheet
        open={sheetOpen}
        businessPhone={settings.businessPhone}
        onClose={() => setSheetOpen(false)}
        onConnected={({ connection: next, reviews, warning }) => {
          setGoogleConnection(next, reviews);
          setSheetOpen(false);
          flash(warning || `Connected to ${next.name}`);
        }}
      />

      {disconnectOpen ? (
        <div
          className="google-sheet-backdrop"
          role="presentation"
          onClick={() => setDisconnectOpen(false)}
        >
          <div
            className="google-sheet google-sheet-narrow"
            role="dialog"
            aria-modal="true"
            aria-labelledby="google-disconnect-title"
            onClick={(event) => event.stopPropagation()}
          >
            <h2 id="google-disconnect-title">Disconnect Google Business Profile?</h2>
            <p className="field-hint">
              Your customers stop seeing the Google request and Proflow stops checking
              for new reviews. Reviews already read stay on the Reviews page.
            </p>
            <div className="integration-actions">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  disconnectGoogleBusiness();
                  setDisconnectOpen(false);
                  flash("Disconnected — reviews stay on the Reviews page");
                }}
              >
                Disconnect
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setDisconnectOpen(false)}
              >
                Keep it connected
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
