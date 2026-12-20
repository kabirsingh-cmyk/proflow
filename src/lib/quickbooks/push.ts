import { createHash } from "crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { displayName, type Customer, type Site } from "@/lib/customers";
import {
  invoiceTaxCents,
  invoiceTotalCents,
  lineSubtotalCents,
  type Invoice,
} from "@/lib/invoices";
import {
  invoiceHasRetentionLine,
  invoiceHasRetentionReleaseLine,
  RETENTION_QBO_BLOCK_MESSAGE,
} from "@/lib/retention";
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
import {
  customerFromRows,
  invoiceFromRow,
  mergeInvoiceStaff,
  siteFromRow,
} from "@/lib/workspace/mappers";
import { loadOneStaff, patchInvoiceStaff } from "@/lib/workspace/staff-rows";

/**
 * Push one JobsFlow invoice to QuickBooks Online: create it the first time,
 * update it after an edit, void it when it's voided here.
 *
 * Safe to call twice: a claim on the invoice row (qbo_push_state = 'pushing')
 * lets one push run at a time, and before creating we look for a QuickBooks
 * invoice already carrying this invoice's marker (a push that created it but
 * died before saving the id), and send a stable requestid.
 *
 * Runs with whatever client the caller has: the office user's (send route,
 * Retry) or the service role (scheduled sync).
 */

/** A claim older than this is a crashed push and can be retaken. */
const CLAIM_TTL_MS = 2 * 60 * 1000;

type Row = Record<string, unknown>;

export type QuickBooksPushOutcome =
  | "synced"
  | "mismatch"
  | "failed"
  | "pending"
  | "busy"
  | "skipped";

export type QuickBooksPushResult = {
  outcome: QuickBooksPushOutcome;
  message: string;
  invoice: Invoice | null;
};

/** Written into the QuickBooks invoice's private note; finds it again on a retry. */
function marker(invoiceId: string): string {
  return `JobsFlow invoice ${invoiceId}`;
}

function money(cents: number): number {
  return Math.round(cents) / 100;
}

