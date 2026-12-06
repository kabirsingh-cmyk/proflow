"use client";

import Link from "next/link";
import { useMemo, useState, useSyncExternalStore } from "react";
import {
  ASSESSMENT_STATUS_LABELS,
  assessmentListMeta,
  getAssessmentsSnapshot,
  getServerAssessmentsSnapshot,
  groupOpenAssessments,
  openAssessments,
  subscribeAssessments,
  type Assessment,
  type AssessmentStatus,
} from "@/lib/assessments";
import {
  displayName,
  getCustomersSnapshot,
  getServerCustomersSnapshot,
  siteLabel,
  subscribeCustomers,
} from "@/lib/customers";

type Filter = "open" | "waiting" | "scheduled" | "all";

export function AssessmentsList() {
  const assessmentsState = useSyncExternalStore(
    subscribeAssessments,
    getAssessmentsSnapshot,
    getServerAssessmentsSnapshot,
  );
  const customersState = useSyncExternalStore(
    subscribeCustomers,
    getCustomersSnapshot,
    getServerCustomersSnapshot,
  );
  const hydrated = useSyncExternalStore(
    () => () => undefined,
    () => true,
    () => false,
  );
  const [filter, setFilter] = useState<Filter>("open");
  const [query, setQuery] = useState("");

  const customerById = useMemo(
    () => new Map(customersState.customers.map((c) => [c.id, c])),
    [customersState.customers],
  );

  const grouped = useMemo(
    () => groupOpenAssessments(assessmentsState.assessments),
    [assessmentsState.assessments],
  );

  const openCount = openAssessments(assessmentsState.assessments).length;

  const filtered = useMemo(() => {
    let list = assessmentsState.assessments.slice();
    if (filter === "open") {
      list = openAssessments(list);
    } else if (filter === "waiting") {
      list = list.filter((item) => item.status === "waiting_on_customer");
    } else if (filter === "scheduled") {
      list = list.filter((item) => item.status === "visit_scheduled");
    }
    const q = query.trim().toLowerCase();
    if (!q) {
      return list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    }
    return list
      .filter((item) => {
        const customer = customerById.get(item.customerId);
        const site = customer?.sites.find((s) => s.id === item.siteId);
        const hay = [
          customer ? displayName(customer) : "",
          site ? siteLabel(site) : "",
          item.photoQuestion,
          ASSESSMENT_STATUS_LABELS[item.status],
        ]
          .join(" ")
          .toLowerCase();
        return hay.includes(q);
      })
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }, [assessmentsState.assessments, customerById, filter, query]);

  function renderCard(assessment: Assessment) {
    const customer = customerById.get(assessment.customerId);
    const site = customer?.sites.find((s) => s.id === assessment.siteId);
    return (
      <Link
        key={assessment.id}
        href={`/assessments/${assessment.id}`}
        className={`assessment-card status-${assessment.status}`}
      >
        <div>
          <p className="assessment-card-title">
            {customer ? displayName(customer) : "Unknown customer"}
          </p>
          <p className="assessment-card-site">
            {site ? siteLabel(site) : "No site"}
          </p>
          <p className="assessment-card-meta">
            {assessmentListMeta(assessment)}
          </p>
        </div>
        <span className="assessment-card-chevron" aria-hidden>
          ›
        </span>
      </Link>
    );
  }

  const showGrouped = filter === "open" && !query.trim();

  return (
    <div className={`profile-page settings-page${hydrated ? " is-ready" : ""}`}>
      <section className="hero-band">
        <div>
          <p className="section-kicker">Pre-price discovery</p>
          <h1 className="page-title">
            Assessments{" "}
            <span className="count-pill">{openCount} open</span>
          </h1>
          <p className="page-lede">
            Waiting on customer photos vs scheduled on-site visits — find them
            before you quote.
          </p>
        </div>
        <div className="hero-actions">
          <Link href="/sales?board=assessments" className="btn btn-ghost">
            Board view
          </Link>
          <Link href="/assessments/new" className="btn btn-primary">
            + Add
          </Link>
        </div>
      </section>

      <section className="panel settings-panel">
        <div className="list-toolbar">
          <label className="field list-search">
            <span className="field-label">Search</span>
            <input
              className="field-control"
              value={query}
              placeholder="Customer, site, or status"
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
          <div className="chip-row" role="group" aria-label="Filter assessments">
            {(
              [
                ["open", "Open"],
                ["waiting", "Waiting"],
                ["scheduled", "Visit scheduled"],
                ["all", "All"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                className={`chip${filter === value ? " is-selected" : ""}`}
                onClick={() => setFilter(value)}
              >
                {label}
                {value === "waiting" ? ` ${grouped.waiting.length}` : ""}
                {value === "scheduled" ? ` ${grouped.scheduled.length}` : ""}
              </button>
            ))}
          </div>
        </div>

        {showGrouped ? (
          <div className="assessment-groups">
            <section>
              <h2 className="assessment-group-title waiting">
                Waiting on customer ({grouped.waiting.length})
              </h2>
              {grouped.waiting.length === 0 ? (
                <p className="body-copy empty-copy">
                  No photo asks outstanding. Start one from Visit the Property
                  First → Ask for photos.
                </p>
              ) : (
                <div className="assessment-card-list">
                  {grouped.waiting.map(renderCard)}
                </div>
              )}
            </section>
            <section>
              <h2 className="assessment-group-title scheduled">
                Visit scheduled ({grouped.scheduled.length})
              </h2>
              {grouped.scheduled.length === 0 ? (
                <p className="body-copy empty-copy">
                  No on-site assessments on the calendar yet.
                </p>
              ) : (
                <div className="assessment-card-list">
                  {grouped.scheduled.map(renderCard)}
                </div>
              )}
            </section>
            {grouped.draft.length > 0 ? (
              <section>
                <h2 className="assessment-group-title draft">
                  Draft ({grouped.draft.length})
                </h2>
                <div className="assessment-card-list">
                  {grouped.draft.map(renderCard)}
                </div>
              </section>
            ) : null}
          </div>
        ) : filtered.length === 0 ? (
          <div className="empty-inline">
            <p className="body-copy">
              No assessments match. Visit a property first when you need photos
              or a look before pricing.
            </p>
            <Link href="/assessments/new" className="btn btn-primary">
              New assessment
            </Link>
          </div>
        ) : (
          <div className="assessment-card-list">
            {filtered.map(renderCard)}
          </div>
        )}
      </section>
    </div>
  );
}

export function statusToneClass(status: AssessmentStatus): string {
  return `status-${status}`;
}
