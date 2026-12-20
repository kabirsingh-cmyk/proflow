"use client";

import { useEffect, useState } from "react";
import { formatMoney, type Invoice } from "@/lib/invoices";
import type { Job } from "@/lib/schedule";
import {
  jobHeldCents,
  retentionPercentLabel,
  stillToBillCents,
} from "@/lib/retention";
import { getWorkspaceState } from "@/lib/workspace/store";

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
  const [percent, setPercent] = useState(String((job.retentionBps ?? 0) / 100));
  const [saving, setSaving] = useState(false);
  const held = jobHeldCents(
    invoices.map((invoice) => ({
      status: invoice.status,
      jobId: invoice.jobId,
      lineItems: invoice.lineItems,
      isRetentionRelease: invoice.isRetentionRelease,
    })),
    job.id,
  );
  const stillToBill = stillToBillCents(held);

  useEffect(() => {
    setPercent(String((job.retentionBps ?? 0) / 100));
  }, [job.retentionBps]);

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
          <dd>{formatMoney(0)}</dd>
        </div>
        <div>
          <dt>Still to bill</dt>
          <dd>{formatMoney(stillToBill)}</dd>
        </div>
        <div>
          <dt>Retention collected</dt>
          <dd>{formatMoney(0)}</dd>
        </div>
      </dl>
    </div>
  );
}
