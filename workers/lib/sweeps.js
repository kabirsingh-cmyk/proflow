/**
 * Timed sweeps: conditions no single event triggers. Each sweep returns the
 * full candidate set for one org; reconcileProposals() turns that into
 * created / expired proposals. Every query filters by organization_id
 * (service role bypasses RLS).
 *
 * Column names / statuses checked against supabase/migrations:
 *  jobs.status done, jobs.kind job, jobs.invoice_id, jobs.completed_at
 *  invoices.status sent|overdue, due_date, line_items[{quantity,unitCents}], tax_rate_bps
 *  quotes.status sent, sent_at, services[{quantity,unitCents}]
 *  timesheet_entries.status draft|submitted|approved|locked, work_date, member_id
 */

import { isOpenAiConfigured, selectCandidatesWithAi } from "./ai-propose.js";
import { reconcileProposals } from "./proposals.js";

/** PostgREST caps responses (Supabase default 1000). */
const ROW_CAP = 1000;

const num = (name, fallback) => {
  const v = Number(process.env[name]);
  return Number.isFinite(v) && v >= 0 ? v : fallback;
};

export const CONFIG = {
  uninvoicedGraceHours: num("BACKOFFICE_UNINVOICED_GRACE_HOURS", 2),
  lookbackDays: num("BACKOFFICE_LOOKBACK_DAYS", 60),
  quoteFollowupDays: num("BACKOFFICE_QUOTE_FOLLOWUP_DAYS", 3),
};

// --- dates (org timezone; pay week is Monday-start like src/lib/timesheets.ts)

export function todayIn(timeZone) {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone }).format(new Date());
  } catch {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Los_Angeles",
    }).format(new Date());
  }
}

function utc(iso) {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

function isoFromUtc(ms) {
  return new Date(ms).toISOString().slice(0, 10);
}

function daysBetween(fromIso, toIso) {
  return Math.round((utc(toIso) - utc(fromIso)) / 86_400_000);
}

function addDays(iso, days) {
  return isoFromUtc(utc(iso) + days * 86_400_000);
}

function mondayOf(iso) {
  const day = new Date(utc(iso)).getUTCDay(); // 0 Sun
  return addDays(iso, day === 0 ? -6 : 1 - day);
}

// --- formatting

function money(cents) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(
    (cents || 0) / 100,
  );
}

function linesTotalCents(lines, taxBps) {
  const subtotal = (Array.isArray(lines) ? lines : []).reduce((sum, l) => {
    const q = Number.isFinite(l?.quantity) ? l.quantity : 0;
    const u = Number.isFinite(l?.unitCents) ? l.unitCents : 0;
    return sum + Math.round(q * u);
  }, 0);
  return subtotal + Math.round((subtotal * (taxBps || 0)) / 10000);
}

function invoiceNumber(n) {
  return `#${String(n).padStart(5, "0")}`;
}

function stageFor(days, stages) {
  let stage = stages[0];
  for (const s of stages) if (days >= s) stage = s;
  return stage;
}

async function customerNames(sb, orgId, ids) {
  const unique = [...new Set(ids.filter(Boolean))];
  if (!unique.length) return new Map();
  const { data, error } = await sb
    .from("customers")
    .select("id, company_name, first_name, last_name")
    .eq("organization_id", orgId)
    .in("id", unique);
  if (error) throw error;
  return new Map(
    data.map((c) => [
      c.id,
      c.company_name?.trim() ||
        `${c.first_name ?? ""} ${c.last_name ?? ""}`.trim() ||
        "Customer",
    ]),
  );
}

// --- sweeps -----------------------------------------------------------------