function dollars(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

/** QuickBooks query strings quote with ' and escape with a backslash. */
function quote(value: string): string {
  return `'${value.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;
}

type QbInvoice = {
  Id?: string;
  SyncToken?: string;
  TotalAmt?: number;
  Balance?: number;
  PrivateNote?: string;
  InvoiceLink?: string;
};

type Prefs = {
  customNumbers: boolean;
  usingSalesTax: boolean;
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

type QbTaxCode = {
  Id?: string;
  Name?: string;
  Taxable?: boolean;
  TaxGroup?: boolean;
  SalesTaxRateList?: { TaxRateDetail?: Array<{ TaxRateRef?: { value?: string } }> };
};

/**
 * The QuickBooks tax code (tax group) a taxed invoice is filed under.
 * QuickBooks only takes JobsFlow's tax amount when the invoice also names a
 * tax code (TxnTaxDetail.TxnTaxCodeRef); without one it books no tax. Picks
 * the code whose combined rate equals the invoice's rate, else the first
 * taxable one. With automated sales tax QuickBooks may file it under its own
 * code instead; the amount still stands. Null when QuickBooks has none.
 */
async function salesTaxCodeId(
  bundle: QuickBooksTokenBundle,
  taxRateBps: number,
): Promise<string | null> {
  const [codes, rates] = await Promise.all([
    qbQuery<QbTaxCode>(bundle, "select * from TaxCode where Active = true maxresults 1000"),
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
  const combinedBps = (code: QbTaxCode) =>
    Math.round(
      (code.SalesTaxRateList?.TaxRateDetail ?? []).reduce(
        (sum, detail) => sum + (rateById.get(detail.TaxRateRef?.value) ?? 0),
        0,
      ) * 100,
    );
  const pick = taxable.find((code) => combinedBps(code) === taxRateBps) ?? taxable[0];
  return pick?.Id ?? null;
}

/** The item every pushed line is booked to: "Services", else any service item. */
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

/** QuickBooks DisplayName: unique, max 100 chars, no colon (used for sub-customers). */
function qbDisplayName(customer: Customer): string {
  return displayName(customer).replace(/[:\t\n\r]/g, " ").replace(/\s+/g, " ").trim().slice(0, 100);
}

async function findQbCustomerByName(
  bundle: QuickBooksTokenBundle,
  name: string,
): Promise<string | null> {
  const rows = await qbQuery<{ Id?: string }>(
    bundle,
    `select * from Customer where DisplayName = ${quote(name)}`,
  );
  return rows[0]?.Id ?? null;
}

/**
 * The QuickBooks Customer.Id for this invoice's customer: from the id of a
 * customer that came from QuickBooks, the stored link, a QuickBooks customer
 * with the same display name, or a new QuickBooks customer.
 */
async function resolveQbCustomer(
  sb: SupabaseClient,
  orgId: string,
  bundle: QuickBooksTokenBundle,
  customer: Customer,
  storedId: string | null,
): Promise<string> {
  const importedPrefix = `qb-cus-${orgIdKey(orgId)}-`;
  if (customer.id.startsWith(importedPrefix)) return customer.id.slice(importedPrefix.length);
  if (storedId) return storedId;

  const name = qbDisplayName(customer);
  let qbId = await findQbCustomerByName(bundle, name);
  if (!qbId) {
    const site = billingSite(customer);
    const body: Row = {
      DisplayName: name,
      ...(customer.companyName.trim() ? { CompanyName: customer.companyName.trim().slice(0, 100) } : {}),
      ...(customer.firstName.trim() ? { GivenName: customer.firstName.trim().slice(0, 100) } : {}),
      ...(customer.lastName.trim() ? { FamilyName: customer.lastName.trim().slice(0, 100) } : {}),
      ...(customer.email.trim() ? { PrimaryEmailAddr: { Address: customer.email.trim() } } : {}),
      ...(customer.phone.trim() ? { PrimaryPhone: { FreeFormNumber: customer.phone.trim() } } : {}),
      ...(site
        ? {
            BillAddr: {
              Line1: site.line1,
              Line2: site.line2 || undefined,
              City: site.city,
              CountrySubDivisionCode: site.state,
              PostalCode: site.zip,
              Country: site.country || undefined,
            },
          }
        : {}),
    };
    try {
      const created = await qbRequest<{ Customer?: { Id?: string } }>(bundle, "POST", "customer", {
        body,
      });
      qbId = created.Customer?.Id ?? null;
    } catch (err) {
      // Another push created it a moment ago, or the name belongs to a
      // vendor/employee (QuickBooks names are unique across all three).
      if (!(err instanceof QuickBooksApiError) || err.qbCode !== "6240") throw err;
      qbId = await findQbCustomerByName(bundle, name);
      if (!qbId) {
        throw new Error(
          `QuickBooks already has a vendor or employee named "${name}" — rename the customer in JobsFlow or QuickBooks`,
        );
      }
    }
    if (!qbId) throw new Error("QuickBooks didn't return the new customer's id");
  }

  // Keep the link. If someone else linked this customer meanwhile, use theirs.
  const { data: linked, error } = await sb
    .from("customers")
    .update({ qbo_customer_id: qbId })
    .eq("id", customer.id)
    .eq("organization_id", orgId)
    .is("qbo_customer_id", null)
    .select("qbo_customer_id")
    .maybeSingle();
  if (error) {
    throw new Error(
      error.code === "23505"
        ? `QuickBooks customer "${name}" is already linked to another JobsFlow customer`
        : `Couldn't save the QuickBooks customer link: ${error.message}`,
    );
  }
  if (!linked) {
    const { data } = await sb
      .from("customers")
      .select("qbo_customer_id")
      .eq("id", customer.id)
      .eq("organization_id", orgId)
      .maybeSingle();
    const theirs = (data as Row | null)?.qbo_customer_id;
    if (typeof theirs === "string" && theirs) return theirs;
  }
  return qbId;
}

/**
 * The QuickBooks invoice body. Lines go 1:1 onto one service item; negative
 * lines (discounts, credits) become one amount discount, taken before tax,
 * which is how JobsFlow taxes (tax = rate × subtotal after discounts). Tax is
 * sent as JobsFlow's amount under a QuickBooks tax code (QuickBooks ignores an
 * amount without one); the total check after the push catches any difference.
 */
