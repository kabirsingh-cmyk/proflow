"use client";

import Link from "next/link";
import { use, useMemo, useSyncExternalStore } from "react";
import { CustomerForm } from "@/components/customers/CustomerForm";
import { WorkspaceBootStatus } from "@/components/workspace/WorkspaceBootStatus";
import {
  getCustomersSnapshot,
  getServerCustomersSnapshot,
  subscribeCustomers,
} from "@/lib/customers";
import {
  getWorkspaceState,
  subscribeWorkspace,
} from "@/lib/workspace/store";

export default function EditCustomerPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const workspace = useSyncExternalStore(
    subscribeWorkspace,
    getWorkspaceState,
    getWorkspaceState,
  );
  const state = useSyncExternalStore(
    subscribeCustomers,
    getCustomersSnapshot,
    getServerCustomersSnapshot,
  );
  const customer = useMemo(
    () => state.customers.find((item) => item.id === id) ?? null,
    [state.customers, id],
  );

  // Wait for workspace boot so deep links don't flash "not found".
  // On boot failure ready stays false — show the error instead of spinning forever.
  if (!workspace.ready) {
    return (
      <div className="profile-page settings-page">
        <section className="panel settings-panel">
          <WorkspaceBootStatus loadingLabel="Loading customer…" />
        </section>
      </div>
    );
  }

  if (!customer) {
    return (
      <div className="profile-page settings-page is-ready">
        <section className="panel settings-panel empty-state">
          <h2>Customer not found</h2>
          <Link href="/customers" className="btn btn-primary">
            Back to customers
          </Link>
        </section>
      </div>
    );
  }

  return (
    <div className="profile-page settings-page is-ready">
      <section className="hero-band">
        <div>
          <p className="section-kicker">
            <Link href={`/customers/${customer.id}`} className="text-link">
              Customer
            </Link>
          </p>
          <h1 className="page-title">Edit customer</h1>
          <p className="page-lede">
            Update company, type, tags, and delivery preference.
          </p>
        </div>
      </section>
      <CustomerForm mode="edit" initial={customer} />
    </div>
  );
}
