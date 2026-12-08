"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useSyncExternalStore } from "react";
import { formatMoney } from "@/lib/invoices";
import {
  getPortalContext,
  getServerPortalContext,
  portalQuoteNextStep,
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
        Review and approve quotes. After you approve, this portal points you to
        invoices when your provider bills.
      </p>
      {portal.quotes.length === 0 ? (
        <div className="portal-empty-block">
          <p className="portal-empty">No quotes yet.</p>
          <p className="portal-lead">
            When your provider sends a proposal, it shows up here. You can still
            check{" "}
            <Link href="/portal/invoices" className="text-link">
              invoices
            </Link>{" "}
            anytime.
          </p>
        </div>
      ) : (
        <ul className="portal-list">
          {portal.quotes.map((quote) => {
            const status = effectiveStatus(quote);
            const next = portalQuoteNextStep(quote, portal.invoices);
            return (
              <li key={quote.id}>
                <Link href={`/portal/quotes/${quote.id}`} className="portal-row">
                  <div>
                    <strong>{formatQuoteNumber(quote.number)}</strong>
                    <span>
                      {quote.services[0]?.name || "Quote"}
                      {status === "accepted"
                        ? ` · ${next.title}`
                        : status === "sent"
                          ? " · Awaiting your reply"
                          : ""}
                    </span>
                  </div>
                  <div className="portal-row-end">
                    <span className={`portal-badge status-${status}`}>
                      {statusLabel(status)}
                    </span>
                    <strong>{formatMoney(quoteTotalCents(quote))}</strong>
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
