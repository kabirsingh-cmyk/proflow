"use client";

import { useMemo, useSyncExternalStore } from "react";
import Link from "next/link";
import {
  creditMemoTotalCents,
  formatCreditMemoNumber,
  type CreditMemo,
} from "@/lib/credit-memos";
import { formatMoney } from "@/lib/invoices";
import { getWorkspaceState, subscribeWorkspace } from "@/lib/workspace/store";

export function CustomerCreditMemos({ customerId }: { customerId: string }) {
  const memos = useSyncExternalStore(
    subscribeWorkspace,
    () => getWorkspaceState().creditMemos,
    () => getWorkspaceState().creditMemos,
  );
  const mine = useMemo(
    () =>
      memos
        .filter((memo) => memo.customerId === customerId)
        .sort((a, b) => b.number - a.number),
    [memos, customerId],
  );
  if (!mine.length) return null;
  return (
    <section className="panel settings-panel">
      <div className="panel-head">
        <div>
          <h2>Credit memos</h2>
          <p>Credits on this customer’s invoices.</p>
        </div>
      </div>
      <ul className="quote-activity-list">
        {mine.map((memo: CreditMemo) => (
          <li key={memo.id}>
            <strong>
              {formatCreditMemoNumber(memo.number)} · {memo.status} · {formatMoney(creditMemoTotalCents(memo))}
            </strong>
            {memo.invoiceId ? (
              <Link href={`/invoices/${memo.invoiceId}`} className="text-link">
                Open invoice
              </Link>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
