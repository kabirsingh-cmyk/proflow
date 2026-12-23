"use client";

import Link from "next/link";
import { useMemo, useSyncExternalStore } from "react";
import {
  getAssessmentsSnapshot,
  getServerAssessmentsSnapshot,
  subscribeAssessments,
} from "@/lib/assessments";
import {
  getCustomersSnapshot,
  getServerCustomersSnapshot,
  subscribeCustomers,
} from "@/lib/customers";
import { listIncomingRequests } from "@/lib/requests-page";

export function RequestsPage() {
  const customers = useSyncExternalStore(
    subscribeCustomers,
    getCustomersSnapshot,
    getServerCustomersSnapshot,
  );
  const assessments = useSyncExternalStore(
    subscribeAssessments,
    getAssessmentsSnapshot,
    getServerAssessmentsSnapshot,
  );
  const rows = useMemo(
    () => listIncomingRequests(customers.customers, assessments.assessments),
    [customers.customers, assessments.assessments],
  );

  return (
    <div className="profile-page settings-page ledger-list">
      <section className="hero-band">
        <div>
          <h1 className="page-title">Requests</h1>
          <p className="page-summary">
            <strong>{rows.length}</strong> incoming request
            {rows.length === 1 ? "" : "s"} from the contact form
          </p>
        </div>
      </section>
      {rows.length === 0 ? (
        <p className="empty-column">No contact-form requests yet.</p>
      ) : (
        <div className="ledger-table-wrap">
          <table className="ledger-table">
            <thead>
              <tr>
                <th>Arrived</th>
                <th>From</th>
                <th>Request</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td>{row.arrivedAt.slice(0, 10)}</td>
                  <td>
                    <Link href={`/customers/${row.customerId}`} className="ledger-row-link">
                      {row.name}
                    </Link>
                    {row.lead ? " · Lead" : ""}
                  </td>
                  <td>{row.summary}</td>
                  <td>
                    <span className="ledger-actions">
                      <Link href={`/customers/${row.customerId}`} className="text-link">
                        Lead
                      </Link>
                      {row.assessmentId ? (
                        <Link
                          href={`/assessments/${row.assessmentId}`}
                          className="text-link"
                        >
                          Assessment
                        </Link>
                      ) : null}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