export function buildQbInvoiceBody(
  invoice: Invoice,
  customer: Customer,
  ids: { customer: string; item: string; taxCode: string | null },
  prefs: Prefs,
): Row {
  const taxable = prefs.usingSalesTax && invoice.taxRateBps > 0 && ids.taxCode !== null;
  const taxCode = prefs.usingSalesTax ? { TaxCodeRef: { value: taxable ? "TAX" : "NON" } } : {};
  const lines: Row[] = [];
  let discountCents = 0;
  const discountNames: string[] = [];
  for (const line of invoice.lineItems) {
    if (line.heading) continue;
    const amount = lineSubtotalCents(line);
    if (amount < 0) {
      discountCents += -amount;
      if (line.description.trim()) discountNames.push(line.description.trim());
      continue;
    }
    if (amount === 0 && !line.description.trim()) continue;
    lines.push({
      DetailType: "SalesItemLineDetail",
      Amount: money(amount),
      Description: line.description.trim().slice(0, 4000) || undefined,
      SalesItemLineDetail: {
        ItemRef: { value: ids.item },
        Qty: line.quantity,
        UnitPrice: line.unitCents / 100,
        ...taxCode,
      },
    });
  }
  if (discountCents > 0) {
    lines.push({
      DetailType: "DiscountLineDetail",
      Amount: money(discountCents),
      Description: discountNames.join("; ").slice(0, 4000) || "Discount",
      DiscountLineDetail: { PercentBased: false },
    });
  }

  const notes = invoice.notes.trim();
  const email = customer.email.trim();
  return {
    CustomerRef: { value: ids.customer },
    // Only when the company numbers its own invoices; otherwise QuickBooks
    // numbers it (sending one then risks duplicates, per Intuit).
    ...(prefs.customNumbers ? { DocNumber: String(invoice.number) } : {}),
    TxnDate: invoice.issueDate,
    DueDate: invoice.dueDate,
    Line: lines,
    ApplyTaxAfterDiscount: true,
    PrivateNote: `${marker(invoice.id)}${notes ? `\n${notes}` : ""}`.slice(0, 4000),
    CustomerMemo: { value: invoice.memo.trim().slice(0, 1000) },
    ...(email ? { BillEmail: { Address: email } } : {}),
    ...(taxable
      ? {
          TxnTaxDetail: {
            TxnTaxCodeRef: { value: ids.taxCode },
            TotalTax: money(invoiceTaxCents(invoice)),
          },
        }
      : {}),
  };
}

/** The QuickBooks invoice an earlier push created for this invoice, if any. */
async function findPushedQbInvoice(
  bundle: QuickBooksTokenBundle,
  qbCustomerId: string,
  invoiceId: string,
): Promise<QbInvoice | null> {
  const rows = await qbQuery<QbInvoice>(
    bundle,
    `select * from Invoice where CustomerRef = ${quote(qbCustomerId)} maxresults 1000`,
  );
  const tag = marker(invoiceId);
  return (
    rows.find((row) => row.PrivateNote?.split("\n")[0]?.trim() === tag) ?? null
  );
}

async function readQbInvoice(
  bundle: QuickBooksTokenBundle,
  qbId: string,
): Promise<QbInvoice> {
  const json = await qbRequest<{ Invoice?: QbInvoice }>(
    bundle,
    "GET",
    `invoice/${encodeURIComponent(qbId)}`,
  );
  if (!json.Invoice?.Id) throw new Error("QuickBooks didn't return the invoice");
  return json.Invoice;
}

/**
 * The customer's pay link for a QuickBooks invoice (InvoiceLink), or null.
 * QuickBooks returns it only when asked (include=invoiceLink) and only for an
 * invoice with online payment on and a customer email; JobsFlow leaves the
 * payment methods to QuickBooks' own defaults (Kabir, 2026-12-13).
 */
async function readPayLink(bundle: QuickBooksTokenBundle, qbId: string): Promise<string | null> {
  const json = await qbRequest<{ Invoice?: QbInvoice }>(
    bundle,
    "GET",
    `invoice/${encodeURIComponent(qbId)}`,
    { params: { include: "invoiceLink" } },
  );
  const url = json.Invoice?.InvoiceLink?.trim();
  return url && /^https:\/\//.test(url) ? url : null;
}

function pushErrorMessage(err: unknown): string {
  if (err instanceof QuickBooksApiError) {
    if (err.qbCode === "5010") {
      return "Changed in QuickBooks since JobsFlow last sent it — Retry sends JobsFlow's version over it";
    }
    if (err.qbCode === "610") {
      return "This invoice was deleted in QuickBooks";
    }
    return `QuickBooks: ${err.message}`;
  }
  if (err instanceof QuickBooksAuthError) return "QuickBooks needs reconnecting (Settings → Integrations)";
  return err instanceof Error ? err.message : "Push to QuickBooks failed";
}

