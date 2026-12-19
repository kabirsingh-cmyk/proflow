import { createHash } from "crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { displayName, type Customer, type Site } from "@/lib/customers";
import { creditMemoTotalCents, type CreditMemo } from "@/lib/credit-memos";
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
import type { QuickBooksTokenBundle } from "@/lib/quickbooks/types";
import { customerFromRows, siteFromRow } from "@/lib/workspace/mappers";
import { loadCreditMemo } from "@/lib/credit-memo-server";
import {
  buildQbCreditMemoBody as buildBody,
  creditMemoMarker,
  qbCreditMemoDeleteRequest,
} from "@/lib/quickbooks/credit-memo-body";

/**
 * Push one issued JobsFlow credit memo to QuickBooks as a CreditMemo.
 * Applying it to an invoice happens in QuickBooks. The existing payment pull
 * already maps that Payment to a $0 "Credit memo" payment.
 */

const CLAIM_TTL_MS = 2 * 60 * 1000;

type Row = Record<string, unknown>;

export type CreditMemoPushResult = {
  outcome: "synced" | "mismatch" | "failed" | "pending" | "busy" | "skipped";
  message: string;
  creditMemo: CreditMemo | null;
};

function marker(id: string): string {
  return creditMemoMarker(id);
}

function money(cents: number): number {
  return Math.round(cents) / 100;
}

