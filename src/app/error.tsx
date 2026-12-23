"use client";

import Link from "next/link";
import { useEffect } from "react";

export default function ErrorPage({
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
    <div className="auth-shell">
      <div className="auth-card">
        <h1 className="page-title">Something went wrong</h1>
        <p className="field-hint">
          Jobsflow hit an unexpected error. Try again, or go back home.
        </p>
        <div className="panel-actions">
          <button type="button" className="btn btn-primary" onClick={() => retry()}>
            Try again
          </button>
          <Link className="btn btn-ghost" href="/">
            Home
          </Link>
        </div>
      </div>
    </div>
  );
}