async function invoiceFromDb(
  sb: SupabaseClient,
  orgId: string,
  row: Row,
): Promise<Invoice> {
  const staff = await loadOneStaff(sb, "invoice_staff", "invoice_id", String(row.id), orgId);
  return invoiceFromRow(mergeInvoiceStaff(row, staff));
}

async function savePushError(
  sb: SupabaseClient,
  orgId: string,
  invoiceId: string,
  error: string | null,
) {
  await patchInvoiceStaff(sb, invoiceId, orgId, { qbo_push_error: error });
}

async function loadCustomer(
  sb: SupabaseClient,
  orgId: string,
  customerId: string,
): Promise<{ customer: Customer; qboCustomerId: string | null } | null> {
  const [customerRes, sitesRes] = await Promise.all([
    sb.from("customers").select("*").eq("id", customerId).eq("organization_id", orgId).maybeSingle(),
    sb.from("sites").select("*").eq("customer_id", customerId).eq("organization_id", orgId),
  ]);
  if (customerRes.error) throw new Error(`Customer read failed: ${customerRes.error.message}`);
  if (!customerRes.data) return null;
  const row = customerRes.data as Row;
  const sites = ((sitesRes.data ?? []) as Row[]).map((site) => siteFromRow(site));
  return {
    customer: customerFromRows(row, sites, []),
    qboCustomerId: typeof row.qbo_customer_id === "string" ? row.qbo_customer_id : null,
  };
}

