"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  formatInvoiceDate,
  formatMoney,
  invoiceBalanceCents,
  invoicePaidCents,
  invoiceTotalCents,
  todayIsoDate,
  type Invoice,
} from "@/lib/invoices";
import { getSettingsSnapshot } from "@/lib/settings";
import type { Job } from "@/lib/schedule";
import {
  jobHeldCents,
  jobReleaseBilledCents,
  jobRetentionCollectedCents,
  NOTHING_LEFT_TO_RELEASE_MESSAGE,
  releaseListLabel,
  releasedOverHeldCents,
  retentionPercentLabel,
  stillToBillCents,
} from "@/lib/retention";
import { getWorkspaceState, workspaceShowInvoice } from "@/lib/workspace/store";

export function JobRetentionPanel({
  job,
  invoices,
  onSaved,
  onError,
}: {
  job: Job;
  invoices: Invoice[];
  onSaved: (retentionBps: number) => void;
  onError: (message: string) => void;
}) {
  const router = useRouter();
  const [percent, setPercent] = useState(String((job.retentionBps ?? 0) / 100));
  const [saving, setSaving] = useState(false);
  const [billing, setBilling] = useState(false);
  const [basisSaving, setBasisSaving] = useState(false);

  const jobInvoices = useMemo(
    () =>
      invoices.map((invoice) => ({
        status: invoice.status,
        jobId: invoice.jobId,
        lineItems: invoice.lineItems,
        isRetentionRelease: invoice.isRetentionRelease,
        amountPaidCents: invoice.amountPaidCents,
        taxRateBps: invoice.taxRateBps,
      })),
    [invoices],
  );
  const held = jobHeldCents(jobInvoices, job.id);
  const releaseBilled = jobReleaseBilledCents(jobInvoices, job.id);
  const stillToBill = stillToBillCents(held, releaseBilled);
  const collected = jobRetentionCollectedCents(jobInvoices, job.id);
  const overHeld = releasedOverHeldCents(held, releaseBilled);

  const releases = invoices
    .filter((invoice) => invoice.jobId === job.id && invoice.isRetentionRelease)
    .slice()
    .sort((a, b) => (a.retentionReleaseNumber ?? 0) - (b.retentionReleaseNumber ?? 0));
  const draft = releases.find((invoice) => invoice.status === "draft") ?? null;

  const [basis, setBasis] = useState<"percent" | "fixed">(
    draft?.retentionReleaseBasis === "fixed" ? "fixed" : "percent",
  );
  const [basisPercent, setBasisPercent] = useState(
    String(((draft?.retentionReleaseBps ?? 10000) / 100) || 100),
  );
  const [basisFixed, setBasisFixed] = useState(
    draft?.retentionReleaseCents != null ? (draft.retentionReleaseCents / 100).toFixed(2) : "",
  );
  const [note, setNote] = useState(draft?.memo ?? "");
  const [syncedRetentionBps, setSyncedRetentionBps] = useState(job.retentionBps);
  const [syncedDraft, setSyncedDraft] = useState(draft);

  if (job.retentionBps !== syncedRetentionBps) {
    setSyncedRetentionBps(job.retentionBps);
    setPercent(String((job.retentionBps ?? 0) / 100));
  }

  if (draft && draft !== syncedDraft) {
    setSyncedDraft(draft);
    setBasis(draft.retentionReleaseBasis === "fixed" ? "fixed" : "percent");
    setBasisPercent(String((draft.retentionReleaseBps ?? 10000) / 100));
    setBasisFixed(
      draft.retentionReleaseCents != null ? (draft.retentionReleaseCents / 100).toFixed(2) : "",
    );
    setNote(draft.memo ?? "");
  } else if (!draft && syncedDraft) {
    setSyncedDraft(null);
  }

  async function save() {
    const parsed = Number.parseFloat(percent);
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100) {
      onError("Retention must be between 0% and 100%.");
      return;
    }
    const retentionBps = Math.round(parsed * 100);
    if (!getWorkspaceState().orgId) {
      onSaved(retentionBps);
      return;
    }
    setSaving(true);
    try {
      const response = await fetch(`/api/jobs/${encodeURIComponent(job.id)}/retention`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ retentionBps }),
      });
      const body = (await response.json()) as { ok?: boolean; message?: string };
      if (!response.ok || !body.ok) {
        onError(body.message || "Retention didn't save.");
        return;
      }
      onSaved(retentionBps);
    } catch {
      onError("Retention didn't save.");
    } finally {
      setSaving(false);
    }
  }

  async function billRetention() {
    if (!getWorkspaceState().orgId) {
      onError("Sign in to a workspace to bill retention.");
      return;
    }
    setBilling(true);
    try {
      const settings = getSettingsSnapshot();
      const response = await fetch(`/api/jobs/${encodeURIComponent(job.id)}/retention/release`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ issueDate: todayIsoDate(settings.timezone) }),
      });
      const body = (await response.json()) as {
        ok?: boolean;
        message?: string;
        invoice?: Invoice;
      };
      if (!response.ok || !body.ok || !body.invoice) {
        onError(body.message || "Retention release wasn't created.");
        return;
      }
      workspaceShowInvoice(body.invoice);
      router.push(`/invoices/${body.invoice.id}`);
    } catch {
      onError("Retention release wasn't created.");
    } finally {
      setBilling(false);
    }
  }

  async function saveBasis() {
    if (!draft) return;
    setBasisSaving(true);
    try {
      const payload =
        basis === "fixed"
          ? {
              basis,
              cents: Math.round(Number.parseFloat(basisFixed) * 100),
              note,
            }
          : {
              basis,
              bps: Math.round(Number.parseFloat(basisPercent) * 100),
              note,
            };
      const response = await fetch(
        `/api/invoices/${encodeURIComponent(draft.id)}/retention-release`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        },
      );
      const body = (await response.json()) as { ok?: boolean; message?: string; invoice?: Invoice };
      if (!response.ok || !body.ok || !body.invoice) {
        onError(body.message || "Release basis didn't save.");
        return;
      }
      workspaceShowInvoice(body.invoice);
    } catch {
      onError("Release basis didn't save.");
    } finally {
      setBasisSaving(false);
    }
  }

  const draftPreTax = draft
    ? draft.lineItems.reduce((sum, line) => sum + Math.round(line.quantity * line.unitCents), 0)
    : 0;
  const nothingLeft = Boolean(draft) && stillToBill <= 0;

  return (
    <div>
      <label className="field">
        <span className="field-label">Retention %</span>
        <input
          className="field-control"
          inputMode="decimal"
          value={percent}
          onChange={(event) => setPercent(event.target.value)}
        />
      </label>
      <p className="field-hint">
        Withheld on each job invoice until completion. 0% turns retention off.
        Invoices already created keep the rate from when they were created.
        Current rate {retentionPercentLabel(job.retentionBps ?? 0)}.
      </p>
      <button type="button" className="btn btn-primary" disabled={saving} onClick={() => void save()}>
        {saving ? "Saving…" : "Save retention"}
      </button>
      <dl className="detail-dl visit-detail-dl">
        <div>
          <dt>Held</dt>
          <dd>{formatMoney(held)}</dd>
        </div>
        <div>
          <dt>Release billed</dt>
          <dd>{formatMoney(releaseBilled)}</dd>
        </div>
        <div>
          <dt>Still to bill</dt>
          <dd>{formatMoney(stillToBill)}</dd>
        </div>
        <div>
          <dt>Collected (incl. tax)</dt>
          <dd>{formatMoney(collected)}</dd>
        </div>
      </dl>
      {overHeld > 0 ? (
        <p className="field-hint">Released {formatMoney(overHeld)} more than is now held</p>
      ) : null}

      {stillToBill > 0 || draft ? (
        <button
          type="button"
          className="btn btn-primary"
          disabled={billing || (stillToBill <= 0 && !draft)}
          onClick={() => void billRetention()}
        >
          {billing ? "Opening…" : "Bill retention"}
        </button>
      ) : null}

      {draft ? (
        <div>
          <p className="field-hint">
            Draft {releaseListLabel(draft.retentionReleaseNumber, draft.status)} ·{" "}
            {formatMoney(draftPreTax)} before tax · {formatMoney(invoiceTotalCents(draft))} total
          </p>
          {nothingLeft ? <p className="field-hint">{NOTHING_LEFT_TO_RELEASE_MESSAGE}</p> : null}
          <label className="field">
            <span className="field-label">Release basis</span>
            <select
              className="field-control"
              value={basis}
              onChange={(event) => setBasis(event.target.value === "fixed" ? "fixed" : "percent")}
            >
              <option value="percent">Percent of still to bill</option>
              <option value="fixed">Fixed amount</option>
            </select>
          </label>
          {basis === "percent" ? (
            <label className="field">
              <span className="field-label">Percent</span>
              <input
                className="field-control"
                inputMode="decimal"
                value={basisPercent}
                onChange={(event) => setBasisPercent(event.target.value)}
              />
            </label>
          ) : (
            <label className="field">
              <span className="field-label">Fixed amount</span>
              <input
                className="field-control"
                inputMode="decimal"
                value={basisFixed}
                onChange={(event) => setBasisFixed(event.target.value)}
              />
            </label>
          )}
          <label className="field">
            <span className="field-label">Customer memo</span>
            <input
              className="field-control"
              value={note}
              onChange={(event) => setNote(event.target.value)}
            />
          </label>
          <p className="field-hint">The customer sees this memo on the release invoice.</p>
          <button
            type="button"
            className="btn btn-ghost"
            disabled={basisSaving}
            onClick={() => void saveBasis()}
          >
            {basisSaving ? "Saving…" : "Save release"}
          </button>
          <p className="field-hint">
            <Link href={`/invoices/${draft.id}`}>Open draft release</Link>
            {nothingLeft ? " · Send stays off until more retention is held." : ""}
          </p>
        </div>
      ) : null}

      {releases.length > 0 ? (
        <div className="import-table-wrap">
          <table className="import-table">
            <thead>
              <tr>
                <th>Release</th>
                <th>Issued</th>
                <th>Total</th>
                <th>Paid</th>
                <th>Balance</th>
                <th>Customer memo</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {releases.map((invoice) => {
                const total = invoiceTotalCents(invoice);
                const paid = invoicePaidCents(invoice);
                const balance = invoiceBalanceCents(invoice);
                const status =
                  invoice.status === "void"
                    ? "void"
                    : invoice.status === "paid" || balance === 0
                      ? "paid"
                      : invoice.status;
                return (
                  <tr key={invoice.id}>
                    <td>
                      <Link href={`/invoices/${invoice.id}`}>
                        {releaseListLabel(invoice.retentionReleaseNumber, invoice.status)}
                      </Link>
                    </td>
                    <td>{formatInvoiceDate(invoice.issueDate)}</td>
                    <td>{formatMoney(total)}</td>
                    <td>{formatMoney(paid)}</td>
                    <td>{formatMoney(balance)}</td>
                    <td>{invoice.memo.trim() || "—"}</td>
                    <td>{status}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}