function quote(value: string): string {
  return `'${value.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;
}

type Prefs = { customNumbers: boolean; usingSalesTax: boolean };

type QbCreditMemo = {
  Id?: string;
  SyncToken?: string;
  TotalAmt?: number;
  RemainingCredit?: number;
  PrivateNote?: string;
};

async function readPrefs(bundle: QuickBooksTokenBundle): Promise<Prefs> {
  const json = await qbRequest<{
    Preferences?: {
      SalesFormsPrefs?: { CustomTxnNumbers?: boolean };
      TaxPrefs?: { UsingSalesTax?: boolean; PartnerTaxEnabled?: boolean };
    };
  }>(bundle, "GET", "preferences");
  const prefs = json.Preferences ?? {};
  return {
    customNumbers: prefs.SalesFormsPrefs?.CustomTxnNumbers === true,
    usingSalesTax:
      prefs.TaxPrefs?.UsingSalesTax === true ||
      prefs.TaxPrefs?.PartnerTaxEnabled === true,
  };
}

async function salesTaxCodeId(
  bundle: QuickBooksTokenBundle,
  taxRateBps: number,
): Promise<string | null> {
  const [codes, rates] = await Promise.all([
    qbQuery<{
      Id?: string;
      Taxable?: boolean;
      SalesTaxRateList?: { TaxRateDetail?: Array<{ TaxRateRef?: { value?: string } }> };
    }>(bundle, "select * from TaxCode where Active = true maxresults 1000"),
    qbQuery<{ Id?: string; RateValue?: number }>(
      bundle,
      "select * from TaxRate where Active = true maxresults 1000",
    ),
  ]);
  const rateById = new Map(rates.map((rate) => [rate.Id, Number(rate.RateValue ?? 0)]));
  const taxable = codes
    .filter((code) => code.Id && code.Taxable !== false && code.Id !== "TAX" && code.Id !== "NON")
    .filter((code) => (code.SalesTaxRateList?.TaxRateDetail ?? []).length > 0)
    .sort((a, b) => Number(a.Id) - Number(b.Id));
  const combinedBps = (code: (typeof taxable)[number]) =>
    Math.round(
      (code.SalesTaxRateList?.TaxRateDetail ?? []).reduce(
        (sum, detail) => sum + (rateById.get(detail.TaxRateRef?.value) ?? 0),
        0,
      ) * 100,
    );
  const pick = taxable.find((code) => combinedBps(code) === taxRateBps) ?? taxable[0];
  return pick?.Id ?? null;
}

async function serviceItemId(bundle: QuickBooksTokenBundle): Promise<string> {
  const items = await qbQuery<{ Id?: string; Name?: string; Type?: string }>(
    bundle,
    "select * from Item where Active = true maxresults 1000",
  );
  const service = items.filter((item) => item.Id && item.Type === "Service");
  const pick =
    service.find((item) => item.Name?.trim().toLowerCase() === "services") ??
    service[0] ??
    items.find((item) => item.Id && item.Type === "NonInventory");
  if (!pick?.Id) {
    throw new Error('QuickBooks has no service item to book lines to — add one (e.g. "Services") in QuickBooks');
  }
  return pick.Id;
}

function billingSite(customer: Customer): Site | null {
  return (
    customer.sites.find((site) => site.isBilling) ??
    customer.sites.find((site) => site.isPrimary) ??
    customer.sites[0] ??
    null
  );
}

function qbDisplayName(customer: Customer): string {
  return displayName(customer).replace(/[:\t\n\r]/g, " ").replace(/\s+/g, " ").trim().slice(0, 100);
}

async function resolveQbCustomer(
  sb: SupabaseClient,
  orgId: string,
  bundle: QuickBooksTokenBundle,
  customer: Customer,
): Promise<string> {
  const importedPrefix = `qb-cus-${orgIdKey(orgId)}-`;
  if (customer.id.startsWith(importedPrefix)) return customer.id.slice(importedPrefix.length);
  const { data } = await sb
    .from("customers")
    .select("qbo_customer_id")
    .eq("id", customer.id)
    .eq("organization_id", orgId)
    .maybeSingle();
  const stored = (data as Row | null)?.qbo_customer_id;
  if (typeof stored === "string" && stored) return stored;

  const name = qbDisplayName(customer);
  const existing = await qbQuery<{ Id?: string }>(
    bundle,
    `select * from Customer where DisplayName = ${quote(name)}`,
  );
  if (existing[0]?.Id) return existing[0].Id;

  const site = billingSite(customer);
  const created = await qbRequest<{ Customer?: { Id?: string } }>(bundle, "POST", "customer", {
    body: {
      DisplayName: name,
      ...(customer.email.trim() ? { PrimaryEmailAddr: { Address: customer.email.trim() } } : {}),
      ...(site
        ? {
            BillAddr: {
              Line1: site.line1,
              City: site.city,
              CountrySubDivisionCode: site.state,
              PostalCode: site.zip,
            },
          }
        : {}),
    },
  });
  if (!created.Customer?.Id) throw new Error("QuickBooks didn't return the new customer's id");
  await sb
    .from("customers")
    .update({ qbo_customer_id: created.Customer.Id })
    .eq("id", customer.id)
    .eq("organization_id", orgId)
    .is("qbo_customer_id", null);
  return created.Customer.Id;
}

/**
 * CreditMemo body. Same customer, item, and tax approach as an invoice:
 * tax after discount, tax code only when the company uses sales tax.
 * DocNumber only when the company uses custom numbers.
 */
export function buildQbCreditMemoBody(
  memo: CreditMemo,
  customer: Customer,
  ids: { customer: string; item: string; taxCode: string | null },
  prefs: Prefs,
): Row {
  return buildBody(memo, customer.email, ids, prefs);
}

async function findPushed(
  bundle: QuickBooksTokenBundle,
  qbCustomerId: string,
  memoId: string,
): Promise<QbCreditMemo | null> {
  const rows = await qbQuery<QbCreditMemo>(
    bundle,
    `select * from CreditMemo where CustomerRef = ${quote(qbCustomerId)} maxresults 1000`,
  );
  const tag = marker(memoId);
  return rows.find((row) => row.PrivateNote?.split("\n")[0]?.trim() === tag) ?? null;
}

async function readQbCreditMemo(
  bundle: QuickBooksTokenBundle,
  qbId: string,
): Promise<QbCreditMemo> {
  const json = await qbRequest<{ CreditMemo?: QbCreditMemo }>(
    bundle,
    "GET",
    `creditmemo/${encodeURIComponent(qbId)}`,
  );
  if (!json.CreditMemo?.Id) throw new Error("QuickBooks didn't return the credit memo");
  return json.CreditMemo;
}

function pushErrorMessage(err: unknown): string {
  if (err instanceof QuickBooksApiError) return `QuickBooks: ${err.message}`;
  if (err instanceof QuickBooksAuthError) {
    return "QuickBooks needs reconnecting (Settings → Integrations)";
  }
  return err instanceof Error ? err.message : "Push to QuickBooks failed";
}

async function saveStaff(
  sb: SupabaseClient,
  orgId: string,
  id: string,
  patch: Row,
) {
  const { error } = await sb
    .from("credit_memo_staff")
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq("credit_memo_id", id)
    .eq("organization_id", orgId);
  if (error) throw new Error(error.message);
}

export async function creditMemoAppliedInQuickBooks(
  sb: SupabaseClient,
  orgId: string,
  memo: CreditMemo,
): Promise<boolean> {
  if (!memo.qboId) return false;
  const scope: QuickBooksScope = { kind: "org", orgId, userId: null, sb, idKey: orgIdKey(orgId) };
  const connection = await readConnection(scope);
  if (!connection || connection.bundle.mode !== "live") return false;
  let bundle = connection.bundle;
  const fresh = await ensureFreshTokens(bundle);
  if (fresh !== bundle) {
    await writeConnection(scope, fresh);
    bundle = fresh;
  }
  const live = await readQbCreditMemo(bundle, memo.qboId);
  const total = Math.round((live.TotalAmt ?? 0) * 100);
  const remaining = Math.round((live.RemainingCredit ?? live.TotalAmt ?? 0) * 100);
  return remaining < total;
}

export async function pushCreditMemoToQuickBooks(
  sb: SupabaseClient,
  orgId: string,
  memoId: string,
): Promise<CreditMemoPushResult> {
  const scope: QuickBooksScope = { kind: "org", orgId, userId: null, sb, idKey: orgIdKey(orgId) };
  const connection = await readConnection(scope);
  const before = await loadCreditMemo(sb, orgId, memoId);
  if (!before) return { outcome: "skipped", message: "Credit memo not found", creditMemo: null };
  if (!connection || connection.bundle.mode !== "live") {
    return { outcome: "skipped", message: "QuickBooks isn't connected", creditMemo: before };
  }
  if (before.status === "draft") {
    return { outcome: "skipped", message: "Issue the credit memo before sending it to QuickBooks", creditMemo: before };
  }

  const staleBefore = new Date(Date.now() - CLAIM_TTL_MS).toISOString();
  const { data: claimed, error: claimError } = await sb
    .from("credit_memo_staff")
    .update({ qbo_push_state: "pushing", qbo_push_started_at: new Date().toISOString() })
    .eq("credit_memo_id", memoId)
    .eq("organization_id", orgId)
    .or(`qbo_push_state.is.null,qbo_push_state.neq.pushing,qbo_push_started_at.lt.${staleBefore}`)
    .select("credit_memo_id")
    .maybeSingle();
  if (claimError) throw new Error(claimError.message);
  if (!claimed) {
    return { outcome: "busy", message: "Already sending this credit memo to QuickBooks", creditMemo: before };
  }

  let bundle = connection.bundle;
  try {
    const fresh = await ensureFreshTokens(bundle);
    if (fresh !== bundle) {
      await writeConnection(scope, fresh);
      bundle = fresh;
    }
    const memo = (await loadCreditMemo(sb, orgId, memoId)) ?? before;

    if (memo.status === "void") {
      if (!memo.qboId) {
        await saveStaff(sb, orgId, memoId, {
          qbo_push_state: null,
          qbo_push_error: null,
          qbo_push_started_at: null,
        });
        return {
          outcome: "skipped",
          message: "Voided before it reached QuickBooks",
          creditMemo: await loadCreditMemo(sb, orgId, memoId),
        };
      }
      try {
        if (await creditMemoAppliedInQuickBooks(sb, orgId, memo)) {
          throw new Error(
            "QuickBooks already applied this credit memo to a payment. Unapply it in QuickBooks, then retry.",
          );
        }
        const live = await readQbCreditMemo(bundle, memo.qboId);
        await qbRequest(
          bundle,
          "POST",
          "creditmemo",
          qbCreditMemoDeleteRequest(memo.qboId, live.SyncToken),
        );
      } catch (err) {
        // 610: already deleted in QuickBooks.
        if (!(err instanceof QuickBooksApiError && err.qbCode === "610")) throw err;
      }
      // QuickBooks no longer has it, so drop the link.
      await saveStaff(sb, orgId, memoId, {
        qbo_id: null,
        qbo_sync_token: null,
        qbo_push_state: "synced",
        qbo_push_error: null,
        qbo_push_started_at: null,
      });
      return {
        outcome: "synced",
        message: "Removed from QuickBooks",
        creditMemo: await loadCreditMemo(sb, orgId, memoId),
      };
    }

    const { data: customerRow } = await sb
      .from("customers")
      .select("*")
      .eq("id", memo.customerId)
      .eq("organization_id", orgId)
      .maybeSingle();
    if (!customerRow) throw new Error("The credit memo's customer wasn't found");
    const { data: siteRows } = await sb
      .from("sites")
      .select("*")
      .eq("customer_id", memo.customerId)
      .eq("organization_id", orgId);
    const customer = customerFromRows(
      customerRow as Row,
      ((siteRows ?? []) as Row[]).map((site) => siteFromRow(site)),
      [],
    );
    const qbCustomerId = await resolveQbCustomer(sb, orgId, bundle, customer);
    const [prefs, item] = await Promise.all([readPrefs(bundle), serviceItemId(bundle)]);
    const taxCode =
      prefs.usingSalesTax && memo.taxRateBps > 0
        ? await salesTaxCodeId(bundle, memo.taxRateBps)
        : null;
    const body = buildQbCreditMemoBody(
      memo,
      customer,
      { customer: qbCustomerId, item, taxCode },
      prefs,
    );

    let qbId = memo.qboId;
    if (!qbId) {
      const earlier = await findPushed(bundle, qbCustomerId, memo.id);
      if (earlier?.Id) qbId = earlier.Id;
    }

    let saved: QbCreditMemo;
    if (qbId) {
      const syncToken = memo.qboSyncToken ?? (await readQbCreditMemo(bundle, qbId)).SyncToken ?? null;
      const json = await qbRequest<{ CreditMemo?: QbCreditMemo }>(bundle, "POST", "creditmemo", {
        body: { ...body, Id: qbId, SyncToken: syncToken, sparse: true },
      });
      if (!json.CreditMemo?.Id) throw new Error("QuickBooks didn't return the updated credit memo");
      saved = json.CreditMemo;
    } else {
      const requestId = createHash("sha256")
        .update(`jobsflow-credit-memo-create:${orgId}:${memo.id}:${JSON.stringify(body)}`)
        .digest("hex")
        .slice(0, 36);
      const json = await qbRequest<{ CreditMemo?: QbCreditMemo }>(bundle, "POST", "creditmemo", {
        params: { requestid: requestId },
        body,
      });
      if (!json.CreditMemo?.Id) throw new Error("QuickBooks didn't return the new credit memo");
      saved = json.CreditMemo;
    }

    const qbTotal = Math.round((saved.TotalAmt ?? 0) * 100);
    const ours = creditMemoTotalCents(memo);
    const matches = qbTotal === ours;
    const message = matches
      ? "Sent to QuickBooks"
      : `In QuickBooks, but its total is $${(qbTotal / 100).toFixed(2)} vs $${(ours / 100).toFixed(2)} here — check sales tax in QuickBooks`;
    await saveStaff(sb, orgId, memoId, {
      qbo_id: saved.Id,
      qbo_sync_token: saved.SyncToken ?? null,
      qbo_push_state: matches ? "synced" : "mismatch",
      qbo_push_error: matches ? null : message,
      qbo_push_started_at: null,
    });
    return {
      outcome: matches ? "synced" : "mismatch",
      message,
      creditMemo: await loadCreditMemo(sb, orgId, memoId),
    };
  } catch (err) {
    const message = pushErrorMessage(err);
    await saveStaff(sb, orgId, memoId, {
      qbo_push_state: "failed",
      qbo_push_error: message,
      qbo_push_started_at: null,
    }).catch(() => undefined);
    return {
      outcome: "failed",
      message,
      creditMemo: await loadCreditMemo(sb, orgId, memoId),
    };
  }
}

export async function pushPendingCreditMemos(
  sb: SupabaseClient,
  orgId: string,
): Promise<{ pushed: number; failed: number }> {
  const staleBefore = new Date(Date.now() - CLAIM_TTL_MS).toISOString();
  const { data, error } = await sb
    .from("credit_memo_staff")
    .select("credit_memo_id")
    .eq("organization_id", orgId)
    .or(`qbo_push_state.eq.pending,and(qbo_push_state.eq.pushing,qbo_push_started_at.lt.${staleBefore})`)
    .limit(50);
  if (error) throw new Error(error.message);
  let pushed = 0;
  let failed = 0;
  for (const row of (data ?? []) as Row[]) {
    const result = await pushCreditMemoToQuickBooks(sb, orgId, String(row.credit_memo_id));
    if (result.outcome === "failed") failed += 1;
    else if (result.outcome === "synced" || result.outcome === "mismatch") pushed += 1;
  }
  return { pushed, failed };
}
