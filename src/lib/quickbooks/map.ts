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

function mapLines(raw: QbInvoice): InvoiceLineItem[] {
  const lines = (raw.Line || []).filter(
    (line) => line.DetailType === "SalesItemLineDetail" || line.Amount,
  );
  const mapped: InvoiceLineItem[] = lines
    .map((line) => {
      const qty = Number(line.SalesItemLineDetail?.Qty ?? 1) || 1;
      const unit =
        line.SalesItemLineDetail?.UnitPrice != null
          ? moneyToCents(line.SalesItemLineDetail.UnitPrice)
          : Math.round(moneyToCents(line.Amount) / qty);
      const description =
        line.Description?.trim() ||
        (raw.CustomerRef?.name
          ? `QuickBooks line for ${raw.CustomerRef.name}`
          : "QuickBooks line");
      return {
        id: line.Id ? `qb-line-${raw.Id}-${line.Id}` : createLineId(),
        description,
        quantity: qty,
        unitCents: unit,
      };
    })
    .filter((line) => line.description || line.unitCents);

  if (mapped.length === 0) {
    return [
      {
        id: createLineId(),
        description: "QuickBooks invoice total",
        quantity: 1,
        unitCents: moneyToCents(raw.TotalAmt),
      },
    ];
  }

  return mapped;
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

  return {
    id: `qb-inv-${qbId}`,
    number,
    customerId: `qb-cus-${customerQbId}`,
    siteId: `qb-site-${customerQbId}`,
    jobId: null,
    status,
    issueDate,
    dueDate,
    lineItems: mapLines(raw),
    taxRateBps: 875,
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
