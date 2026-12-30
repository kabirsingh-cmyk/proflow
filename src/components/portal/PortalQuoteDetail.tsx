"use client";

import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { useMemo, useState, useTransition, useSyncExternalStore } from "react";
import {
  effectiveStatus as invoiceEffectiveStatus,
  formatInvoiceNumber,
  formatMoney,
  formatTaxRate,
  invoiceTotalCents,
  statusLabel as invoiceStatusLabel,
} from "@/lib/invoices";
import {
  findPortalQuote,
  getPortalContext,
  getServerPortalContext,
  portalQuoteNextStep,
  portalRespondToQuote,
  subscribePortal,
} from "@/lib/portal";
import { getJob } from "@/lib/schedule";
import {
  changeOrderTotalCents,
  isChangeOrder,
} from "@/lib/change-orders";
import {
  effectiveStatus,
  formatQuoteDate,
  formatQuoteNumber,
  quoteHasTiers,
  quoteApprovalTotalCents,
  quoteOptionalServices,
  quoteSubtotalCents,
  quoteTaxCents,
  quoteTotalCents,
  QUOTE_TIER_LABELS,
  QUOTE_TIERS,
  serviceSubtotalCents,
  servicesForTier,
  statusLabel,
  type QuoteTier,
} from "@/lib/quotes";
import {
  getServerWorkspaceState,
  getWorkspaceState,
  subscribeWorkspace,
} from "@/lib/workspace/store";

/** "Good", "Good or Best", or "Good, Better, or Best". */
function packageList(tiers: QuoteTier[]): string {
  const labels = tiers.map((tier) => QUOTE_TIER_LABELS[tier]);
  if (labels.length <= 1) return labels[0] ?? "";
  if (labels.length === 2) return `${labels[0]} or ${labels[1]}`;
  return `${labels.slice(0, -1).join(", ")}, or ${labels[labels.length - 1]}`;
}

