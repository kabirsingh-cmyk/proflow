import { createHash } from "crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { InvoicePaymentMethod } from "@/lib/payments";
import {
  QuickBooksApiError,
  QuickBooksAuthError,
  ensureFreshTokens,
  qbQuery,
  qbRequest,
} from "@/lib/quickbooks/api";
import {
  orgIdKey,
  readConnection,
  writeConnection,
  type QuickBooksScope,
} from "@/lib/quickbooks/connection";
import {
  jobsflowPaymentMarker,
  mapQbPaymentMethod,
  scopeQuickBooksId,
  type QbPaymentMethod,
} from "@/lib/quickbooks/map";
import type { QuickBooksTokenBundle } from "@/lib/quickbooks/types";

/**
 * Payments recorded in JobsFlow (check, cash, ACH, card) → QuickBooks Online
 * Payments, linked to the invoice's QuickBooks copy. Edits push as updates;
 * deletes delete the QuickBooks copy (Kabir, 2026-12-13). No deposit account
 * is sent, so QuickBooks puts them in Undeposited Funds (its default).
 *
 * Runs only inside syncOrgQuickBooks (the per-org lock), before the pull, so
 * a pull can't see a payment half-pushed. Belt and braces for a push that
 * dies after QuickBooks made the payment: a per-row claim, a stable
 * requestid, a search for our marker before creating, and the pull links a
 * QuickBooks payment carrying the marker instead of importing it (see
 * quickbooks_sync_payments).
 *
 * Retries: QuickBooks refusing the payment (a 4xx fault) marks it failed —
 * the office sees why and presses Retry. Anything else (reconnect needed,
 * QuickBooks down, network) leaves it pending with a note, and the next sync
 * (webhook or the 15-minute cron) tries again.
 */

const CLAIM_TTL_MS = 2 * 60 * 1000;
/** QuickBooks caps PaymentRefNum at 21 characters. */
const REF_MAX = 21;

type Row = Record<string, unknown>;

type QbPayment = { Id?: string; SyncToken?: string; PrivateNote?: string };

export type PaymentPushOutcome = "synced" | "waiting" | "pending" | "failed" | "busy";

function money(cents: number): number {
  return Math.round(cents) / 100;
}