/** Completed jobs never invoiced → invoice.ready_propose */
async function uninvoicedJobs(sb, org) {
  const since = addDays(org.today, -CONFIG.lookbackDays);
  const { data: jobs, error } = await sb
    .from("jobs")
    .select("id, title, service, customer_id, date, completed_at, price_cents")
    .eq("organization_id", org.id)
    .eq("kind", "job")
    .eq("status", "done")
    .is("invoice_id", null)
    .gte("date", since)
    .limit(ROW_CAP);
  if (error) throw error;

  const graceCutoff = Date.now() - CONFIG.uninvoicedGraceHours * 3_600_000;
  const due = jobs.filter((j) =>
    j.completed_at ? Date.parse(j.completed_at) <= graceCutoff : j.date < org.today,
  );

  // An invoice can point at the job without jobs.invoice_id being set.
  const invoiced = new Set();
  if (due.length) {
    const { data: invs, error: invErr } = await sb
      .from("invoices")
      .select("job_id")
      .eq("organization_id", org.id)
      .in("job_id", due.map((j) => j.id))
      .neq("status", "void");
    if (invErr) throw invErr;
    for (const i of invs) invoiced.add(i.job_id);
  }

  const todo = due.filter((j) => !invoiced.has(j.id));
  const names = await customerNames(sb, org.id, todo.map((j) => j.customer_id));
  const candidates = todo.map((j) => {
    const customer = names.get(j.customer_id) ?? "Customer";
    const label = j.title || j.service || "Visit";
    const amount = j.price_cents ? ` (${money(j.price_cents)} on the job)` : "";
    return {
      fingerprint: `invoice.ready:${j.id}`,
      entityType: "job",
      entityId: j.id,
      confidence: 0.8,
      reason: `${label} for ${customer} was completed ${j.date} and has no invoice yet${amount}.`,
      related: { jobId: j.id, customerId: j.customer_id },
      payload: {
        title: `Invoice ${customer} — ${label}`,
        jobId: j.id,
        customerId: j.customer_id,
        customerName: customer,
        completedAt: j.completed_at,
        jobDate: j.date,
        priceCents: j.price_cents,
      },
    };
  });
  return { candidates, complete: jobs.length < ROW_CAP };
}

/** Sent invoices past due → invoice.followup_propose (stage 1 / 7 / 14 / 30 days) */
async function overdueInvoices(sb, org) {
  const { data: invoices, error } = await sb
    .from("invoices")
    .select("id, number, customer_id, job_id, due_date, line_items, tax_rate_bps")
    .eq("organization_id", org.id)
    .in("status", ["sent", "overdue"])
    .lt("due_date", org.today)
    .limit(ROW_CAP);
  if (error) throw error;

  const names = await customerNames(sb, org.id, invoices.map((i) => i.customer_id));
  const candidates = invoices.map((inv) => {
    const days = daysBetween(inv.due_date, org.today);
    const stage = stageFor(days, [1, 7, 14, 30]);
    const customer = names.get(inv.customer_id) ?? "Customer";
    const total = linesTotalCents(inv.line_items, inv.tax_rate_bps);
    return {
      fingerprint: `invoice.followup:${inv.id}:d${stage}`,
      entityType: "invoice",
      entityId: inv.id,
      confidence: 0.85,
      reason: `Invoice ${invoiceNumber(inv.number)} to ${customer} (${money(total)}) was due ${inv.due_date} — ${days} day${days === 1 ? "" : "s"} past due.`,
      related: { invoiceId: inv.id, customerId: inv.customer_id, jobId: inv.job_id },
      payload: {
        title: `Follow up ${invoiceNumber(inv.number)} — ${customer}, ${days}d overdue`,
        invoiceId: inv.id,
        invoiceNumber: inv.number,
        customerId: inv.customer_id,
        customerName: customer,
        dueDate: inv.due_date,
        daysOverdue: days,
        stage,
        totalCents: total,
      },
    };
  });
  return { candidates, complete: invoices.length < ROW_CAP };
}

/** Sent quotes with no response → quote.followup_propose (stage N / 7 / 14 days) */
async function staleQuotes(sb, org) {
  const minDays = CONFIG.quoteFollowupDays;
  const { data: quotes, error } = await sb
    .from("quotes")
    .select("id, number, title, customer_id, sent_at, valid_until, services, tax_rate_bps")
    .eq("organization_id", org.id)
    .eq("status", "sent")
    .not("sent_at", "is", null)
    .lte("sent_at", new Date(Date.now() - minDays * 86_400_000).toISOString())
    .limit(ROW_CAP);
  if (error) throw error;

  const names = await customerNames(sb, org.id, quotes.map((q) => q.customer_id));
  const candidates = quotes.map((q) => {
    const sentDay = todayFromInstant(q.sent_at, org.timeZone);
    const days = daysBetween(sentDay, org.today);
    const stage = stageFor(days, [minDays, 7, 14].filter((s) => s >= minDays));
    const customer = names.get(q.customer_id) ?? "Customer";
    const total = linesTotalCents(q.services, q.tax_rate_bps);
    const lapsed = q.valid_until && q.valid_until < org.today;
    return {
      fingerprint: `quote.followup:${q.id}:d${stage}`,
      entityType: "quote",
      entityId: q.id,
      confidence: 0.75,
      reason:
        `Quote #${q.number} "${q.title}" to ${customer} (${money(total)}) was sent ${sentDay} — no response in ${days} days.` +
        (lapsed ? ` It lapsed on ${q.valid_until}.` : ""),
      related: { quoteId: q.id, customerId: q.customer_id },
      payload: {
        title: `Follow up quote #${q.number} — ${customer}, ${days}d no reply`,
        quoteId: q.id,
        quoteNumber: q.number,
        customerId: q.customer_id,
        customerName: customer,
        sentAt: q.sent_at,
        daysSinceSent: days,
        stage,
        validUntil: q.valid_until,
        totalCents: total,
      },
    };
  });
  return { candidates, complete: quotes.length < ROW_CAP };
}

