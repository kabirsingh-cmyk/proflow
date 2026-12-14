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

/**
 * Draft/sent/overdue invoices billed well below the linked job's price →
 * invoice.underbill_flag (Exception only — no Confirm money write).
 */
async function underbilledInvoices(sb, org) {
  const since = addDays(org.today, -CONFIG.lookbackDays);
  const { data: invoices, error } = await sb
    .from("invoices")
    .select("id, number, customer_id, job_id, status, line_items, tax_rate_bps")
    .eq("organization_id", org.id)
    .in("status", ["draft", "sent", "overdue"])
    .not("job_id", "is", null)
    .limit(ROW_CAP);
  if (error) throw error;
  if (!invoices.length) return { candidates: [], complete: true };

  const jobIds = [...new Set(invoices.map((i) => i.job_id).filter(Boolean))];
  const { data: jobs, error: jobErr } = await sb
    .from("jobs")
    .select("id, title, service, customer_id, price_cents, date, status")
    .eq("organization_id", org.id)
    .in("id", jobIds)
    .eq("kind", "job")
    .gte("date", since);
  if (jobErr) throw jobErr;
  const jobById = new Map((jobs ?? []).map((j) => [j.id, j]));

  const MIN_EXPECTED_CENTS = 1000; // $10
  const MIN_GAP_CENTS = 1000;
  const RATIO = 0.95;

  const names = await customerNames(
    sb,
    org.id,
    invoices.map((i) => i.customer_id),
  );
  const candidates = [];
  for (const inv of invoices) {
    const job = jobById.get(inv.job_id);
    if (!job) continue;
    const expected = Number(job.price_cents) || 0;
    if (expected < MIN_EXPECTED_CENTS) continue;
    const billed = linesTotalCents(inv.line_items, 0); // pre-tax vs job price
    const gap = expected - billed;
    if (gap < MIN_GAP_CENTS) continue;
    if (billed >= expected * RATIO) continue;

    const customer = names.get(inv.customer_id) ?? "Customer";
    const label = job.title || job.service || "Visit";
    const number = invoiceNumber(inv.number);
    candidates.push({
      fingerprint: `invoice.underbill:${inv.id}`,
      entityType: "invoice",
      entityId: inv.id,
      confidence: 0.75,
      reason: `${number} for ${customer} bills ${money(billed)} vs job price ${money(expected)} on ${label} — ${money(gap)} short.`,
      related: { invoiceId: inv.id, jobId: job.id, customerId: inv.customer_id },
      payload: {
        title: `Underbill ${number} — ${customer} short ${money(gap)}`,
        invoiceId: inv.id,
        invoiceNumber: inv.number,
        jobId: job.id,
        jobTitle: label,
        customerId: inv.customer_id,
        customerName: customer,
        expectedCents: expected,
        billedCents: billed,
        gapCents: gap,
      },
    });
  }
  return { candidates, complete: invoices.length < ROW_CAP };
}

/**
 * Sent invoices past due → invoice.followup_propose (stage 1 / 7 / 14 / 30 days).
 * QuickBooks-imported invoices (qb-inv-*) are skipped: QBO is the system of
 * record for them and sync is manual, so "unpaid" here can be stale.
 */
async function overdueInvoices(sb, org) {
  const { data: invoices, error } = await sb
    .from("invoices")
    .select(
      "id, number, customer_id, job_id, due_date, line_items, tax_rate_bps, amount_paid_cents, reminders_paused_at",
    )
    .eq("organization_id", org.id)
    .in("status", ["sent", "overdue"])
    .lt("due_date", org.today)
    .not("id", "like", "qb-inv-%")
    .limit(ROW_CAP);
  if (error) throw error;

  // D9: office-confirmed pause only — skip chase while reminders_paused_at is set.
  const chaseable = (invoices ?? []).filter((inv) => !inv.reminders_paused_at);

  const names = await customerNames(sb, org.id, chaseable.map((i) => i.customer_id));
  const candidates = chaseable.map((inv) => {
    const days = daysBetween(inv.due_date, org.today);
    const stage = stageFor(days, [1, 7, 14, 30]);
    const customer = names.get(inv.customer_id) ?? "Customer";
    // What's still owed: payments recorded against it come off the total.
    const total = Math.max(
      0,
      linesTotalCents(inv.line_items, inv.tax_rate_bps) - Number(inv.amount_paid_cents ?? 0),
    );
    return {
      fingerprint: `invoice.followup:${inv.id}:d${stage}`,
      entityType: "invoice",
      entityId: inv.id,
      confidence: 0.85,
      reason: `Invoice ${invoiceNumber(inv.number)} to ${customer} (${money(total)} owed) was due ${inv.due_date} — ${days} day${days === 1 ? "" : "s"} past due.`,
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
        // Rules rank for Exception desk ordering (#14.1). Copy is drafted in-app.
        chasePriority:
          days * 2 +
          Math.log10(total / 100 + 10) * 15 +
          (stage >= 30 ? 40 : stage >= 14 ? 25 : stage >= 7 ? 12 : 5),
      },
    };
  });
  return { candidates, complete: (invoices ?? []).length < ROW_CAP };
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

