"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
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
  formatQuoteDate,
  formatQuoteNumber,
  quoteTotalCents,
  statusLabel,
  type QuoteStatus,
} from "@/lib/quotes";

type QuoteChip = "all" | "open" | "accepted" | "declined";

function matchesChip(status: QuoteStatus, chip: QuoteChip): boolean {
  if (chip === "all") return true;
  if (chip === "open") return status === "sent" || status === "expired";
  if (chip === "accepted") return status === "accepted";
  return status === "declined";
}

export function PortalQuotesList() {
  const searchParams = useSearchParams();
  const portal = useSyncExternalStore(
    subscribePortal,
    () => getPortalContext(searchParams.get("as")),
    getServerPortalContext,
  );
  const [chip, setChip] = useState<QuoteChip>("all");

  const visible = useMemo(
    () =>
      portal.quotes.filter((quote) =>
        matchesChip(effectiveStatus(quote), chip),
      ),
    [portal.quotes, chip],
  );

  const chips: { id: QuoteChip; label: string }[] = [
    { id: "all", label: "All" },
    { id: "open", label: "Open" },
    { id: "accepted", label: "Accepted" },
    { id: "declined", label: "Declined" },
  ];

  return (
    <section className="portal-panel portal-panel-dense">
      <div className="portal-detail-head">
        <h2>Quotes</h2>
      </div>
      <p className="portal-lead">
        Review and approve. After approval, this portal points you to invoices
        when your provider bills.
      </p>

      {portal.quotes.length > 0 ? (
        <div className="portal-chip-row" role="toolbar" aria-label="Quote filters">
          {chips.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`portal-chip${chip === item.id ? " is-selected" : ""}`}
              onClick={() => setChip(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
      ) : null}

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
      ) : visible.length === 0 ? (
        <p className="portal-empty">No quotes in this filter.</p>
      ) : (
        <ul className="portal-list">
          {visible.map((quote) => {
            const status = effectiveStatus(quote);
            const next = portalQuoteNextStep(quote, portal.invoices);
            return (
              <li key={quote.id}>
                <Link
                  href={`/portal/quotes/${quote.id}`}
                  className="portal-row portal-row-dense"
                >
                  <div>
                    <strong>
                      {quote.kind === "change_order"
                        ? `Change order #${quote.changeOrderNumber ?? ""}`
                        : formatQuoteNumber(quote.number)}
                    </strong>
                    <span>
                      {quote.services[0]?.name || "Quote"}
                      {quote.validUntil
                        ? ` · Valid ${formatQuoteDate(quote.validUntil)}`
                        : ""}
                      {status === "accepted" && quote.acceptedAt
                        ? ` · Approved on ${formatQuoteDate(quote.acceptedAt.slice(0, 10))}`
                        : status === "accepted"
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
