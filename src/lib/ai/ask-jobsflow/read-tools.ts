/**
 * Org-scoped, RLS-respecting (user JWT) read tools for Ask JobsFlow.
 * Every query filters organization_id and applies a hard row cap.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { ASK_ROW_CAP } from "@/lib/ai/ask-jobsflow/types";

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

function todayIso(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Los_Angeles",
  }).format(new Date());
}

function addDaysIso(iso: string, days: number): string {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d) + days * 86_400_000)
    .toISOString()
    .slice(0, 10);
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

function invoiceBalanceFromRow(row: Record<string, unknown>): number {
  const status = str(row.status);
  if (status === "paid" || status === "void") return 0;
  const lines = lineItemsTotalCents(row.line_items);
  let tax = 0;
  if (typeof row.tax_cents === "number" && Number.isFinite(row.tax_cents)) {
    tax = row.tax_cents;
  } else {
    const bps = Number(row.tax_rate_bps) || 0;
    tax = Math.round((lines * bps) / 10_000);
  }
  const paid =
    typeof row.amount_paid_cents === "number"
      ? row.amount_paid_cents
      : Number(row.amount_paid_cents) || 0;
  return Math.max(0, lines + tax - paid);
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
): Promise<ReadToolResult> {
  try {
    switch (name) {
      case "ar_aging":
        return await toolArAging(sb, orgId, args);
      case "invoices_search":
        return await toolInvoicesSearch(sb, orgId, args);
      case "jobs_search":
        return await toolJobsSearch(sb, orgId, args);
      case "customer_lookup":
        return await toolCustomerLookup(sb, orgId, args);
      case "quote_pipeline":
        return await toolQuotePipeline(sb, orgId, args);
      case "tech_utilization":
        return await toolTechUtilization(sb, orgId, args);
      case "price_book_search":
        return await toolPriceBookSearch(sb, orgId, args);
      case "revenue_by_period":
        return await toolRevenueByPeriod(sb, orgId, args);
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

async function toolArAging(
  sb: SupabaseClient,
  orgId: string,
  args: Record<string, unknown>,
): Promise<ReadToolResult> {
  const limit = clampLimit(args.limit);
  const offset = clampOffset(args.offset);
  const minBal = num(args.minBalanceCents) ?? 0;
  const today = todayIso();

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

  const buckets = {
    current: { count: 0, cents: 0 },
    d1_30: { count: 0, cents: 0 },
    d31_60: { count: 0, cents: 0 },
    d61_90: { count: 0, cents: 0 },
    d90_plus: { count: 0, cents: 0 },
  };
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
    let bucket: keyof typeof buckets = "current";
    if (daysPast >= 91) bucket = "d90_plus";
    else if (daysPast >= 61) bucket = "d61_90";
    else if (daysPast >= 31) bucket = "d31_60";
    else if (daysPast >= 1) bucket = "d1_30";
    buckets[bucket].count += 1;
    buckets[bucket].cents += balance;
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

  const page = rows.slice(0, limit);
  const totalCents = Object.values(buckets).reduce((s, b) => s + b.cents, 0);
  return {
    ok: true,
    summary: `AR open ${money(totalCents)} across ${rows.length} invoice(s)`,
    data: {
      asOf: today,
      buckets: {
        current: { ...buckets.current, total: money(buckets.current.cents) },
        "1_30": { ...buckets.d1_30, total: money(buckets.d1_30.cents) },
        "31_60": { ...buckets.d31_60, total: money(buckets.d31_60.cents) },
        "61_90": { ...buckets.d61_90, total: money(buckets.d61_90.cents) },
        "90_plus": {
          ...buckets.d90_plus,
          total: money(buckets.d90_plus.cents),
        },
      },
      totalOpenCents: totalCents,
      totalOpen: money(totalCents),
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
): Promise<ReadToolResult> {
  const limit = clampLimit(args.limit);
  const offset = clampOffset(args.offset);
  const query = str(args.query).toLowerCase();
  const customerId = str(args.customerId);
  const status = str(args.status);
  const overdueOnly = args.overdueOnly === true;
  const minBal = num(args.minBalanceCents) ?? 0;
  const today = todayIso();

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
  return {
    ok: true,
    summary: `${page.length} invoice(s)${query ? ` matching “${query}”` : ""}`,
    data: { invoices: page, returned: page.length, truncated: rows.length > limit },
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
      href: `/schedule/${job.id}`,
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
    href: "/schedule",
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
      "id, company_name, first_name, last_name, email, phone, tags, unpaid_cents, last_visit_at, customer_type, archived",
    )
    .eq("organization_id", orgId)
    .eq("archived", false)
    .order("company_name", { ascending: true })
    .range(offset, offset + 99);

  if (customerId) q = q.eq("id", customerId);

  const { data, error } = await q;
  if (error) throw error;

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
      tags: c.tags,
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
    href: "/quotes",
  };
}

async function toolTechUtilization(
  sb: SupabaseClient,
  orgId: string,
  args: Record<string, unknown>,
): Promise<ReadToolResult> {
  const limit = clampLimit(args.limit);
  const today = todayIso();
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

async function toolRevenueByPeriod(
  sb: SupabaseClient,
  orgId: string,
  args: Record<string, unknown>,
): Promise<ReadToolResult> {
  const today = todayIso();
  const dateTo = str(args.dateTo) || today;
  const dateFrom = str(args.dateFrom) || addDaysIso(dateTo, -30);
  const groupBy = str(args.groupBy) || "month";
  const includeUnpaid = args.includeUnpaid === true;

  const statuses = includeUnpaid
    ? ["paid", "sent", "overdue"]
    : ["paid"];

  const { data, error } = await sb
    .from("invoices")
    .select(
      "id, status, issue_date, paid_at, line_items, tax_cents, tax_rate_bps, amount_paid_cents",
    )
    .eq("organization_id", orgId)
    .in("status", statuses)
    .gte("issue_date", dateFrom)
    .lte("issue_date", dateTo)
    .limit(500);
  if (error) throw error;

  const periods = new Map<string, { cents: number; count: number }>();

  for (const inv of data ?? []) {
    const when =
      str(inv.paid_at)?.slice(0, 10) || str(inv.issue_date) || dateFrom;
    let key = when.slice(0, 7);
    if (groupBy === "day") key = when;
    else if (groupBy === "week") {
      const [y, m, d] = when.split("-").map(Number);
      const dt = new Date(Date.UTC(y, m - 1, d));
      const day = dt.getUTCDay();
      const monday = new Date(dt.getTime() - ((day === 0 ? 6 : day - 1) * 86_400_000));
      key = monday.toISOString().slice(0, 10);
    }

    const lines = lineItemsTotalCents(inv.line_items);
    let tax = 0;
    if (typeof inv.tax_cents === "number" && Number.isFinite(inv.tax_cents)) {
      tax = inv.tax_cents as number;
    } else {
      tax = Math.round((lines * (Number(inv.tax_rate_bps) || 0)) / 10_000);
    }
    let cents = 0;
    if (str(inv.status) === "paid") {
      const paid = Number(inv.amount_paid_cents) || 0;
      cents = paid > 0 ? paid : lines + tax;
    } else {
      cents = lines + tax;
    }
    const cur = periods.get(key) ?? { cents: 0, count: 0 };
    cur.cents += cents;
    cur.count += 1;
    periods.set(key, cur);
  }

  const series = [...periods.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([period, v]) => ({
      period,
      invoiceCount: v.count,
      cents: v.cents,
      total: money(v.cents),
    }));

  const totalCents = series.reduce((s, r) => s + r.cents, 0);
  return {
    ok: true,
    summary: `Revenue ${dateFrom}→${dateTo}: ${money(totalCents)} (${groupBy})`,
    data: {
      dateFrom,
      dateTo,
      groupBy,
      includeUnpaid,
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
    let href = "/insights#exception-desk";
    if (p.entity_type === "invoice" && p.entity_id) {
      href = `/invoices/${p.entity_id}`;
    } else if (p.entity_type === "quote" && p.entity_id) {
      href = `/quotes/${p.entity_id}`;
    } else if (p.entity_type === "job" && p.entity_id) {
      href = `/schedule/${p.entity_id}`;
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
    href: "/insights#exception-desk",
  };
}
