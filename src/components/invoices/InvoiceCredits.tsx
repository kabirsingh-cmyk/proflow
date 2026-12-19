"use client";

import { useMemo, useState, useSyncExternalStore, useTransition } from "react";
import { useMembershipRole } from "@/components/auth/RoleGate";
import {
  creditMemoTotalCents,
  formatCreditMemoNumber,
  invoiceCreditRoomCents,
  issuedCreditCentsForInvoice,
  issuedCreditsForInvoice,
  portalCreditMemoLine,
  type CreditMemo,
} from "@/lib/credit-memos";
import {
  formatMoney,
  invoiceBalanceCents,
  type Invoice,
} from "@/lib/invoices";
import { isOfficeOrAbove } from "@/lib/permissions";
import {
  getWorkspaceState,
  subscribeWorkspace,
  workspaceApplyCreditMemo,
  workspaceReloadAfterQuickBooksSync,
} from "@/lib/workspace/store";

function useCreditMemos(): CreditMemo[] {
  return useSyncExternalStore(
    subscribeWorkspace,
    () => getWorkspaceState().creditMemos,
    () => getWorkspaceState().creditMemos,
  );
}

async function reloadSoon() {
  await workspaceReloadAfterQuickBooksSync();
}

export function InvoiceCredits({
  invoice,
  portal = false,
}: {
  invoice: Invoice;
  portal?: boolean;
}) {
  const role = useMembershipRole();
  const office = !portal && isOfficeOrAbove(role) && role !== null;
  const memos = useCreditMemos();
  const connected = useSyncExternalStore(
    subscribeWorkspace,
    () => getWorkspaceState().quickBooksConnected,
    () => false,
  );
  const [open, setOpen] = useState(false);
  const [description, setDescription] = useState("Credit");
  const [amount, setAmount] = useState("");
  const [notes, setNotes] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const mine = useMemo(
    () =>
      memos.filter(
        (memo) =>
          memo.invoiceId === invoice.id &&
          // A void memo stays listed while its QuickBooks removal failed, so it can be retried.
          (memo.status !== "void" || memo.qboPushState === "failed"),
      ),
    [memos, invoice.id],
  );
  const issued = issuedCreditsForInvoice(memos, invoice.id);
  const issuedCents = issuedCreditCentsForInvoice(memos, invoice.id);
  const canCredit =
    invoice.status === "sent" || invoice.status === "paid" || invoice.status === "overdue";
  const room = invoiceCreditRoomCents(invoice, issuedCents);

  if (portal) {
    if (!issued.length) return null;
    return (
      <section className="portal-card">
        <h2>Credits</h2>
        <ul>
          {issued.map((memo) => (
            <li key={memo.id}>{portalCreditMemoLine(memo)}</li>
          ))}
        </ul>
      </section>
    );
  }

  if (!office && !mine.length) return null;

  function createDraft() {
    const dollars = Number(amount);
    if (!Number.isFinite(dollars) || dollars <= 0) {
      setMessage("Enter a credit amount greater than zero.");
      return;
    }
    const unitCents = Math.round(dollars * 100);
    start(() => {
      void fetch(`/api/invoices/${encodeURIComponent(invoice.id)}/credit-memos`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lineItems: [{ description: description.trim() || "Credit", quantity: 1, unitCents }],
          taxRateBps: invoice.taxRateBps,
          notes,
        }),
      })
        .then(async (res) => {
          const json = (await res.json()) as { ok?: boolean; message?: string };
          if (!res.ok || !json.ok) {
            setMessage(json.message || "Could not create the credit memo.");
            return;
          }
          setMessage("Draft credit memo created. Review it, then issue it.");
          setOpen(false);
          await reloadSoon();
        })
        .catch(() => setMessage("Could not create the credit memo."));
    });
  }

  function act(path: string, done: string) {
    start(() => {
      void fetch(path, { method: "POST" })
        .then(async (res) => {
          const json = (await res.json()) as {
            ok?: boolean;
            message?: string;
            creditMemo?: CreditMemo | null;
          };
          setMessage(json.message || done);
          // The route can change the memo even when it reports a QuickBooks failure.
          if (json.creditMemo) workspaceApplyCreditMemo(json.creditMemo);
          if (res.ok && json.ok) await reloadSoon();
        })
        .catch(() => setMessage("Something went wrong. Try again."));
    });
  }

  return (
    <section className="panel settings-panel">
      <div className="panel-head panel-head-spread">
        <div>
          <h2>Credits</h2>
          <p>
            {issuedCents <= 0
              ? "No credits issued on this invoice yet."
              : connected
                ? `${formatMoney(issuedCents)} issued. Apply it to this invoice in QuickBooks to lower the balance.`
                : `${formatMoney(issuedCents)} credited. Balance after credits ${formatMoney(invoiceBalanceCents(invoice))}.`}
          </p>
        </div>
        {office && canCredit ? (
          <button type="button" className="btn btn-primary" onClick={() => setOpen((value) => !value)}>
            Issue credit
          </button>
        ) : null}
      </div>
      {invoice.status === "paid" ? (
        <p className="field-hint">
          {connected
            ? "This invoice is paid. The credit stays as customer credit in QuickBooks. You can refund it in QuickBooks."
            : "This invoice is paid. The credit is recorded here, and the balance stays at $0.00."}
        </p>
      ) : null}
      {connected && issuedCents <= 0 ? (
        <p className="field-hint">Apply an issued credit to this invoice in QuickBooks.</p>
      ) : null}
      {open ? (
        <div className="stack-gap">
          <label className="field">
            <span className="field-label">What is being credited</span>
            <input
              className="field-control"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
            />
          </label>
          <label className="field">
            <span className="field-label">Amount before tax</span>
            <input
              className="field-control"
              inputMode="decimal"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              placeholder="120.00"
            />
          </label>
          <label className="field">
            <span className="field-label">Office notes</span>
            <textarea
              className="field-control field-textarea"
              rows={2}
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
            />
          </label>
          <p className="field-hint">Up to {formatMoney(room)} can still be credited on this invoice.</p>
          <button type="button" className="btn btn-primary" disabled={pending} onClick={createDraft}>
            Save draft
          </button>
        </div>
      ) : null}
      {message ? <p className="field-hint">{message}</p> : null}
      {mine.length ? (
        <ul className="quote-activity-list">
          {mine.map((memo) => (
            <li key={memo.id}>
              <strong>
                {formatCreditMemoNumber(memo.number)} · {memo.status} · {formatMoney(creditMemoTotalCents(memo))}
              </strong>
              {memo.notes ? <span>{memo.notes}</span> : null}
              {office && memo.qboPushState === "failed" && memo.qboPushError ? (
                <span>{memo.qboPushError}</span>
              ) : null}
              <span>
              {office && memo.status === "draft" ? (
                <button
                  type="button"
                  className="btn btn-ghost btn-tiny"
                  disabled={pending}
                  onClick={() => act(`/api/credit-memos/${encodeURIComponent(memo.id)}/issue`, "Issued")}
                >
                  Issue
                </button>
              ) : null}
              {office && memo.qboPushState === "failed" ? (
                <button
                  type="button"
                  className="btn btn-ghost btn-tiny"
                  disabled={pending}
                  onClick={() =>
                    act(`/api/credit-memos/${encodeURIComponent(memo.id)}/retry-quickbooks`, "Retried")
                  }
                >
                  Retry QuickBooks
                </button>
              ) : null}
              {office && memo.status === "issued" ? (
                <>
                  <button
                    type="button"
                    className="btn btn-ghost btn-tiny"
                    disabled={pending}
                    onClick={() => act(`/api/credit-memos/${encodeURIComponent(memo.id)}/send`, "Sent")}
                  >
                    Send credit memo
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-tiny"
                    disabled={pending}
                    onClick={() => act(`/api/credit-memos/${encodeURIComponent(memo.id)}/void`, "Voided")}
                  >
                    Void
                  </button>
                </>
              ) : null}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
