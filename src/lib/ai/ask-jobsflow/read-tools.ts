/**
 * Org-scoped, RLS-respecting (user JWT) read tools for Ask JobsFlow.
 * Every query filters organization_id and applies a hard row cap.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { ASK_ROW_CAP } from "@/lib/ai/ask-jobsflow/types";
import { todayIsoDate } from "@/lib/invoices";
import { creditMemoTotalCents } from "@/lib/credit-memo-math";
import { invoiceAmountDueNowCents, type RetentionLine } from "@/lib/retention";

/** Page size for aggregate tools that must scan beyond the old 500 hard stop. */
const ASK_AGG_PAGE = 500;
const ASK_AGG_MAX_PAGES = 40;

function clampLimit(raw: unknown): number {
  const n = typeof raw === "number" && Number.isFinite(raw) ? Math.floor(raw) : ASK_ROW_CAP;
  return Math.min(ASK_ROW_CAP, Math.max(1, n));
}

function clampOffset(raw: unknown): number {
  const n = typeof raw === "number" && Number.isFinite(raw) ? Math.floor(raw) : 0;
  return Math.max(0, n);
}

function str(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

function num(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() && Number.isFinite(Number(v))) return Number(v);
  return null;
}

function todayIso(timeZone = "America/Los_Angeles"): string {
  return todayIsoDate(timeZone);
}

function addDaysIso(iso: string, days: number): string {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d) + days * 86_400_000)
    .toISOString()
    .slice(0, 10);
}

function periodKey(isoDate: string, groupBy: string): string {
  const when = isoDate.slice(0, 10);
  if (groupBy === "day") return when;
  if (groupBy === "week") {
    const [y, m, d] = when.split("-").map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    const day = dt.getUTCDay();
    const monday = new Date(
      dt.getTime() - (day === 0 ? 6 : day - 1) * 86_400_000,
    );
    return monday.toISOString().slice(0, 10);
  }
  return when.slice(0, 7);
}

function daysBetween(fromIso: string, toIso: string): number {
  const [fy, fm, fd] = fromIso.slice(0, 10).split("-").map(Number);
  const [ty, tm, td] = toIso.slice(0, 10).split("-").map(Number);
  return Math.round(
    (Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86_400_000,
  );
}

function money(cents: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
  }).format((cents || 0) / 100);
}

function lineItemsTotalCents(lineItems: unknown): number {
  if (!Array.isArray(lineItems)) return 0;
  return lineItems.reduce((sum: number, line: Record<string, unknown>) => {
    const q =
      typeof line.quantity === "number"
        ? line.quantity
        : Number(line.quantity) || 0;
    const u =
      typeof line.unitCents === "number"
        ? line.unitCents
        : typeof line.unit_cents === "number"
          ? line.unit_cents
          : Number(line.unitCents ?? line.unit_cents) || 0;
    return sum + Math.round(q * u);
  }, 0);
}

function retentionLinesFromRow(lineItems: unknown): RetentionLine[] {
  if (!Array.isArray(lineItems)) return [];
  return lineItems.flatMap((line) => {
    if (!line || typeof line !== "object") return [];
    const row = line as Record<string, unknown>;
    const unit =
      typeof row.unitCents === "number"
        ? row.unitCents
        : typeof row.unit_cents === "number"
          ? row.unit_cents
          : Number(row.unitCents ?? row.unit_cents) || 0;
    const qty =
      typeof row.quantity === "number" ? row.quantity : Number(row.quantity) || 0;
    return [{
      quantity: qty,
      unitCents: unit,
      heading: row.heading === true,
      isRetention: row.isRetention === true,
      isRetentionRelease: row.isRetentionRelease === true,
    }];
  });
}

/** Remaining balance: lines including retention, plus tax, minus payments and credits. */
function invoiceBalanceFromRow(row: Record<string, unknown>): number {
  return invoiceAmountDueNowCents({
    status: str(row.status),
    lineItems: retentionLinesFromRow(row.line_items),
    taxRateBps: Number(row.tax_rate_bps) || 0,
    taxCents: typeof row.tax_cents === "number" ? row.tax_cents : null,
    amountPaidCents:
      typeof row.amount_paid_cents === "number"
        ? row.amount_paid_cents
        : Number(row.amount_paid_cents) || 0,
    creditAppliedCents:
      typeof row.creditAppliedCents === "number"
        ? row.creditAppliedCents
        : Number(row.creditAppliedCents) || 0,
  });
}

function customerLabel(c: {
  company_name?: string | null;
  first_name?: string | null;
  last_name?: string | null;
}): string {
  return (
    c.company_name?.trim() ||
    [c.first_name, c.last_name].filter(Boolean).join(" ").trim() ||
    "Customer"
  );
}

async function customerNameMap(
  sb: SupabaseClient,
  orgId: string,
  ids: string[],
): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter(Boolean))];
  const map = new Map<string, string>();
  if (!unique.length) return map;
  const { data } = await sb
    .from("customers")
    .select("id, company_name, first_name, last_name")
    .eq("organization_id", orgId)
    .in("id", unique);
  for (const row of data ?? []) {
    map.set(
      row.id as string,
      customerLabel(row as {
        company_name?: string | null;
        first_name?: string | null;
        last_name?: string | null;
      }),
    );
  }
  return map;
}

export type ReadToolResult = {
  ok: boolean;
  summary: string;
  data: Record<string, unknown>;
  href?: string | null;
};

