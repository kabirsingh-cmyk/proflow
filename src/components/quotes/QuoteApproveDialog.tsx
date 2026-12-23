"use client";

import { useEffect, useMemo, useState } from "react";
import { isDialogEscapeKey } from "@/lib/dialog-escape";
import {
  formatMoney,
  quoteApprovalTotalCents,
  quoteHasTiers,
  quoteOptionalServices,
  QUOTE_APPROVAL_METHOD_LABELS,
  QUOTE_APPROVAL_METHODS,
  QUOTE_TIER_LABELS,
  QUOTE_TIERS,
  servicesForTier,
  serviceSubtotalCents,
  type Quote,
  type QuoteApprovalMethod,
  type QuoteTier,
} from "@/lib/quotes";

export type QuoteApproveDialogValues = {
  method: QuoteApprovalMethod;
  approvedByName: string;
  note: string;
  selectedTier: QuoteTier | null;
  selectedOptionalIds: string[];
  agreedTotalCents: number;
};

export function QuoteApproveDialog({
  quote,
  customerName,
  pending,
  onClose,
  onApprove,
}: {
  quote: Quote;
  customerName: string;
  pending: boolean;
  onClose: () => void;
  onApprove: (values: QuoteApproveDialogValues) => void;
}) {
  const hasTiers = quoteHasTiers(quote);
  const availableTiers = QUOTE_TIERS.filter((tier) =>
    quote.services.some((service) => service.tier === tier),
  );
  const [method, setMethod] = useState<QuoteApprovalMethod | null>(null);
  const [approvedByName, setApprovedByName] = useState(customerName);
  const [note, setNote] = useState("");
  const [selectedTier, setSelectedTier] = useState<QuoteTier | null>(
    hasTiers ? (availableTiers.includes("better") ? "better" : availableTiers[0] ?? null) : null,
  );
  const [selectedOptional, setSelectedOptional] = useState<Set<string>>(
    () => new Set(),
  );
  const [agreed, setAgreed] = useState(false);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!isDialogEscapeKey(event)) return;
      event.preventDefault();
      onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const displayQuote = useMemo(() => {
    if (hasTiers && selectedTier) {
      return { ...quote, services: servicesForTier(quote, selectedTier) };
    }
    return quote;
  }, [hasTiers, quote, selectedTier]);
  const optionals = quoteOptionalServices(displayQuote);
  const total = quoteApprovalTotalCents(quote, {
    selectedTier,
    selectedOptionalIds: selectedOptional,
  });

  const canApprove =
    Boolean(method) &&
    approvedByName.trim().length > 0 &&
    (!hasTiers || Boolean(selectedTier)) &&
    agreed &&
    !pending;

  function toggleOptional(serviceId: string) {
    setAgreed(false);
    setSelectedOptional((prev) => {
      const next = new Set(prev);
      if (next.has(serviceId)) next.delete(serviceId);
      else next.add(serviceId);
      return next;
    });
  }

  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <div
        className="modal-sheet modal-sheet-wide quote-approve-sheet"
        role="dialog"
        aria-labelledby="quote-approve-title"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="modal-head">
          <div>
            <h2 id="quote-approve-title" className="panel-title">
              Approve for customer
            </h2>
            <p className="field-hint">
              Record a yes the customer gave by phone, in person, or another
              channel. Same package and optional-line choices as the portal.
            </p>
          </div>
          <button type="button" className="btn btn-ghost btn-tiny" onClick={onClose}>
            Close
          </button>
        </header>

        <div className="modal-form">
          <fieldset className="quote-approve-methods">
            <legend className="field-label">How the customer approved</legend>
            <div className="chip-row" role="radiogroup" aria-label="How the customer approved">
              {QUOTE_APPROVAL_METHODS.map((item) => (
                <button
                  key={item}
                  type="button"
                  role="radio"
                  aria-checked={method === item}
                  className={`chip${method === item ? " is-selected" : ""}`}
                  onClick={() => setMethod(item)}
                >
                  {QUOTE_APPROVAL_METHOD_LABELS[item]}
                </button>
              ))}
            </div>
          </fieldset>

          <label className="field">
            <span className="field-label">Who approved</span>
            <input
              className="field-control"
              value={approvedByName}
              onChange={(event) => setApprovedByName(event.target.value)}
              autoComplete="name"
            />
          </label>

          <label className="field">
            <span className="field-label">Note (optional)</span>
            <textarea
              className="field-control"
              rows={2}
              value={note}
              placeholder="Anything the crew should know"
              onChange={(event) => setNote(event.target.value)}
            />
          </label>

          {hasTiers ? (
            <div className="portal-tier-picker" role="radiogroup" aria-label="Package">
              <p className="field-label">Package</p>
              <p className="field-hint">
                Pick Good, Better, or Best — totals update before you approve.
              </p>
              <div className="portal-tier-options">
                {availableTiers.map((tier) => (
                  <label
                    key={tier}
                    className={`portal-tier-option${
                      selectedTier === tier ? " is-selected" : ""
                    }`}
                  >
                    <input
                      type="radio"
                      name="office-quote-tier"
                      checked={selectedTier === tier}
                      onChange={() => {
                        setSelectedTier(tier);
                        setAgreed(false);
                      }}
                    />
                    <span>
                      <strong>{QUOTE_TIER_LABELS[tier]}</strong>
                      <span>
                        {formatMoney(
                          quoteApprovalTotalCents(quote, {
                            selectedTier: tier,
                            selectedOptionalIds: selectedOptional,
                          }),
                        )}
                      </span>
                    </span>
                  </label>
                ))}
              </div>
            </div>
          ) : null}

          {optionals.length > 0 ? (
            <div className="quote-approve-optionals">
              <p className="field-label">Optional lines</p>
              <p className="field-hint">
                Required lines always stay. Check optional lines the customer
                included.
              </p>
              <ul className="quote-approve-optional-list">
                {optionals.map((service) => (
                  <li key={service.id}>
                    <label className="portal-optional-toggle">
                      <input
                        type="checkbox"
                        checked={selectedOptional.has(service.id)}
                        onChange={() => toggleOptional(service.id)}
                      />
                      <span>
                        <strong>{service.name || "Optional line"}</strong>
                        <span>{formatMoney(serviceSubtotalCents(service))}</span>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          <label className="quote-approve-agree">
            <input
              type="checkbox"
              checked={agreed}
              onChange={(event) => setAgreed(event.target.checked)}
            />
            <span>Customer agreed to this total: {formatMoney(total)}</span>
          </label>

          <div className="panel-actions form-actions">
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={!canApprove}
              onClick={() => {
                if (!method) return;
                onApprove({
                  method,
                  approvedByName: approvedByName.trim(),
                  note: note.trim(),
                  selectedTier,
                  selectedOptionalIds: [...selectedOptional],
                  agreedTotalCents: total,
                });
              }}
            >
              {pending ? "Approving…" : "Approve"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
