"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useSyncExternalStore } from "react";
import { displayName, personName, siteAddress } from "@/lib/customers";
import {
  getPortalContext,
  getServerPortalContext,
  paymentMethodLabel,
  portalUsualPaymentMethod,
  subscribePortal,
} from "@/lib/portal";
import {
  portalAccessLabel,
  portalAccessStatus,
} from "@/lib/portal-invite";
import { formatMoney } from "@/lib/invoices";

export function PortalAccount() {
  const searchParams = useSearchParams();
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
        <p>
          No customer profile is linked to this session. Ask your provider to
          send a portal invite and link your login.
        </p>
      </section>
    );
  }

  const access = portalAccessStatus(customer);
  const usual = portalUsualPaymentMethod(portal.invoices);

  return (
    <section className="portal-panel portal-panel-dense">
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
          <dd>
            {formatMoney(portal.owedCents)}
            {portal.owedCents > 0 ? (
              <>
                {" · "}
                <Link href="/portal/invoices" className="text-link">
                  Pay
                </Link>
              </>
            ) : null}
          </dd>
        </div>
        <div>
          <dt>Pays by</dt>
          <dd>
            {usual
              ? `${paymentMethodLabel(usual)} (last mock rail)`
              : "No paid invoices yet"}
          </dd>
        </div>
        <div>
          <dt>Portal access</dt>
          <dd>{portalAccessLabel(access)}</dd>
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
          <h3>Office note</h3>
          <p>
            You are previewing as staff. Invite and link customers from{" "}
            <Link href="/support/portal" className="text-link">
              Support → Customer portal
            </Link>{" "}
            or the customer record — not from this account page.
          </p>
        </div>
      ) : null}
    </section>
  );
}
