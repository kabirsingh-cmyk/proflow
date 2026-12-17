"use client";

import Link from "next/link";

export function PastDueBanner() {
  return (
    <div className="status-banner" role="status">
      <strong>Payment past due. </strong>
      <span>
        The last subscription payment failed. Update the card in Plan &amp; billing
        so the workspace stays active.
      </span>{" "}
      <Link href="/profile#billing" className="btn btn-ghost">
        Plan &amp; billing
      </Link>
    </div>
  );
}
