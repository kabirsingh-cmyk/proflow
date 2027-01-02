"use client";

import { useEffect, useState, useTransition } from "react";
import type {
  CustomerLinkInvoice,
  CustomerLinkJob,
  CustomerLinkQuote,
  CustomerLinkShop,
  CustomerLinkView,
} from "@/lib/customer-links";
import {
  effectiveStatus,
  formatInvoiceDate,
  formatInvoiceNumber,
  formatMoney,
  formatTaxRate,
  invoiceBalanceCents,
  invoiceSubtotalCents,
  invoiceTaxCents,
  invoiceTotalCents,
  lineSubtotalCents,
  statusLabel,
  type Invoice,
} from "@/lib/invoices";
import { paymentMethodLabel } from "@/lib/portal";
import {
  changeOrderTotalCents,
  isChangeOrder,
} from "@/lib/change-orders";
import {
  effectiveStatus as quoteEffectiveStatus,
  formatQuoteDate,
  formatQuoteNumber,
  quoteApprovalTotalCents,
  quoteHasTiers,
  quoteOptionalServices,
  quoteSubtotalCents,
  quoteTaxCents,
  quoteTotalCents,
  QUOTE_TIER_LABELS,
  QUOTE_TIERS,
  serviceSubtotalCents,
  servicesForTier,
  statusLabel as quoteStatusLabel,
  type Quote,
  type QuoteTier,
} from "@/lib/quotes";
import { invoiceRetentionHeldCents, retentionDueNowNote } from "@/lib/retention";
import type { PaymentMethod } from "@/lib/invoices";

function asQuote(quote: CustomerLinkQuote): Quote {
  return {
    id: quote.id,
    number: quote.number,
    kind: quote.kind,
    changeOrderNumber: quote.changeOrderNumber,
    customerId: "",
    siteId: "",
    status: quote.status,
    title: quote.title,
    services: quote.services,
    customerMessage: quote.customerMessage,
    privateNotes: "",
    terms: quote.terms,
    validUntil: quote.validUntil,
    depositCents: quote.depositCents,
    taxRateBps: quote.taxRateBps,
    sentVia: null,
    convertedJobId: null,
    sentAt: null,
    acceptedAt: quote.acceptedAt,
    declinedAt: quote.declinedAt,
    approvedVia: null,
    approvedByUserId: null,
    approvedMethod: null,
    approvedByName: null,
    approvalNote: null,
    activity: [],
    createdAt: "",
    updatedAt: "",
    version: quote.version,
  };
}

function asInvoice(invoice: CustomerLinkInvoice): Invoice {
  return {
    id: invoice.id,
    number: invoice.number,
    customerId: "",
    siteId: null,
    jobId: null,
    status: invoice.status,
    issueDate: invoice.issueDate,
    dueDate: invoice.dueDate,
    lineItems: invoice.lineItems,
    taxRateBps: invoice.taxRateBps,
    taxCents: invoice.taxCents,
    notes: "",
    memo: invoice.memo,
    sentVia: null,
    sentAt: null,
    paidAt: invoice.paidAt,
    paymentMethod: invoice.paymentMethod,
    paymentIntentId: null,
    activity: [],
    createdAt: "",
    updatedAt: "",
    amountPaidCents: invoice.amountPaidCents,
    creditAppliedCents: invoice.creditAppliedCents,
    qboInvoiceLink: invoice.payUrl,
  };
}

function packageList(tiers: QuoteTier[]): string {
  const labels = tiers.map((tier) => QUOTE_TIER_LABELS[tier]);
  if (labels.length <= 1) return labels[0] ?? "";
  if (labels.length === 2) return `${labels[0]} or ${labels[1]}`;
  return `${labels.slice(0, -1).join(", ")}, or ${labels[labels.length - 1]}`;
}