function quote(value: string): string {
  return `'${value.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;
}

function str(value: unknown): string | null {
  return typeof value === "string" && value ? value : null;
}

/** A failure QuickBooks will keep giving until someone changes something. */
function isRefusal(err: unknown): err is QuickBooksApiError {
  return err instanceof QuickBooksApiError && err.status >= 400 && err.status < 500 && err.status !== 429;
}

function errorMessage(err: unknown): string {
  if (err instanceof QuickBooksAuthError) {
    return "QuickBooks needs reconnecting (Settings → Integrations) — will send once it's reconnected";
  }
  if (err instanceof QuickBooksApiError) {
    if (err.qbCode === "610") return "Deleted in QuickBooks — Retry sends it again as a new payment";
    return isRefusal(err)
      ? `QuickBooks: ${err.message}`
      : "Couldn't reach QuickBooks — will try again at the next sync";
  }
  return err instanceof Error ? err.message : "Couldn't send to QuickBooks";
}

/** The QuickBooks payment method that maps back to ours, so the two agree. */
async function paymentMethodRef(
  bundle: QuickBooksTokenBundle,
  method: InvoicePaymentMethod,
): Promise<string | null> {
  const rows = await qbQuery<QbPaymentMethod>(
    bundle,
    "select * from PaymentMethod where Active = true maxresults 1000",
  );
  const match = rows
    .filter((row) => row.Id)
    .sort((a, b) => Number(a.Id) - Number(b.Id))
    .find((row) => mapQbPaymentMethod(row, false) === method);
  return match?.Id ?? null;
}

async function readQbPayment(bundle: QuickBooksTokenBundle, qbId: string): Promise<QbPayment> {
  const json = await qbRequest<{ Payment?: QbPayment }>(
    bundle,
    "GET",
    `payment/${encodeURIComponent(qbId)}`,
  );
  if (!json.Payment?.Id) throw new Error("QuickBooks didn't return the payment");
  return json.Payment;
}

async function qbInvoiceCustomer(bundle: QuickBooksTokenBundle, qbInvoiceId: string): Promise<string> {
  const json = await qbRequest<{ Invoice?: { CustomerRef?: { value?: string } } }>(
    bundle,
    "GET",
    `invoice/${encodeURIComponent(qbInvoiceId)}`,
  );
  const customer = json.Invoice?.CustomerRef?.value;
  if (!customer) throw new Error("QuickBooks didn't return the invoice's customer");
  return customer;
}

/** A QuickBooks payment an earlier push made for this JobsFlow payment. */
async function findPushedQbPayment(
  bundle: QuickBooksTokenBundle,
  qbCustomerId: string,
  paymentId: string,
): Promise<QbPayment | null> {
  const rows = await qbQuery<QbPayment>(
    bundle,
    `select * from Payment where CustomerRef = ${quote(qbCustomerId)} maxresults 1000`,
  );
  const tag = jobsflowPaymentMarker(paymentId);
  return rows.find((row) => row.PrivateNote?.split("\n")[0]?.trim() === tag) ?? null;
}

async function deleteQbPayment(bundle: QuickBooksTokenBundle, qbId: string): Promise<void> {
  try {
    const live = await readQbPayment(bundle, qbId);
    await qbRequest(bundle, "POST", "payment", {
      params: { operation: "delete" },
      body: { Id: qbId, SyncToken: live.SyncToken },
    });
  } catch (err) {
    // Already gone.
    if (err instanceof QuickBooksApiError && err.qbCode === "610") return;
    throw err;
  }
}

/** Push one queued payment. Caller holds a fresh bundle. */
async function pushPayment(
  sb: SupabaseClient,
  orgId: string,
  bundle: QuickBooksTokenBundle,
  paymentId: string,
): Promise<PaymentPushOutcome> {
  const staleBefore = new Date(Date.now() - CLAIM_TTL_MS).toISOString();
  const claim = () =>
    sb
      .from("payments")
      .update({ qbo_push_state: "pushing", qbo_push_started_at: new Date().toISOString() })
      .eq("id", paymentId)
      .eq("organization_id", orgId)
      .eq("source", "jobsflow")
      .or(`qbo_push_state.eq.pending,and(qbo_push_state.eq.pushing,qbo_push_started_at.lt.${staleBefore})`)
      .select("*")
      .maybeSingle();
  const release = (patch: Row) =>
    sb
      .from("payments")
      .update({ ...patch, qbo_push_started_at: null })
      .eq("id", paymentId)
      .eq("organization_id", orgId)
      .eq("qbo_push_state", "pushing");

  const { data: claimed, error: claimError } = await claim();
  if (claimError) throw new Error(`Couldn't claim the payment: ${claimError.message}`);
  if (!claimed) return "busy";
  let row = claimed as Row;
  let created: string | null = null;

  try {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const { data: invoice, error: invoiceError } = await sb
        .from("invoices")
        .select("qbo_invoice_id")
        .eq("id", String(row.invoice_id))
        .eq("organization_id", orgId)
        .maybeSingle();
      if (invoiceError) throw new Error(`Invoice read failed: ${invoiceError.message}`);
      const qbInvoiceId = str((invoice as Row | null)?.qbo_invoice_id);
      if (!qbInvoiceId) {
        await release({
          qbo_push_state: "pending",
          qbo_push_error: "Waiting for the invoice to reach QuickBooks",
        });
        return "waiting";
      }

      const qbCustomerId = await qbInvoiceCustomer(bundle, qbInvoiceId);
      const amountCents = Number(row.amount_cents);
      const methodId = await paymentMethodRef(bundle, row.method as InvoicePaymentMethod);
      const reference = String(row.reference ?? "").trim().slice(0, REF_MAX);
      const body: Row = {
        CustomerRef: { value: qbCustomerId },
        TotalAmt: money(amountCents),
        TxnDate: String(row.received_on).slice(0, 10),
        PaymentRefNum: reference,
        ...(methodId ? { PaymentMethodRef: { value: methodId } } : {}),
        PrivateNote: `${jobsflowPaymentMarker(paymentId)}\nRecorded in JobsFlow`,
        Line: [
          {
            Amount: money(amountCents),
            LinkedTxn: [{ TxnId: qbInvoiceId, TxnType: "Invoice" }],
          },
        ],
      };

      let qbId = str(row.qbo_payment_id) ?? created;
      if (!qbId) qbId = (await findPushedQbPayment(bundle, qbCustomerId, paymentId))?.Id ?? null;

      let saved: QbPayment;
      if (qbId) {
        const live = await readQbPayment(bundle, qbId);
        const json = await qbRequest<{ Payment?: QbPayment }>(bundle, "POST", "payment", {
          body: { ...body, Id: qbId, SyncToken: live.SyncToken, sparse: true },
        });
        if (!json.Payment?.Id) throw new Error("QuickBooks didn't return the updated payment");
        saved = json.Payment;
      } else {
        // QuickBooks answers a repeat of the same requestid with the first
        // result instead of making a second payment.
        const requestId = createHash("sha256")
          .update(`jobsflow-payment-create:${orgId}:${paymentId}:${JSON.stringify(body)}`)
          .digest("hex")
          .slice(0, 36);
        const json = await qbRequest<{ Payment?: QbPayment }>(bundle, "POST", "payment", {
          params: { requestid: requestId },
          body,
        });
        if (!json.Payment?.Id) throw new Error("QuickBooks didn't return the new payment");
        saved = json.Payment;
      }
      created = saved.Id ?? null;

      const link = {
        qbo_payment_id: saved.Id,
        qbo_sync_token: saved.SyncToken ?? null,
        // The id the pull gives this QuickBooks payment: it finds it here.
        external_id: scopeQuickBooksId(`qb-pay-${saved.Id}-${qbInvoiceId}`, orgIdKey(orgId)),
        qbo_pushed_at: new Date().toISOString(),
        qbo_push_started_at: null,
      };
      const { data: done, error: doneError } = await sb
        .from("payments")
        .update({ ...link, qbo_push_state: "synced", qbo_push_error: null })
        .eq("id", paymentId)
        .eq("organization_id", orgId)
        .eq("qbo_push_state", "pushing")
        .select("id")
        .maybeSingle();
      if (doneError) throw new Error(`Couldn't save the QuickBooks link: ${doneError.message}`);
      if (done) return "synced";

      // Edited while we pushed (now pending): keep the link, send again.
      const { data: again, error: againError } = await sb
        .from("payments")
        .update({ ...link, qbo_push_state: "pushing", qbo_push_started_at: new Date().toISOString() })
        .eq("id", paymentId)
        .eq("organization_id", orgId)
        .eq("qbo_push_state", "pending")
        .select("*")
        .maybeSingle();
      if (againError) throw new Error(`Couldn't save the QuickBooks link: ${againError.message}`);
      if (again) {
        row = again as Row;
        continue;
      }

      // Deleted while we pushed: take back what we just made. The delete's
      // own queue entry finds nothing left to do.
      const { data: still } = await sb
        .from("payments")
        .select("id")
        .eq("id", paymentId)
        .eq("organization_id", orgId)
        .maybeSingle();
      if (!still && saved.Id) {
        await deleteQbPayment(bundle, saved.Id);
        await sb
          .from("quickbooks_payment_deletes")
          .delete()
          .eq("payment_id", paymentId)
          .eq("organization_id", orgId);
      }
      return "synced";
    }
    return "pending";
  } catch (err) {
    const message = errorMessage(err);
    const refused = isRefusal(err);
    await release({
      qbo_push_state: refused ? "failed" : "pending",
      qbo_push_error: message,
      // QuickBooks says it no longer has it: Retry makes a new one.
      ...(err instanceof QuickBooksApiError && err.qbCode === "610"
        ? { qbo_payment_id: null, qbo_sync_token: null, external_id: null }
        : {}),
    });
    if (err instanceof QuickBooksAuthError) throw err;
    return refused ? "failed" : "pending";
  }
}

