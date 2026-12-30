"use client";

import Link from "next/link";
import { useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { RequestReference } from "@/components/requests/RequestReference";
import { SiteEditorDialog } from "@/components/customers/SiteEditorDialog";
import { SitePickerList } from "@/components/customers/SitePickerList";
import {
  displayName,
  getCustomersSnapshot,
  getServerCustomersSnapshot,
  primarySite,
  siteAddress,
  siteLabel,
  siteTitle,
  subscribeCustomers,
  upsertCustomer,
  type Customer,
  type Site,
} from "@/lib/customers";
import { createDraftQuote, upsertQuote } from "@/lib/quotes";
import {
  convertRequestToQuote,
  getRequest,
  requestAlreadyConverted,
  requestPrivateNote,
  getRequestsSnapshot,
  getServerRequestsSnapshot,
  subscribeRequests,
} from "@/lib/requests";

const STEPS = ["Customer", "Property"] as const;

export function QuoteWizard() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const requestId = searchParams.get("requestId");
  const customersState = useSyncExternalStore(
    subscribeCustomers,
    getCustomersSnapshot,
    getServerCustomersSnapshot,
  );
  useSyncExternalStore(
    subscribeRequests,
    getRequestsSnapshot,
    getServerRequestsSnapshot,
  );
  const hydrated = useSyncExternalStore(
    () => () => undefined,
    () => true,
    () => false,
  );

  const sourceRequest = requestId ? getRequest(requestId) : undefined;
  const [step, setStep] = useState(sourceRequest ? 1 : 0);
  const [customerQuery, setCustomerQuery] = useState("");
  const [customerId, setCustomerId] = useState<string | null>(
    sourceRequest?.customerId || null,
  );
  const [siteId, setSiteId] = useState<string | null>(sourceRequest?.siteId || null);
  const [appliedRequestId, setAppliedRequestId] = useState(
    sourceRequest ? requestId : null,
  );
  if (requestId && sourceRequest && appliedRequestId !== requestId) {
    setAppliedRequestId(requestId);
    setCustomerId(sourceRequest.customerId);
    setSiteId(sourceRequest.siteId || null);
    setStep(1);
  }
  const [siteDialogOpen, setSiteDialogOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const createdRef = useRef(false);

  const customers = useMemo(
    () =>
      customersState.customers
        .filter((customer) => !customer.archived)
        .sort((a, b) => displayName(a).localeCompare(displayName(b))),
    [customersState.customers],
  );

  const filteredCustomers = useMemo(() => {
    const q = customerQuery.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter((customer) => {
      const hay = [
        displayName(customer),
        customer.phone,
        customer.email,
        ...customer.sites.map((site) => siteLabel(site)),
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [customers, customerQuery]);

  const selectedCustomer: Customer | undefined = customers.find(
    (customer) => customer.id === customerId,
  );

  function pickCustomer(id: string) {
    setCustomerId(id);
    const customer = customers.find((item) => item.id === id);
    setSiteId(primarySite(customer?.sites ?? [])?.id || null);
    setError(null);
    setStep(1);
  }

  function openDraft(nextSiteId: string) {
    if (createdRef.current) return;
    if (!customerId) {
      setError("Pick a customer first.");
      return;
    }
    createdRef.current = true;
    setSaving(true);
    const draft = createDraftQuote({
      customerId,
      siteId: nextSiteId,
    });
    const request = requestId ? getRequest(requestId) : undefined;
    if (request && !requestAlreadyConverted(request)) {
      upsertQuote({
        ...draft,
        title: request.title || draft.title,
        privateNotes: requestPrivateNote(request),
      });
      convertRequestToQuote(request, draft.id);
    }
    setSaving(false);
    router.push(`/quotes/${draft.id}`);
  }

  function saveNewSite(site: Site) {
    if (!selectedCustomer) return;
    const sites = [...selectedCustomer.sites, site];
    upsertCustomer({
      ...selectedCustomer,
      sites,
      updatedAt: new Date().toISOString(),
    });
    setSiteId(site.id);
    setSiteDialogOpen(false);
    setError(null);
    openDraft(site.id);
  }

  if (sourceRequest && requestAlreadyConverted(sourceRequest)) {
    const href = sourceRequest.quoteId
      ? `/quotes/${sourceRequest.quoteId}`
      : sourceRequest.jobId
        ? `/jobs/${sourceRequest.jobId}`
        : `/requests/${sourceRequest.id}`;
    return (
      <div className="profile-page settings-page">
        <p>
          This request is already converted or archived.{" "}
          <Link href={href} className="text-link">
            {sourceRequest.quoteId
              ? "Open the quote"
              : sourceRequest.jobId
                ? "Open the job"
                : "Open the request"}
          </Link>
        </p>
      </div>
    );
  }

  return (
    <div className={`profile-page settings-page${hydrated ? " is-ready" : ""}`}>
      <section className="hero-band">
        <div>
          <h1 className="page-title">New quote</h1>
        </div>
        <div className="hero-actions">
          <Link href="/sales?type=quotes&layout=list" className="btn btn-ghost">
            Quotes
          </Link>
          <Link href="/jobs?view=day" className="btn btn-ghost">
            Cancel
          </Link>
        </div>
      </section>

      <div className="wizard-steps" role="list">
        {STEPS.map((label, index) => (
          <button
            key={label}
            type="button"
            className={`wizard-step${index === step ? " is-active" : ""}${index < step ? " is-done" : ""}`}
            onClick={() => index <= step && setStep(index)}
          >
            <span>{index + 1}</span>
            {label}
          </button>
        ))}
      </div>

      <section className="panel settings-panel job-form">
        {step === 0 ? (
          <>
            <div className="quote-step-head">
              <h2 className="panel-title">Who&apos;s this for?</h2>
              <Link href="/customers/new" className="btn btn-ghost btn-tiny">
                + New customer
              </Link>
            </div>
            <p className="field-hint">
              Quotes lock to a customer + site — same book as jobs and
              assessments.
            </p>
            <label className="field">
              <span className="field-label">Search customers</span>
              <input
                className="field-control"
                value={customerQuery}
                placeholder="Name, email, phone, or address"
                onChange={(event) => setCustomerQuery(event.target.value)}
              />
            </label>
            {filteredCustomers.length === 0 ? (
              <div className="empty-inline">
                <p className="body-copy">
                  No customers match. Add one, then come back to send a quote.
                </p>
                <Link href="/customers/new" className="btn btn-primary">
                  New customer
                </Link>
              </div>
            ) : (
              <ul className="wizard-pick-list">
                {filteredCustomers.map((customer) => {
                  const primary = primarySite(customer.sites);
                  return (
                    <li key={customer.id}>
                      <button
                        type="button"
                        className={`wizard-pick${customerId === customer.id ? " is-selected" : ""}`}
                        onClick={() => pickCustomer(customer.id)}
                      >
                        <strong>{displayName(customer)}</strong>
                        <span>
                          {primary
                            ? `${siteTitle(primary)} · ${siteAddress(primary)}`
                            : "No sites yet"}
                          {customer.sites.length > 1
                            ? ` · ${customer.sites.length} sites`
                            : ""}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        ) : null}

        {step === 1 ? (
          <>
            <div className="quote-step-head">
              <h2 className="panel-title">Which property?</h2>
              <button
                type="button"
                className="btn btn-ghost btn-tiny"
                onClick={() => setSiteDialogOpen(true)}
                disabled={!selectedCustomer}
              >
                + New property
              </button>
            </div>
            <p className="field-hint">
              For {selectedCustomer ? displayName(selectedCustomer) : "…"}{" "}
              <button
                type="button"
                className="text-link"
                onClick={() => setStep(0)}
              >
                Change
              </button>
            </p>
            {!selectedCustomer?.sites.length ? (
              <div className="empty-inline">
                <p className="form-error">
                  This customer has no sites yet — quotes need a property.
                </p>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => setSiteDialogOpen(true)}
                >
                  Add a property
                </button>
              </div>
            ) : (
              <SitePickerList
                sites={selectedCustomer.sites}
                selectedId={siteId}
                onSelect={(id) => {
                  setSiteId(id);
                  setError(null);
                  openDraft(id);
                }}
              />
            )}
            <p className="field-hint">
              Picking a property creates the draft and opens the quote editor.
            </p>
            {requestId && siteId ? (
              <div className="form-actions">
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={saving}
                  onClick={() => openDraft(siteId)}
                >
                  Use this property
                </button>
              </div>
            ) : null}
          </>
        ) : null}

        {error ? <p className="form-error">{error}</p> : null}

        {step > 0 ? (
          <div className="panel-actions form-actions">
            <button
              type="button"
              className="btn btn-ghost"
              disabled={saving}
              onClick={() => {
                setError(null);
                setStep(0);
              }}
            >
              Back
            </button>
          </div>
        ) : null}
      </section>

      {requestId ? <RequestReference requestId={requestId} /> : null}

      {selectedCustomer ? (
        <SiteEditorDialog
          open={siteDialogOpen}
          mode="create"
          createDefaults={{
            isPrimary: selectedCustomer.sites.length === 0,
            isBilling: selectedCustomer.sites.length === 0,
          }}
          onClose={() => setSiteDialogOpen(false)}
          onSave={saveNewSite}
        />
      ) : null}
    </div>
  );
}