function todayFromInstant(iso, timeZone) {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone }).format(new Date(iso));
  } catch {
    return iso.slice(0, 10);
  }
}

/** Draft timesheets in a closed pay week → timesheet.submit_propose (per tech per week) */
async function unsubmittedTimesheets(sb, org) {
  const currentWeek = mondayOf(org.today);
  const { data: entries, error } = await sb
    .from("timesheet_entries")
    .select("id, member_id, work_date, hours")
    .eq("organization_id", org.id)
    .eq("status", "draft")
    .lt("work_date", currentWeek)
    .gte("work_date", addDays(currentWeek, -28))
    .limit(ROW_CAP);
  if (error) throw error;

  const groups = new Map();
  for (const e of entries) {
    const week = mondayOf(e.work_date);
    const key = `${e.member_id ?? "unassigned"}:${week}`;
    const g = groups.get(key) ?? { memberId: e.member_id, week, ids: [], hours: 0 };
    g.ids.push(e.id);
    g.hours += Number(e.hours) || 0;
    groups.set(key, g);
  }

  const memberIds = [...new Set([...groups.values()].map((g) => g.memberId).filter(Boolean))];
  const members = new Map();
  if (memberIds.length) {
    const { data, error: mErr } = await sb
      .from("team_members")
      .select("id, full_name")
      .eq("organization_id", org.id)
      .in("id", memberIds);
    if (mErr) throw mErr;
    for (const m of data) members.set(m.id, m.full_name || "Team member");
  }

  const candidates = [...groups.entries()].map(([key, g]) => {
    const name = g.memberId ? (members.get(g.memberId) ?? "Team member") : "Unassigned";
    const end = addDays(g.week, 6);
    const hours = Math.round(g.hours * 100) / 100;
    return {
      fingerprint: `timesheet.submit:${key}`,
      entityType: "team_member",
      entityId: g.memberId ?? "unassigned",
      confidence: 0.9,
      reason: `${name} has ${g.ids.length} draft timesheet entr${g.ids.length === 1 ? "y" : "ies"} (${hours}h) for the closed week ${g.week} – ${end}.`,
      related: {},
      payload: {
        title: `Timesheet not submitted — ${name}, week of ${g.week}`,
        memberId: g.memberId,
        memberName: name,
        periodStart: g.week,
        periodEnd: end,
        entryCount: g.ids.length,
        hours,
        entryIds: g.ids,
      },
    };
  });
  return { candidates, complete: entries.length < ROW_CAP };
}

export const SWEEPS = {
  invoice_ready: { type: "invoice.ready_propose", skill: "invoice", run: uninvoicedJobs },
  invoice_followup: { type: "invoice.followup_propose", skill: "invoice", run: overdueInvoices },
  quote_followup: { type: "quote.followup_propose", skill: "quote", run: staleQuotes },
  timesheet_submit: { type: "timesheet.submit_propose", skill: "timesheet", run: unsubmittedTimesheets },
};

/** org: { id, timeZone } */
export async function runSweep(sb, name, org, { sourceFlowEventId = null, log }) {
  const sweep = SWEEPS[name];
  const ctx = { ...org, today: todayIn(org.timeZone) };
  const { candidates, complete } = await sweep.run(sb, ctx);
  if (!complete) log("warn", "sweep_row_cap_hit", { sweep: name, orgId: org.id });

  // OpenAI may thin creates; expiry still uses the full candidate set.
  // No key → create all candidates (prior heuristic behavior).
  let createCandidates = candidates;
  if (isOpenAiConfigured() && candidates.length) {
    createCandidates = await selectCandidatesWithAi({
      orgId: org.id,
      type: sweep.type,
      candidates,
      log,
    });
  }

  const stats = await reconcileProposals(sb, {
    orgId: org.id,
    type: sweep.type,
    skill: sweep.skill,
    candidates,
    createCandidates,
    complete,
    sourceFlowEventId,
    log,
  });
  return { candidates: candidates.length, ...stats };
}
