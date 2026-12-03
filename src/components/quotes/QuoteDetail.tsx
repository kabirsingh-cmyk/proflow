"use client";

import Link from "next/link";
import {
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  useTransition,
} from "react";
import {
  displayName,
  getCustomersSnapshot,
  getServerCustomersSnapshot,
  siteAddress,
  siteLabel,
  siteTitle,
  subscribeCustomers,
} from "@/lib/customers";
import {
  appendActivity,
  createServiceId,
  customerFirstName,
  effectiveStatus,
  emptyService,
  formatActivityAt,
  formatMoney,
  formatQuoteDate,
  formatQuoteNumber,
  markQuoteAccepted,
  markQuoteDeclined,
  markQuoteSent,
  markQuoteVoid,
  moneyInputValue,
  parseMoneyInput,
  quoteSubtotalCents,
  quoteTaxCents,
  quoteTotalCents,
  serviceSubtotalCents,
  statusLabel,
  getQuotesSnapshot,
  getServerQuotesSnapshot,
  subscribeQuotes,
  upsertQuote,
  type Quote,
  type QuoteService,
} from "@/lib/quotes";

export function QuoteDetail({ quoteId }: { quoteId: string }) {
  const quoteState = useSyncExternalStore(
    subscribeQuotes,
    getQuotesSnapshot,
    getServerQuotesSnapshot,
  );
  const customerState = useSyncExternalStore(
    subscribeCustomers,
    getCustomersSnapshot,
    getServerCustomersSnapshot,
  );

  const quote = useMemo(
    () => quoteState.quotes.find((item) => item.id === quoteId) ?? null,
    [quoteState.quotes, quoteId],
  );
  const customer = useMemo(
    () =>
      quote
        ? (customerState.customers.find(
            (item) => item.id === quote.customerId,
          ) ?? null)
        : null,
    [customerState.customers, quote],
  );
  const site = useMemo(
    () =>
      customer && quote?.siteId
        ? (customer.sites.find((item) => item.id === quote.siteId) ?? null)
        : null,
    [customer, quote],
  );

  const [editing, setEditing] = useState(false);
  const [showTerms, setShowTerms] = useState(false);
  const [messageOpen, setMessageOpen] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const [isPending, startTransition] = useTransition();

  if (!quote) {
    return (
      <div className="profile-page settings-page is-ready">
        <section className="panel settings-panel empty-state">
          <h2>Quote not found</h2>
          <p className="body-copy">
            It may have been removed from this workspace.
          </p>
          <Link href="/quotes" className="btn btn-primary">
            Back to quotes
          </Link>
        </section>
      </div>
    );
  }

  const current = quote;
  const status = effectiveStatus(current);
  const firstName = customerFirstName(customer);
  const subtotal = quoteSubtotalCents(current);
  const tax = quoteTaxCents(current);
  const total = quoteTotalCents(current);
  const locked = status === "accepted" || status === "void";

  function flash(message: string) {
    if (toastTimerRef.current != null) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToast(message);
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 2400);
  }

  function save(next: Quote, message?: string) {
    startTransition(() => {
      upsertQuote({ ...next, updatedAt: new Date().toISOString() });
      if (message) flash(message);
    });
  }

  function patch(partial: Partial<Quote>, message?: string) {
    save({ ...current, ...partial }, message);
  }

  function updateService(
    serviceId: string,
    partial: Partial<QuoteService>,
  ) {
    patch({
      services: current.services.map((service) =>
        service.id === serviceId ? { ...service, ...partial } : service,
      ),
    });
  }

  function addService() {
    const next = emptyService({
      id: createServiceId(),
      name: "Service",
    });
    save(
      appendActivity(
        { ...current, services: [...current.services, next] },
        "Added service",
      ),
      "Service added",
    );
    setEditing(true);
  }

  function removeService(serviceId: string) {
    patch({
      services: current.services.filter((service) => service.id !== serviceId),
    });
  }

  function runAction(
    action: "send" | "accept" | "decline" | "void" | "job",
  ) {
    startTransition(() => {
      if (action === "job") {
        flash("Convert to job stub — schedule wizard wiring next.");
        return;
      }
      let next = current;
      if (action === "send") {
        next = markQuoteSent(current);
        flash(
          customer?.deliveryPreference === "email"
            ? `Marked sent (email stub → ${customer.email || "no email"})`
            : `Marked sent (text stub → ${customer?.phone || "no phone"})`,
        );
      } else if (action === "accept") {
        next = markQuoteAccepted(current);
        flash("Quote accepted");
      } else if (action === "decline") {
        next = markQuoteDeclined(current);
        flash("Quote declined");
      } else {
        next = markQuoteVoid(current);
        flash("Quote voided");
      }
      upsertQuote(next);
    });
  }

  return (
    <div className="profile-page settings-page is-ready">
      {toast ? <div className="toast">{toast}</div> : null}

      <section className="hero-band">
        <div>
          <p className="section-kicker">
            <Link href="/quotes" className="text-link">
              Quotes
            </Link>
          </p>
          <h1 className="page-title customer-title">
            {current.title || "New quote"}{" "}
            <span className={`status-badge status-quote-${status}`}>
              {statusLabel(status)}
            </span>
          </h1>
          <p className="page-lede">
            {formatQuoteNumber(current.number)}
            {customer ? (
              <>
                {" · "}
                <Link href={`/customers/${customer.id}`} className="text-link">
                  {displayName(customer)}
                </Link>
              </>
            ) : (
              " · Customer missing"
            )}
            {site ? ` · ${siteTitle(site)}` : ""}
          </p>
        </div>
        <div className="hero-actions">
          {!locked ? (
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => setEditing((value) => !value)}
            >
              {editing ? "Done editing" : "Edit"}
            </button>
          ) : null}
          {status === "draft" ? (
            <button
              type="button"
              className="btn btn-primary"
              disabled={isPending || current.services.length === 0}
              onClick={() => runAction("send")}
            >
              Send quote
            </button>
          ) : null}
          {status === "sent" || status === "expired" ? (
            <>
              <button
                type="button"
                className="btn btn-ghost"
                disabled={isPending}
                onClick={() => runAction("send")}
              >
                Resend
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={isPending}
                onClick={() => runAction("accept")}
              >
                Mark accepted
              </button>
            </>
          ) : null}
          {status === "accepted" ? (
            <button
              type="button"
              className="btn btn-primary"
              disabled={isPending}
              onClick={() => runAction("job")}
            >
              Convert to job
            </button>
          ) : null}
        </div>
      </section>

      <section className="summary-grid summary-grid-dense quote-summary-strip">
        <div className="panel settings-panel">
          <p className="field-label">Total</p>
          <p className="summary-value">{formatMoney(total)}</p>
        </div>
        <div className="panel settings-panel">
          <p className="field-label">Deposit</p>
          <p className="summary-value">
            {formatMoney(current.depositCents)}
          </p>
        </div>
        <div className="panel settings-panel">
          <p className="field-label">Valid until</p>
          <p className="summary-value">
            {current.validUntil
              ? formatQuoteDate(current.validUntil)
              : "—"}
          </p>
        </div>
        <div className="panel settings-panel">
          <p className="field-label">Services</p>
          <p className="summary-value">{current.services.length}</p>
        </div>
      </section>

      <div className="quote-detail-grid">
        <section className="panel settings-panel quote-party-card">
          <div className="quote-party-head">
            <div>
              <p className="field-label">Customer & property</p>
              <p className="summary-value">
                {customer ? displayName(customer) : "Missing customer"}
              </p>
            </div>
            {customer ? (
              <Link
                href={`/customers/${customer.id}`}
                className="btn btn-ghost btn-tiny"
              >
                Open
              </Link>
            ) : null}
          </div>
          {site ? (
            <p className="body-copy quote-site-line">
              <strong>{siteTitle(site)}</strong>
              <span>{siteAddress(site) || siteLabel(site)}</span>
            </p>
          ) : (
            <p className="form-error">No property on this quote.</p>
          )}
          {customer ? (
            <div className="quote-contact-row">
              <span>{customer.phone || "No phone"}</span>
              <span>{customer.email || "No email"}</span>
            </div>
          ) : null}
        </section>

        <section className="panel settings-panel">
          <div className="quote-section-head">
            <h2 className="panel-title">
              {current.services.length === 0
                ? "No services yet"
                : `Services (${current.services.length})`}
            </h2>
            {!locked ? (
              <button
                type="button"
                className="text-link"
                onClick={addService}
              >
                +{" "}
                {current.services.length === 0
                  ? "Add your first service"
                  : "Add service"}
              </button>
            ) : null}
          </div>
          {current.services.length === 0 ? (
            <p className="field-hint">
              Add what you&apos;re quoting for. Each service keeps its own
              price, schedule note, and extras — denser than a single lump sum.
            </p>
          ) : (
            <ul className="quote-service-list">
              {current.services.map((service) => (
                <li key={service.id} className="quote-service-card">
                  {editing && !locked ? (
                    <div className="quote-service-editor">
                      <label className="field">
                        <span className="field-label">Name</span>
                        <input
                          className="field-control"
                          value={service.name}
                          onChange={(event) =>
                            updateService(service.id, {
                              name: event.target.value,
                            })
                          }
                        />
                      </label>
                      <label className="field">
                        <span className="field-label">Description</span>
                        <textarea
                          className="field-control"
                          rows={2}
                          value={service.description}
                          onChange={(event) =>
                            updateService(service.id, {
                              description: event.target.value,
                            })
                          }
                        />
                      </label>
                      <div className="quote-service-math">
                        <label className="field">
                          <span className="field-label">Qty</span>
                          <input
                            className="field-control"
                            type="number"
                            min={0}
                            step={1}
                            value={service.quantity}
                            onChange={(event) =>
                              updateService(service.id, {
                                quantity: Number(event.target.value) || 0,
                              })
                            }
                          />
                        </label>
                        <label className="field">
                          <span className="field-label">Unit ($)</span>
                          <input
                            className="field-control"
                            value={moneyInputValue(service.unitCents)}
                            onChange={(event) =>
                              updateService(service.id, {
                                unitCents: parseMoneyInput(event.target.value),
                              })
                            }
                          />
                        </label>
                        <div className="field">
                          <span className="field-label">Line</span>
                          <p className="summary-value summary-value-sm">
                            {formatMoney(serviceSubtotalCents(service))}
                          </p>
                        </div>
                      </div>
                      <label className="field">
                        <span className="field-label">Schedule / visit note</span>
                        <input
                          className="field-control"
                          value={service.scheduleNote}
                          placeholder="e.g. 2-day window · morning starts"
                          onChange={(event) =>
                            updateService(service.id, {
                              scheduleNote: event.target.value,
                            })
                          }
                        />
                      </label>
                      <button
                        type="button"
                        className="btn btn-ghost btn-tiny"
                        onClick={() => removeService(service.id)}
                      >
                        Remove service
                      </button>
                    </div>
                  ) : (
                    <>
                      <div className="quote-service-top">
                        <strong>{service.name || "Untitled service"}</strong>
                        <span>{formatMoney(serviceSubtotalCents(service))}</span>
                      </div>
                      {service.description ? (
                        <p className="body-copy">{service.description}</p>
                      ) : null}
                      <p className="quote-service-meta">
                        Qty {service.quantity} ·{" "}
                        {formatMoney(service.unitCents)} each
                        {service.scheduleNote
                          ? ` · ${service.scheduleNote}`
                          : ""}
                      </p>
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}

          <div className="invoice-totals quote-totals">
            <div>
              <dt>Subtotal</dt>
              <dd>{formatMoney(subtotal)}</dd>
            </div>
            <div>
              <dt>Tax</dt>
              <dd>{formatMoney(tax)}</dd>
            </div>
            <div className="invoice-totals-grand">
              <dt>Total</dt>
              <dd>{formatMoney(total)}</dd>
            </div>
          </div>
        </section>
      </div>

      <div className="quote-extra-grid">
        <section className="panel settings-panel">
          <div className="quote-section-head">
            <h2 className="panel-title">Customer message</h2>
            {!messageOpen && !current.customerMessage && !locked ? (
              <button
                type="button"
                className="text-link"
                onClick={() => setMessageOpen(true)}
              >
                + Add a message for {firstName}
              </button>
            ) : null}
          </div>
          {messageOpen || current.customerMessage || editing ? (
            <label className="field">
              <span className="field-label">Shown on the quote</span>
              <textarea
                className="field-control"
                rows={3}
                disabled={locked}
                value={current.customerMessage}
                placeholder={`Add a message for ${firstName}`}
                onChange={(event) =>
                  patch({ customerMessage: event.target.value })
                }
              />
            </label>
          ) : (
            <p className="field-hint">No customer-facing message yet.</p>
          )}
        </section>

        <section className="panel settings-panel">
          <div className="quote-section-head">
            <h2 className="panel-title">Private notes</h2>
            {!notesOpen && !current.privateNotes && !locked ? (
              <button
                type="button"
                className="text-link"
                onClick={() => setNotesOpen(true)}
              >
                + Add private notes
              </button>
            ) : null}
          </div>
          {notesOpen || current.privateNotes || editing ? (
            <label className="field">
              <span className="field-label">Internal only</span>
              <textarea
                className="field-control"
                rows={3}
                disabled={locked}
                value={current.privateNotes}
                placeholder="Crew constraints, deposit expectations…"
                onChange={(event) =>
                  patch({ privateNotes: event.target.value })
                }
              />
            </label>
          ) : (
            <p className="field-hint">No private notes.</p>
          )}
        </section>
      </div>

      <section className="panel settings-panel quote-meta-panel">
        <div className="quote-meta-row">
          <div>
            <p className="field-label">Terms</p>
            <button
              type="button"
              className="text-link"
              onClick={() => setShowTerms((value) => !value)}
            >
              {showTerms ? "Hide" : "Show"}
            </button>
          </div>
          {editing && !locked ? (
            <div className="quote-meta-edit">
              <label className="field">
                <span className="field-label">Valid until</span>
                <input
                  className="field-control"
                  type="date"
                  value={current.validUntil ?? ""}
                  onChange={(event) =>
                    patch({ validUntil: event.target.value || null })
                  }
                />
              </label>
              <label className="field">
                <span className="field-label">Deposit ($)</span>
                <input
                  className="field-control"
                  value={moneyInputValue(current.depositCents)}
                  onChange={(event) =>
                    patch({
                      depositCents: parseMoneyInput(event.target.value),
                    })
                  }
                />
              </label>
              <label className="field">
                <span className="field-label">Title</span>
                <input
                  className="field-control"
                  value={current.title}
                  onChange={(event) => patch({ title: event.target.value })}
                />
              </label>
            </div>
          ) : null}
        </div>
        {showTerms ? (
          editing && !locked ? (
            <label className="field">
              <span className="field-label">Quote terms</span>
              <textarea
                className="field-control"
                rows={4}
                value={current.terms}
                onChange={(event) => patch({ terms: event.target.value })}
              />
            </label>
          ) : (
            <p className="body-copy quote-terms-copy">{current.terms}</p>
          )
        ) : null}
      </section>

      <section className="panel settings-panel">
        <h2 className="panel-title">Activity</h2>
        <ul className="quote-activity-list">
          {[...current.activity].reverse().map((entry) => (
            <li key={entry.id}>
              <strong>{entry.label}</strong>
              <span>{formatActivityAt(entry.at)}</span>
            </li>
          ))}
        </ul>
        {!locked && status !== "draft" ? (
          <div className="panel-actions form-actions">
            {status === "sent" || status === "expired" ? (
              <button
                type="button"
                className="btn btn-ghost"
                disabled={isPending}
                onClick={() => runAction("decline")}
              >
                Mark declined
              </button>
            ) : null}
            <button
              type="button"
              className="btn btn-ghost"
              disabled={isPending}
              onClick={() => runAction("void")}
            >
              Void quote
            </button>
          </div>
        ) : null}
        {status === "draft" ? (
          <div className="panel-actions form-actions">
            <button
              type="button"
              className="btn btn-ghost"
              disabled={isPending}
              onClick={() => runAction("void")}
            >
              Void draft
            </button>
          </div>
        ) : null}
      </section>
    </div>
  );
}
