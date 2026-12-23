"use client";

import { useEffect } from "react";

export default function GlobalError({
  error,
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          fontFamily: "Inter, system-ui, sans-serif",
          background: "#FFFFFF",
          color: "#15171A",
        }}
      >
        <main style={{ maxWidth: 420, margin: "15vh auto", padding: "0 1.25rem" }}>
          <h1 style={{ fontSize: 24, marginBottom: 8 }}>Something went wrong</h1>
          <p style={{ color: "#5F6670", lineHeight: 1.5 }}>
            Jobsflow hit an unexpected error. Try again, or return home.
          </p>
          <p style={{ display: "flex", gap: 8 }}>
            <button
              type="button"
              onClick={() => retry()}
              style={{
                height: 36,
                padding: "0 14px",
                border: 0,
                borderRadius: 8,
                background: "#2557D6",
                color: "#FFFFFF",
                cursor: "pointer",
              }}
            >
              Try again
            </button>
            {/* Full reload on purpose: a client-side link cannot clear a crash on Home. */}
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a href="/" style={{ alignSelf: "center", color: "#2557D6" }}>
              Home
            </a>
          </p>
        </main>
      </body>
    </html>
  );
}
