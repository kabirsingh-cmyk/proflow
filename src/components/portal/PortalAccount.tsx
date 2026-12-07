"use client";

import { useSearchParams } from "next/navigation";
import { useSyncExternalStore } from "react";
import { displayName, personName, siteAddress } from "@/lib/customers";
import {
  getPortalContext,
  getServerPortalContext,
  linkPortalCustomerLocally,
  subscribePortal,
} from "@/lib/portal";
import {
  getWorkspaceState,
  subscribeWorkspace,
} from "@/lib/workspace/store";
import { formatMoney } from "@/lib/invoices";

export function PortalAccount() {
  const searchParams = useSearchParams();
  const workspace = useSyncExternalStore(
    subscribeWorkspace,
    getWorkspaceState,
    getWorkspaceState,
  );
  const portal = useSyncExternalStore(
    subscribePortal,
    () => getPortalContext(searchParams.get("as")),
    getServerPortalContext,
  );
  const customer = portal.customer;

  if (!customer) {
    return (
      <section className="portal-panel">
        <h2>Account</h2>
        <p>No customer profile is linked to this session.</p>
      </section>
    );
  }

  return (
    <section className="portal-panel">
      <p className="section-kicker">Profile</p>
      <h2>{displayName(customer)}</h2>
      <p className="portal-lead">
        Contact details your provider uses for visits and billing.
      </p>

      <dl className="portal-profile">
        <div>
          <dt>Name</dt>
          <dd>{personName(customer)}</dd>
        </div>
        {customer.companyName ? (
          <div>
            <dt>Company</dt>
            <dd>{customer.companyName}</dd>
          </div>
        ) : null}
        <div>
          <dt>Email</dt>
          <dd>{customer.email || "—"}</dd>
        </div>
        <div>
          <dt>Phone</dt>
          <dd>{customer.phone || "—"}</dd>
        </div>
        <div>
          <dt>Open balance</dt>
          <dd>{formatMoney(portal.owedCents)}</dd>
        </div>
      </dl>

      <h3>Sites</h3>
      <ul className="portal-list">
        {customer.sites.map((site) => (
          <li key={site.id} className="portal-row is-static">
            <div>
              <strong>{site.name}</strong>
              <span>{siteAddress(site)}</span>
            </div>
            {site.isBilling ? (
              <span className="portal-badge">Billing</span>
            ) : null}
          </li>
        ))}
      </ul>

      {portal.canPickCustomer ? (
        <div className="portal-link-demo">
          <h3>Portal link (demo)</h3>
          <p>
            Bind this customer to the current signed-in user for portal-scoped
            RLS demos. Local preview stores the pick in this browser.
          </p>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() =>
              linkPortalCustomerLocally(customer.id, workspace.userId)
            }
          >
            Link {personName(customer)} to this session
          </button>
        </div>
      ) : null}
    </section>
  );
}
