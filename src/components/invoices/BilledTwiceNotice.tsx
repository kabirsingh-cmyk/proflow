"use client";

import { useEffect, useState } from "react";
import type { Invoice } from "@/lib/invoices";
import { loadPartsBilledTwice } from "@/lib/job-parts-billing";

/** Warns when a change order bills a part already billed as used on the job. */
export function BilledTwiceNotice({ invoice }: { invoice: Invoice }) {
  const [parts, setParts] = useState<string[]>([]);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void loadPartsBilledTwice(invoice).then(
      (next) => {
        if (cancelled) return;
        setParts(next);
        setFailed(false);
      },
      () => {
        if (!cancelled) setFailed(true);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [invoice]);

  if (failed) {
    return (
      <p className="module-sync-error no-print" role="status">
        Couldn&apos;t check for parts billed twice. Reload before sending.
      </p>
    );
  }
  if (!parts.length) return null;
  return (
    <p className="module-sync-error no-print" role="status">
      {parts.join(", ")} may be billed twice: once as used on the job and once on
      a change order. If it&apos;s the same part, remove the{" "}
      {invoice.lineItems.some((line) => line.changeOrderId) ? "change order line" : "part"}{" "}
      from this invoice before sending.
    </p>
  );
}