function normalizeBookName(raw) {
  return String(raw || "")
    .toLowerCase()
    .replace(/^parts\s*[—–-]\s*/i, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function findBookMatch(book, name) {
  const n = normalizeBookName(name);
  if (!n) return null;
  const active = book.filter((b) => !b.archived);
  const exact = active.find((b) => normalizeBookName(b.name) === n);
  if (exact) return exact;
  return (
    active.find((b) => {
      const bn = normalizeBookName(b.name);
      return bn.includes(n) || n.includes(bn);
    }) || null
  );
}

function serviceCoversLine(service, line, itemName) {
  const sn = normalizeBookName(service?.name);
  const candidates = [line.free_text_name, itemName, line.sku_snapshot]
    .filter(Boolean)
    .map((s) => normalizeBookName(s));
  return candidates.some((c) => c && (sn.includes(c) || c.includes(sn)));
}

/**
 * Submitted parts requests with a linked draft quote → quote.lines_propose.
 * Diffs existing auto-drafted services: updates (link book / flag $0) + adds
 * (labor / unmatched stubs). Fingerprint includes content revision so a tech
 * edit+resubmit gets a fresh proposal; old pending for prior rev expire via
 * reconcile. Confirmed/rejected of an old rev do not block the new rev.
 */
function quoteLinesContentRevision(problemNotes, lines) {
  const active = lines
    .filter((l) => l.status !== "cancelled")
    .map(
      (l) =>
        `${l.item_id || ""}|${String(l.free_text_name || "").trim()}|${String(l.sku_snapshot || "").trim()}|${Number(l.qty) || 0}`,
    )
    .sort();
  const raw = `${String(problemNotes || "").trim()}\n${active.join("\n")}`;
  let hash = 0x811c9dc5;
  for (let i = 0; i < raw.length; i += 1) {
    hash ^= raw.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

async function quoteLinesFromParts(sb, org) {
  const { data: requests, error } = await sb
    .from("parts_requests")
    .select("id, job_id, quote_id, status, problem_notes")
    .eq("organization_id", org.id)
    .in("status", ["submitted", "in_shop", "ready"])
    .not("quote_id", "is", null)
    .limit(ROW_CAP);
  if (error) throw error;
  if (!requests.length) return { candidates: [], complete: true };

  const quoteIds = [...new Set(requests.map((r) => r.quote_id).filter(Boolean))];
  const requestIds = requests.map((r) => r.id);

  const [{ data: quotes, error: qErr }, { data: lines, error: lErr }, { data: book, error: bErr }] =
    await Promise.all([
      sb
        .from("quotes")
        .select("id, number, title, customer_id, status, services, updated_at")
        .eq("organization_id", org.id)
        .in("id", quoteIds)
        .eq("status", "draft"),
      sb
        .from("parts_request_lines")
        .select(
          "id, request_id, item_id, free_text_name, sku_snapshot, qty, unit_price_cents, status",
        )
        .eq("organization_id", org.id)
        .in("request_id", requestIds),
      sb
        .from("price_book_items")
        .select("id, name, description, unit_cents, item_type, archived")
        .eq("organization_id", org.id)
        .eq("archived", false)
        .limit(ROW_CAP),
    ]);
  if (qErr) throw qErr;
  if (lErr) throw lErr;
  if (bErr) throw bErr;

  const quoteById = new Map((quotes || []).map((q) => [q.id, q]));
  const bookItems = (book || []).map((b) => ({
    id: b.id,
    name: b.name,
    description: b.description || "",
    unitCents: Number(b.unit_cents) || 0,
    itemType:
      b.item_type === "material" || b.item_type === "other" ? b.item_type : "labor",
    archived: Boolean(b.archived),
  }));

  const itemIds = [
    ...new Set((lines || []).map((l) => l.item_id).filter(Boolean)),
  ];
  const itemNames = new Map();
  if (itemIds.length) {
    const { data: items, error: iErr } = await sb
      .from("inventory_items")
      .select("id, name")
      .eq("organization_id", org.id)
      .in("id", itemIds);
    if (iErr) throw iErr;
    for (const it of items || []) itemNames.set(it.id, it.name || "");
  }

  const names = await customerNames(
    sb,
    org.id,
    (quotes || []).map((q) => q.customer_id),
  );

  const linesByRequest = new Map();
  for (const line of lines || []) {
    const list = linesByRequest.get(line.request_id) || [];
    list.push(line);
    linesByRequest.set(line.request_id, list);
  }

  const candidates = [];
  for (const request of requests) {
    const quote = quoteById.get(request.quote_id);
    if (!quote) continue;
    const services = Array.isArray(quote.services) ? quote.services : [];
    const reqLines = (linesByRequest.get(request.id) || []).filter(
      (l) => l.status !== "cancelled",
    );

    const adds = [];
    const updates = [];

    for (const service of services) {
      if (service.priceBookItemId) continue;
      const match = findBookMatch(bookItems, service.name || "");
      if (match) {
        updates.push({
          serviceId: service.id,
          name: match.name,
          quantity: Number(service.quantity) || 1,
          unitCentsSnapshot: match.unitCents,
          priceBookItemId: match.id,
          itemType: match.itemType,
          needsPricing: false,
          action: "link_price_book",
        });
        continue;
      }
      if ((Number(service.unitCents) || 0) === 0) {
        updates.push({
          serviceId: service.id,
          name: service.name || "Line",
          quantity: Number(service.quantity) || 1,
          unitCentsSnapshot: 0,
          priceBookItemId: null,
          itemType: service.itemType || "material",
          needsPricing: true,
          action: "price_zero_line",
        });
      }
    }

    const laborBook =
      bookItems.find((b) => b.id === "pbi-flat-repair") ||
      bookItems.find(
        (b) =>
          b.itemType === "labor" &&
          normalizeBookName(b.name).includes("repair"),
      ) ||
      bookItems.find((b) => b.id === "pbi-standard-service");

    if (
      laborBook &&
      !services.some((s) => s.priceBookItemId === laborBook.id) &&
      !adds.some((a) => a.priceBookItemId === laborBook.id)
    ) {
      adds.push({
        name: laborBook.name,
        description:
          laborBook.description ||
          "Labor for return visit after parts — from price book",
        quantity: 1,
        unitCentsSnapshot: laborBook.unitCents,
        priceBookItemId: laborBook.id,
        itemType: laborBook.itemType,
        needsPricing: false,
        source: "labor_suggest",
      });
    }

    for (const line of reqLines) {
      const itemName = line.item_id ? itemNames.get(line.item_id) || null : null;
      const label =
        itemName ||
        String(line.free_text_name || "").trim() ||
        String(line.sku_snapshot || "").trim() ||
        "Unmatched part";
      const covered = services.some((s) =>
        serviceCoversLine(s, line, itemName),
      );
      if (covered) continue;
      const match = findBookMatch(bookItems, label);
      if (match) {
        if (services.some((s) => s.priceBookItemId === match.id)) continue;
        if (adds.some((a) => a.priceBookItemId === match.id)) continue;
        adds.push({
          name: match.name,
          description: match.description || "Suggested from parts request",
          quantity: Number(line.qty) || 1,
          unitCentsSnapshot: match.unitCents,
          priceBookItemId: match.id,
          itemType: match.itemType,
          needsPricing: false,
          source: "related_part",
        });
      } else {
        adds.push({
          name: label,
          description: "No price-book match — office must set a price",
          quantity: Number(line.qty) || 1,
          unitCentsSnapshot: 0,
          priceBookItemId: null,
          itemType: "material",
          needsPricing: true,
          source: "unpriced_stub",
        });
      }
    }

    if (!adds.length && !updates.length) continue;

    const customer = names.get(quote.customer_id) || "Customer";
    const linkN = updates.filter((u) => u.action === "link_price_book").length;
    const zeroN = updates.filter((u) => u.action === "price_zero_line").length;
    const laborN = adds.filter((a) => a.source === "labor_suggest").length;
    const stubN = adds.filter((a) => a.needsPricing).length;
    const bits = [];
    if (laborN) bits.push(`add ${laborN} labor line(s) from price book`);
    if (linkN) bits.push(`link ${linkN} existing line(s) to price book`);
    if (zeroN) bits.push(`flag ${zeroN} $0 line(s) needing a price`);
    if (stubN) bits.push(`${stubN} unmatched stub(s) need pricing`);
    const notes = String(request.problem_notes || "").trim();
    const needsPricing =
      adds.some((a) => a.needsPricing) || updates.some((u) => u.needsPricing);
    const revision = quoteLinesContentRevision(request.problem_notes, reqLines);

    candidates.push({
      fingerprint: `quote.lines:${quote.id}:${request.id}:${revision}`,
      entityType: "quote",
      entityId: quote.id,
      confidence: needsPricing ? 0.55 : 0.75,
      reason:
        `Parts quote #${quote.number}: ${bits.join("; ") || "line suggestions"}.` +
        (notes ? ` Tech notes: ${notes.slice(0, 160)}` : ""),
      related: { quoteId: quote.id, jobId: request.job_id },
      payload: {
        title: `Quote lines — #${quote.number} · ${customer}`,
        quoteId: quote.id,
        quoteNumber: quote.number,
        partsRequestId: request.id,
        jobId: request.job_id,
        customerId: quote.customer_id,
        customerName: customer,
        quoteUpdatedAtAtPropose: quote.updated_at,
        contentRevision: revision,
        adds,
        updates,
      },
    });
  }

  return {
    candidates,
    complete:
      requests.length < ROW_CAP &&
      (quotes || []).length < ROW_CAP &&
      (lines || []).length < ROW_CAP,
  };
}

function assessmentQuoteContentRevision(notes, photoQuestion) {
  const raw = `${String(notes || "").trim()}\n${String(photoQuestion || "").trim()}`;
  let hash = 0x811c9dc5;
  for (let i = 0; i < raw.length; i += 1) {
    hash ^= raw.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

function findAssessmentBookItem(bookItems, id, nameIncludes) {
  const byId = bookItems.find((b) => b.id === id);
  if (byId) return byId;
  for (const needle of nameIncludes) {
    const hit = bookItems.find((b) =>
      normalizeBookName(b.name).includes(needle),
    );
    if (hit) return hit;
  }
  return null;
}

function buildAssessmentQuoteAdds(assessment, bookItems) {
  const text = normalizeBookName(
    `${assessment.notes || ""}\n${assessment.photo_question || ""}\n${assessment.method || ""}`,
  );
  const adds = [];
  const push = (item, source) => {
    if (!item) return;
    if (adds.some((a) => a.priceBookItemId === item.id)) return;
    adds.push({
      name: item.name,
      description: item.description || "From assessment → quote propose",
      quantity: 1,
      unitCentsSnapshot: item.unitCents,
      priceBookItemId: item.id,
      itemType: item.itemType,
      needsPricing: false,
      source,
    });
  };

  push(findAssessmentBookItem(bookItems, "pbi-diagnostic", ["diagnostic"]), "labor_suggest");

  if (/\b(repair|replace|leak|fail|broken|capacitor|contactor|motor)\b/.test(text)) {
    push(findAssessmentBookItem(bookItems, "pbi-flat-repair", ["repair"]), "labor_suggest");
  } else if (/\b(service|maintain|tune|filter)\b/.test(text)) {
    push(
      findAssessmentBookItem(bookItems, "pbi-standard-service", ["standard service", "service"]),
      "labor_suggest",
    );
  }

  if (/\b(after.?hours|night|weekend|holiday|emergency)\b/.test(text)) {
    push(
      findAssessmentBookItem(bookItems, "pbi-after-hours", ["after hours"]),
      "related_part",
    );
  }

  if (/\bfilter\b/.test(text)) {
    push(
      findAssessmentBookItem(bookItems, "pbi-filter-replacement", ["filter"]),
      "related_part",
    );
  }

  if (!adds.length) {
    const labor = bookItems.find((b) => b.itemType === "labor");
    if (labor) {
      adds.push({
        name: labor.name,
        description: labor.description || "Suggested labor from price book",
        quantity: 1,
        unitCentsSnapshot: labor.unitCents,
        priceBookItemId: labor.id,
        itemType: labor.itemType,
        needsPricing: false,
        source: "labor_suggest",
      });
    }
  }

  return adds;
}

/**
 * Completed assessments without a linked quote → quote.from_assessment_propose.
 * Confirm creates the draft quote + lines and writes assessments.quote_id.
 * Fingerprint includes content revision so note edits re-propose.
 */
async function quotesFromAssessments(sb, org) {
  const { data: assessments, error } = await sb
    .from("assessments")
    .select(
      "id, customer_id, site_id, status, method, notes, photo_question, quote_id, updated_at",
    )
    .eq("organization_id", org.id)
    .eq("status", "completed")
    .is("quote_id", null)
    .neq("customer_id", "")
    .neq("site_id", "")
    .limit(ROW_CAP);
  if (error) throw error;
  if (!assessments.length) return { candidates: [], complete: true };

  const { data: book, error: bErr } = await sb
    .from("price_book_items")
    .select("id, name, description, unit_cents, item_type, archived")
    .eq("organization_id", org.id)
    .eq("archived", false)
    .limit(ROW_CAP);
  if (bErr) throw bErr;

  const bookItems = (book || []).map((b) => ({
    id: b.id,
    name: b.name,
    description: b.description || "",
    unitCents: Number(b.unit_cents) || 0,
    itemType:
      b.item_type === "material" || b.item_type === "other" ? b.item_type : "labor",
    archived: Boolean(b.archived),
  }));

  const names = await customerNames(
    sb,
    org.id,
    assessments.map((a) => a.customer_id),
  );

  const candidates = [];
  for (const assessment of assessments) {
    const adds = buildAssessmentQuoteAdds(assessment, bookItems);
    if (!adds.length) continue;

    const revision = assessmentQuoteContentRevision(
      assessment.notes,
      assessment.photo_question,
    );
    const customer = names.get(assessment.customer_id) || "Customer";
    const notes = String(assessment.notes || "").trim()
      || String(assessment.photo_question || "").trim();

    candidates.push({
      fingerprint: `quote.assessment:${assessment.id}:${revision}`,
      entityType: "assessment",
      entityId: assessment.id,
      confidence: 0.7,
      reason:
        `Completed assessment for ${customer}: propose draft quote with ${adds.length} price-book line(s).` +
        (notes ? ` Notes: ${notes.slice(0, 160)}` : ""),
      related: { assessmentId: assessment.id, customerId: assessment.customer_id },
      payload: {
        title: `Quote from assessment — ${customer}`,
        assessmentId: assessment.id,
        customerId: assessment.customer_id,
        customerName: customer,
        siteId: assessment.site_id,
        method: assessment.method,
        notesSnapshot: notes,
        assessmentUpdatedAtAtPropose: assessment.updated_at,
        contentRevision: revision,
        adds,
      },
    });
  }

  return {
    candidates,
    complete: assessments.length < ROW_CAP && (book || []).length < ROW_CAP,
  };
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

const EN_ROUTE_LATE_GRACE = 10;
const EN_ROUTE_LATE_STAGES = [10, 20, 40];

function wallTimeToMinutes(hhmm) {
  if (!/^\d{2}:\d{2}$/.test(hhmm || "")) return null;
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

function stageForMinutesLate(minutesLate) {
  if (minutesLate < EN_ROUTE_LATE_GRACE) return null;
  let stage = EN_ROUTE_LATE_STAGES[0];
  for (const s of EN_ROUTE_LATE_STAGES) if (minutesLate >= s) stage = s;
  return stage;
}

function minutesLateVsWindow(job, org) {
  if (job.live_eta_status !== "ok") return null;
  const eta = Number(job.live_eta_minutes);
  if (!Number.isFinite(eta)) return null;
  const startMins = wallTimeToMinutes(job.start_time);
  if (startMins == null || !/^\d{4}-\d{2}-\d{2}$/.test(job.date || "")) return null;

  let localNow;
  try {
    localNow = new Intl.DateTimeFormat("en-CA", {
      timeZone: org.timeZone || "America/Los_Angeles",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(new Date());
  } catch {
    localNow = new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Los_Angeles",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(new Date());
  }
  const cleaned = String(localNow).replace(",", "");
  const [datePart, timePart] = cleaned.split(/\s+/);
  if (!datePart || !timePart) return null;
  if (datePart < job.date) return null;
  const nowMins = wallTimeToMinutes(timePart.slice(0, 5));
  if (nowMins == null) return null;

  let daySkew = 0;
  if (datePart > job.date) {
    const a = Date.UTC(
      Number(job.date.slice(0, 4)),
      Number(job.date.slice(5, 7)) - 1,
      Number(job.date.slice(8, 10)),
    );
    const b = Date.UTC(
      Number(datePart.slice(0, 4)),
      Number(datePart.slice(5, 7)) - 1,
      Number(datePart.slice(8, 10)),
    );
    daySkew = Math.round((b - a) / 86_400_000) * 24 * 60;
  }

  const projected = nowMins + Math.max(0, Math.round(eta)) + daySkew;
  return projected - startMins;
}

function endTime(startTime, durationMinutes) {
  const start = wallTimeToMinutes(startTime);
  if (start == null) return "";
  const total = start + Math.max(0, Number(durationMinutes) || 0);
  const eh = Math.floor(total / 60) % 24;
  const em = total % 60;
  return `${String(eh).padStart(2, "0")}:${String(em).padStart(2, "0")}`;
}

function formatStartLabel(hhmm) {
  const mins = wallTimeToMinutes(hhmm);
  if (mins == null) return hhmm || "scheduled time";
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  const d = new Date(Date.UTC(2000, 0, 1, h, m));
  return new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
    timeZone: "UTC",
  }).format(d);
}

/**
 * En route jobs whose live Routes ETA puts arrival past the scheduled window
 * start → en_route.notify_propose. Fingerprint stages 10/20/40 min late.
 * Confirm emails the ETA update; SMS waits Twilio.
 */
async function lateEnRouteJobs(sb, org) {
  const { data: jobs, error } = await sb
    .from("jobs")
    .select(
      "id, title, service, customer_id, date, start_time, duration_minutes, status, live_eta_minutes, live_eta_updated_at, live_eta_status, kind",
    )
    .eq("organization_id", org.id)
    .eq("status", "en_route")
    .eq("live_eta_status", "ok")
    .neq("kind", "stop")
    .not("customer_id", "is", null)
    .limit(ROW_CAP);
  if (error) throw error;
  if (!jobs.length) return { candidates: [], complete: true };

  const names = await customerNames(
    sb,
    org.id,
    jobs.map((j) => j.customer_id),
  );

  const candidates = [];
  for (const job of jobs) {
    const minutesLate = minutesLateVsWindow(job, org);
    if (minutesLate == null) continue;
    const lateStage = stageForMinutesLate(minutesLate);
    if (lateStage == null) continue;

    const eta = Math.max(0, Math.round(Number(job.live_eta_minutes) || 0));
    const customer = names.get(job.customer_id) || "Customer";
    const label = job.title || job.service || "Visit";
    const scheduledEnd = endTime(job.start_time, job.duration_minutes);
    const startLabel = formatStartLabel(job.start_time);
    const roundedLate = Math.round(minutesLate);
    const messageDraft = [
      `Hi there,`,
      "",
      `Our team is still en route for ${job.service || job.title || "your visit"}.`,
      `Updated ETA ~${Math.max(1, eta)} min (about ${Math.max(1, roundedLate)} min past the ${startLabel} window start).`,
      "",
      `— Our team`,
    ].join("\n");

    candidates.push({
      fingerprint: `en_route.notify:${job.id}:late${lateStage}`,
      entityType: "job",
      entityId: job.id,
      confidence: lateStage >= 40 ? 0.85 : 0.7,
      reason: `${label} for ${customer}: live ETA ~${eta} min puts arrival ~${roundedLate} min past the ${startLabel} window start.`,
      related: { jobId: job.id, customerId: job.customer_id },
      payload: {
        title: `ETA update — ${customer} (~${roundedLate}m late)`,
        jobId: job.id,
        jobTitle: label,
        customerId: job.customer_id,
        customerName: customer,
        scheduledDate: job.date,
        scheduledStart: job.start_time,
        scheduledEnd,
        etaMinutesSnapshot: eta,
        minutesLate: roundedLate,
        lateStage,
        messageDraft,
        liveEtaUpdatedAtAtPropose: job.live_eta_updated_at,
      },
    });
  }

  return { candidates, complete: jobs.length < ROW_CAP };
}

/** Soft HVAC keyword → catalog item ids (mirrors src/lib/inventory-suggestions.ts). */
const PART_KEYWORD_RULES = [
  { pattern: /thermostat|tstat|wi-?fi\s*therm/i, itemIds: ["item-therm-wifi", "item-therm-std"] },
  { pattern: /filter|pm\b|preventive|merv|rtu/i, itemIds: ["item-filter-16", "item-filter-20"] },
  { pattern: /contactor|40a|compressor\s*start/i, itemIds: ["item-contactor"] },
  { pattern: /capacitor|cap\b|hard\s*start|dual\s*run/i, itemIds: ["item-capacitor"] },
  { pattern: /pvc|drain|condensate|elbow/i, itemIds: ["item-pvc-elbow"] },
  { pattern: /valve|ball\s*valve|shut.?off/i, itemIds: ["item-ball-valve"] },
  { pattern: /pex|coupling|plumbing/i, itemIds: ["item-pex-coupling", "item-ball-valve"] },
  { pattern: /wire\s*nut|electrical|romex|wiring/i, itemIds: ["item-wire-nuts", "item-romex-stub"] },
  { pattern: /silicone|seal|caulk/i, itemIds: ["item-silicone"] },
  { pattern: /diagnostic|triage|no\s*cool|alarm/i, itemIds: ["item-capacitor", "item-contactor", "item-therm-std"] },
];

function hashRev(blob) {
  let hash = 0;
  for (let i = 0; i < blob.length; i++) hash = (hash * 31 + blob.charCodeAt(i)) | 0;
  return `r${(hash >>> 0).toString(36)}`;
}

/**
 * Network qty ≤ reorder_at → parts.po_hint_propose (draft PO only on confirm).
 */
async function lowStockPoHints(sb, org) {
  const { data: items, error: iErr } = await sb
    .from("inventory_items")
    .select(
      "id, sku, name, reorder_at, cost_cents, last_cost_cents, supplier_id, supplier_sku, active",
    )
    .eq("organization_id", org.id)
    .eq("active", true)
    .gt("reorder_at", 0)
    .limit(ROW_CAP);
  if (iErr) throw iErr;
  if (!items.length) return { candidates: [], complete: true };

  const { data: balances, error: bErr } = await sb
    .from("inventory_balances")
    .select("item_id, qty")
    .eq("organization_id", org.id)
    .limit(ROW_CAP);
  if (bErr) throw bErr;

  const onHand = new Map();
  for (const row of balances ?? []) {
    const id = row.item_id;
    onHand.set(id, (onHand.get(id) || 0) + (Number(row.qty) || 0));
  }

  const { data: pos, error: pErr } = await sb
    .from("inventory_purchase_orders")
    .select("id, status, lines")
    .eq("organization_id", org.id)
    .in("status", ["draft", "ordered", "partial"])
    .limit(ROW_CAP);
  if (pErr) throw pErr;
  const covered = new Set();
  for (const po of pos ?? []) {
    for (const line of Array.isArray(po.lines) ? po.lines : []) {
      const ordered = Number(line.qtyOrdered ?? line.qty_ordered) || 0;
      const received = Number(line.qtyReceived ?? line.qty_received) || 0;
      if (ordered > received && line.itemId) covered.add(line.itemId);
      if (ordered > received && line.item_id) covered.add(line.item_id);
    }
  }

  const { data: locs, error: lErr } = await sb
    .from("inventory_locations")
    .select("id, location_type, active")
    .eq("organization_id", org.id)
    .eq("location_type", "warehouse")
    .eq("active", true)
    .limit(5);
  if (lErr) throw lErr;
  const warehouseId = locs?.[0]?.id;
  if (!warehouseId) return { candidates: [], complete: true };

  const supplierIds = [
    ...new Set(items.map((i) => i.supplier_id).filter(Boolean)),
  ];
  const supplierNames = new Map();
  if (supplierIds.length) {
    const { data: suppliers, error: sErr } = await sb
      .from("inventory_suppliers")
      .select("id, name")
      .eq("organization_id", org.id)
      .in("id", supplierIds);
    if (sErr) throw sErr;
    for (const s of suppliers ?? []) {
      supplierNames.set(s.id, s.name || "Supplier");
    }
  }

  const candidates = [];
  for (const item of items) {
    const hand = onHand.get(item.id) || 0;
    const reorderAt = Number(item.reorder_at) || 0;
    if (hand > reorderAt) continue;
    if (covered.has(item.id)) continue;
    const qty = Math.max(1, Math.ceil(reorderAt) || 1);
    const supplierName = item.supplier_id
      ? supplierNames.get(item.supplier_id) || "Supplier"
      : "No supplier";
    candidates.push({
      fingerprint: `parts.po_hint:${item.id}`,
      entityType: "inventory_item",
      entityId: item.id,
      confidence: hand <= 0 ? 0.9 : 0.75,
      reason:
        hand <= 0
          ? `${item.sku} is out of stock (reorder at ${reorderAt})`
          : `${item.sku} is low (${hand}/${reorderAt} on hand)`,
      related: { itemId: item.id },
      payload: {
        title: `Reorder ${item.sku} — ${qty} ea`,
        itemId: item.id,
        sku: item.sku,
        itemName: item.name || "",
        qty,
        onHand: hand,
        reorderAt,
        supplierId: item.supplier_id || null,
        supplierName,
        locationId: warehouseId,
        unitCostCents:
          Number(item.last_cost_cents) || Number(item.cost_cents) || 0,
        supplierSku: item.supplier_sku || "",
      },
    });
  }

  candidates.sort((a, b) => {
    if (a.payload.onHand === 0 && b.payload.onHand !== 0) return -1;
    if (b.payload.onHand === 0 && a.payload.onHand !== 0) return 1;
    return a.payload.onHand - b.payload.onHand;
  });

  return {
    candidates: candidates.slice(0, 12),
    complete:
      items.length < ROW_CAP &&
      (balances?.length ?? 0) < ROW_CAP &&
      (pos?.length ?? 0) < ROW_CAP,
  };
}

/**
 * Upcoming jobs with keyword part suggestions → parts.job_pick_propose.
 */
async function jobPartPicks(sb, org) {
  const until = addDays(org.today, 2);
  const { data: jobs, error } = await sb
    .from("jobs")
    .select(
      "id, title, service, notes, internal_notes, diagnose_notes, customer_id, date, status, kind",
    )
    .eq("organization_id", org.id)
    .eq("kind", "job")
    .gte("date", org.today)
    .lte("date", until)
    .neq("status", "cancelled")
    .neq("status", "done")
    .limit(ROW_CAP);
  if (error) throw error;
  if (!jobs.length) return { candidates: [], complete: true };

  const { data: requests, error: rErr } = await sb
    .from("parts_requests")
    .select("id, job_id, status")
    .eq("organization_id", org.id)
    .in(
      "job_id",
      jobs.map((j) => j.id),
    )
    .limit(ROW_CAP);
  if (rErr) throw rErr;
  const requestByJob = new Map((requests ?? []).map((r) => [r.job_id, r]));

  const requestIds = (requests ?? [])
    .filter((r) => r.status !== "cancelled")
    .map((r) => r.id);
  const haveByRequest = new Map();
  if (requestIds.length) {
    const { data: lines, error: lErr } = await sb
      .from("parts_request_lines")
      .select("request_id, item_id, status")
      .in("request_id", requestIds)
      .limit(ROW_CAP);
    if (lErr) throw lErr;
    for (const line of lines ?? []) {
      if (line.status === "cancelled" || !line.item_id) continue;
      const set = haveByRequest.get(line.request_id) ?? new Set();
      set.add(line.item_id);
      haveByRequest.set(line.request_id, set);
    }
  }

  const { data: catalog, error: cErr } = await sb
    .from("inventory_items")
    .select("id, sku, name, active")
    .eq("organization_id", org.id)
    .eq("active", true)
    .limit(ROW_CAP);
  if (cErr) throw cErr;
  const itemById = new Map((catalog ?? []).map((i) => [i.id, i]));

  const names = await customerNames(
    sb,
    org.id,
    jobs.map((j) => j.customer_id),
  );

  const candidates = [];
  for (const job of jobs) {
    const request = requestByJob.get(job.id);
    if (
      request &&
      (request.status === "ready" ||
        request.status === "fulfilled_on_return" ||
        request.status === "cancelled")
    ) {
      continue;
    }
    const hay = [
      job.title || "",
      job.service || "",
      job.notes || "",
      job.internal_notes || "",
      job.diagnose_notes || "",
    ].join(" ");
    if (!hay.trim()) continue;

    const scored = new Map();
    for (const rule of PART_KEYWORD_RULES) {
      if (!rule.pattern.test(hay)) continue;
      for (const itemId of rule.itemIds) {
        scored.set(itemId, (scored.get(itemId) || 0) + 2);
      }
    }
    if (!scored.size) continue;

    const have = request ? haveByRequest.get(request.id) ?? new Set() : new Set();
    const lines = [];
    for (const [itemId, score] of [...scored.entries()].sort(
      (a, b) => b[1] - a[1],
    )) {
      if (have.has(itemId)) continue;
      const item = itemById.get(itemId);
      if (!item) continue;
      lines.push({
        itemId,
        sku: item.sku,
        itemName: item.name || "",
        qty: 1,
        reason: "Suggested from job text",
        score,
      });
      if (lines.length >= 5) break;
    }
    if (!lines.length) continue;

    const itemIds = lines.map((l) => l.itemId).sort();
    const contentRevision = hashRev(
      [
        job.title || "",
        job.service || "",
        job.notes || "",
        job.internal_notes || "",
        job.diagnose_notes || "",
        ...itemIds,
      ].join("|"),
    );
    const customer = names.get(job.customer_id) || "Customer";
    const jobTitle = job.title || job.service || "Job";
    const skus = lines.map((l) => l.sku).join(", ");
    candidates.push({
      fingerprint: `parts.job_pick:${job.id}:${contentRevision}`,
      entityType: "job",
      entityId: job.id,
      confidence: 0.7,
      reason: `${jobTitle} (${job.date}): suggest ${skus}`,
      related: { jobId: job.id, customerId: job.customer_id },
      payload: {
        title: `Stage parts — ${customer}`,
        jobId: job.id,
        jobTitle,
        customerId: job.customer_id || "",
        customerName: customer,
        scheduledDate: job.date,
        contentRevision,
        lines: lines.map(({ itemId, sku, itemName, qty, reason }) => ({
          itemId,
          sku,
          itemName,
          qty,
          reason,
        })),
        problemNotes:
          (job.diagnose_notes || job.notes || "").trim() ||
          `Suggested from job text for ${jobTitle}`,
      },
    });
  }

  return { candidates: candidates.slice(0, 12), complete: jobs.length < ROW_CAP };
}

/**
 * Parts ready + accepted quote + visit1 parts_needed → return-visit unlock.
 */
async function returnVisitUnlocks(sb, org) {
  const { data: requests, error } = await sb
    .from("parts_requests")
    .select("id, job_id, status, quote_id")
    .eq("organization_id", org.id)
    .eq("status", "ready")
    .not("quote_id", "is", null)
    .limit(ROW_CAP);
  if (error) throw error;
  if (!requests.length) return { candidates: [], complete: true };

  const { data: quotes, error: qErr } = await sb
    .from("quotes")
    .select("id, status, number")
    .eq("organization_id", org.id)
    .in(
      "id",
      requests.map((r) => r.quote_id),
    )
    .eq("status", "accepted")
    .limit(ROW_CAP);
  if (qErr) throw qErr;
  const quoteById = new Map((quotes ?? []).map((q) => [q.id, q]));

  const { data: jobs, error: jErr } = await sb
    .from("jobs")
    .select(
      "id, title, service, customer_id, status, kind, work_order_phase, visits",
    )
    .eq("organization_id", org.id)
    .in(
      "id",
      requests.map((r) => r.job_id),
    )
    .limit(ROW_CAP);
  if (jErr) throw jErr;
  const jobById = new Map((jobs ?? []).map((j) => [j.id, j]));

  const names = await customerNames(
    sb,
    org.id,
    (jobs ?? []).map((j) => j.customer_id),
  );

  const candidates = [];
  for (const request of requests) {
    const quote = quoteById.get(request.quote_id);
    if (!quote) continue;
    const job = jobById.get(request.job_id);
    if (!job || job.kind !== "job") continue;
    if (job.status === "cancelled" || job.status === "done") continue;
    if (
      job.work_order_phase === "return_scheduled" ||
      job.work_order_phase === "completed"
    ) {
      continue;
    }
    const visits = Array.isArray(job.visits) ? job.visits : [];
    const visit1 =
      visits.find((v) => Number(v.index) === 1) || visits[0] || null;
    if (!visit1 || visit1.outcome !== "parts_needed") continue;
    if (job.work_order_phase === "parts_ready") continue;

    const customer = names.get(job.customer_id) || "Customer";
    const jobTitle = job.title || job.service || "Job";
    candidates.push({
      fingerprint: `parts.return_visit_unlock:${request.id}`,
      entityType: "job",
      entityId: job.id,
      confidence: 0.88,
      reason: `${jobTitle}: parts covered and quote accepted — unlock return-visit scheduling.`,
      related: { jobId: job.id, partsRequestId: request.id, quoteId: quote.id },
      payload: {
        title: `Parts ready — unlock return · ${customer}`,
        jobId: job.id,
        jobTitle,
        customerId: job.customer_id || "",
        customerName: customer,
        partsRequestId: request.id,
        quoteId: quote.id,
        quoteNumber: quote.number ?? null,
        requestStatusAtPropose: request.status,
      },
    });
  }

  return {
    candidates,
    complete: requests.length < ROW_CAP,
  };
}

function hashCatalogizeRev(freeText, qty) {
  const blob = `${String(freeText || "").trim()}|${qty}`;
  let hash = 0;
  for (let i = 0; i < blob.length; i++) hash = (hash * 31 + blob.charCodeAt(i)) | 0;
  return `r${(hash >>> 0).toString(36)}`;
}

function proposeSku(freeText, existingSkus) {
  let base = String(freeText || "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
  if (!base) base = "PART";
  if (!existingSkus.has(base.toLowerCase())) return base;
  for (let n = 2; n < 100; n++) {
    const candidate = `${base.slice(0, 28)}-${n}`;
    if (!existingSkus.has(candidate.toLowerCase())) return candidate;
  }
  return `${base}-X`;
}

/**
 * Free-text unmatched parts lines → parts.catalogize_propose.
 * Confirm creates SKU + prices quote + partner/PO stub (office sets sell first).
 */
async function unmatchedCatalogize(sb, org) {
  const { data: requests, error } = await sb
    .from("parts_requests")
    .select("id, job_id, status, quote_id")
    .eq("organization_id", org.id)
    .in("status", ["submitted", "in_shop", "ready"])
    .limit(ROW_CAP);
  if (error) throw error;
  if (!requests.length) return { candidates: [], complete: true };

  const requestIds = requests.map((r) => r.id);
  const { data: lines, error: lErr } = await sb
    .from("parts_request_lines")
    .select("id, request_id, item_id, free_text_name, qty, status")
    .in("request_id", requestIds)
    .is("item_id", null)
    .neq("free_text_name", "")
    .limit(ROW_CAP);
  if (lErr) throw lErr;
  if (!lines?.length) return { candidates: [], complete: true };

  const { data: catalog, error: cErr } = await sb
    .from("inventory_items")
    .select("id, sku, name, active")
    .eq("organization_id", org.id)
    .eq("active", true)
    .limit(ROW_CAP);
  if (cErr) throw cErr;
  const existingSkus = new Set(
    (catalog ?? []).map((i) => String(i.sku || "").trim().toLowerCase()).filter(Boolean),
  );
  const existingNames = new Set(
    (catalog ?? []).map((i) => String(i.name || "").trim().toLowerCase()).filter(Boolean),
  );

  const { data: locs, error: locErr } = await sb
    .from("inventory_locations")
    .select("id")
    .eq("organization_id", org.id)
    .eq("location_type", "warehouse")
    .eq("active", true)
    .limit(1);
  if (locErr) throw locErr;
  const warehouseId = locs?.[0]?.id || null;

  const { data: jobs, error: jErr } = await sb
    .from("jobs")
    .select("id, title, service, customer_id, kind")
    .eq("organization_id", org.id)
    .in(
      "id",
      requests.map((r) => r.job_id),
    )
    .limit(ROW_CAP);
  if (jErr) throw jErr;
  const jobById = new Map((jobs ?? []).map((j) => [j.id, j]));
  const names = await customerNames(
    sb,
    org.id,
    (jobs ?? []).map((j) => j.customer_id),
  );

  const quoteIds = [
    ...new Set(requests.map((r) => r.quote_id).filter(Boolean)),
  ];
  const quoteById = new Map();
  if (quoteIds.length) {
    const { data: quotes, error: qErr } = await sb
      .from("quotes")
      .select("id, status, services, updated_at")
      .eq("organization_id", org.id)
      .in("id", quoteIds)
      .limit(ROW_CAP);
    if (qErr) throw qErr;
    for (const q of quotes ?? []) quoteById.set(q.id, q);
  }

  const requestById = new Map(requests.map((r) => [r.id, r]));
  const candidates = [];
  for (const line of lines) {
    if (line.status === "cancelled" || line.status === "consumed") continue;
    const freeText = String(line.free_text_name || "").trim();
    if (!freeText) continue;
    const lower = freeText.toLowerCase();
    if (existingSkus.has(lower) || existingNames.has(lower)) continue;

    const request = requestById.get(line.request_id);
    if (!request) continue;
    const job = jobById.get(request.job_id);
    if (!job || job.kind !== "job") continue;

    const qty = Math.max(1, Number(line.qty) || 1);
    const contentRevision = hashCatalogizeRev(freeText, qty);
    const sku = proposeSku(freeText, existingSkus);
    existingSkus.add(sku.toLowerCase());
    const customer = names.get(job.customer_id) || "Customer";
    const jobTitle = job.title || job.service || "Job";

    let quoteServiceId = null;
    let quoteUpdatedAt = null;
    const quote = request.quote_id ? quoteById.get(request.quote_id) : null;
    if (quote && quote.status === "draft") {
      quoteUpdatedAt = quote.updated_at || null;
      const services = Array.isArray(quote.services) ? quote.services : [];
      const needle = freeText.toLowerCase();
      const match = services.find((s) => {
        const blob = `${s.name || ""} ${s.description || ""}`.toLowerCase();
        return (
          blob.includes(needle) ||
          blob.includes("unmatched") ||
          blob.includes("confirm price")
        );
      });
      quoteServiceId = match?.id || null;
    }

    candidates.push({
      fingerprint: `parts.catalogize:${request.id}:${line.id}:${contentRevision}`,
      entityType: "parts_request",
      entityId: request.id,
      confidence: 0.65,
      reason: `${jobTitle}: unmatched “${freeText}” — create SKU, set sell price, order stub.`,
      related: {
        jobId: job.id,
        partsRequestId: request.id,
        lineId: line.id,
      },
      payload: {
        title: `Catalogize ${freeText} — ${customer}`,
        partsRequestId: request.id,
        lineId: line.id,
        jobId: job.id,
        jobTitle,
        customerId: job.customer_id || "",
        customerName: customer,
        freeTextName: freeText,
        qty,
        contentRevision,
        sku,
        name: freeText,
        category: "",
        supplierId: null,
        supplierName: "",
        supplierSku: "",
        costCents: 0,
        priceCents: 0,
        costUnknown: true,
        reorderAt: 0,
        quoteId: request.quote_id || null,
        quoteServiceId,
        quoteUpdatedAtAtPropose: quoteUpdatedAt,
        orderMode: "partner",
        partnerName: "",
        partnerNote: `Backoffice catalogize — ${freeText}`,
        poLocationId: warehouseId,
        needsPricing: true,
      },
    });
  }

  return {
    candidates: candidates.slice(0, 12),
    complete:
      requests.length < ROW_CAP && (lines?.length ?? 0) < ROW_CAP,
  };
}

export const SWEEPS = {
  invoice_ready: { type: "invoice.ready_propose", skill: "invoice", run: uninvoicedJobs },
  invoice_followup: { type: "invoice.followup_propose", skill: "invoice", run: overdueInvoices },
  invoice_underbill: {
    type: "invoice.underbill_flag",
    skill: "invoice",
    run: underbilledInvoices,
  },
  quote_followup: { type: "quote.followup_propose", skill: "quote", run: staleQuotes },
  quote_lines: { type: "quote.lines_propose", skill: "quote", run: quoteLinesFromParts },
  quote_from_assessment: {
    type: "quote.from_assessment_propose",
    skill: "quote",
    run: quotesFromAssessments,
  },
  en_route_notify: {
    type: "en_route.notify_propose",
    skill: "en_route",
    run: lateEnRouteJobs,
  },
  timesheet_submit: { type: "timesheet.submit_propose", skill: "timesheet", run: unsubmittedTimesheets },
  parts_po_hint: {
    type: "parts.po_hint_propose",
    skill: "parts",
    run: lowStockPoHints,
  },
  parts_job_pick: {
    type: "parts.job_pick_propose",
    skill: "parts",
    run: jobPartPicks,
  },
  parts_return_visit_unlock: {
    type: "parts.return_visit_unlock_propose",
    skill: "parts",
    run: returnVisitUnlocks,
  },
  parts_catalogize: {
    type: "parts.catalogize_propose",
    skill: "parts",
    run: unmatchedCatalogize,
  },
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