export function PortalQuoteDetail() {
  const params = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const [toast, setToast] = useState<string | null>(null);
  const [replyError, setReplyError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const workspace = useSyncExternalStore(
    subscribeWorkspace,
    getWorkspaceState,
    getServerWorkspaceState,
  );
  const portal = useSyncExternalStore(
    subscribePortal,
    () => getPortalContext(searchParams.get("as")),
    getServerPortalContext,
  );
  const quote = findPortalQuote(params.id);
  const optionalIds = useMemo(
    () =>
      quote ? quoteOptionalServices(quote).map((service) => service.id) : [],
    [quote],
  );
  const [selectedOptional, setSelectedOptional] = useState<Set<string>>(
    () => new Set(),
  );
  const offeredTiers = QUOTE_TIERS.filter((tier) =>
    quote?.services.some((service) => service.tier === tier),
  );
  const defaultTier = offeredTiers.includes("better")
    ? "better"
    : (offeredTiers[0] ?? "better");
  const [selectedTier, setSelectedTier] = useState<QuoteTier>(defaultTier);
  const selectedKey = optionalIds.join("|");
  const [syncedKey, setSyncedKey] = useState(selectedKey);
  if (selectedKey !== syncedKey) {
    setSyncedKey(selectedKey);
    setSelectedOptional(new Set());
  }
  const offeredKey = offeredTiers.join("|");
  const [syncedTiers, setSyncedTiers] = useState(offeredKey);
  if (offeredKey !== syncedTiers) {
    setSyncedTiers(offeredKey);
    if (!offeredTiers.includes(selectedTier)) setSelectedTier(defaultTier);
  }
  const chosenTier = offeredTiers.includes(selectedTier) ? selectedTier : defaultTier;

  if (!workspace.ready) {
    return (
      <section className="portal-panel">
        <p>Loading quote…</p>
      </section>
    );
  }

  if (!quote || quote.customerId !== portal.customer?.id) {
    return (
      <section className="portal-panel">
        <h2>Quote unavailable</h2>
        <p>This quote is not on your account.</p>
        <Link href="/portal/quotes" className="btn btn-ghost">
          Back to quotes
        </Link>
      </section>
    );
  }

  const currentQuote = quote;
  const status = effectiveStatus(currentQuote);
  const actionable = status === "sent" || status === "expired";
  const next = portalQuoteNextStep(currentQuote, portal.invoices);
  const hasTiers = quoteHasTiers(currentQuote);
  const displayQuote = hasTiers
    ? {
        ...currentQuote,
        services: servicesForTier(currentQuote, chosenTier),
      }
    : currentQuote;
  const selectionMode = actionable
    ? (selectedOptional as ReadonlySet<string>)
    : ("all" as const);
  const subtotal = quoteSubtotalCents(displayQuote, selectionMode);
  const tax = quoteTaxCents(displayQuote, selectionMode);
  const total = quoteTotalCents(displayQuote, selectionMode);
  const optionals = quoteOptionalServices(displayQuote);

  function toggleOptional(serviceId: string) {
    setSelectedOptional((prev) => {
      const nextSet = new Set(prev);
      if (nextSet.has(serviceId)) nextSet.delete(serviceId);
      else nextSet.add(serviceId);
      return nextSet;
    });
  }

  function respond(accept: boolean) {
    setReplyError(null);
    startTransition(() => {
      void portalRespondToQuote(currentQuote, accept, {
        selectedOptionalIds: selectedOptional,
        selectedTier: hasTiers ? chosenTier : undefined,
      }).then((reply) => {
        if (!reply.ok) {
          setReplyError(
            reply.reason === "quote_changed"
              ? `This ${isChangeOrder(currentQuote) ? "change order" : "quote"} changed. Please review it again.`
              : "We couldn't save your answer. Please try again.",
          );
          return;
        }
        setToast(
          accept
            ? isChangeOrder(currentQuote)
              ? "Change order approved"
              : currentQuote.depositCents > 0
                ? `Quote approved — deposit ${formatMoney(currentQuote.depositCents)} due next`
                : "Quote approved — see next steps below"
            : isChangeOrder(currentQuote)
              ? "Change order declined"
              : "Quote declined",
        );
        window.setTimeout(() => setToast(null), 2800);
      });
    });
  }

  function printQuote() {
    window.print();
  }

  return (
    <div className="portal-detail portal-print-root">
      {toast ? <div className="toast no-print">{toast}</div> : null}
      <div className="portal-detail-toolbar no-print">
        <Link href="/portal/quotes" className="portal-back">
          ← Quotes
        </Link>
        <button type="button" className="btn btn-ghost btn-tiny" onClick={printQuote}>
          Print / save
        </button>
      </div>

      <section className="portal-panel portal-panel-dense portal-doc">
        <p className="section-kicker">{portal.businessName}</p>
        <div className="portal-detail-head">
          <h2>
            {isChangeOrder(currentQuote)
              ? `Change order #${currentQuote.changeOrderNumber ?? ""} for ${
                  (currentQuote.jobId && getJob(currentQuote.jobId)?.title?.trim()) ||
                  (currentQuote.jobId && getJob(currentQuote.jobId)?.service) ||
                  "job"
                }`
              : formatQuoteNumber(currentQuote.number)}
          </h2>
          <span className={`portal-badge status-${status}`}>
            {statusLabel(status)}
          </span>
        </div>

        <dl className="portal-doc-meta">
          {currentQuote.validUntil ? (
            <div>
              <dt>Valid until</dt>
              <dd>{formatQuoteDate(currentQuote.validUntil)}</dd>
            </div>
          ) : null}
          {currentQuote.depositCents > 0 ? (
            <div>
              <dt>Deposit due</dt>
              <dd>{formatMoney(currentQuote.depositCents)}</dd>
            </div>
          ) : null}
          <div>
            <dt>Tax</dt>
            <dd>{formatTaxRate(currentQuote.taxRateBps)}</dd>
          </div>
          <div>
            <dt>Lines</dt>
            <dd>{currentQuote.services.length}</dd>
          </div>
        </dl>

        {status === "accepted" && currentQuote.acceptedAt ? (
          <p className="portal-approved-on">
            Approved on {formatQuoteDate(currentQuote.acceptedAt.slice(0, 10))}
          </p>
        ) : null}

        {currentQuote.depositCents > 0 ? (
          <div className="portal-deposit-callout">
            <strong>Deposit {formatMoney(currentQuote.depositCents)}</strong>
            <span>
              Requested to hold the schedule after you approve. Payment is
              collected by the shop (no consumer financing in this portal).
            </span>
          </div>
        ) : null}

        {currentQuote.customerMessage ? (
          <div className="portal-notes">
            <h3>Message</h3>
            <p>{currentQuote.customerMessage}</p>
          </div>
        ) : null}

        {hasTiers && actionable ? (
          <div className="portal-tier-picker" role="radiogroup" aria-label="Package">
            <p className="portal-optional-hint">
              Pick {packageList(offeredTiers)} — totals update before you approve.
            </p>
            <div className="portal-tier-options">
              {offeredTiers.map((tier) => {
                const tierTotal = quoteApprovalTotalCents(currentQuote, {
                  selectedTier: tier,
                  selectedOptionalIds: selectedOptional,
                });
                return (
                  <label
                    key={tier}
                    className={`portal-tier-option${chosenTier === tier ? " is-selected" : ""}`}
                  >
                    <input
                      type="radio"
                      name="quote-tier"
                      checked={chosenTier === tier}
                      onChange={() => setSelectedTier(tier)}
                    />
                    <span>
                      <strong>{QUOTE_TIER_LABELS[tier]}</strong>
                      <span>{formatMoney(tierTotal)}</span>
                    </span>
                  </label>
                );
              })}
            </div>
          </div>
        ) : null}

        <ul className="portal-lines portal-lines-dense">
          {displayQuote.services.map((service) => {
            const isOptional = service.optional;
            const included =
              !isOptional || !actionable || selectedOptional.has(service.id);
            return (
              <li
                key={service.id}
                className={
                  isOptional
                    ? included
                      ? "portal-line-optional is-included"
                      : "portal-line-optional"
                    : undefined
                }
              >
                <span>
                  {isOptional && actionable ? (
                    <label className="portal-optional-toggle">
                      <input
                        type="checkbox"
                        checked={selectedOptional.has(service.id)}
                        onChange={() => toggleOptional(service.id)}
                      />
                      <span>
                        <strong className="portal-line-name">{service.name}</strong>
                        <span className="portal-optional-chip">Optional</span>
                      </span>
                    </label>
                  ) : (
                    <>
                      <strong className="portal-line-name">{service.name}</strong>
                      {isOptional ? (
                        <span className="portal-optional-chip">Optional</span>
                      ) : null}
                    </>
                  )}
                  {service.quantity !== 1 ? ` · qty ${service.quantity}` : ""}
                  {service.scheduleNote ? (
                    <span className="portal-line-note">{service.scheduleNote}</span>
                  ) : null}
                </span>
                <strong>{formatMoney(serviceSubtotalCents(service))}</strong>
              </li>
            );
          })}
        </ul>

        {optionals.length > 0 && actionable ? (
          <p className="portal-optional-hint">
            Check optional lines to include them in your total before approving.
          </p>
        ) : null}

        <dl className="portal-totals">
          <div>
            <dt>Subtotal</dt>
            <dd>{formatMoney(subtotal)}</dd>
          </div>
          <div>
            <dt>Tax ({formatTaxRate(currentQuote.taxRateBps)})</dt>
            <dd>{formatMoney(tax)}</dd>
          </div>
          {currentQuote.depositCents > 0 ? (
            <div>
              <dt>Deposit due</dt>
              <dd>{formatMoney(currentQuote.depositCents)}</dd>
            </div>
          ) : null}
          <div className="is-strong">
            <dt>Total</dt>
            <dd>{formatMoney(total)}</dd>
          </div>
          {isChangeOrder(currentQuote) && currentQuote.jobId ? (
            <div className="is-strong">
              <dt>New job total</dt>
              <dd>
                {formatMoney(
                  (getJob(currentQuote.jobId)?.priceCents ?? 0) +
                    (status === "accepted"
                      ? 0
                      : changeOrderTotalCents(currentQuote)),
                )}
              </dd>
            </div>
          ) : null}
        </dl>

        {currentQuote.terms ? (
          <p className="portal-terms">{currentQuote.terms}</p>
        ) : null}

        {actionable ? (
          <div className="portal-actions portal-actions-sticky no-print">
            {replyError ? (
              <p className="form-error portal-reply-error" role="alert">
                {replyError}
              </p>
            ) : null}
            <button
              type="button"
              className="btn btn-primary"
              disabled={pending}
              onClick={() => respond(true)}
            >
              Approve
              {currentQuote.depositCents > 0
                ? ` · deposit ${formatMoney(currentQuote.depositCents)}`
                : ""}
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              disabled={pending}
              onClick={() => respond(false)}
            >
              Decline
            </button>
          </div>
        ) : null}
      </section>

      <section
        className={`portal-panel portal-panel-dense portal-next-step kind-${next.kind} no-print`}
      >
        <h3>{next.title}</h3>
        <p className="portal-lead">{next.body}</p>

        {next.kind === "pay_invoice" && next.invoice ? (
          <div className="portal-next-cta">
            <div className="portal-next-invoice">
              <strong>{formatInvoiceNumber(next.invoice.number)}</strong>
              <span>
                {invoiceStatusLabel(invoiceEffectiveStatus(next.invoice))} ·{" "}
                {formatMoney(invoiceTotalCents(next.invoice))}
              </span>
            </div>
            <Link
              href={`/portal/invoices/${next.invoice.id}`}
              className="btn btn-primary"
            >
              {invoiceEffectiveStatus(next.invoice) === "paid"
                ? "View invoice"
                : "Review & pay"}
            </Link>
          </div>
        ) : null}

        {next.kind === "open_invoices" ? (
          <div className="portal-actions">
            {next.invoice ? (
              <Link
                href={`/portal/invoices/${next.invoice.id}`}
                className="btn btn-primary"
              >
                Open invoice
              </Link>
            ) : null}
            <Link href="/portal/invoices" className="btn btn-ghost">
              All invoices ({next.openInvoiceCount})
            </Link>
          </div>
        ) : null}

        {next.kind === "waiting_invoice" ? (
          <div className="portal-actions">
            <Link href="/portal/invoices" className="btn btn-ghost">
              Check invoices
            </Link>
            <Link href="/portal/jobs" className="btn btn-ghost">
              View jobs
            </Link>
          </div>
        ) : null}

        {next.kind === "declined" ? (
          <div className="portal-actions">
            <Link href="/portal/quotes" className="btn btn-ghost">
              Back to quotes
            </Link>
          </div>
        ) : null}
      </section>
    </div>
  );
}