function ShopHead({ shop }: { shop: CustomerLinkShop }) {
  return (
    <div className="portal-doc-brand">
      {shop.logoDataUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={shop.logoDataUrl} alt="" className="portal-doc-logo" />
      ) : (
        <span className="portal-mark" aria-hidden="true">
          ◆
        </span>
      )}
      <div>
        <p className="portal-doc-brand-name">{shop.name}</p>
        <p className="portal-meta">
          {[shop.phone, shop.email].filter(Boolean).join(" · ")}
        </p>
      </div>
    </div>
  );
}

function Unavailable() {
  return (
    <main className="portal-detail">
      <section className="portal-panel">
        <h2>{"This link isn't available. Please contact the business."}</h2>
      </section>
    </main>
  );
}

function RetryLoad({ onRetry }: { onRetry: () => void }) {
  return (
    <main className="portal-detail">
      <section className="portal-panel">
        <h2>{"We couldn't load this right now. Please try again."}</h2>
        <button type="button" className="btn btn-primary" onClick={onRetry}>
          Try again
        </button>
      </section>
    </main>
  );
}

function formatApprovalDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return formatQuoteDate(iso.slice(0, 10));
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(date);
}

export function PublicRecordPage({ token }: { token: string }) {
  const [view, setView] = useState<CustomerLinkView | null>(null);
  const [missing, setMissing] = useState(false);
  const [retry, setRetry] = useState(false);
  const [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true);
    try {
      const response = await fetch(`/api/c/${encodeURIComponent(token)}`, {
        cache: "no-store",
      });
      const json = (await response.json().catch(() => null)) as
        | ({ ok?: boolean } & Partial<CustomerLinkView>)
        | null;
      if (response.status === 404) {
        setMissing(true);
        setRetry(false);
        setView(null);
        setLoading(false);
        return;
      }
      if (!response.ok || !json?.ok || !json.kind) {
        setMissing(false);
        setRetry(true);
        setView(null);
        setLoading(false);
        return;
      }
      setView(json as CustomerLinkView);
      setMissing(false);
      setRetry(false);
      setLoading(false);
    } catch {
      setMissing(false);
      setRetry(true);
      setView(null);
      setLoading(false);
    }
  }

  useEffect(() => {
    let cancelled = false;
    void fetch(`/api/c/${encodeURIComponent(token)}`, {
      cache: "no-store",
    })
      .then(async (response) => {
        const json = (await response.json().catch(() => null)) as
          | ({ ok?: boolean } & Partial<CustomerLinkView>)
          | null;
        if (cancelled) return;
        if (response.status === 404) {
          setMissing(true);
          setRetry(false);
          setView(null);
          setLoading(false);
          return;
        }
        if (!response.ok || !json?.ok || !json.kind) {
          setMissing(false);
          setRetry(true);
          setView(null);
          setLoading(false);
          return;
        }
        setView(json as CustomerLinkView);
        setMissing(false);
        setRetry(false);
        setLoading(false);
      })
      .catch(() => {
        if (!cancelled) {
          setMissing(false);
          setRetry(true);
          setView(null);
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  if (loading) {
    return (
      <main className="portal-detail">
        <section className="portal-panel">
          <p>Loading…</p>
        </section>
      </main>
    );
  }
  if (missing) return <Unavailable />;
  if (retry || !view) {
    return <RetryLoad onRetry={() => void load()} />;
  }
  if (view.kind === "quote") {
    return (
      <PublicQuote
        token={token}
        shop={view.shop}
        quote={view.quote}
        onReload={load}
        onView={setView}
      />
    );
  }
  if (view.kind === "invoice") {
    return <PublicInvoice shop={view.shop} invoice={view.invoice} />;
  }
  return <PublicJob shop={view.shop} job={view.job} />;
}

function PublicQuote({
  token,
  shop,
  quote,
  onReload,
  onView,
}: {
  token: string;
  shop: CustomerLinkShop;
  quote: CustomerLinkQuote;
  onReload: () => Promise<void>;
  onView: (view: CustomerLinkView) => void;
}) {
  const current = asQuote(quote);
  const [replyError, setReplyError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [selectedOptional, setSelectedOptional] = useState<Set<string>>(
    () => new Set(),
  );
  const offeredTiers = QUOTE_TIERS.filter((tier) =>
    current.services.some((service) => service.tier === tier),
  );
  const defaultTier = offeredTiers.includes("better")
    ? "better"
    : (offeredTiers[0] ?? "better");
  const [selectedTier, setSelectedTier] = useState<QuoteTier>(defaultTier);
  const chosenTier = offeredTiers.includes(selectedTier) ? selectedTier : defaultTier;
  const status = quoteEffectiveStatus(current);
  const actionable = status === "sent" || status === "expired";
  const hasTiers = quoteHasTiers(current);
  const displayQuote = hasTiers
    ? { ...current, services: servicesForTier(current, chosenTier) }
    : current;
  const selectionMode = actionable
    ? (selectedOptional as ReadonlySet<string>)
    : ("all" as const);
  const subtotal = quoteSubtotalCents(displayQuote, selectionMode);
  const tax = quoteTaxCents(displayQuote, selectionMode);
  const total = quoteTotalCents(displayQuote, selectionMode);
  const optionals = quoteOptionalServices(displayQuote);

  function toggleOptional(serviceId: string) {
    setSelectedOptional((prev) => {
      const next = new Set(prev);
      if (next.has(serviceId)) next.delete(serviceId);
      else next.add(serviceId);
      return next;
    });
  }

  function selectedServiceIds(): string[] {
    const ids = current.services
      .filter((service) => !service.optional || selectedOptional.has(service.id))
      .filter((service) => !hasTiers || service.tier == null || service.tier === chosenTier)
      .map((service) => service.id);
    return ids;
  }

  function respond(accept: boolean) {
    setReplyError(null);
    startTransition(() => {
      void fetch(`/api/c/${encodeURIComponent(token)}/respond`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          accept,
          selectedServiceIds: accept ? selectedServiceIds() : null,
          expectedVersion: current.version ?? null,
        }),
      })
        .then(async (response) => {
          const json = (await response.json().catch(() => null)) as {
            ok?: boolean;
            reason?: string;
            message?: string;
            error?: string;
            view?: CustomerLinkView;
          } | null;
          if (json?.reason === "quote_changed") {
            setReplyError("This quote changed. Please review it again.");
            if (json.view) onView(json.view);
            else await onReload();
            return;
          }
          if (response.status === 429) {
            setReplyError("Too many tries. Please wait a few minutes and try again.");
            return;
          }
          if (!response.ok || !json?.ok) {
            setReplyError(
              json?.message || json?.error || "Could not save your answer. Please try again.",
            );
            if (json?.view) onView(json.view);
            return;
          }
          if (json.view) onView(json.view);
          else await onReload();
        })
        .catch(() => {
          setReplyError("Could not save your answer. Please try again.");
        });
    });
  }

  return (
    <main className="portal-detail portal-print-root">
      <section className="portal-panel portal-panel-dense portal-doc">
        <ShopHead shop={shop} />
        <div className="portal-detail-head">
          <h2>
            {isChangeOrder(current)
              ? `Change order #${current.changeOrderNumber ?? ""} for ${quote.jobTitle || "job"}`
              : formatQuoteNumber(current.number)}
          </h2>
          <span className={`portal-badge status-${status}`}>
            {quoteStatusLabel(status)}
          </span>
        </div>
        <dl className="portal-doc-meta">
          {current.validUntil ? (
            <div>
              <dt>Valid until</dt>
              <dd>{formatQuoteDate(current.validUntil)}</dd>
            </div>
          ) : null}
          {current.depositCents > 0 ? (
            <div>
              <dt>Deposit due</dt>
              <dd>{formatMoney(current.depositCents)}</dd>
            </div>
          ) : null}
          <div>
            <dt>Tax</dt>
            <dd>{formatTaxRate(current.taxRateBps)}</dd>
          </div>
        </dl>
        {status === "accepted" && current.acceptedAt ? (
          <p className="portal-approved-on">
            Approved on {formatApprovalDate(current.acceptedAt)}
          </p>
        ) : null}
        {current.customerMessage ? (
          <div className="portal-notes">
            <h3>Message</h3>
            <p>{current.customerMessage}</p>
          </div>
        ) : null}
        {hasTiers && actionable ? (
          <div className="portal-tier-picker" role="radiogroup" aria-label="Package">
            <p className="portal-optional-hint">
              Pick {packageList(offeredTiers)} — totals update before you approve.
            </p>
            <div className="portal-tier-options">
              {offeredTiers.map((tier) => {
                const tierTotal = quoteApprovalTotalCents(current, {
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
            <dt>Tax ({formatTaxRate(current.taxRateBps)})</dt>
            <dd>{formatMoney(tax)}</dd>
          </div>
          <div className="is-strong">
            <dt>Total</dt>
            <dd>{formatMoney(total)}</dd>
          </div>
          {isChangeOrder(current) && quote.jobPriceCents != null ? (
            <div className="is-strong">
              <dt>New job total</dt>
              <dd>
                {formatMoney(
                  quote.jobPriceCents +
                    (status === "accepted" || status === "declined"
                      ? 0
                      : changeOrderTotalCents(current)),
                )}
              </dd>
            </div>
          ) : null}
        </dl>
        {current.terms ? <p className="portal-terms">{current.terms}</p> : null}
        {actionable || replyError ? (
          <div className="portal-actions portal-actions-sticky no-print">
            {replyError ? (
              <p className="form-error portal-reply-error" role="alert">
                {replyError}
              </p>
            ) : null}
            {actionable ? (
              <>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={pending}
                  onClick={() => respond(true)}
                >
                  Approve
                </button>
                <button
                  type="button"
                  className="btn btn-ghost"
                  disabled={pending}
                  onClick={() => respond(false)}
                >
                  Decline
                </button>
              </>
            ) : null}
          </div>
        ) : null}
      </section>
    </main>
  );
}

function PublicInvoice({
  shop,
  invoice,
}: {
  shop: CustomerLinkShop;
  invoice: CustomerLinkInvoice;
}) {
  const current = asInvoice(invoice);
  const status = effectiveStatus(current);
  const balance = invoiceBalanceCents(current);
  const payable = (status === "sent" || status === "overdue") && balance > 0;
  const showDue = status === "overdue" || shop.showOverdueToCustomers;
  return (
    <main className="portal-detail portal-print-root">
      <section className="portal-panel portal-panel-dense portal-doc">
        <ShopHead shop={shop} />
        <div className="portal-detail-head">
          <h2>{formatInvoiceNumber(current.number)}</h2>
          <span className={`portal-badge status-${status}`}>
            {statusLabel(status)}
          </span>
        </div>
        <p className="portal-meta">
          Issued {formatInvoiceDate(current.issueDate)}
          {showDue ? ` · Due ${formatInvoiceDate(current.dueDate)}` : ""}
          {invoice.siteAddress ? ` · ${invoice.siteAddress}` : ""}
        </p>
        <ul className="portal-lines portal-lines-dense">
          {current.lineItems.map((line) =>
            line.heading ? (
              <li key={line.id}>
                <strong>{line.description}</strong>
              </li>
            ) : (
              <li key={line.id}>
                <span>
                  {line.description}
                  {line.quantity !== 1 ? ` · qty ${line.quantity}` : ""}
                </span>
                <strong>{formatMoney(lineSubtotalCents(line))}</strong>
              </li>
            ),
          )}
        </ul>
        <dl className="portal-totals">
          <div>
            <dt>Subtotal</dt>
            <dd>{formatMoney(invoiceSubtotalCents(current))}</dd>
          </div>
          <div>
            <dt>Tax ({formatTaxRate(current.taxRateBps)})</dt>
            <dd>{formatMoney(invoiceTaxCents(current))}</dd>
          </div>
          {status !== "paid" && invoice.amountPaidCents > 0 ? (
            <div>
              <dt>Paid so far</dt>
              <dd>{formatMoney(invoice.amountPaidCents)}</dd>
            </div>
          ) : null}
          {status !== "paid" && invoice.creditAppliedCents > 0 ? (
            <div>
              <dt>Credits applied</dt>
              <dd>{formatMoney(invoice.creditAppliedCents)}</dd>
            </div>
          ) : null}
          <div className="is-strong">
            <dt>Amount due now</dt>
            <dd>
              {status === "paid"
                ? formatMoney(0)
                : formatMoney(Math.max(0, balance))}
            </dd>
          </div>
        </dl>
        {invoiceRetentionHeldCents(current) > 0 ? (
          <p className="portal-terms">
            {retentionDueNowNote(invoiceRetentionHeldCents(current), formatMoney)}
          </p>
        ) : null}
        {status === "paid" ? (
          <div className="portal-receipt">
            Paid {formatMoney(invoiceTotalCents(current))}
            {current.paidAt
              ? ` on ${new Date(current.paidAt).toLocaleDateString()}`
              : ""}
            {current.paymentMethod
              ? ` · ${paymentMethodLabel(current.paymentMethod as PaymentMethod)}`
              : ""}
          </div>
        ) : null}
        {current.memo ? <p className="portal-terms">{current.memo}</p> : null}
      </section>
      {invoice.credits.length > 0 ? (
        <section className="portal-card">
          <h2>Credits</h2>
          <ul>
            {invoice.credits.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </section>
      ) : null}
      {payable ? (
        <section className="portal-panel portal-panel-dense portal-pay no-print">
          <h3>How to pay</h3>
          {invoice.payUrl ? (
            <p>
              <a
                href={invoice.payUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-primary"
              >
                Pay online
              </a>
            </p>
          ) : null}
          <p className="portal-lead">
            {invoice.payUrl
              ? "Opens a secure QuickBooks payment page. Questions? Contact "
              : "Online card pay is not set up for this business yet. Contact "}
            {shop.name || "us"}
            {shop.phone ? ` at ${shop.phone}` : ""}
            {shop.email ? `${shop.phone ? " or " : " at "}${shop.email}` : ""}.
          </p>
        </section>
      ) : null}
    </main>
  );
}

function PublicJob({ shop, job }: { shop: CustomerLinkShop; job: CustomerLinkJob }) {
  const reports = job.reports || [];
  const newest = reports[0];
  const showStatus = !(reports.length > 0 && job.status !== "done");
  const address = job.siteAddress || job.address;
  return (
    <main className="portal-detail">
      <section className="portal-panel">
        <ShopHead shop={shop} />
        <div className="portal-detail-head">
          <h2>{job.title?.trim() || job.service?.trim() || "Visit"}</h2>
          {showStatus ? (
            <span className={`portal-badge status-${job.status}`}>
              {job.status.replaceAll("_", " ")}
            </span>
          ) : null}
        </div>
        <p className="portal-meta">
          {newest ? `${newest.date} · ${newest.startTime}` : ""}
          {address ? `${newest ? " · " : ""}${address}` : ""}
        </p>
        {job.service ? <p>{job.service}</p> : null}
        {reports.map((report) => {
          const reportNotes = report.notes.trim();
          const afterPhotos = report.afterPhotos || [];
          return (
            <div key={report.visitNumber} className="portal-notes portal-service-report">
              <h3>Service report</h3>
              {reports.length > 1 || job.status !== "done" ? (
                <p className="portal-meta">
                  Visit {report.visitNumber} · {report.date}
                </p>
              ) : null}
              {reportNotes ? (
                <p className="pre-wrap">{reportNotes}</p>
              ) : (
                <p className="field-hint">Photos from your visit.</p>
              )}
              {afterPhotos.length > 0 ? (
                <ul className="portal-report-photos">
                  {afterPhotos.map((photo) => (
                    <li key={photo.id}>
                      {photo.url ? (
                        <a href={photo.url} target="_blank" rel="noreferrer">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={photo.url} alt={photo.label} />
                        </a>
                      ) : (
                        <span className="portal-report-photo-label">{photo.label}</span>
                      )}
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          );
        })}
      </section>
    </main>
  );
}
