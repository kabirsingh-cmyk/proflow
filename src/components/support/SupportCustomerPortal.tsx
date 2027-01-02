"use client";

import Link from "next/link";
import { useMemo, useSyncExternalStore } from "react";
import {
  displayName,
  getCustomersSnapshot,
  getServerCustomersSnapshot,
  subscribeCustomers,
} from "@/lib/customers";

export function SupportCustomerPortal() {
  const state = useSyncExternalStore(
    subscribeCustomers,
    getCustomersSnapshot,
    getServerCustomersSnapshot,
  );
  const customers = useMemo(
    () =>
      state.customers
        .filter((customer) => !customer.archived)
        .slice()
        .sort((a, b) => displayName(a).localeCompare(displayName(b))),
    [state.customers],
  );

  return (
    <div className="profile-page settings-page is-ready">
      <section className="hero-band">
        <div>
          <h1 className="page-title">Customer portal</h1>
        </div>
        <div className="hero-actions">
          <Link href="/portal" className="btn btn-ghost">
            Open portal shell
          </Link>
          <Link href="/customers" className="btn btn-ghost">
            Customers
          </Link>
        </div>
      </section>

      <section className="panel settings-panel">
        <div className="panel-head">
          <div>
            <h2>Preview as a customer</h2>
            <p>Office walkthroughs use the staff preview. Customers open the links sent with their quotes, invoices, and reports.</p>
          </div>
        </div>
        {customers.length === 0 ? (
          <p className="body-copy">No customers in this workspace yet.</p>
        ) : (
          <ul className="support-portal-points">
            {customers.map((customer) => (
              <li key={customer.id}>
                <Link href={`/portal?as=${customer.id}`} className="text-link">
                  Preview as {displayName(customer)}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
