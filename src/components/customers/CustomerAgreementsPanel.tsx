"use client";

import Link from "next/link";
import { FormEvent, useEffect, useMemo, useState } from "react";
import { siteTitle, type Customer } from "@/lib/customers";
import { renewSeriesVisits } from "@/lib/recurring";
import { RECURRENCE_LABELS } from "@/lib/schedule";
import {
  agreementIsEnded,
  agreementsForCustomer,
  agreementSiteLabel,
  createServiceAgreement,
  endServiceAgreement,
  listRecurringSeriesForCustomer,
  renewServiceAgreement,
  seriesTakenAgreement,
  syncExpiredServiceAgreements,
  visitsUsedForAgreement,
  visitsUsedLabel,
} from "@/lib/service-agreements";
import { todayIsoDate } from "@/lib/schedule";
import { loadSeriesVisits } from "@/lib/workspace/store";

type Props = {
  customer: Customer;
  canEdit: boolean;
  onToast: (message: string) => void;
};

export function CustomerAgreementsPanel({ customer, canEdit, onToast }: Props) {
  const today = todayIsoDate();
  const [epoch, setEpoch] = useState(0);
  const [name, setName] = useState("");
  const [siteId, setSiteId] = useState(customer.sites[0]?.id ?? "");
  const [seriesId, setSeriesId] = useState("");
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState("");
  const [allowance, setAllowance] = useState("12");
  const [renewingId, setRenewingId] = useState<string | null>(null);
  const [renewEnd, setRenewEnd] = useState("");
  const [renewAllowance, setRenewAllowance] = useState("12");
  const [renewBusy, setRenewBusy] = useState(false);

  useEffect(() => {
    syncExpiredServiceAgreements();
  }, [customer.id]);

  const agreements = useMemo(() => {
    void epoch;
    void customer.agreements;
    return agreementsForCustomer(customer.id);
  }, [customer.id, customer.agreements, epoch]);

  const seriesOptions = useMemo(() => {
    void epoch;
    return listRecurringSeriesForCustomer(customer.id);
  }, [customer.id, epoch]);

  function refresh() {
    setEpoch((n) => n + 1);
  }

  function handleCreate(event: FormEvent) {
    event.preventDefault();
    if (!canEdit) return;
    const result = createServiceAgreement({
      customerId: customer.id,
      name,
      siteId: siteId || null,
      startDate,
      endDate,
      visitAllowance: Number(allowance),
      seriesId: seriesId || null,
    });
    if (!result.ok) {
      onToast(result.reason);
      return;
    }
    setName("");
    setSeriesId("");
    refresh();
    onToast("Agreement saved");
  }

  function handleEnd(agreementId: string) {
    if (!canEdit) return;
    const ok = window.confirm(
      "End this agreement? Unstarted future visits on the linked series will be cancelled.",
    );
    if (!ok) return;
    const result = endServiceAgreement(agreementId);
    if (!result.ok) {
      onToast(result.reason);
      return;
    }
    refresh();
    onToast("Agreement ended");
  }

  function startRenew(agreementId: string, currentAllowance: number) {
    setRenewingId(agreementId);
    setRenewEnd("");
    setRenewAllowance(String(currentAllowance));
  }

  async function handleRenew(event: FormEvent) {
    event.preventDefault();
    if (!canEdit || !renewingId || renewBusy) return;
    const linkedSeriesId = agreements.find((item) => item.id === renewingId)?.seriesId;
    if (linkedSeriesId) {
      setRenewBusy(true);
      try {
        await loadSeriesVisits(linkedSeriesId);
      } catch {
        onToast(
          "Could not load every visit in this series, so nothing was changed. Try again.",
        );
        return;
      } finally {
        setRenewBusy(false);
      }
    }
    const before = agreementsForCustomer(customer.id).find((item) => item.id === renewingId);
    const wasEnded = Boolean(before && agreementIsEnded(before, todayIsoDate()));
    const result = renewServiceAgreement(renewingId, {
      endDate: renewEnd,
      visitAllowance: Number(renewAllowance),
    });
    if (!result.ok) {
      onToast(result.reason);
      return;
    }
    if (result.agreement.seriesId) {
      renewSeriesVisits(result.agreement.seriesId, result.agreement.endDate, wasEnded);
    }
    setRenewingId(null);
    refresh();
    onToast("Agreement renewed");
  }

  return (
    <section className="panel settings-panel">
      <div className="panel-head panel-head-spread">
        <div>
          <h2>
            Service agreements{" "}
            <span className="count-pill">{agreements.length}</span>
          </h2>
          <p>
            The commercial record for promised visits. The recurring series is
            only the calendar rule.
          </p>
        </div>
      </div>

      {agreements.length === 0 ? (
        <p className="body-copy">No agreements yet.</p>
      ) : (
        <div className="stack-list">
          {agreements.map((agreement) => {
            const used = visitsUsedForAgreement(agreement);
            const series = seriesOptions.find(
              (item) => item.seriesId === agreement.seriesId,
            );
            return (
              <div key={agreement.id} className="stack-item">
                <div>
                  <p className="link-title">
                    {agreement.name}{" "}
                    <span
                      className={`status-badge status-${
                        agreement.status === "active" ? "active" : "archived"
                      }`}
                    >
                      {agreement.status === "active" ? "Active" : "Ended"}
                    </span>
                  </p>
                  <p className="link-sub">
                    {agreementSiteLabel(customer, agreement.siteId)} ·{" "}
                    {agreement.termStartDate &&
                    agreement.termStartDate !== agreement.startDate
                      ? `Term ${agreement.termStartDate} → ${agreement.endDate}`
                      : `${agreement.startDate} → ${agreement.endDate}`}{" "}
                    · Visits {visitsUsedLabel(used, agreement.visitAllowance)}
                    {series
                      ? ` · ${series.title} (${RECURRENCE_LABELS[series.recurrence]})`
                      : agreement.seriesId
                        ? " · Linked series"
                        : ""}
                  </p>
                  {agreement.seriesId ? (
                    <p className="link-sub">
                      <Link
                        href={`/jobs/${agreement.seriesId}`}
                        className="text-link"
                      >
                        Open series
                      </Link>
                    </p>
                  ) : null}
                </div>
                {canEdit ? (
                  <div className="site-card-actions">
                    {agreement.status === "active" ? (
                      <button
                        type="button"
                        className="btn btn-ghost btn-compact"
                        onClick={() => handleEnd(agreement.id)}
                      >
                        End agreement
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className="btn btn-ghost btn-compact"
                      onClick={() =>
                        startRenew(agreement.id, agreement.visitAllowance)
                      }
                    >
                      Renew
                    </button>
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      )}

      {canEdit && renewingId ? (
        <form className="note-form" onSubmit={handleRenew}>
          <p className="field-label">Renew agreement</p>
          <p className="field-hint">
            Sets a new end date and visit allowance, returns the agreement to
            active, and lets the linked series generate visits again. Completed
            visits stay as they are. This does not charge a card.
          </p>
          <label className="field">
            <span className="field-label">New end date</span>
            <input
              type="date"
              className="field-control"
              value={renewEnd}
              min={today}
              onChange={(event) => setRenewEnd(event.target.value)}
              required
            />
          </label>
          <label className="field">
            <span className="field-label">New visit allowance</span>
            <input
              type="number"
              min={1}
              className="field-control"
              value={renewAllowance}
              onChange={(event) => setRenewAllowance(event.target.value)}
              required
            />
          </label>
          <div className="site-card-actions">
            <button type="submit" className="btn btn-primary" disabled={renewBusy}>
              Save renewal
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              disabled={renewBusy}
              onClick={() => setRenewingId(null)}
            >
              Cancel
            </button>
          </div>
        </form>
      ) : null}

      {canEdit ? (
        <form className="note-form" onSubmit={handleCreate}>
          <p className="field-label">New agreement</p>
          <label className="field">
            <span className="field-label">Name</span>
            <input
              className="field-control"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Quarterly RTU PM"
              required
            />
          </label>
          <label className="field">
            <span className="field-label">Site</span>
            <select
              className="field-control"
              value={siteId}
              onChange={(event) => setSiteId(event.target.value)}
              required
            >
              <option value="">Pick a site</option>
              {customer.sites.map((site) => (
                <option key={site.id} value={site.id}>
                  {siteTitle(site)}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span className="field-label">Recurring series</span>
            <select
              className="field-control"
              value={seriesId}
              onChange={(event) => setSeriesId(event.target.value)}
              required
            >
              <option value="">Pick a series</option>
              {seriesOptions.map((series) => {
                const taken = seriesTakenAgreement(series.seriesId);
                return (
                  <option
                    key={series.seriesId}
                    value={series.seriesId}
                    disabled={Boolean(taken)}
                  >
                    {series.title} · {RECURRENCE_LABELS[series.recurrence]}
                    {taken ? " · already linked" : ""}
                  </option>
                );
              })}
            </select>
            {seriesOptions.length === 0 ? (
              <span className="field-hint">
                Set a job to weekly, biweekly, or monthly first, then link that
                series here.
              </span>
            ) : null}
          </label>
          <label className="field">
            <span className="field-label">Start date</span>
            <input
              type="date"
              className="field-control"
              value={startDate}
              onChange={(event) => setStartDate(event.target.value)}
              required
            />
          </label>
          <label className="field">
            <span className="field-label">End date</span>
            <input
              type="date"
              className="field-control"
              value={endDate}
              min={startDate}
              onChange={(event) => setEndDate(event.target.value)}
              required
            />
          </label>
          <label className="field">
            <span className="field-label">Visit allowance</span>
            <input
              type="number"
              min={1}
              className="field-control"
              value={allowance}
              onChange={(event) => setAllowance(event.target.value)}
              required
            />
          </label>
          <button type="submit" className="btn btn-primary">
            Create agreement
          </button>
        </form>
      ) : (
        <p className="field-hint">Office and above can create or end agreements.</p>
      )}
    </section>
  );
}
