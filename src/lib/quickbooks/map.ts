import {
  emptyCustomer,
  emptySite,
  type Customer,
  type CustomerType,
} from "@/lib/customers";
import {
  createLineId,
  type Invoice,
  type InvoiceLineItem,
  type InvoiceStatus,
} from "@/lib/invoices";

type QbMoney = { amount?: number } | number | string | null | undefined;

type QbAddress = {
  Line1?: string;
  Line2?: string;
  City?: string;
  CountrySubDivisionCode?: string;
  PostalCode?: string;
  Country?: string;
};

type QbCustomer = {
  Id?: string;
  DisplayName?: string;
  CompanyName?: string;
  GivenName?: string;
  FamilyName?: string;
  PrimaryEmailAddr?: { Address?: string };
  PrimaryPhone?: { FreeFormNumber?: string };
  BillAddr?: QbAddress;
  ShipAddr?: QbAddress;
  Active?: boolean;
  Balance?: number;
  MetaData?: { CreateTime?: string; LastUpdatedTime?: string };
};

type QbInvoiceLine = {
  Id?: string;
  Description?: string;
  Amount?: number;
  DetailType?: string;
  SalesItemLineDetail?: {
    Qty?: number;
    UnitPrice?: number;
  };
  /** Bundle: its own sales lines sit under GroupLineDetail.Line. */
  GroupLineDetail?: {
    Line?: QbInvoiceLine[];
  };
};

type QbInvoice = {
  Id?: string;
  DocNumber?: string;
  CustomerRef?: { value?: string; name?: string };
  TxnDate?: string;
  DueDate?: string;
  Balance?: number;
  TotalAmt?: number;
  EmailStatus?: string;
  PrivateNote?: string;
  CustomerMemo?: { value?: string };
  Line?: QbInvoiceLine[];
  TxnTaxDetail?: { TotalTax?: number };
  MetaData?: { CreateTime?: string; LastUpdatedTime?: string };
};

function moneyToCents(value: QbMoney): number {
  if (value == null) return 0;
  if (typeof value === "number") return Math.round(value * 100);
  if (typeof value === "string") {
    const n = Number(value);
    return Number.isFinite(n) ? Math.round(n * 100) : 0;
  }
  if (typeof value === "object" && "amount" in value) {
    return moneyToCents(value.amount);
  }
  return 0;
}

function guessCustomerType(companyName: string): CustomerType {
  return companyName.trim() ? "commercial" : "residential";
}

function withQuickBooksTag(tags: string[]): string[] {
  return tags.includes("quickbooks") ? tags : ["quickbooks", ...tags];
}

export function mapQbCustomer(raw: QbCustomer): Customer | null {
  const qbId = raw.Id?.trim();
  if (!qbId) return null;

  const companyName = (raw.CompanyName || "").trim();
  const display = (raw.DisplayName || "").trim();
  let firstName = (raw.GivenName || "").trim();
  let lastName = (raw.FamilyName || "").trim();

  if (!firstName && !lastName && display && !companyName) {
    const parts = display.split(/\s+/);
    firstName = parts[0] || "";
    lastName = parts.slice(1).join(" ");
  } else if (!firstName && !lastName && display && companyName) {
    firstName = display;
  }

  const addr = raw.BillAddr || raw.ShipAddr || {};
  const base = emptyCustomer();
  const site = emptySite({
    kind: companyName ? "commercial" : "residence",
  });
  site.id = `qb-site-${qbId}`;
  site.name = companyName || "Primary";
  site.line1 = addr.Line1 || "";
  site.line2 = addr.Line2 || "";
  site.city = addr.City || "";
  site.state = addr.CountrySubDivisionCode || "";
  site.zip = addr.PostalCode || "";
  site.country = addr.Country || "US";
  site.note = `QuickBooks Customer ${qbId}`;

  const createdAt = raw.MetaData?.CreateTime || base.createdAt;
  const updatedAt = raw.MetaData?.LastUpdatedTime || base.updatedAt;

  return {
    ...base,
    id: `qb-cus-${qbId}`,
    companyName: companyName || (display && firstName !== display ? display : ""),
    customerType: guessCustomerType(companyName),
    firstName: firstName || (companyName ? "Accounts" : "Customer"),
    lastName: lastName || (companyName ? "Payable" : qbId),
    phone: raw.PrimaryPhone?.FreeFormNumber || "",
    email: raw.PrimaryEmailAddr?.Address || "",
    deliveryPreference: raw.PrimaryEmailAddr?.Address ? "email" : "text",
    tags: withQuickBooksTag(base.tags),
    archived: raw.Active === false,
    fromImport: true,
    unpaidCents: moneyToCents(raw.Balance),
    authUserId: null,
    sites: [site],
    notes: [
      {
        id: `qb-note-${qbId}`,
        body: "Synced from QuickBooks Online.",
        createdAt,
        scope: "customer",
        siteId: null,
      },
    ],
    createdAt,
    updatedAt,
  };
}

