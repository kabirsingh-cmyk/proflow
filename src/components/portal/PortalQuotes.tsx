"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useSyncExternalStore } from "react";
import { formatMoney } from "@/lib/invoices";
import {
  getPortalContext,
  getServerPortalContext,
  subscribePortal,
} from "@/lib/portal";
import {
  effectiveStatus,
  formatQuoteNumber,
  quoteTotalCents,
  statusLabel,
} from "@/lib/quotes";

export function PortalQuotesList() {
  const searchParams = useSearchParams();
  const portal = useSyncExternalStore(
    subscribePortal,
    () => getPortalContext(searchParams.get("as")),
    getServerPortalContext,
  );

  return (
    <section className="portal-panel">
      <p className="section-kicker">Proposals</p>
      <h2>Quotes</h2>
      <p className="portal-lead">
        Review and approve quotes sent to your account.
      </p>
      {portal.quotes.length === 0 ? (
        <p className="portal-empty">No quotes yet.</p>
      ) : (
        <ul className="portal-list">
          {portal.quotes.map((quote) => (
            <li key={quote.id}>
              <Link href={`/portal/quotes/${quote.id}`} className="portal-row">
                <div>
                  <strong>{formatQuoteNumber(quote.number)}</strong>
                  <span>{quote.services[0]?.name || "Quote"}</span>
                </div>
                <div className="portal-row-end">
                  <span className={`portal-badge status-${effectiveStatus(quote)}`}>
                    {statusLabel(effectiveStatus(quote))}
                  </span>
                  <strong>{formatMoney(quoteTotalCents(quote))}</strong>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
