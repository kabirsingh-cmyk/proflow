"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  displayName,
  emptyCustomer,
  emptySite,
  formatPhone,
  getCustomersSnapshot,
  getServerCustomersSnapshot,
  primarySite,
  siteTitle,
  subscribeCustomers,
  upsertCustomer,
} from "@/lib/customers";
import {
  REQUEST_AVAILABILITY,
  emptyRequest,
  upsertRequest,
} from "@/lib/requests";
import { todayIsoDate } from "@/lib/schedule";

export function NewRequestPage() {
  const router = useRouter();
  const customersState = useSyncExternalStore(
    subscribeCustomers,
    getCustomersSnapshot,
    getServerCustomersSnapshot,
  );
  const customers = useMemo(
    () =>
      customersState.customers
        .filter((customer) => !customer.archived)
        .sort((a, b) => displayName(a).localeCompare(displayName(b))),
    [customersState.customers],
  );
  const [title, setTitle] = useState("");
  const [customerId, setCustomerId] = useState(customers[0]?.id ?? "__new");
  const [siteId, setSiteId] = useState("");
  const [company, setCompany] = useState("");
  const [contact, setContact] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [address, setAddress] = useState("");
  const [requestedOn, setRequestedOn] = useState(todayIsoDate());
  const [referral, setReferral] = useState("Phone");
  const [details, setDetails] = useState("");
  const [availability, setAvailability] = useState("Any time");
  const [error, setError] = useState<string | null>(null);
  const createdRef = useRef(false);

  const creating = customerId === "__new" || customers.length === 0;
  const selected = customers.find((customer) => customer.id === customerId);
  const sites = selected?.sites ?? [];
  const resolvedSiteId = siteId || primarySite(sites)?.id || "";

  function save(then?: "quote" | "job") {
    if (createdRef.current) return;
    if (!title.trim()) {
      setError("Enter a request title.");
      return;
    }
    let nextCustomerId = customerId;
    let nextSiteId = resolvedSiteId;
    if (creating) {
      if (!company.trim() && !contact.trim()) {
        setError("Enter a company or contact name.");
        return;
      }
      const [firstName, ...rest] = contact.trim().split(/\s+/);
      const customer = emptyCustomer();
      customer.companyName = company.trim();
      customer.firstName = firstName || contact.trim() || company.trim();
      customer.lastName = rest.join(" ");
      customer.phone = formatPhone(phone);
      customer.email = email.trim();
      const site = emptySite({ isBilling: true, isPrimary: true, kind: "commercial" });
      site.name = address.trim() || "Service address";
      site.line1 = address.trim();
      customer.sites = [site];
      upsertCustomer(customer);
      nextCustomerId = customer.id;
      nextSiteId = site.id;
    }
    if (!nextCustomerId || !nextSiteId) {
      setError("Pick a customer and property.");
      return;
    }
    createdRef.current = true;
    const request = emptyRequest({
      customerId: nextCustomerId,
      siteId: nextSiteId,
      title: title.trim(),
      details: details.trim(),
      availability,
      referralSource: referral.trim() || "Phone",
      requestedOn,
      source: "manual",
    });
    upsertRequest(request);
    if (then === "quote") {
      router.push(`/quotes/new?requestId=${encodeURIComponent(request.id)}`);
      return;
    }
    if (then === "job") {
      router.push(`/jobs/new?requestId=${encodeURIComponent(request.id)}`);
      return;
    }
    router.push(`/requests/${request.id}`);
  }

  return (
    <div className="profile-page settings-page">
      <section className="hero-band">
        <div>
          <h1 className="page-title">New request</h1>
          <p className="page-summary">
            Create a request for work that came in by phone, email, or in person.
          </p>
        </div>
        <div className="hero-actions">
          <Link href="/requests" className="btn btn-ghost">
            Requests
          </Link>
        </div>
      </section>
      <section className="panel request-form">
        <label className="field">
          <span className="field-label">Request title</span>
          <input className="field-control" value={title} onChange={(event) => setTitle(event.target.value)} />
        </label>
        <label className="field">
          <span className="field-label">Client</span>
          <select
            className="field-control"
            value={creating ? "__new" : customerId}
            onChange={(event) => {
              setCustomerId(event.target.value);
              setSiteId("");
            }}
          >
            {customers.map((customer) => (
              <option key={customer.id} value={customer.id}>
                {displayName(customer)}
              </option>
            ))}
            <option value="__new">Create new client</option>
          </select>
        </label>
        {creating ? (
          <>
            <label className="field">
              <span className="field-label">Company name</span>
              <input className="field-control" value={company} onChange={(event) => setCompany(event.target.value)} />
            </label>
            <label className="field">
              <span className="field-label">Contact name</span>
              <input className="field-control" value={contact} onChange={(event) => setContact(event.target.value)} />
            </label>
            <label className="field">
              <span className="field-label">Phone</span>
              <input className="field-control" value={phone} onChange={(event) => setPhone(event.target.value)} />
            </label>
            <label className="field">
              <span className="field-label">Email</span>
              <input className="field-control" value={email} onChange={(event) => setEmail(event.target.value)} />
            </label>
            <label className="field">
              <span className="field-label">Property address</span>
              <input className="field-control" value={address} onChange={(event) => setAddress(event.target.value)} />
            </label>
          </>
        ) : (
          <label className="field">
            <span className="field-label">Property</span>
            <select
              className="field-control"
              value={resolvedSiteId}
              onChange={(event) => setSiteId(event.target.value)}
            >
              {sites.map((site) => (
                <option key={site.id} value={site.id}>
                  {siteTitle(site)}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="field">
          <span className="field-label">Requested date</span>
          <input
            className="field-control"
            type="date"
            value={requestedOn}
            onChange={(event) => setRequestedOn(event.target.value)}
          />
        </label>
        <label className="field">
          <span className="field-label">Referral source</span>
          <input className="field-control" value={referral} onChange={(event) => setReferral(event.target.value)} />
        </label>
        <label className="field">
          <span className="field-label">Service details</span>
          <textarea className="field-control" value={details} onChange={(event) => setDetails(event.target.value)} />
        </label>
        <label className="field">
          <span className="field-label">Availability</span>
          <select
            className="field-control"
            value={availability}
            onChange={(event) => setAvailability(event.target.value)}
          >
            {REQUEST_AVAILABILITY.map((item) => (
              <option key={item}>{item}</option>
            ))}
          </select>
        </label>
        {error ? <p className="form-error">{error}</p> : null}
        <div className="form-actions">
          <button type="button" className="btn btn-primary" onClick={() => save()}>
            Save request
          </button>
          <button type="button" className="btn btn-ghost" onClick={() => save("quote")}>
            Save and convert to quote
          </button>
          <button type="button" className="btn btn-ghost" onClick={() => save("job")}>
            Save and convert to job
          </button>
        </div>
      </section>
    </div>
  );
}