export async function executeReadTool(
  name: string,
  args: Record<string, unknown>,
  sb: SupabaseClient,
  orgId: string,
  timeZone = "America/Los_Angeles",
): Promise<ReadToolResult> {
  try {
    switch (name) {
      case "ar_aging":
        return await toolArAging(sb, orgId, args, timeZone);
      case "invoices_search":
        return await toolInvoicesSearch(sb, orgId, args, timeZone);
      case "customer_open_balances":
        return await toolCustomerOpenBalances(sb, orgId, args, timeZone);
      case "jobs_search":
        return await toolJobsSearch(sb, orgId, args);
      case "customer_lookup":
        return await toolCustomerLookup(sb, orgId, args);
      case "quote_pipeline":
        return await toolQuotePipeline(sb, orgId, args);
      case "tech_utilization":
        return await toolTechUtilization(sb, orgId, args, timeZone);
      case "price_book_search":
        return await toolPriceBookSearch(sb, orgId, args);
      case "revenue_by_period":
        return await toolRevenueByPeriod(sb, orgId, args, timeZone);
      case "retention_still_to_bill":
        return await toolRetentionStillToBill(sb, orgId);
      case "equipment_at_site":
        return await toolEquipmentAtSite(sb, orgId, args);
      case "proposals_pending":
        return await toolProposalsPending(sb, orgId, args);
      default:
        return {
          ok: false,
          summary: `Unknown read tool: ${name}`,
          data: { error: "unknown_tool" },
        };
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : "read_tool_failed";
    return {
      ok: false,
      summary: message,
      data: { error: message },
    };
  }
}

type AgingBucketKey = "current" | "d1_30" | "d31_60" | "d61_90" | "d90_plus";

function emptyAgingBucket() {
  return {
    invoiceCount: 0,
    customerCount: 0,
    cents: 0,
    customers: new Set<string>(),
  };
}

async function toolArAging(
  sb: SupabaseClient,
  orgId: string,
  args: Record<string, unknown>,
  timeZone: string,
): Promise<ReadToolResult> {
  const limit = clampLimit(args.limit);
  const offset = clampOffset(args.offset);
  const minBal = num(args.minBalanceCents) ?? 0;
  const today = todayIso(timeZone);

  const { data, error } = await sb
    .from("invoices")
    .select(
      "id, number, customer_id, status, due_date, line_items, tax_cents, tax_rate_bps, amount_paid_cents, reminders_paused_at",
    )
    .eq("organization_id", orgId)
    .in("status", ["sent", "overdue"])
    .order("due_date", { ascending: true })
    .range(offset, offset + 199);
  if (error) throw error;

  const buckets: Record<AgingBucketKey, ReturnType<typeof emptyAgingBucket>> = {
    current: emptyAgingBucket(),
    d1_30: emptyAgingBucket(),
    d31_60: emptyAgingBucket(),
    d61_90: emptyAgingBucket(),
    d90_plus: emptyAgingBucket(),
  };
  const allCustomers = new Set<string>();
  const rows: Array<Record<string, unknown>> = [];

  const names = await customerNameMap(
    sb,
    orgId,
    (data ?? []).map((r) => r.customer_id as string),
  );

  for (const inv of data ?? []) {
    const balance = invoiceBalanceFromRow(inv as Record<string, unknown>);
    if (balance < minBal) continue;
    const due = str(inv.due_date) || today;
    const daysPast = Math.max(0, daysBetween(due, today));
    let bucket: AgingBucketKey = "current";
    if (daysPast >= 91) bucket = "d90_plus";
    else if (daysPast >= 61) bucket = "d61_90";
    else if (daysPast >= 31) bucket = "d31_60";
    else if (daysPast >= 1) bucket = "d1_30";
    const customerId = str(inv.customer_id);
    buckets[bucket].invoiceCount += 1;
    buckets[bucket].cents += balance;
    if (customerId) {
      buckets[bucket].customers.add(customerId);
      allCustomers.add(customerId);
    }
    rows.push({
      id: inv.id,
      number: inv.number,
      href: `/invoices/${inv.id}`,
      customerId: inv.customer_id,
      customerName: names.get(inv.customer_id as string) ?? "Customer",
      status: inv.status,
      dueDate: due,
      daysPastDue: daysPast,
      balanceCents: balance,
      balance: money(balance),
      remindersPaused: Boolean(inv.reminders_paused_at),
      bucket,
    });
  }

  const serializeBucket = (b: ReturnType<typeof emptyAgingBucket>) => ({
    invoiceCount: b.invoiceCount,
    // Alias kept so older prompt traces that read `count` still work.
    count: b.invoiceCount,
    customerCount: b.customers.size,
    cents: b.cents,
    total: money(b.cents),
  });

  const page = rows.slice(0, limit);
  const totalCents = Object.values(buckets).reduce((s, b) => s + b.cents, 0);
  const customerCount = allCustomers.size;
  return {
    ok: true,
    summary: `AR open ${money(totalCents)} across ${rows.length} invoice(s) / ${customerCount} customer(s)`,
    data: {
      asOf: today,
      timeZone,
      buckets: {
        current: serializeBucket(buckets.current),
        "1_30": serializeBucket(buckets.d1_30),
        "31_60": serializeBucket(buckets.d31_60),
        "61_90": serializeBucket(buckets.d61_90),
        "90_plus": serializeBucket(buckets.d90_plus),
      },
      totalOpenCents: totalCents,
      totalOpen: money(totalCents),
      invoiceCount: rows.length,
      customerCount,
      invoices: page,
      returned: page.length,
      truncated: rows.length > limit,
    },
    href: "/invoices",
  };
}

async function toolInvoicesSearch(
  sb: SupabaseClient,
  orgId: string,
  args: Record<string, unknown>,
  timeZone: string,
): Promise<ReadToolResult> {
  const limit = clampLimit(args.limit);
  const offset = clampOffset(args.offset);
  const query = str(args.query).toLowerCase();
  const customerId = str(args.customerId);
  const status = str(args.status);
  const overdueOnly = args.overdueOnly === true;
  const minBal = num(args.minBalanceCents) ?? 0;
  const today = todayIso(timeZone);

  let q = sb
    .from("invoices")
    .select(
      "id, number, customer_id, status, due_date, issue_date, line_items, tax_cents, tax_rate_bps, amount_paid_cents, job_id",
    )
    .eq("organization_id", orgId)
    .order("due_date", { ascending: false })
    .range(offset, offset + 99);

  if (customerId) q = q.eq("customer_id", customerId);
  if (overdueOnly || status === "overdue") {
    q = q.in("status", ["sent", "overdue"]).lt("due_date", today);
  } else if (status === "unpaid") {
    q = q.in("status", ["sent", "overdue"]);
  } else if (status) {
    q = q.eq("status", status);
  }

  const { data, error } = await q;
  if (error) throw error;

  const names = await customerNameMap(
    sb,
    orgId,
    (data ?? []).map((r) => r.customer_id as string),
  );

  let rows = (data ?? []).map((inv) => {
    const balance = invoiceBalanceFromRow(inv as Record<string, unknown>);
    const customerName = names.get(inv.customer_id as string) ?? "Customer";
    return {
      id: inv.id as string,
      number: inv.number,
      href: `/invoices/${inv.id}`,
      customerId: inv.customer_id,
      customerName,
      status: inv.status,
      dueDate: inv.due_date,
      issueDate: inv.issue_date,
      jobId: inv.job_id,
      balanceCents: balance,
      balance: money(balance),
    };
  });

  if (minBal > 0) rows = rows.filter((r) => r.balanceCents >= minBal);
  if (query) {
    rows = rows.filter((r) => {
      const numStr = String(r.number ?? "");
      return (
        r.customerName.toLowerCase().includes(query) ||
        numStr.includes(query) ||
        r.id.toLowerCase().includes(query)
      );
    });
  }

  const page = rows.slice(0, limit);
  const customerCount = new Set(
    rows.map((r) => str(r.customerId)).filter(Boolean),
  ).size;
  const openLike =
    overdueOnly || status === "overdue" || status === "unpaid";
  return {
    ok: true,
    summary: openLike
      ? `${page.length} invoice(s) / ${customerCount} customer(s)${query ? ` matching “${query}”` : ""}`
      : `${page.length} invoice(s)${query ? ` matching “${query}”` : ""}`,
    data: {
      asOf: today,
      timeZone,
      invoices: page,
      invoiceCount: rows.length,
      customerCount,
      returned: page.length,
      truncated: rows.length > limit,
    },
    href: "/invoices",
  };
}

/**
 * Aggregate open (sent/overdue) invoice balances per customer.
 * Pages past the usual row cap so “who owes more than $X” is complete —
 * never sum a truncated invoices_search / ar_aging list for this.
 */
async function toolCustomerOpenBalances(
  sb: SupabaseClient,
  orgId: string,
  args: Record<string, unknown>,
  timeZone: string,
): Promise<ReadToolResult> {
  const limit = clampLimit(args.limit);
  const offset = clampOffset(args.offset);
  const minBal = num(args.minBalanceCents) ?? 0;
  const customerId = str(args.customerId);
  const query = str(args.query).toLowerCase();
  const today = todayIso(timeZone);

  type Acc = {
    customerId: string;
    openBalanceCents: number;
    invoiceCount: number;
  };
  const byCustomer = new Map<string, Acc>();
  let invoiceRows = 0;
  let truncated = false;

  for (let page = 0; page < ASK_AGG_MAX_PAGES; page += 1) {
    const from = page * ASK_AGG_PAGE;
    let q = sb
      .from("invoices")
      .select(
        "id, customer_id, status, line_items, tax_cents, tax_rate_bps, amount_paid_cents",
      )
      .eq("organization_id", orgId)
      .in("status", ["sent", "overdue"])
      .order("id", { ascending: true })
      .range(from, from + ASK_AGG_PAGE - 1);
    if (customerId) q = q.eq("customer_id", customerId);

    const { data, error } = await q;
    if (error) throw error;
    const rows = data ?? [];
    invoiceRows += rows.length;

    for (const inv of rows) {
      const cid = str(inv.customer_id);
      if (!cid) continue;
      const balance = invoiceBalanceFromRow(inv as Record<string, unknown>);
      if (balance <= 0) continue;
      const cur = byCustomer.get(cid) ?? {
        customerId: cid,
        openBalanceCents: 0,
        invoiceCount: 0,
      };
      cur.openBalanceCents += balance;
      cur.invoiceCount += 1;
      byCustomer.set(cid, cur);
    }

    if (rows.length < ASK_AGG_PAGE) break;
    if (page === ASK_AGG_MAX_PAGES - 1) truncated = true;
  }

  const names = await customerNameMap(sb, orgId, [...byCustomer.keys()]);

  let customers = [...byCustomer.values()]
    .map((acc) => {
      const name = names.get(acc.customerId) ?? "Customer";
      return {
        customerId: acc.customerId,
        customerName: name,
        href: `/customers/${acc.customerId}`,
        openBalanceCents: acc.openBalanceCents,
        openBalance: money(acc.openBalanceCents),
        invoiceCount: acc.invoiceCount,
      };
    })
    .filter((r) => r.openBalanceCents >= minBal);

  if (query) {
    customers = customers.filter((r) =>
      r.customerName.toLowerCase().includes(query),
    );
  }

  customers.sort(
    (a, b) =>
      b.openBalanceCents - a.openBalanceCents ||
      a.customerName.localeCompare(b.customerName),
  );

  const totalOpenCents = customers.reduce((s, r) => s + r.openBalanceCents, 0);
  const pageRows = customers.slice(offset, offset + limit);
  const matchingCount = customers.length;

  return {
    ok: true,
    summary: truncated
      ? `Open balances (truncated scan): ${matchingCount} customer(s) totaling ${money(totalOpenCents)}`
      : `${matchingCount} customer(s) with open balance totaling ${money(totalOpenCents)}${minBal > 0 ? ` (≥ ${money(minBal)})` : ""}`,
    data: {
      asOf: today,
      timeZone,
      minBalanceCents: minBal,
      invoiceRowsScanned: invoiceRows,
      truncated,
      totalOpenCents,
      totalOpen: money(totalOpenCents),
      customerCount: matchingCount,
      customers: pageRows,
      returned: pageRows.length,
      offset,
      // True when the returned page is shorter than the full matching set.
      pageTruncated: offset + pageRows.length < matchingCount,
    },
    href: "/invoices",
  };
}

async function toolJobsSearch(
  sb: SupabaseClient,
  orgId: string,
  args: Record<string, unknown>,
): Promise<ReadToolResult> {
  const limit = clampLimit(args.limit);
  const offset = clampOffset(args.offset);
  const query = str(args.query).toLowerCase();
  const customerId = str(args.customerId);
  const assigneeId = str(args.assigneeId);
  const status = str(args.status);
  const dateFrom = str(args.dateFrom);
  const dateTo = str(args.dateTo);

  let q = sb
    .from("jobs")
    .select(
      "id, title, service, status, date, customer_id, assignee_id, completed_at, price_cents, kind",
    )
    .eq("organization_id", orgId)
    .eq("kind", "job")
    .order("date", { ascending: false })
    .range(offset, offset + 99);

  if (customerId) q = q.eq("customer_id", customerId);
  if (assigneeId) q = q.eq("assignee_id", assigneeId);
  if (status) q = q.eq("status", status);
  if (dateFrom) q = q.gte("date", dateFrom);
  if (dateTo) q = q.lte("date", dateTo);

  const { data, error } = await q;
  if (error) throw error;

  const names = await customerNameMap(
    sb,
    orgId,
    (data ?? []).map((r) => r.customer_id as string),
  );

  let rows = (data ?? []).map((job) => {
    const title =
      str(job.title) || str(job.service) || "Job";
    const customerName = names.get(job.customer_id as string) ?? "Customer";
    return {
      id: job.id as string,
      href: `/jobs/${job.id}`,
      title,
      service: job.service,
      status: job.status,
      date: job.date,
      customerId: job.customer_id,
      customerName,
      assigneeId: job.assignee_id,
      completedAt: job.completed_at,
      priceCents: job.price_cents,
      price: money(Number(job.price_cents) || 0),
    };
  });

  if (query) {
    rows = rows.filter(
      (r) =>
        r.title.toLowerCase().includes(query) ||
        r.customerName.toLowerCase().includes(query) ||
        r.id.toLowerCase().includes(query),
    );
  }

  const page = rows.slice(0, limit);
  return {
    ok: true,
    summary: `${page.length} job(s)`,
    data: { jobs: page, returned: page.length, truncated: rows.length > limit },
    href: "/jobs?view=day",
  };
}

async function toolCustomerLookup(
  sb: SupabaseClient,
  orgId: string,
  args: Record<string, unknown>,
): Promise<ReadToolResult> {
  const limit = clampLimit(args.limit);
  const offset = clampOffset(args.offset);
  const query = str(args.query);
  const customerId = str(args.customerId);

  let q = sb
    .from("customers")
    .select(
      "id, company_name, first_name, last_name, email, phone, unpaid_cents, last_visit_at, customer_type, archived",
    )
    .eq("organization_id", orgId)
    .eq("archived", false)
    .order("company_name", { ascending: true })
    .range(offset, offset + 99);

  if (customerId) q = q.eq("id", customerId);

  const { data, error } = await q;
  if (error) throw error;

  const customerIds = (data ?? []).map((c) => c.id as string);
  const tagsByCustomer = new Map<string, unknown>();
  if (customerIds.length) {
    const { data: staffRows, error: staffError } = await sb
      .from("customer_staff")
      .select("customer_id, tags")
      .eq("organization_id", orgId)
      .in("customer_id", customerIds);
    if (staffError) throw staffError;
    for (const staff of staffRows ?? []) {
      tagsByCustomer.set(staff.customer_id as string, staff.tags);
    }
  }

  const needle = query.toLowerCase();
  let rows = (data ?? []).map((c) => {
    const name = customerLabel(c as {
      company_name?: string | null;
      first_name?: string | null;
      last_name?: string | null;
    });
    return {
      id: c.id as string,
      href: `/customers/${c.id}`,
      name,
      email: c.email,
      phone: c.phone,
      tags: tagsByCustomer.get(c.id as string) ?? [],
      unpaidCents: c.unpaid_cents,
      unpaid: money(Number(c.unpaid_cents) || 0),
      lastVisitAt: c.last_visit_at,
      customerType: c.customer_type,
    };
  });

  if (needle) {
    rows = rows.filter((r) => {
      const hay = [
        r.name,
        str(r.email),
        str(r.phone),
        r.id,
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(needle);
    });
  }

  const page = rows.slice(0, limit);
  return {
    ok: true,
    summary: `${page.length} customer(s)${query ? ` matching “${query}”` : ""}`,
    data: {
      customers: page,
      returned: page.length,
      truncated: rows.length > limit,
    },
    href: page[0]?.href ?? "/customers",
  };
}

async function toolQuotePipeline(
  sb: SupabaseClient,
  orgId: string,
  args: Record<string, unknown>,
): Promise<ReadToolResult> {
  const limit = clampLimit(args.limit);
  const offset = clampOffset(args.offset);
  const query = str(args.query).toLowerCase();
  const customerId = str(args.customerId);
  const status = str(args.status);

  let q = sb
    .from("quotes")
    .select(
      "id, number, title, status, customer_id, sent_at, accepted_at, declined_at, valid_until, services, deposit_cents, tax_rate_bps",
    )
    .eq("organization_id", orgId)
    .order("updated_at", { ascending: false })
    .range(offset, offset + 99);

  if (customerId) q = q.eq("customer_id", customerId);
  if (status) q = q.eq("status", status);

  const { data, error } = await q;
  if (error) throw error;

  const names = await customerNameMap(
    sb,
    orgId,
    (data ?? []).map((r) => r.customer_id as string),
  );

  const counts: Record<string, number> = {};
  let rows = (data ?? []).map((quote) => {
    const st = str(quote.status) || "draft";
    counts[st] = (counts[st] ?? 0) + 1;
    const customerName = names.get(quote.customer_id as string) ?? "Customer";
    const services = Array.isArray(quote.services) ? quote.services : [];
    const subtotal = services.reduce(
      (sum: number, line: Record<string, unknown>) => {
        const optional = line.optional === true;
        if (optional) return sum;
        const q =
          typeof line.quantity === "number"
            ? line.quantity
            : Number(line.quantity) || 0;
        const u =
          typeof line.unitCents === "number"
            ? line.unitCents
            : Number(line.unitCents) || 0;
        return sum + Math.round(q * u);
      },
      0,
    );
    const taxBps = Number(quote.tax_rate_bps) || 0;
    const totalCents = subtotal + Math.round((subtotal * taxBps) / 10_000);
    return {
      id: quote.id as string,
      href: `/quotes/${quote.id}`,
      number: quote.number,
      title: quote.title,
      status: st,
      customerId: quote.customer_id,
      customerName,
      sentAt: quote.sent_at,
      acceptedAt: quote.accepted_at,
      declinedAt: quote.declined_at,
      validUntil: quote.valid_until,
      totalCents,
      total: money(totalCents),
    };
  });

  if (query) {
    rows = rows.filter(
      (r) =>
        r.customerName.toLowerCase().includes(query) ||
        str(r.title).toLowerCase().includes(query) ||
        String(r.number).includes(query),
    );
  }

  const page = rows.slice(0, limit);
  return {
    ok: true,
    summary: `${page.length} quote(s); pipeline ${JSON.stringify(counts)}`,
    data: {
      counts,
      quotes: page,
      returned: page.length,
      truncated: rows.length > limit,
    },
    href: "/sales?type=quotes&layout=list",
  };
}

async function toolTechUtilization(
  sb: SupabaseClient,
  orgId: string,
  args: Record<string, unknown>,
  timeZone: string,
): Promise<ReadToolResult> {
  const limit = clampLimit(args.limit);
  const today = todayIso(timeZone);
  const dateTo = str(args.dateTo) || today;
  const dateFrom = str(args.dateFrom) || addDaysIso(dateTo, -7);
  const memberId = str(args.memberId);

  let membersQ = sb
    .from("team_members")
    .select("id, full_name, role_id, status")
    .eq("organization_id", orgId)
    .eq("status", "active")
    .limit(80);
  if (memberId) membersQ = membersQ.eq("id", memberId);

  const { data: members, error: memErr } = await membersQ;
  if (memErr) throw memErr;

  const { data: jobs, error: jobErr } = await sb
    .from("jobs")
    .select("id, assignee_id, status, date, completed_at, title, service")
    .eq("organization_id", orgId)
    .eq("kind", "job")
    .gte("date", dateFrom)
    .lte("date", dateTo)
    .limit(500);
  if (jobErr) throw jobErr;

  const byMember = new Map<
    string,
    { total: number; done: number; inFlight: number; jobs: string[] }
  >();
  for (const m of members ?? []) {
    byMember.set(m.id as string, {
      total: 0,
      done: 0,
      inFlight: 0,
      jobs: [],
    });
  }

  for (const job of jobs ?? []) {
    const aid = str(job.assignee_id);
    if (!aid) continue;
    if (memberId && aid !== memberId) continue;
    let bucket = byMember.get(aid);
    if (!bucket) {
      bucket = { total: 0, done: 0, inFlight: 0, jobs: [] };
      byMember.set(aid, bucket);
    }
    bucket.total += 1;
    if (str(job.status) === "done") bucket.done += 1;
    else if (
      ["scheduled", "en_route", "in_progress", "paused"].includes(
        str(job.status),
      )
    ) {
      bucket.inFlight += 1;
    }
    if (bucket.jobs.length < 5) {
      bucket.jobs.push(
        `${str(job.date)} ${str(job.title) || str(job.service) || job.id}`,
      );
    }
  }

  const memberName = new Map(
    (members ?? []).map((m) => [
      m.id as string,
      str(m.full_name) || "Tech",
    ]),
  );

  const rows = [...byMember.entries()]
    .map(([id, stats]) => ({
      memberId: id,
      name: memberName.get(id) ?? id,
      href: `/team`,
      ...stats,
    }))
    .sort((a, b) => b.done - a.done || b.total - a.total)
    .slice(0, limit);

  return {
    ok: true,
    summary: `Utilization ${dateFrom}→${dateTo}: ${rows.length} tech(s)`,
    data: {
      dateFrom,
      dateTo,
      techs: rows,
      returned: rows.length,
    },
    href: "/team",
  };
}

async function toolPriceBookSearch(
  sb: SupabaseClient,
  orgId: string,
  args: Record<string, unknown>,
): Promise<ReadToolResult> {
  const limit = clampLimit(args.limit);
  const offset = clampOffset(args.offset);
  const query = str(args.query).toLowerCase();
  const itemType = str(args.itemType);
  const category = str(args.category);

  let q = sb
    .from("price_book_items")
    .select("id, name, description, category, unit_cents, item_type, archived")
    .eq("organization_id", orgId)
    .eq("archived", false)
    .order("name", { ascending: true })
    .range(offset, offset + 99);

  if (itemType) q = q.eq("item_type", itemType);
  if (category) q = q.ilike("category", `%${category}%`);

  const { data, error } = await q;
  if (error) throw error;

  let rows = (data ?? []).map((item) => ({
    id: item.id as string,
    href: `/price-book/${item.id}`,
    name: item.name,
    description: item.description,
    category: item.category,
    itemType: item.item_type,
    unitCents: item.unit_cents,
    unitPrice: money(Number(item.unit_cents) || 0),
  }));

  if (query) {
    rows = rows.filter((r) => {
      const hay = [str(r.name), str(r.description), str(r.category)]
        .join(" ")
        .toLowerCase();
      return hay.includes(query);
    });
  }

  const page = rows.slice(0, limit);
  return {
    ok: true,
    summary: `${page.length} price-book item(s)`,
    data: {
      items: page,
      returned: page.length,
      truncated: rows.length > limit,
    },
    href: "/price-book",
  };
}

async function toolRetentionStillToBill(
  sb: SupabaseClient,
  orgId: string,
): Promise<ReadToolResult> {
  const { data, error } = await sb.rpc("org_retention_still_to_bill", { p_org: orgId });
  if (error) throw error;
  const summary = data && typeof data === "object" ? (data as Record<string, unknown>) : {};
  const held = typeof summary.held_cents === "number" ? summary.held_cents : Number(summary.held_cents) || 0;
  const billed =
    typeof summary.release_billed_cents === "number"
      ? summary.release_billed_cents
      : Number(summary.release_billed_cents) || 0;
  const still =
    typeof summary.still_to_bill_cents === "number"
      ? summary.still_to_bill_cents
      : Number(summary.still_to_bill_cents) || 0;
  const collected =
    typeof summary.retention_collected_cents === "number"
      ? summary.retention_collected_cents
      : Number(summary.retention_collected_cents) || 0;
  return {
    ok: true,
    summary: `Retention still to bill ${money(still)} (Held ${money(held)}; release billed ${money(billed)}). This is not overdue and is not owed now.`,
    data: {
      heldCents: held,
      stillToBillCents: still,
      releaseBilledCents: billed,
      retentionCollectedCents: collected,
      held: money(held),
      stillToBill: money(still),
      releaseBilled: money(billed),
      retentionCollected: money(collected),
    },
    href: "/insights",
  };
}

async function toolRevenueByPeriod(
  sb: SupabaseClient,
  orgId: string,
  args: Record<string, unknown>,
  timeZone: string,
): Promise<ReadToolResult> {
  const today = todayIso(timeZone);
  const dateTo = str(args.dateTo) || today;
  const dateFrom = str(args.dateFrom) || addDaysIso(dateTo, -30);
  const groupBy = str(args.groupBy) || "month";
  const includeUnpaid = args.includeUnpaid === true;

  type PeriodAcc = {
    cents: number;
    paymentCount: number;
    unpaidInvoiceCount: number;
    invoiceIds: Set<string>;
  };
  const periods = new Map<string, PeriodAcc>();
  const ensurePeriod = (when: string): PeriodAcc | null => {
    if (!when || when < dateFrom || when > dateTo) return null;
    const key = periodKey(when, groupBy);
    let cur = periods.get(key);
    if (!cur) {
      cur = {
        cents: 0,
        paymentCount: 0,
        unpaidInvoiceCount: 0,
        invoiceIds: new Set<string>(),
      };
      periods.set(key, cur);
    }
    return cur;
  };
  const addCash = (when: string, cents: number, invoiceId?: string) => {
    if (cents <= 0) return;
    const cur = ensurePeriod(when);
    if (!cur) return;
    cur.cents += cents;
    cur.paymentCount += 1;
    if (invoiceId) cur.invoiceIds.add(invoiceId);
  };
  const addUnpaid = (when: string, cents: number, invoiceId?: string) => {
    if (cents <= 0) return;
    const cur = ensurePeriod(when);
    if (!cur) return;
    cur.cents += cents;
    cur.unpaidInvoiceCount += 1;
    if (invoiceId) cur.invoiceIds.add(invoiceId);
  };

  let paymentRows = 0;
  let paymentsTruncated = false;
  for (let page = 0; page < ASK_AGG_MAX_PAGES; page += 1) {
    const from = page * ASK_AGG_PAGE;
    const { data, error } = await sb
      .from("payments")
      .select("id, invoice_id, amount_cents, received_on")
      .eq("organization_id", orgId)
      .gte("received_on", dateFrom)
      .lte("received_on", dateTo)
      .order("received_on", { ascending: true })
      .range(from, from + ASK_AGG_PAGE - 1);
    if (error) throw error;
    const rows = data ?? [];
    paymentRows += rows.length;
    for (const pay of rows) {
      addCash(
        str(pay.received_on).slice(0, 10),
        Number(pay.amount_cents) || 0,
        str(pay.invoice_id) || undefined,
      );
    }
    if (rows.length < ASK_AGG_PAGE) break;
    if (page === ASK_AGG_MAX_PAGES - 1) paymentsTruncated = true;
  }

  // Legacy/QB paid invoices may have status=paid with no payment rows yet.
  // Narrow by issue_date window (paid_at often mirrors that day for imports).
  let legacyPaidRows = 0;
  for (let page = 0; page < ASK_AGG_MAX_PAGES; page += 1) {
    const from = page * ASK_AGG_PAGE;
    const { data, error } = await sb
      .from("invoices")
      .select(
        "id, status, issue_date, paid_at, line_items, tax_cents, tax_rate_bps, amount_paid_cents",
      )
      .eq("organization_id", orgId)
      .eq("status", "paid")
      .eq("amount_paid_cents", 0)
      .gte("issue_date", dateFrom)
      .lte("issue_date", dateTo)
      .order("issue_date", { ascending: true })
      .range(from, from + ASK_AGG_PAGE - 1);
    if (error) throw error;
    const rows = data ?? [];
    for (const inv of rows) {
      const when =
        str(inv.paid_at)?.slice(0, 10) || str(inv.issue_date) || "";
      const lines = lineItemsTotalCents(inv.line_items);
      let tax = 0;
      if (typeof inv.tax_cents === "number" && Number.isFinite(inv.tax_cents)) {
        tax = inv.tax_cents as number;
      } else {
        tax = Math.round((lines * (Number(inv.tax_rate_bps) || 0)) / 10_000);
      }
      const cents = lines + tax;
      if (when && cents > 0) {
        legacyPaidRows += 1;
        addCash(when, cents, str(inv.id) || undefined);
      }
    }
    if (rows.length < ASK_AGG_PAGE) break;
  }

  let unpaidInvoiceRows = 0;
  let unpaidTruncated = false;
  if (includeUnpaid) {
    // Credits reduce amount due in JobsFlow. When QuickBooks is connected,
    // the credit is applied there and the payment pull records it.
    const { data: qbConnected, error: qbError } = await sb.rpc("org_quickbooks_connected", {
      p_org: orgId,
    });
    if (qbError) throw qbError;
    const applyCredits = qbConnected !== true;

    for (let page = 0; page < ASK_AGG_MAX_PAGES; page += 1) {
      const from = page * ASK_AGG_PAGE;
      const { data, error } = await sb
        .from("invoices")
        .select(
          "id, status, issue_date, line_items, tax_cents, tax_rate_bps, amount_paid_cents",
        )
        .eq("organization_id", orgId)
        .in("status", ["sent", "overdue"])
        .gte("issue_date", dateFrom)
        .lte("issue_date", dateTo)
        .order("issue_date", { ascending: true })
        .range(from, from + ASK_AGG_PAGE - 1);
      if (error) throw error;
      const rows = data ?? [];
      unpaidInvoiceRows += rows.length;

      const creditByInvoice = new Map<string, number>();
      if (applyCredits && rows.length) {
        const ids = rows.map((inv) => str(inv.id)).filter(Boolean);
        const { data: memos, error: memoError } = await sb
          .from("credit_memos")
          .select("invoice_id, line_items, tax_rate_bps, status")
          .eq("organization_id", orgId)
          .eq("status", "issued")
          .in("invoice_id", ids);
        if (memoError) throw memoError;
        for (const memo of memos ?? []) {
          const invoiceId = str(memo.invoice_id);
          if (!invoiceId) continue;
          const lines = Array.isArray(memo.line_items) ? memo.line_items : [];
          const cents = creditMemoTotalCents({
            lineItems: lines.flatMap((line) => {
              if (!line || typeof line !== "object") return [];
              const row = line as Record<string, unknown>;
              return [{
                description: typeof row.description === "string" ? row.description : "",
                quantity: typeof row.quantity === "number" ? row.quantity : Number(row.quantity) || 0,
                unitCents:
                  typeof row.unitCents === "number"
                    ? row.unitCents
                    : Number(row.unitCents ?? row.unit_cents) || 0,
              }];
            }),
            taxRateBps: Number(memo.tax_rate_bps) || 0,
          });
          creditByInvoice.set(invoiceId, (creditByInvoice.get(invoiceId) ?? 0) + cents);
        }
      }

      for (const inv of rows) {
        const invoiceId = str(inv.id);
        // Amount due now: retention is already a negative line, then tax,
        // payments, and credits. This is not issued revenue.
        const due = invoiceBalanceFromRow({
          ...(inv as Record<string, unknown>),
          creditAppliedCents: creditByInvoice.get(invoiceId) ?? 0,
        });
        addUnpaid(
          str(inv.issue_date).slice(0, 10),
          due,
          invoiceId || undefined,
        );
      }
      if (rows.length < ASK_AGG_PAGE) break;
      if (page === ASK_AGG_MAX_PAGES - 1) unpaidTruncated = true;
    }
  }

  const series = [...periods.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([period, v]) => ({
      period,
      paymentCount: v.paymentCount,
      unpaidInvoiceCount: v.unpaidInvoiceCount,
      invoiceCount: v.invoiceIds.size,
      cents: v.cents,
      total: money(v.cents),
    }));

  const totalCents = series.reduce((s, r) => s + r.cents, 0);
  const truncated = paymentsTruncated || unpaidTruncated;
  return {
    ok: true,
    summary: `Revenue ${dateFrom}→${dateTo}: ${money(totalCents)} (${groupBy}${includeUnpaid ? ", +unpaid issued" : ", cash"})${truncated ? " — truncated" : ""}`,
    data: {
      dateFrom,
      dateTo,
      groupBy,
      includeUnpaid,
      basis: includeUnpaid ? "cash_plus_unpaid_issued" : "cash_payments",
      timeZone,
      asOf: today,
      paymentRows,
      legacyPaidRows,
      unpaidInvoiceRows,
      truncated,
      totalCents,
      total: money(totalCents),
      series,
    },
    href: "/insights",
  };
}

async function toolEquipmentAtSite(
  sb: SupabaseClient,
  orgId: string,
  args: Record<string, unknown>,
): Promise<ReadToolResult> {
  const limit = clampLimit(args.limit);
  const offset = clampOffset(args.offset);
  const customerId = str(args.customerId);
  const siteId = str(args.siteId);
  const query = str(args.query).toLowerCase();

  let q = sb
    .from("equipment")
    .select(
      "id, customer_id, site_id, kind, manufacturer, model, serial, location_note, archived",
    )
    .eq("organization_id", orgId)
    .eq("archived", false)
    .order("manufacturer", { ascending: true })
    .range(offset, offset + 99);

  if (customerId) q = q.eq("customer_id", customerId);
  if (siteId) q = q.eq("site_id", siteId);

  const { data, error } = await q;
  if (error) {
    // F6 migration may not be applied yet.
    return {
      ok: false,
      summary: "Equipment table unavailable (migration may be pending)",
      data: { error: error.message, equipment: [] },
    };
  }

  const names = await customerNameMap(
    sb,
    orgId,
    (data ?? []).map((r) => r.customer_id as string),
  );

  let rows = (data ?? []).map((eq) => ({
    id: eq.id as string,
    href: customerId
      ? `/customers/${customerId}`
      : `/customers/${eq.customer_id}`,
    customerId: eq.customer_id,
    customerName: names.get(eq.customer_id as string) ?? "Customer",
    siteId: eq.site_id,
    kind: eq.kind,
    manufacturer: eq.manufacturer,
    model: eq.model,
    serial: eq.serial,
    locationNote: eq.location_note,
  }));

  if (query) {
    rows = rows.filter((r) => {
      const hay = [
        str(r.manufacturer),
        str(r.model),
        str(r.serial),
        str(r.kind),
        str(r.locationNote),
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(query);
    });
  }

  const page = rows.slice(0, limit);
  return {
    ok: true,
    summary: `${page.length} equipment unit(s)`,
    data: {
      equipment: page,
      returned: page.length,
      truncated: rows.length > limit,
    },
    href: page[0]?.href ?? "/customers",
  };
}

async function toolProposalsPending(
  sb: SupabaseClient,
  orgId: string,
  args: Record<string, unknown>,
): Promise<ReadToolResult> {
  const limit = clampLimit(args.limit);
  const offset = clampOffset(args.offset);
  const skill = str(args.skill);
  const type = str(args.type);

  let q = sb
    .from("backoffice_proposals")
    .select(
      "id, skill, type, status, reason, confidence, entity_type, entity_id, payload, created_at",
    )
    .eq("organization_id", orgId)
    .eq("status", "pending")
    .order("created_at", { ascending: false })
    .range(offset, offset + limit - 1);

  if (skill) q = q.eq("skill", skill);
  if (type) q = q.eq("type", type);

  const { data, error } = await q;
  if (error) throw error;

  const rows = (data ?? []).map((p) => {
    const payload = (p.payload ?? {}) as Record<string, unknown>;
    const title =
      typeof payload.title === "string" ? payload.title : str(p.type);
    let href = "/?tab=insights#exception-desk";
    if (p.entity_type === "invoice" && p.entity_id) {
      href = `/invoices/${p.entity_id}`;
    } else if (p.entity_type === "quote" && p.entity_id) {
      href = `/quotes/${p.entity_id}`;
    } else if (p.entity_type === "job" && p.entity_id) {
      href = `/jobs/${p.entity_id}`;
    }
    return {
      id: p.id as string,
      href,
      skill: p.skill,
      type: p.type,
      reason: p.reason,
      confidence: p.confidence,
      title,
      entityType: p.entity_type,
      entityId: p.entity_id,
      createdAt: p.created_at,
    };
  });

  return {
    ok: true,
    summary: `${rows.length} pending proposal(s)`,
    data: {
      proposals: rows,
      returned: rows.length,
    },
    href: "/?tab=insights#exception-desk",
  };
}