/** Delete the QuickBooks copy of one payment deleted in JobsFlow. */
async function pushPaymentDelete(
  sb: SupabaseClient,
  orgId: string,
  bundle: QuickBooksTokenBundle,
  row: Row,
): Promise<"deleted" | "failed" | "pending"> {
  const paymentId = String(row.payment_id);
  try {
    let qbId = str(row.qbo_payment_id);
    const qbInvoiceId = str(row.qbo_invoice_id);
    if (!qbId && qbInvoiceId) {
      const customer = await qbInvoiceCustomer(bundle, qbInvoiceId);
      qbId = (await findPushedQbPayment(bundle, customer, paymentId))?.Id ?? null;
    }
    if (qbId) await deleteQbPayment(bundle, qbId);
    await sb
      .from("quickbooks_payment_deletes")
      .delete()
      .eq("payment_id", paymentId)
      .eq("organization_id", orgId);
    return "deleted";
  } catch (err) {
    if (err instanceof QuickBooksAuthError) throw err;
    if (!isRefusal(err)) return "pending";
    // QuickBooks won't delete it: say so on the invoice and stop trying.
    const label = `Couldn't delete payment from QuickBooks (${String(row.summary ?? "")}) — ${errorMessage(err)}. Delete it in QuickBooks.`;
    const { data: invoice } = await sb
      .from("invoice_staff")
      .select("activity")
      .eq("invoice_id", String(row.invoice_id))
      .eq("organization_id", orgId)
      .maybeSingle();
    const activity = Array.isArray((invoice as Row | null)?.activity)
      ? (((invoice as Row).activity as unknown[]) ?? [])
      : [];
    const nextActivity = [
      ...activity,
      {
        id: `iact_${createHash("sha256").update(`${paymentId}:${Date.now()}`).digest("hex").slice(0, 12)}`,
        at: new Date().toISOString(),
        label,
      },
    ];
    if (invoice) {
      await sb
        .from("invoice_staff")
        .update({ activity: nextActivity, updated_at: new Date().toISOString() })
        .eq("invoice_id", String(row.invoice_id))
        .eq("organization_id", orgId);
    } else {
      await sb.from("invoice_staff").insert({
        invoice_id: String(row.invoice_id),
        organization_id: orgId,
        activity: nextActivity,
      });
    }
    await sb
      .from("invoices")
      .update({ updated_at: new Date().toISOString() })
      .eq("id", String(row.invoice_id))
      .eq("organization_id", orgId);
    await sb
      .from("quickbooks_payment_deletes")
      .delete()
      .eq("payment_id", paymentId)
      .eq("organization_id", orgId);
    return "failed";
  }
}