function mapInvoiceStatus(raw: QbInvoice): InvoiceStatus {
  const balance = Number(raw.Balance ?? 0);
  const total = Number(raw.TotalAmt ?? 0);
  if (raw.EmailStatus === "NotSet" && balance === total && !raw.DueDate) {
    // keep going — draft heuristic below
  }
  if (total > 0 && balance <= 0.001) return "paid";
  if (raw.EmailStatus === "NotSet" && balance === total) {
    // Untouched invoice often draft in QBO sandbox exports
  }
  if (!raw.EmailStatus || raw.EmailStatus === "NotSet") {
    if (balance === total && !raw.PrivateNote?.includes("sent")) {
      // Prefer draft when never emailed and still fully open
      const due = raw.DueDate ? Date.parse(raw.DueDate) : NaN;
      if (!Number.isFinite(due)) return "draft";
    }
  }
  if (raw.DueDate) {
    const due = Date.parse(raw.DueDate);
    if (Number.isFinite(due) && due < Date.now() && balance > 0) {
      return "overdue";
    }
  }
  if (balance > 0) return "sent";
  return "draft";
}

/**
 * QBO's `Line` array mixes real items with summary rows. Only sales lines
 * (flattened out of bundles) and discounts are line items; SubTotalLineDetail
 * is a summary of the others and importing it doubled every invoice.
 */
function mapLines(raw: QbInvoice): InvoiceLineItem[] {
  const fallbackName = raw.CustomerRef?.name
    ? `QuickBooks line for ${raw.CustomerRef.name}`
    : "QuickBooks line";

  const sales = (raw.Line || []).flatMap((line) =>
    line.DetailType === "GroupLineDetail"
      ? (line.GroupLineDetail?.Line || []).filter(
          (inner) => inner.DetailType === "SalesItemLineDetail",
        )
      : line.DetailType === "SalesItemLineDetail"
        ? [line]
        : [],
  );

  const mapped: InvoiceLineItem[] = sales.map((line) => {
    const qty = Number(line.SalesItemLineDetail?.Qty ?? 1) || 1;
    const unit =
      line.SalesItemLineDetail?.UnitPrice != null
        ? moneyToCents(line.SalesItemLineDetail.UnitPrice)
        : Math.round(moneyToCents(line.Amount) / qty);
    return {
      id: line.Id ? `qb-line-${raw.Id}-${line.Id}` : createLineId(),
      description: line.Description?.trim() || fallbackName,
      quantity: qty,
      unitCents: unit,
    };
  });

  for (const line of raw.Line || []) {
    if (line.DetailType !== "DiscountLineDetail") continue;
    const cents = moneyToCents(line.Amount);
    if (!cents) continue;
    mapped.push({
      id: line.Id ? `qb-line-${raw.Id}-${line.Id}` : createLineId(),
      description: line.Description?.trim() || "Discount",
      quantity: 1,
      unitCents: -Math.abs(cents),
    });
  }

  // Whatever the lines add up to, the invoice must equal QBO's pre-tax
  // amount (TotalAmt includes tax). Shipping or unknown line types land here.
  const preTax =
    moneyToCents(raw.TotalAmt) - moneyToCents(raw.TxnTaxDetail?.TotalTax);
  const sum = mapped.reduce(
    (total, line) => total + Math.round(line.quantity * line.unitCents),
    0,
  );
  if (preTax !== sum) {
    mapped.push({
      id: `qb-line-${raw.Id}-adjustment`,
      description: mapped.length
        ? "QuickBooks adjustment"
        : "QuickBooks invoice total",
      quantity: 1,
      unitCents: preTax - sum,
    });
  }

  return mapped;
}