export async function pushInvoiceToQuickBooks(
  sb: SupabaseClient,
  orgId: string,
  invoiceId: string,
  options: {
    /** Retry: take QuickBooks' current version and send JobsFlow's over it. */
    overwrite?: boolean;
    /**
     * The invoice is being sent right now (still a draft): push it first so
     * the email can carry QuickBooks' pay link.
     */
    sending?: boolean;
  } = {},
): Promise<QuickBooksPushResult> {
  if (invoiceId.startsWith("qb-inv-")) {
    return { outcome: "skipped", message: "Came from QuickBooks — not sent back", invoice: null };
  }

  const scope: QuickBooksScope = { kind: "org", orgId, userId: null, sb, idKey: orgIdKey(orgId) };
  const connection = await readConnection(scope);
  if (!connection || connection.bundle.mode !== "live") {
    return { outcome: "skipped", message: "QuickBooks isn't connected", invoice: null };
  }

  const { data: current, error: readError } = await sb
    .from("invoices")
    .select("*")
    .eq("id", invoiceId)
    .eq("organization_id", orgId)
    .maybeSingle();
  if (readError) throw new Error(`Invoice read failed: ${readError.message}`);
  if (!current) return { outcome: "skipped", message: "Invoice not found", invoice: null };
  const before = await invoiceFromDb(sb, orgId, current as Row);
  if (invoiceHasRetentionLine(before) || invoiceHasRetentionReleaseLine(before)) {
    return {
      outcome: "skipped",
      message: RETENTION_QBO_BLOCK_MESSAGE,
      invoice: before,
    };
  }
  if (
    !before.qboInvoiceId &&
    (before.status === "void" || (before.status === "draft" && !options.sending))
  ) {
    return {
      outcome: "skipped",
      message: "Only sent invoices go to QuickBooks",
      invoice: before,
    };
  }

  // Claim: one push per invoice at a time.
  const staleBefore = new Date(Date.now() - CLAIM_TTL_MS).toISOString();
  const { data: claimed, error: claimError } = await sb
    .from("invoices")
    .update({ qbo_push_state: "pushing", qbo_push_started_at: new Date().toISOString() })
    .eq("id", invoiceId)
    .eq("organization_id", orgId)
    .or(`qbo_push_state.is.null,qbo_push_state.neq.pushing,qbo_push_started_at.lt.${staleBefore}`)
    .select("*")
    .maybeSingle();
  if (claimError) throw new Error(`Couldn't claim the invoice: ${claimError.message}`);
  if (!claimed) {
    return { outcome: "busy", message: "Already sending this invoice to QuickBooks", invoice: before };
  }

  let bundle = connection.bundle;
  let row = claimed as Row;
  try {
    const fresh = await ensureFreshTokens(bundle);
    if (fresh !== bundle) {
      await writeConnection(scope, fresh);
      bundle = fresh;
    }
    let overwrite = options.overwrite === true;

    for (let attempt = 0; attempt < 3; attempt += 1) {
      const invoice = await invoiceFromDb(sb, orgId, row);
      const loaded = await loadCustomer(sb, orgId, invoice.customerId);
      if (!loaded) throw new Error("The invoice's customer wasn't found");

      let qbInvoice: QbInvoice;
      let qbId = invoice.qboInvoiceId;
      let taxNote: string | null = null;
      if (invoice.status === "void") {
        if (!qbId) {
          // Never reached QuickBooks: nothing to void there.
          const { data } = await sb
            .from("invoices")
            .update({ qbo_push_state: null, qbo_push_started_at: null })
            .eq("id", invoiceId)
            .eq("organization_id", orgId)
            .eq("qbo_push_state", "pushing")
            .select("*")
            .maybeSingle();
          if (data) await savePushError(sb, orgId, invoiceId, null);
          return {
            outcome: "skipped",
            message: "Voided before it reached QuickBooks",
            invoice: data ? await invoiceFromDb(sb, orgId, data as Row) : null,
          };
        }
        const live = await readQbInvoice(bundle, qbId);
        if ((live.Balance ?? 0) < (live.TotalAmt ?? 0)) {
          throw new Error("QuickBooks has a payment on this invoice — void it in QuickBooks");
        }
        const json = await qbRequest<{ Invoice?: QbInvoice }>(bundle, "POST", "invoice", {
          params: { operation: "void" },
          body: { Id: qbId, SyncToken: live.SyncToken },
        });
        qbInvoice = json.Invoice ?? live;
      } else {
        const qbCustomerId = await resolveQbCustomer(
          sb,
          orgId,
          bundle,
          loaded.customer,
          loaded.qboCustomerId,
        );
        const [prefs, item] = await Promise.all([readPrefs(bundle), serviceItemId(bundle)]);
        const taxCode =
          prefs.usingSalesTax && invoice.taxRateBps > 0
            ? await salesTaxCodeId(bundle, invoice.taxRateBps)
            : null;
        if (invoice.taxRateBps > 0) {
          taxNote = !prefs.usingSalesTax
            ? "sales tax is turned off in QuickBooks — turn it on in QuickBooks, then Retry"
            : taxCode === null
              ? "QuickBooks has no sales tax rate set up — add one in QuickBooks, then Retry"
              : null;
        }
        const body = buildQbInvoiceBody(
          invoice,
          loaded.customer,
          { customer: qbCustomerId, item, taxCode },
          prefs,
        );

        if (!qbId) {
          const earlier = await findPushedQbInvoice(bundle, qbCustomerId, invoice.id);
          if (earlier?.Id) {
            qbId = earlier.Id;
            overwrite = true;
          }
        }

        if (qbId) {
          let syncToken = invoice.qboSyncToken;
          if (overwrite || !syncToken) syncToken = (await readQbInvoice(bundle, qbId)).SyncToken ?? null;
          const json = await qbRequest<{ Invoice?: QbInvoice }>(bundle, "POST", "invoice", {
            body: { ...body, Id: qbId, SyncToken: syncToken, sparse: true },
          });
          if (!json.Invoice?.Id) throw new Error("QuickBooks didn't return the updated invoice");
          qbInvoice = json.Invoice;
        } else {
          // requestid: QuickBooks answers a repeat of the same request with
          // the first result instead of creating a second invoice. It covers
          // the body too, so a retry after fixing a rejected invoice is a new
          // request rather than a replay of the rejection.
          const requestId = createHash("sha256")
            .update(`jobsflow-invoice-create:${orgId}:${invoice.id}:${JSON.stringify(body)}`)
            .digest("hex")
            .slice(0, 36);
          const json = await qbRequest<{ Invoice?: QbInvoice }>(bundle, "POST", "invoice", {
            params: { requestid: requestId },
            body,
          });
          if (!json.Invoice?.Id) throw new Error("QuickBooks didn't return the new invoice");
          qbInvoice = json.Invoice;
        }
      }

      const qbTotal = Math.round((qbInvoice.TotalAmt ?? 0) * 100);
      const ours = invoiceTotalCents(invoice);
      const matches = invoice.status === "void" || qbTotal === ours;
      // A pay link is a nice-to-have: failing to read it never fails the push.
      const payLink =
        invoice.status === "void" || !qbInvoice.Id
          ? null
          : await readPayLink(bundle, qbInvoice.Id).catch(() => null);
      const link = {
        qbo_invoice_id: qbInvoice.Id,
        qbo_sync_token: qbInvoice.SyncToken ?? null,
        qbo_total_cents: qbTotal,
        qbo_invoice_link: payLink,
        qbo_pushed_at: new Date().toISOString(),
        qbo_push_started_at: null,
      };
      const message = matches
        ? invoice.status === "void"
          ? "Voided in QuickBooks"
          : "Sent to QuickBooks"
        : `In QuickBooks, but its total is ${dollars(qbTotal)} vs ${dollars(ours)} here — ${taxNote ?? "check sales tax in QuickBooks"}`;

      // Done only if nobody edited the invoice while we pushed; otherwise
      // keep the link, leave it pending and push the newer version.
      const { data: done, error: doneError } = await sb
        .from("invoices")
        .update({
          ...link,
          qbo_push_state: matches ? "synced" : "mismatch",
        })
        .eq("id", invoiceId)
        .eq("organization_id", orgId)
        .eq("qbo_push_state", "pushing")
        .select("*")
        .maybeSingle();
      if (doneError) throw new Error(`Couldn't save the QuickBooks link: ${doneError.message}`);
      if (done) {
        await savePushError(sb, orgId, invoiceId, matches ? null : message);
        return { outcome: matches ? "synced" : "mismatch", message, invoice: await invoiceFromDb(sb, orgId, done as Row) };
      }

      const { data: again, error: againError } = await sb
        .from("invoices")
        .update({ ...link, qbo_push_state: "pushing", qbo_push_started_at: new Date().toISOString() })
        .eq("id", invoiceId)
        .eq("organization_id", orgId)
        .eq("qbo_push_state", "pending")
        .select("*")
        .maybeSingle();
      if (againError) throw new Error(`Couldn't save the QuickBooks link: ${againError.message}`);
      if (!again) break;
      row = again as Row;
      overwrite = false;
    }

    // Still changing under us: leave it pending for the next push.
    const { data: latest } = await sb
      .from("invoices")
      .select("*")
      .eq("id", invoiceId)
      .eq("organization_id", orgId)
      .maybeSingle();
    return {
      outcome: "pending",
      message: "Edited while sending to QuickBooks — will send again",
      invoice: latest ? await invoiceFromDb(sb, orgId, latest as Row) : null,
    };
  } catch (err) {
    const message = pushErrorMessage(err);
    const { data } = await sb
      .from("invoices")
      .update({ qbo_push_state: "failed", qbo_push_started_at: null })
      .eq("id", invoiceId)
      .eq("organization_id", orgId)
      .eq("qbo_push_state", "pushing")
      .select("*")
      .maybeSingle();
    if (data) await savePushError(sb, orgId, invoiceId, message);
    return { outcome: "failed", message, invoice: data ? await invoiceFromDb(sb, orgId, data as Row) : null };
  }
}

/**
 * Push every invoice in the org that's waiting: edited since its last push
 * (pending) or whose push crashed (claim expired). Used by the scheduled sync
 * as the backstop for pushes the browser didn't get to.
 */
export async function pushPendingInvoices(
  sb: SupabaseClient,
  orgId: string,
): Promise<{ pushed: number; failed: number }> {
  const staleBefore = new Date(Date.now() - CLAIM_TTL_MS).toISOString();
  const { data, error } = await sb
    .from("invoices")
    .select("id")
    .eq("organization_id", orgId)
    .or(`qbo_push_state.eq.pending,and(qbo_push_state.eq.pushing,qbo_push_started_at.lt.${staleBefore})`)
    .limit(50);
  if (error) throw new Error(`Pending pushes read failed: ${error.message}`);
  let pushed = 0;
  let failed = 0;
  for (const row of (data ?? []) as Row[]) {
    const result = await pushInvoiceToQuickBooks(sb, orgId, String(row.id));
    if (result.outcome === "failed") failed += 1;
    else if (result.outcome === "synced" || result.outcome === "mismatch") pushed += 1;
  }
  return { pushed, failed };
}