/**
 * Send every queued payment change in the org to QuickBooks: deletes, then
 * new/edited payments. Called by syncOrgQuickBooks after invoices are pushed
 * (so a payment's invoice is usually there by now) and before the pull.
 * Throws QuickBooksAuthError (after leaving the rows queued) when the org
 * must reconnect.
 */
export async function pushPendingPayments(
  sb: SupabaseClient,
  orgId: string,
): Promise<{ pushed: number; failed: number; waiting: number; deleted: number }> {
  const counts = { pushed: 0, failed: 0, waiting: 0, deleted: 0 };
  const staleBefore = new Date(Date.now() - CLAIM_TTL_MS).toISOString();
  const [queuedRes, deletesRes] = await Promise.all([
    sb
      .from("payments")
      .select("id")
      .eq("organization_id", orgId)
      .eq("source", "jobsflow")
      .or(`qbo_push_state.eq.pending,and(qbo_push_state.eq.pushing,qbo_push_started_at.lt.${staleBefore})`)
      .order("created_at")
      .limit(50),
    sb.from("quickbooks_payment_deletes").select("*").eq("organization_id", orgId).limit(50),
  ]);
  if (queuedRes.error) throw new Error(`Queued payments read failed: ${queuedRes.error.message}`);
  if (deletesRes.error) throw new Error(`Payment deletes read failed: ${deletesRes.error.message}`);
  const queued = (queuedRes.data ?? []) as Row[];
  const deletes = (deletesRes.data ?? []) as Row[];
  if (queued.length === 0 && deletes.length === 0) return counts;

  const scope: QuickBooksScope = { kind: "org", orgId, userId: null, sb, idKey: orgIdKey(orgId) };
  const connection = await readConnection(scope);
  if (!connection || connection.bundle.mode !== "live") return counts;
  let bundle = connection.bundle;
  try {
    const fresh = await ensureFreshTokens(bundle);
    if (fresh !== bundle) {
      await writeConnection(scope, fresh);
      bundle = fresh;
    }
  } catch (err) {
    // Left queued; they go at the first sync after reconnecting.
    if (err instanceof QuickBooksAuthError && queued.length > 0) {
      await sb
        .from("payments")
        .update({ qbo_push_error: errorMessage(err) })
        .eq("organization_id", orgId)
        .eq("qbo_push_state", "pending")
        .in("id", queued.map((row) => String(row.id)));
    }
    throw err;
  }

  for (const row of deletes) {
    const outcome = await pushPaymentDelete(sb, orgId, bundle, row);
    if (outcome === "deleted") counts.deleted += 1;
    else if (outcome === "failed") counts.failed += 1;
  }
  for (const row of queued) {
    const outcome = await pushPayment(sb, orgId, bundle, String(row.id));
    if (outcome === "synced") counts.pushed += 1;
    else if (outcome === "failed") counts.failed += 1;
    else if (outcome === "waiting") counts.waiting += 1;
  }
  return counts;
}