/** Effective rate that reproduces QBO's tax on our subtotal (to the cent where bps allows). */
function mapTaxRateBps(raw: QbInvoice, lines: InvoiceLineItem[]): number {
  const tax = moneyToCents(raw.TxnTaxDetail?.TotalTax);
  const subtotal = lines.reduce(
    (total, line) => total + Math.round(line.quantity * line.unitCents),
    0,
  );
  if (tax <= 0 || subtotal <= 0) return 0;
  return Math.round((tax / subtotal) * 10000);
}

export function mapQbInvoice(raw: QbInvoice): Invoice | null {
  const qbId = raw.Id?.trim();
  const customerQbId = raw.CustomerRef?.value?.trim();
  if (!qbId || !customerQbId) return null;

  const docNumber = Number.parseInt(String(raw.DocNumber || ""), 10);
  const number = Number.isFinite(docNumber)
    ? docNumber
    : Number.parseInt(qbId, 10) || Date.now() % 100000;

  const status = mapInvoiceStatus(raw);
  const createdAt = raw.MetaData?.CreateTime || new Date().toISOString();
  const updatedAt = raw.MetaData?.LastUpdatedTime || createdAt;
  const issueDate = (raw.TxnDate || createdAt.slice(0, 10)).slice(0, 10);
  const dueDate = (raw.DueDate || issueDate).slice(0, 10);
  const lineItems = mapLines(raw);

  return {
    id: `qb-inv-${qbId}`,
    number,
    customerId: `qb-cus-${customerQbId}`,
    siteId: `qb-site-${customerQbId}`,
    jobId: null,
    status,
    issueDate,
    dueDate,
    lineItems,
    taxRateBps: mapTaxRateBps(raw, lineItems),
    notes: raw.PrivateNote || "",
    memo: raw.CustomerMemo?.value || "",
    sentVia: status === "draft" ? null : "email",
    sentAt: status === "draft" ? null : createdAt,
    paidAt: status === "paid" ? updatedAt : null,
    paymentMethod: status === "paid" ? "manual" : null,
    paymentIntentId: null,
    activity: [
      {
        id: `iact-qb-${qbId}`,
        at: createdAt,
        label:
          status === "draft"
            ? "Synced from QuickBooks (draft)"
            : "Synced from QuickBooks",
      },
    ],
    createdAt,
    updatedAt,
  };
}


/**
 * Domain tables use a global `id text primary key`, and every QBO sandbox
 * company reuses the same small Customer/Invoice Ids. Without a tenant key,
 * org B's sync would collide with org A's `qb-cus-1` row. We insert a short,
 * stable per-org key after the `qb-<kind>-` prefix so the `qb-inv-*` /
 * `qb-cus-*` prefixes (used by the Invoices banner) still match.
 */
export function scopeQuickBooksId(id: string, key: string | null): string {
  if (!key) return id;
  return id.replace(/^qb-(cus|site|note|line|inv)-/, `qb-$1-${key}-`);
}

export function scopeQuickBooksRecords(
  input: { customers: Customer[]; invoices: Invoice[] },
  key: string | null,
): { customers: Customer[]; invoices: Invoice[] } {
  if (!key) return input;
  const s = (id: string) => scopeQuickBooksId(id, key);
  return {
    customers: input.customers.map((customer) => ({
      ...customer,
      id: s(customer.id),
      sites: customer.sites.map((site) => ({ ...site, id: s(site.id) })),
      notes: customer.notes.map((note) => ({
        ...note,
        id: s(note.id),
        siteId: note.siteId ? s(note.siteId) : note.siteId,
      })),
    })),
    invoices: input.invoices.map((invoice) => ({
      ...invoice,
      id: s(invoice.id),
      customerId: s(invoice.customerId),
      siteId: invoice.siteId ? s(invoice.siteId) : invoice.siteId,
      lineItems: invoice.lineItems.map((line) => ({ ...line, id: s(line.id) })),
    })),
  };
}
