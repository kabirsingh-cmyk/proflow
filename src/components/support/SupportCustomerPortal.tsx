"use client";

import Link from "next/link";
import { useMemo, useState, useSyncExternalStore } from "react";
import { PortalInvitePanel } from "@/components/customers/PortalInvitePanel";
import {
  displayName,
  getCustomersSnapshot,
  getServerCustomersSnapshot,
  subscribeCustomers,
} from "@/lib/customers";
import {
  portalAccessLabel,
  portalAccessStatus,
} from "@/lib/portal-invite";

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
  const [selectedId, setSelectedId] = useState(
    () => customers.find((c) => c.id === "cus-chen")?.id ?? customers[0]?.id ?? "",
  );
  const [toast, setToast] = useState<string | null>(null);

  const selected =
    customers.find((customer) => customer.id === selectedId) ?? customers[0] ?? null;

  function flash(message: string) {
    setToast(message);
    window.setTimeout(() => setToast(null), 2200);
  }

  return (
    <div className="profile-page settings-page is-ready">
      {toast ? <div className="toast">{toast}</div> : null}

      <section className="hero-band">
        <div>
          <p className="section-kicker">Support</p>
          <h1 className="page-title">Customer portal</h1>
          <p className="page-lede">
            Invite customers with a real login deep link, link their auth user,
            then they use the portal themselves — not a staff-only preview.
          </p>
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
            <h2>How customers get in</h2>
            <p>
              Share <code>/login?next=/portal</code>. After they sign up with the
              email on their customer record, link{" "}
              <code>customers.auth_user_id</code> so RLS resolves their account.
              Preview-as-customer is for office walkthroughs only.
            </p>
          </div>
        </div>
        <ul className="support-portal-points">
          <li>
            <strong>Copy link / email draft / Send email</strong> — Resend sends
            when configured; Twilio SMS stays deferred.
          </li>
          <li>
            <strong>Link / re-link</strong> — paste an auth UUID or bind the
            signed-in user while testing.
          </li>
          <li>
            <strong>Same controls on each customer</strong> — open a customer
            record for the inline panel.
          </li>
        </ul>
      </section>

      <section className="panel settings-panel">
        <div className="panel-head panel-head-spread">
          <div>
            <h2>Invite a customer</h2>
            <p>
              Pick an account, then copy the deep link, draft email, or send via
              Resend.
            </p>
          </div>
          <label className="field support-portal-picker">
            <span className="field-label">Customer</span>
            <select
              className="field-control"
              value={selected?.id ?? ""}
              onChange={(event) => setSelectedId(event.target.value)}
            >
              {customers.map((customer) => {
                const status = portalAccessStatus(customer);
                return (
                  <option key={customer.id} value={customer.id}>
                    {displayName(customer)} · {portalAccessLabel(status)}
                  </option>
                );
              })}
            </select>
          </label>
        </div>

        {selected ? (
          <PortalInvitePanel
            customer={selected}
            onToast={flash}
          />
        ) : (
          <p className="body-copy">No customers in this workspace yet.</p>
        )}
      </section>
    </div>
  );
}
