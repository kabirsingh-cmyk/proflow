/**
 * Org-scoped Exception propose candidates — shared rulebook for Ask AI and
 * overnight cron (`/api/backoffice/cron`). Fingerprints / eligibility live here
 * only (worker no longer duplicates these queries).
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { isOpenAiConfigured } from "@/lib/ai/env";
import {
  matchReceiptLineToItemCached,
  type ReceiptLineMatchCandidate,
} from "@/lib/ai/receipt-line-match";
import type { BackofficeProposalType, BackofficeSkill } from "@/lib/backoffice/types";
import {
  assessmentQuoteContentRevision,
  assessmentQuoteFingerprint,
  buildAssessmentQuoteAdds,
} from "@/lib/backoffice/assessment-quote-build";
import {
  buildEnRouteLateCandidate,
  draftEnRouteLateMessage,
  enRouteNotifyFingerprint,
} from "@/lib/backoffice/en-route-build";
import {
  buildQuoteLinesChanges,
  quoteLinesContentRevision,
  quoteLinesFingerprint,
} from "@/lib/backoffice/quote-lines-build";
import {
  buildExpenseCategorizeCandidate,
  buildJobCostGapCandidate,
  suggestExpenseCategory,
  suggestJobForExpense,
  type ExpenseJobCandidate,
} from "@/lib/backoffice/expense-build";
import {
  buildMarginDriftCandidate,
  expenseLineUnitCostCents,
  normalizeTargetMarginBps,
} from "@/lib/margin-drift";
import {
  DEFAULT_QUOTE_FOLLOWUPS,
  enabledStageDays,
  normalizeFollowUpAutomations,
  stageRuleForDays,
  type FollowUpAutomation,
} from "@/lib/automations";
import { parseTargetMarginBps } from "@/lib/settings";

const LOOKBACK_DAYS = 60;
const UNINVOICED_GRACE_HOURS = 2;
/** Fallback first stage when org has no enabled quote follow-ups configured. */
const DEFAULT_QUOTE_STAGES = enabledStageDays(DEFAULT_QUOTE_FOLLOWUPS);

export type LoadAiCandidatesOpts = {
  /** When set, only build these proposal types (event-lane sweeps). */
  types?: BackofficeProposalType[];
  /**
   * ask = Exception desk Ask AI (smaller caps).
   * sweep = overnight / event cron (higher caps, same eligibility rules).
   */
  mode?: "ask" | "sweep";
};

export type LoadAiCandidatesResult = {
  candidates: AiCandidate[];
  /**
   * Proposal types whose candidate reads were truncated or whose AI match
   * coverage was incomplete. Only these skip expiry in reconcile (#20/#26/#32)
   * — incompleteness for one type must not block org-wide expiry of others.
   */
  incompleteTypes: ReadonlySet<BackofficeProposalType>;
};

async function jobStaffNotes(
  sb: SupabaseClient,
  orgId: string,
  jobIds: string[],
): Promise<Map<string, { internal_notes: string | null; diagnose_notes: string | null }>> {
  const notes = new Map<string, { internal_notes: string | null; diagnose_notes: string | null }>();
  if (!jobIds.length) return notes;
  const { data, error } = await sb
    .from("job_staff")
    .select("job_id, internal_notes, diagnose_notes")
    .eq("organization_id", orgId)
    .in("job_id", jobIds);
  if (error) throw error;
  for (const row of data ?? []) {
    notes.set(row.job_id as string, {
      internal_notes: (row.internal_notes as string | null) ?? null,
      diagnose_notes: (row.diagnose_notes as string | null) ?? null,
    });
  }
  return notes;
}

function wantsType(
  types: BackofficeProposalType[] | undefined,
  type: BackofficeProposalType,
): boolean {
  return !types?.length || types.includes(type);
}

export type AiCandidate = {
  id: string;
  type: BackofficeProposalType;
  skill: BackofficeSkill;
  fingerprint: string;
  entityType: string;
  entityId: string;
  reasonHint: string;
  payload: Record<string, unknown>;
  summary: string;
};

function todayIn(timeZone: string): string {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone }).format(new Date());
  } catch {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Los_Angeles",
    }).format(new Date());
  }
}

function utc(iso: string): number {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

function addDays(iso: string, days: number): string {
  return new Date(utc(iso) + days * 86_400_000).toISOString().slice(0, 10);
}

function daysBetween(fromIso: string, toIso: string): number {
  return Math.round((utc(toIso) - utc(fromIso)) / 86_400_000);
}

function mondayOf(iso: string): string {
  const day = new Date(utc(iso)).getUTCDay();
  return addDays(iso, day === 0 ? -6 : 1 - day);
}

function money(cents: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
  }).format((cents || 0) / 100);
}

function invoiceNumber(n: number): string {
  return `#${String(n).padStart(5, "0")}`;
}

function stageFor(days: number, stages: number[]): number {
  let stage = stages[0]!;
  for (const s of stages) if (days >= s) stage = s;
  return stage;
}

function readFollowUpRules(
  settings: Record<string, unknown> | null | undefined,
  kind: "quote" | "invoice",
): FollowUpAutomation[] {
  const key =
    kind === "quote" ? "quoteFollowupAutomations" : "invoiceFollowupAutomations";
  return normalizeFollowUpAutomations(settings?.[key], kind);
}

function customerLabel(c: {
  company_name?: string | null;
  first_name?: string | null;
  last_name?: string | null;
}): string {
  return (
    c.company_name?.trim() ||
    `${c.first_name ?? ""} ${c.last_name ?? ""}`.trim() ||
    "Customer"
  );
}

async function customerNames(
  sb: SupabaseClient,
  orgId: string,
  ids: string[],
): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter(Boolean))];
  if (!unique.length) return new Map();
  const { data, error } = await sb
    .from("customers")
    .select("id, company_name, first_name, last_name")
    .eq("organization_id", orgId)
    .in("id", unique);
  if (error) throw error;
  return new Map(
    (data ?? []).map((c) => [c.id as string, customerLabel(c)]),
  );
}

export async function loadAiCandidates(
  sb: SupabaseClient,
  orgId: string,
  timeZone = "America/Los_Angeles",
  opts?: LoadAiCandidatesOpts,
): Promise<LoadAiCandidatesResult> {
  const today = todayIn(timeZone);
  const since = addDays(today, -LOOKBACK_DAYS);
  const graceCutoffMs = Date.now() - UNINVOICED_GRACE_HOURS * 3_600_000;
  const out: AiCandidate[] = [];
  const types = opts?.types;
  const sweep = opts?.mode === "sweep";
  const limS = sweep ? 1000 : 40;
  const limM = sweep ? 1000 : 80;
  const limL = sweep ? 1000 : 200;
  /** Types that must not expire cards this pass (truncated / unscanned). */
  const incompleteTypes = new Set<BackofficeProposalType>();
  const noteCap = (
    type: BackofficeProposalType,
    rowCount: number,
    lim: number,
  ) => {
    if (rowCount >= lim) incompleteTypes.add(type);
  };

  const needsFollowUpSettings =
    wantsType(types, "invoice.followup_propose") ||
    wantsType(types, "quote.followup_propose") ||
    wantsType(types, "price.margin_drift");
  let orgSettings: Record<string, unknown> = {};
  if (needsFollowUpSettings) {
    const { data: orgRow, error: orgSettingsErr } = await sb
      .from("organizations")
      .select("settings")
      .eq("id", orgId)
      .maybeSingle();
    if (orgSettingsErr) throw orgSettingsErr;
    orgSettings =
      orgRow?.settings && typeof orgRow.settings === "object"
        ? (orgRow.settings as Record<string, unknown>)
        : {};
  }
  const quoteFollowupRules = readFollowUpRules(orgSettings, "quote");
  const invoiceFollowupRules = readFollowUpRules(orgSettings, "invoice");
  const quoteStages = enabledStageDays(quoteFollowupRules);
  const invoiceStages = enabledStageDays(invoiceFollowupRules);
  const quoteFollowupsOn = quoteStages.length > 0;
  const invoiceFollowupsOn = invoiceStages.length > 0;
  const quoteMinDays = quoteStages[0] ?? DEFAULT_QUOTE_STAGES[0]!;

  // --- uninvoiced completed jobs (fingerprint: invoice.ready:${jobId})
  if (wantsType(types, "invoice.ready_propose")) {
    const { data: jobs, error } = await sb
      .from("jobs")
      .select("id, title, service, customer_id, date, completed_at, price_cents")
      .eq("organization_id", orgId)
      .eq("kind", "job")
      .eq("status", "done")
      .is("invoice_id", null)
      .gte("date", since)
      .limit(limS);
    if (error) throw error;
    noteCap("invoice.ready_propose", (jobs ?? []).length, limS);

    const due = (jobs ?? []).filter((j) => {
      if (j.completed_at) return Date.parse(j.completed_at as string) <= graceCutoffMs;
      return (j.date as string) < today;
    });

    const invoiced = new Set<string>();
    if (due.length) {
      const { data: invs, error: invErr } = await sb
        .from("invoices")
        .select("job_id")
        .eq("organization_id", orgId)
        .in(
          "job_id",
          due.map((j) => j.id as string),
        )
        .neq("status", "void");
      if (invErr) throw invErr;
      for (const i of invs ?? []) {
        if (i.job_id) invoiced.add(i.job_id as string);
      }
    }

    const todo = due.filter((j) => !invoiced.has(j.id as string));
    const names = await customerNames(
      sb,
      orgId,
      todo.map((j) => j.customer_id as string),
    );
    for (const job of todo) {
      const customerName = names.get(job.customer_id as string) ?? "Customer";
      const label =
        (job.title as string)?.trim() ||
        (job.service as string)?.trim() ||
        "Visit";
      const fingerprint = `invoice.ready:${job.id}`;
      out.push({
        id: fingerprint,
        type: "invoice.ready_propose",
        skill: "invoice",
        fingerprint,
        entityType: "job",
        entityId: job.id as string,
        reasonHint: `${label} for ${customerName} was completed ${job.date} and has no invoice yet.`,
        payload: {
          title: `Invoice ${customerName} — ${label}`,
          jobId: job.id,
          customerId: job.customer_id,
          customerName,
          completedAt: job.completed_at,
          jobDate: job.date,
          priceCents: job.price_cents,
        },
        summary: `uninvoiced job ${job.id}: ${label} / ${customerName} / ${money(Number(job.price_cents) || 0)}`,
      });
    }
  }

  // --- overdue invoices (fingerprint: invoice.followup:${id}:d${stage})
  // QuickBooks-imported invoices (qb-inv-*) are skipped, same as the worker.
  // Stages come from Settings → Automations. Template copy (amount, first name)
  // is filled at Confirm from the live invoice — not here.
  if (wantsType(types, "invoice.followup_propose") && invoiceFollowupsOn) {
    const { data: invoices, error } = await sb
      .from("invoices")
      .select("id, number, customer_id, due_date, status, reminders_paused_at, line_items, tax_rate_bps, tax_cents, amount_paid_cents")
      .eq("organization_id", orgId)
      .in("status", ["sent", "overdue"])
      .lt("due_date", today)
      .not("id", "like", "qb-inv-%")
      .limit(limS);
    if (error) throw error;
    noteCap("invoice.followup_propose", (invoices ?? []).length, limS);
    const chaseable = (invoices ?? []).filter((inv) => {
      if (inv.reminders_paused_at) return false;
      // Amount due now already excludes the retention line. A zero balance is not chased.
      const lines = Array.isArray(inv.line_items) ? inv.line_items : [];
      const subtotal = lines.reduce((sum: number, line: { quantity?: number; unitCents?: number; heading?: boolean }) => {
        if (line?.heading) return sum;
        const q = Number.isFinite(line?.quantity) ? Number(line.quantity) : 0;
        const u = Number.isFinite(line?.unitCents) ? Number(line.unitCents) : 0;
        return sum + Math.round(q * u);
      }, 0);
      const tax =
        typeof inv.tax_cents === "number"
          ? inv.tax_cents
          : Math.round((subtotal * (Number(inv.tax_rate_bps) || 0)) / 10000);
      const paid = Number(inv.amount_paid_cents) || 0;
      return subtotal + tax - paid > 0;
    });
    const names = await customerNames(
      sb,
      orgId,
      chaseable.map((i) => i.customer_id as string),
    );
    for (const inv of chaseable) {
      const days = Math.max(1, daysBetween(inv.due_date as string, today));
      if (days < invoiceStages[0]!) continue;
      const stage = stageFor(days, invoiceStages);
      const rule = stageRuleForDays(invoiceFollowupRules, stage);
      const customerName = names.get(inv.customer_id as string) ?? "Customer";
      const number = invoiceNumber(Number(inv.number));
      const fingerprint = `invoice.followup:${inv.id}:d${stage}`;
      out.push({
        id: fingerprint,
        type: "invoice.followup_propose",
        skill: "invoice",
        fingerprint,
        entityType: "invoice",
        entityId: inv.id as string,
        reasonHint: `Invoice ${number} to ${customerName} is ${days} day(s) past due.`,
        payload: {
          title:
            rule?.title?.trim() ||
            `Follow up ${number} — ${customerName}, ${days}d overdue`,
          invoiceId: inv.id,
          invoiceNumber: inv.number,
          customerId: inv.customer_id,
          customerName,
          dueDate: inv.due_date,
          daysOverdue: days,
          stage,
          chasePriority:
            days * 2 +
            (stage >= 30 ? 40 : stage >= 14 ? 25 : stage >= 7 ? 12 : 5),
        },
        summary: `overdue invoice ${inv.id}: ${number} / ${customerName} / ${days}d`,
      });
    }
  }

  // --- underbill vs job price (fingerprint: invoice.underbill:${id})
  if (wantsType(types, "invoice.underbill_flag")) {
    const { data: invoices, error } = await sb
      .from("invoices")
      .select("id, number, customer_id, job_id, line_items")
      .eq("organization_id", orgId)
      .in("status", ["draft", "sent", "overdue"])
      .not("job_id", "is", null)
      .limit(limS);
    if (error) throw error;
    noteCap("invoice.underbill_flag", (invoices ?? []).length, limS);
    const jobIds = [
      ...new Set(
        (invoices ?? [])
          .map((i) => i.job_id as string | null)
          .filter((id): id is string => Boolean(id)),
      ),
    ];
    const jobById = new Map<
      string,
      { id: string; title: string | null; service: string | null; price_cents: number | null }
    >();
    if (jobIds.length) {
      const { data: jobs, error: jobErr } = await sb
        .from("jobs")
        .select("id, title, service, price_cents")
        .eq("organization_id", orgId)
        .eq("kind", "job")
        .in("id", jobIds);
      if (jobErr) throw jobErr;
      for (const j of jobs ?? []) {
        jobById.set(j.id as string, j as {
          id: string;
          title: string | null;
          service: string | null;
          price_cents: number | null;
        });
      }
    }
    const names = await customerNames(
      sb,
      orgId,
      (invoices ?? []).map((i) => i.customer_id as string),
    );
    const MIN_EXPECTED = 1000;
    const MIN_GAP = 1000;
    for (const inv of invoices ?? []) {
      const job = inv.job_id ? jobById.get(inv.job_id as string) : null;
      if (!job) continue;
      const expected = Number(job.price_cents) || 0;
      if (expected < MIN_EXPECTED) continue;
      const lines = Array.isArray(inv.line_items) ? inv.line_items : [];
      const billed = lines.reduce((sum: number, line: { quantity?: number; unitCents?: number; isRetention?: boolean; isRetentionRelease?: boolean }) => {
        if (line?.isRetention || line?.isRetentionRelease) return sum;
        const q = Number.isFinite(line?.quantity) ? Number(line.quantity) : 0;
        const u = Number.isFinite(line?.unitCents) ? Number(line.unitCents) : 0;
        return sum + Math.round(q * u);
      }, 0);
      const gap = expected - billed;
      if (gap < MIN_GAP || billed >= expected * 0.95) continue;
      const customerName = names.get(inv.customer_id as string) ?? "Customer";
      const number = invoiceNumber(Number(inv.number));
      const label =
        job.title?.trim() || job.service?.trim() || "Visit";
      const fingerprint = `invoice.underbill:${inv.id}`;
      out.push({
        id: fingerprint,
        type: "invoice.underbill_flag",
        skill: "invoice",
        fingerprint,
        entityType: "invoice",
        entityId: inv.id as string,
        reasonHint: `${number} bills ${money(billed)} vs job ${money(expected)} (${money(gap)} short).`,
        payload: {
          title: `Underbill ${number} — ${customerName} short ${money(gap)}`,
          invoiceId: inv.id,
          invoiceNumber: inv.number,
          jobId: job.id,
          jobTitle: label,
          customerId: inv.customer_id,
          customerName,
          expectedCents: expected,
          billedCents: billed,
          gapCents: gap,
        },
        summary: `underbill ${inv.id}: ${number} / gap ${money(gap)}`,
      });
    }
  }

  // --- quiet quotes (fingerprint: quote.followup:${id}:d${stage})
  // Stages from Settings → Automations. Template copy filled at Confirm.
  if (wantsType(types, "quote.followup_propose") && quoteFollowupsOn) {
    const sentBefore = new Date(
      Date.now() - quoteMinDays * 86_400_000,
    ).toISOString();
    const { data: quotes, error } = await sb
      .from("quotes")
      .select("id, number, title, customer_id, sent_at, valid_until")
      .eq("organization_id", orgId)
      .eq("status", "sent")
      .not("sent_at", "is", null)
      .lte("sent_at", sentBefore)
      .limit(limS);
    if (error) throw error;
    noteCap("quote.followup_propose", (quotes ?? []).length, limS);
    const names = await customerNames(
      sb,
      orgId,
      (quotes ?? []).map((q) => q.customer_id as string),
    );
    for (const quote of quotes ?? []) {
      let sentDay: string;
      try {
        sentDay = new Intl.DateTimeFormat("en-CA", { timeZone }).format(
          new Date(quote.sent_at as string),
        );
      } catch {
        sentDay = (quote.sent_at as string).slice(0, 10);
      }
      const days = daysBetween(sentDay, today);
      if (days < quoteMinDays) continue;
      const stage = stageFor(days, quoteStages);
      const rule = stageRuleForDays(quoteFollowupRules, stage);
      const customerName = names.get(quote.customer_id as string) ?? "Customer";
      const fingerprint = `quote.followup:${quote.id}:d${stage}`;
      out.push({
        id: fingerprint,
        type: "quote.followup_propose",
        skill: "quote",
        fingerprint,
        entityType: "quote",
        entityId: quote.id as string,
        reasonHint: `Quote #${quote.number} to ${customerName} sent ${sentDay} — no response in ${days} days.`,
        payload: {
          title:
            rule?.title?.trim() ||
            `Follow up quote #${quote.number} — ${customerName}, ${days}d no reply`,
          quoteId: quote.id,
          quoteNumber: quote.number,
          customerId: quote.customer_id,
          customerName,
          sentAt: quote.sent_at,
          daysSinceSent: days,
          stage,
        },
        summary: `quiet quote ${quote.id}: #${quote.number} / ${customerName} / ${days}d`,
      });
    }
  }

  // --- parts quotes needing line adds/updates
  // fingerprint: quote.lines:${quoteId}:${requestId}:${contentRevision}
  if (wantsType(types, "quote.lines_propose")) {
    const { data: requests, error } = await sb
      .from("parts_requests")
      .select("id, job_id, quote_id, status, problem_notes")
      .eq("organization_id", orgId)
      .in("status", ["submitted", "in_shop", "ready"])
      .not("quote_id", "is", null)
      .limit(limS);
    if (error) throw error;
    noteCap("quote.lines_propose", (requests ?? []).length, limS);

    const quoteIds = [
      ...new Set(
        (requests ?? []).map((r) => r.quote_id as string).filter(Boolean),
      ),
    ];
    const requestIds = (requests ?? []).map((r) => r.id as string);
    if (quoteIds.length) {
      const [
        { data: quotes, error: qErr },
        { data: lines, error: lErr },
        { data: book, error: bErr },
      ] = await Promise.all([
        sb
          .from("quotes")
          .select("id, number, title, customer_id, status, services, updated_at")
          .eq("organization_id", orgId)
          .in("id", quoteIds)
          .eq("status", "draft"),
        sb
          .from("parts_request_lines")
          .select(
            "id, request_id, item_id, free_text_name, sku_snapshot, qty, status",
          )
          .eq("organization_id", orgId)
          .in("request_id", requestIds),
        sb
          .from("price_book_items")
          .select("id, name, description, unit_cents, item_type, archived")
          .eq("organization_id", orgId)
          .eq("archived", false)
          .limit(limL),
      ]);
      if (qErr) throw qErr;
      if (lErr) throw lErr;
      if (bErr) throw bErr;

      const itemIds = [
        ...new Set(
          (lines ?? [])
            .map((l) => l.item_id as string | null)
            .filter((id): id is string => Boolean(id)),
        ),
      ];
      const itemNameById = new Map<string, string>();
      if (itemIds.length) {
        const { data: items, error: iErr } = await sb
          .from("inventory_items")
          .select("id, name")
          .eq("organization_id", orgId)
          .in("id", itemIds);
        if (iErr) throw iErr;
        for (const it of items ?? []) {
          itemNameById.set(it.id as string, (it.name as string) || "");
        }
      }

      const quoteById = new Map((quotes ?? []).map((q) => [q.id as string, q]));
      const linesByRequest = new Map<string, typeof lines>();
      for (const line of lines ?? []) {
        const key = line.request_id as string;
        const list = linesByRequest.get(key) ?? [];
        list.push(line);
        linesByRequest.set(key, list);
      }
      const names = await customerNames(
        sb,
        orgId,
        (quotes ?? []).map((q) => q.customer_id as string),
      );
      const bookItems = (book ?? []).map((b) => ({
        id: b.id as string,
        name: (b.name as string) || "",
        description: (b.description as string) || "",
        unitCents: Number(b.unit_cents) || 0,
        itemType: (b.item_type === "material" || b.item_type === "other"
          ? b.item_type
          : "labor") as "labor" | "material" | "other",
        archived: Boolean(b.archived),
      }));

      for (const request of requests ?? []) {
        const quote = quoteById.get(request.quote_id as string);
        if (!quote) continue;
        const servicesRaw = Array.isArray(quote.services)
          ? (quote.services as Array<Record<string, unknown>>)
          : [];
        const services = servicesRaw.map((s) => ({
          id: String(s.id ?? ""),
          name: String(s.name ?? ""),
          quantity: Number(s.quantity) || 1,
          unitCents: Number(s.unitCents) || 0,
          priceBookItemId:
            typeof s.priceBookItemId === "string" ? s.priceBookItemId : null,
          itemType: (s.itemType === "material" || s.itemType === "other"
            ? s.itemType
            : "labor") as "labor" | "material" | "other",
        }));
        const reqLines = (linesByRequest.get(request.id as string) ?? []).map(
          (l) => ({
            id: l.id as string,
            itemId: (l.item_id as string) || null,
            freeTextName: (l.free_text_name as string) || "",
            skuSnapshot: (l.sku_snapshot as string) || "",
            qty: Number(l.qty) || 1,
            status: (l.status as string) || "needed",
          }),
        );
        const built = buildQuoteLinesChanges({
          quoteNumber: Number(quote.number) || 0,
          problemNotes: (request.problem_notes as string) || "",
          services,
          lines: reqLines,
          book: bookItems,
          itemNameById,
        });
        if (!built) continue;

        const revision = quoteLinesContentRevision(
          (request.problem_notes as string) || "",
          reqLines,
        );
        const customerName =
          names.get(quote.customer_id as string) ?? "Customer";
        const fingerprint = quoteLinesFingerprint(
          quote.id as string,
          request.id as string,
          revision,
        );
        out.push({
          id: fingerprint,
          type: "quote.lines_propose",
          skill: "quote",
          fingerprint,
          entityType: "quote",
          entityId: quote.id as string,
          reasonHint: built.reason,
          payload: {
            title: `Quote lines — #${quote.number} · ${customerName}`,
            quoteId: quote.id,
            quoteNumber: quote.number,
            partsRequestId: request.id,
            jobId: request.job_id,
            customerId: quote.customer_id,
            customerName,
            quoteUpdatedAtAtPropose: quote.updated_at,
            contentRevision: revision,
            adds: built.adds,
            updates: built.updates,
          },
          summary: `quote lines ${quote.id}: #${quote.number} / ${customerName} / +${built.adds.length}/~${built.updates.length} / rev=${revision}`,
        });
      }
    }
  }

  // --- completed assessments without a quote
  // fingerprint: quote.assessment:${assessmentId}:${contentRevision}
  if (wantsType(types, "quote.from_assessment_propose")) {
    const { data: assessments, error } = await sb
      .from("assessments")
      .select(
        "id, customer_id, site_id, status, method, notes, photo_question, quote_id, updated_at",
      )
      .eq("organization_id", orgId)
      .eq("status", "completed")
      .is("quote_id", null)
      .neq("customer_id", "")
      .neq("site_id", "")
      .limit(limS);
    if (error) throw error;
    noteCap("quote.from_assessment_propose", (assessments ?? []).length, limS);

    if ((assessments ?? []).length) {
      const { data: book, error: bErr } = await sb
        .from("price_book_items")
        .select("id, name, description, unit_cents, item_type, archived")
        .eq("organization_id", orgId)
        .eq("archived", false)
        .limit(limL);
      if (bErr) throw bErr;

      const bookItems = (book ?? []).map((b) => ({
        id: b.id as string,
        name: (b.name as string) || "",
        description: (b.description as string) || "",
        unitCents: Number(b.unit_cents) || 0,
        itemType: (b.item_type === "material" || b.item_type === "other"
          ? b.item_type
          : "labor") as "labor" | "material" | "other",
        archived: Boolean(b.archived),
      }));

      const names = await customerNames(
        sb,
        orgId,
        (assessments ?? []).map((a) => a.customer_id as string),
      );

      for (const assessment of assessments ?? []) {
        const adds = buildAssessmentQuoteAdds(
          {
            notes: (assessment.notes as string) || "",
            photoQuestion: (assessment.photo_question as string) || "",
            method:
              assessment.method === "photos" || assessment.method === "onsite"
                ? assessment.method
                : null,
          },
          bookItems,
        );
        if (!adds.length) continue;

        const revision = assessmentQuoteContentRevision(
          (assessment.notes as string) || "",
          (assessment.photo_question as string) || "",
        );
        const customerName =
          names.get(assessment.customer_id as string) ?? "Customer";
        const fingerprint = assessmentQuoteFingerprint(
          assessment.id as string,
          revision,
        );
        const notes =
          String(assessment.notes || "").trim() ||
          String(assessment.photo_question || "").trim();
        out.push({
          id: fingerprint,
          type: "quote.from_assessment_propose",
          skill: "quote",
          fingerprint,
          entityType: "assessment",
          entityId: assessment.id as string,
          reasonHint: `Completed assessment for ${customerName}: draft quote with ${adds.length} price-book line(s).`,
          payload: {
            title: `Quote from assessment — ${customerName}`,
            assessmentId: assessment.id,
            customerId: assessment.customer_id,
            customerName,
            siteId: assessment.site_id,
            method: assessment.method,
            notesSnapshot: notes,
            assessmentUpdatedAtAtPropose: assessment.updated_at,
            contentRevision: revision,
            adds,
          },
          summary: `assessment quote ${assessment.id}: ${customerName} / +${adds.length} / rev=${revision}`,
        });
      }
    }
  }

  // --- en-route ETA late vs scheduled window
  // fingerprint: en_route.notify:${jobId}:late${stage}
  if (wantsType(types, "en_route.notify_propose")) {
    const { data: jobs, error } = await sb
      .from("jobs")
      .select(
        "id, title, service, customer_id, date, start_time, duration_minutes, status, live_eta_minutes, live_eta_updated_at, live_eta_status, kind",
      )
      .eq("organization_id", orgId)
      .eq("status", "en_route")
      .eq("live_eta_status", "ok")
      .neq("kind", "stop")
      .not("customer_id", "is", null)
      .limit(limS);
    if (error) throw error;
    noteCap("en_route.notify_propose", (jobs ?? []).length, limS);

    if ((jobs ?? []).length) {
      const names = await customerNames(
        sb,
        orgId,
        (jobs ?? []).map((j) => j.customer_id as string),
      );

      for (const job of jobs ?? []) {
        const late = buildEnRouteLateCandidate(
          {
            id: job.id as string,
            date: (job.date as string) || "",
            startTime: (job.start_time as string) || "",
            durationMinutes: Number(job.duration_minutes) || 60,
            liveEtaMinutes:
              typeof job.live_eta_minutes === "number"
                ? job.live_eta_minutes
                : Number(job.live_eta_minutes) || null,
            liveEtaStatus:
              job.live_eta_status === "ok" ||
              job.live_eta_status === "unavailable"
                ? job.live_eta_status
                : null,
            status: (job.status as string) || "",
          },
          { timeZone },
        );
        if (!late) continue;
        if (!job.live_eta_updated_at) continue;

        const eta = Math.max(
          0,
          Math.round(Number(job.live_eta_minutes) || 0),
        );
        const customerName =
          names.get(job.customer_id as string) ?? "Customer";
        const label =
          (job.title as string) || (job.service as string) || "Visit";
        const fingerprint = enRouteNotifyFingerprint(
          job.id as string,
          late.lateStage,
        );
        const start = (job.start_time as string) || "";
        const dur = Number(job.duration_minutes) || 60;
        const startMins = (() => {
          if (!/^\d{2}:\d{2}$/.test(start)) return null;
          const [h, m] = start.split(":").map(Number);
          return h * 60 + m;
        })();
        const end =
          startMins == null
            ? ""
            : `${String(Math.floor((startMins + dur) / 60) % 24).padStart(2, "0")}:${String((startMins + dur) % 60).padStart(2, "0")}`;
        const startLabel = (() => {
          if (startMins == null) return start || "scheduled time";
          const d = new Date(
            Date.UTC(2000, 0, 1, Math.floor(startMins / 60), startMins % 60),
          );
          return new Intl.DateTimeFormat("en-US", {
            hour: "numeric",
            minute: "2-digit",
            hour12: true,
            timeZone: "UTC",
          }).format(d);
        })();

        out.push({
          id: fingerprint,
          type: "en_route.notify_propose",
          skill: "en_route",
          fingerprint,
          entityType: "job",
          entityId: job.id as string,
          reasonHint: `${label} for ${customerName}: live ETA ~${eta} min → ~${late.minutesLate}m past ${startLabel} window start.`,
          payload: {
            title: `ETA update — ${customerName} (~${late.minutesLate}m late)`,
            jobId: job.id,
            jobTitle: label,
            customerId: job.customer_id,
            customerName,
            scheduledDate: job.date,
            scheduledStart: start,
            scheduledEnd: end,
            etaMinutesSnapshot: eta,
            minutesLate: late.minutesLate,
            lateStage: late.lateStage,
            messageDraft: draftEnRouteLateMessage({
              customerFirst: "there",
              businessName: "Our team",
              service: (job.service as string) || label,
              etaMinutes: eta,
              scheduledStart: startLabel,
              minutesLate: late.minutesLate,
            }),
            liveEtaUpdatedAtAtPropose: job.live_eta_updated_at,
          },
          summary: `en-route late ${job.id}: ${customerName} / +${late.minutesLate}m / stage=${late.lateStage}`,
        });
      }
    }
  }

  // --- draft timesheets in closed weeks (fingerprint: timesheet.submit:${memberId}:${week})
  if (wantsType(types, "timesheet.submit_propose")) {
    const currentWeek = mondayOf(today);
    const { data: entries, error } = await sb
      .from("timesheet_entries")
      .select("id, member_id, work_date, hours")
      .eq("organization_id", orgId)
      .eq("status", "draft")
      .lt("work_date", currentWeek)
      .gte("work_date", addDays(currentWeek, -28))
      .limit(limL);
    if (error) throw error;
    noteCap("timesheet.submit_propose", (entries ?? []).length, limL);

    type Group = {
      memberId: string | null;
      week: string;
      ids: string[];
      hours: number;
    };
    const groups = new Map<string, Group>();
    for (const e of entries ?? []) {
      const week = mondayOf(e.work_date as string);
      const memberId = (e.member_id as string) || null;
      const key = `${memberId ?? "unassigned"}:${week}`;
      const g = groups.get(key) ?? {
        memberId,
        week,
        ids: [],
        hours: 0,
      };
      g.ids.push(e.id as string);
      g.hours += Number(e.hours) || 0;
      groups.set(key, g);
    }

    const memberIds = [
      ...new Set(
        [...groups.values()]
          .map((g) => g.memberId)
          .filter((id): id is string => Boolean(id)),
      ),
    ];
    const nameById = new Map<string, string>();
    if (memberIds.length) {
      const { data: members, error: mErr } = await sb
        .from("team_members")
        .select("id, full_name")
        .eq("organization_id", orgId)
        .in("id", memberIds);
      if (mErr) throw mErr;
      for (const m of members ?? []) {
        nameById.set(m.id as string, (m.full_name as string) || "Team member");
      }
    }

    for (const [key, g] of groups) {
      const name = g.memberId
        ? (nameById.get(g.memberId) ?? "Team member")
        : "Unassigned";
      const end = addDays(g.week, 6);
      const hours = Math.round(g.hours * 100) / 100;
      const fingerprint = `timesheet.submit:${key}`;
      out.push({
        id: fingerprint,
        type: "timesheet.submit_propose",
        skill: "timesheet",
        fingerprint,
        entityType: "team_member",
        entityId: g.memberId ?? "unassigned",
        reasonHint: `${name} has ${g.ids.length} draft timesheet entries (${hours}h) for closed week ${g.week}.`,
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
        summary: `timesheet ${fingerprint}: ${name} / ${g.ids.length} drafts`,
      });
    }
  }

  // --- low-stock PO hints (fingerprint: parts.po_hint:${itemId})
  if (wantsType(types, "parts.po_hint_propose")) {
    const { data: items, error } = await sb
      .from("inventory_items")
      .select(
        "id, sku, name, reorder_at, cost_cents, last_cost_cents, supplier_id, supplier_sku, active",
      )
      .eq("organization_id", orgId)
      .eq("active", true)
      .gt("reorder_at", 0)
      .limit(limL);
    if (error) throw error;
    noteCap("parts.po_hint_propose", (items ?? []).length, limL);

    const { data: balances, error: bErr } = await sb
      .from("inventory_balances")
      .select("item_id, qty")
      .eq("organization_id", orgId)
      .limit(1000);
    if (bErr) throw bErr;
    const onHand = new Map<string, number>();
    for (const row of balances ?? []) {
      const id = row.item_id as string;
      onHand.set(id, (onHand.get(id) || 0) + (Number(row.qty) || 0));
    }

    const { data: pos, error: pErr } = await sb
      .from("inventory_purchase_orders")
      .select("id, status, lines")
      .eq("organization_id", orgId)
      .in("status", ["draft", "ordered", "partial"])
      .limit(limL);
    if (pErr) throw pErr;
    const covered = new Set<string>();
    for (const po of pos ?? []) {
      for (const line of Array.isArray(po.lines) ? po.lines : []) {
        const l = line as Record<string, unknown>;
        const itemId = (l.itemId || l.item_id) as string | undefined;
        const ordered = Number(l.qtyOrdered ?? l.qty_ordered) || 0;
        const received = Number(l.qtyReceived ?? l.qty_received) || 0;
        if (itemId && ordered > received) covered.add(itemId);
      }
    }

    const { data: locs, error: lErr } = await sb
      .from("inventory_locations")
      .select("id")
      .eq("organization_id", orgId)
      .eq("location_type", "warehouse")
      .eq("active", true)
      .limit(1);
    if (lErr) throw lErr;
    const warehouseId = (locs?.[0]?.id as string) || "";

    if (warehouseId) {
      for (const item of items ?? []) {
        const hand = onHand.get(item.id as string) || 0;
        const reorderAt = Number(item.reorder_at) || 0;
        if (hand > reorderAt) continue;
        if (covered.has(item.id as string)) continue;
        const qty = Math.max(1, Math.ceil(reorderAt) || 1);
        const fingerprint = `parts.po_hint:${item.id}`;
        out.push({
          id: fingerprint,
          type: "parts.po_hint_propose",
          skill: "parts",
          fingerprint,
          entityType: "inventory_item",
          entityId: item.id as string,
          reasonHint:
            hand <= 0
              ? `${item.sku} is out of stock (reorder at ${reorderAt})`
              : `${item.sku} is low (${hand}/${reorderAt} on hand)`,
          payload: {
            title: `Reorder ${item.sku} — ${qty} ea`,
            itemId: item.id,
            sku: item.sku,
            itemName: item.name || "",
            qty,
            onHand: hand,
            reorderAt,
            supplierId: item.supplier_id || null,
            supplierName: "Supplier",
            locationId: warehouseId,
            unitCostCents:
              Number(item.last_cost_cents) || Number(item.cost_cents) || 0,
            supplierSku: item.supplier_sku || "",
          },
          summary: `po hint ${item.sku}: ${hand}/${reorderAt}`,
        });
      }
    }
  }

  // --- upcoming job part picks (fingerprint: parts.job_pick:${jobId}:${rev})
  if (wantsType(types, "parts.job_pick_propose")) {
    const until = addDays(today, 2);
    const { data: jobs, error } = await sb
      .from("jobs")
      .select(
        "id, title, service, notes, customer_id, date, status, kind",
      )
      .eq("organization_id", orgId)
      .eq("kind", "job")
      .gte("date", today)
      .lte("date", until)
      .neq("status", "cancelled")
      .neq("status", "done")
      .limit(limM);
    if (error) throw error;
    noteCap("parts.job_pick_propose", (jobs ?? []).length, limM);
    const jobStaff = await jobStaffNotes(
      sb,
      orgId,
      (jobs ?? []).map((job) => job.id as string),
    );

    if (jobs?.length) {
      const { data: catalog, error: cErr } = await sb
        .from("inventory_items")
        .select("id, sku, name, active")
        .eq("organization_id", orgId)
        .eq("active", true)
        .limit(limL);
      if (cErr) throw cErr;
      const itemById = new Map(
        (catalog ?? []).map((i) => [i.id as string, i]),
      );

      const rules: { pattern: RegExp; itemIds: string[] }[] = [
        {
          pattern: /thermostat|tstat|wi-?fi\s*therm/i,
          itemIds: ["item-therm-wifi", "item-therm-std"],
        },
        {
          pattern: /filter|pm\b|preventive|merv|rtu/i,
          itemIds: ["item-filter-16", "item-filter-20"],
        },
        {
          pattern: /contactor|40a|compressor\s*start/i,
          itemIds: ["item-contactor"],
        },
        {
          pattern: /capacitor|cap\b|hard\s*start|dual\s*run/i,
          itemIds: ["item-capacitor"],
        },
        {
          pattern: /diagnostic|triage|no\s*cool|alarm/i,
          itemIds: ["item-capacitor", "item-contactor", "item-therm-std"],
        },
      ];

      const names = await customerNames(
        sb,
        orgId,
        jobs.map((j) => j.customer_id as string),
      );

      for (const job of jobs) {
        const staff = jobStaff.get(job.id as string);
        const hay = [
          job.title,
          job.service,
          job.notes,
          staff?.internal_notes,
          staff?.diagnose_notes,
        ]
          .filter(Boolean)
          .join(" ");
        if (!hay.trim()) continue;
        const scored = new Map<string, number>();
        for (const rule of rules) {
          if (!rule.pattern.test(hay)) continue;
          for (const id of rule.itemIds) {
            scored.set(id, (scored.get(id) || 0) + 2);
          }
        }
        if (!scored.size) continue;
        const lines = [...scored.entries()]
          .sort((a, b) => b[1] - a[1])
          .slice(0, 5)
          .map(([itemId]) => {
            const item = itemById.get(itemId);
            if (!item) return null;
            return {
              itemId,
              sku: item.sku as string,
              itemName: (item.name as string) || "",
              qty: 1,
              reason: "Suggested from job text",
            };
          })
          .filter((l): l is NonNullable<typeof l> => Boolean(l));
        if (!lines.length) continue;

        const itemIds = lines.map((l) => l.itemId).sort();
        const blob = [
          job.title || "",
          job.service || "",
          job.notes || "",
          staff?.internal_notes || "",
          staff?.diagnose_notes || "",
          ...itemIds,
        ].join("|");
        let hash = 0;
        for (let i = 0; i < blob.length; i++) {
          hash = (hash * 31 + blob.charCodeAt(i)) | 0;
        }
        const contentRevision = `r${(hash >>> 0).toString(36)}`;
        const fingerprint = `parts.job_pick:${job.id}:${contentRevision}`;
        const customerName =
          names.get(job.customer_id as string) || "Customer";
        const jobTitle =
          (job.title as string) || (job.service as string) || "Job";
        const skus = lines.map((l) => l.sku).join(", ");
        out.push({
          id: fingerprint,
          type: "parts.job_pick_propose",
          skill: "parts",
          fingerprint,
          entityType: "job",
          entityId: job.id as string,
          reasonHint: `${jobTitle} (${job.date}): suggest ${skus}`,
          payload: {
            title: `Stage parts — ${customerName}`,
            jobId: job.id,
            jobTitle,
            customerId: job.customer_id || "",
            customerName,
            scheduledDate: job.date,
            contentRevision,
            lines,
            problemNotes:
              ((staff?.diagnose_notes as string) ||
                (job.notes as string) ||
                "").trim() || `Suggested from job text for ${jobTitle}`,
          },
          summary: `job pick ${job.id}: ${skus}`,
        });
      }
    }
  }

  // --- catalogize unmatched free-text (fingerprint: parts.catalogize:...)
  if (wantsType(types, "parts.catalogize_propose")) {
    const { data: requests, error } = await sb
      .from("parts_requests")
      .select("id, job_id, status, quote_id")
      .eq("organization_id", orgId)
      .in("status", ["submitted", "in_shop", "ready"])
      .limit(limM);
    if (error) throw error;
    noteCap("parts.catalogize_propose", (requests ?? []).length, limM);

    if (requests?.length) {
      const { data: lines, error: lErr } = await sb
        .from("parts_request_lines")
        .select("id, request_id, item_id, free_text_name, qty, status")
        .in(
          "request_id",
          requests.map((r) => r.id as string),
        )
        .is("item_id", null)
        .neq("free_text_name", "")
        .limit(limL);
      if (lErr) throw lErr;

      const { data: catalog, error: cErr } = await sb
        .from("inventory_items")
        .select("id, sku, name, active")
        .eq("organization_id", orgId)
        .eq("active", true)
        .limit(limL);
      if (cErr) throw cErr;
      const existingSkus = new Set(
        (catalog ?? [])
          .map((i) => String(i.sku || "").trim().toLowerCase())
          .filter(Boolean),
      );
      const existingNames = new Set(
        (catalog ?? [])
          .map((i) => String(i.name || "").trim().toLowerCase())
          .filter(Boolean),
      );

      const { data: locs } = await sb
        .from("inventory_locations")
        .select("id")
        .eq("organization_id", orgId)
        .eq("location_type", "warehouse")
        .eq("active", true)
        .limit(1);
      const warehouseId = (locs?.[0]?.id as string) || null;

      const { data: jobs, error: jErr } = await sb
        .from("jobs")
        .select("id, title, service, customer_id, kind")
        .eq("organization_id", orgId)
        .in(
          "id",
          requests.map((r) => r.job_id as string),
        )
        .limit(limM);
      if (jErr) throw jErr;
      const jobById = new Map((jobs ?? []).map((j) => [j.id as string, j]));
      const names = await customerNames(
        sb,
        orgId,
        (jobs ?? []).map((j) => j.customer_id as string),
      );
      const requestById = new Map(
        requests.map((r) => [r.id as string, r]),
      );

      for (const line of lines ?? []) {
        if (line.status === "cancelled" || line.status === "consumed") continue;
        const freeText = String(line.free_text_name || "").trim();
        if (!freeText) continue;
        const lower = freeText.toLowerCase();
        if (existingSkus.has(lower) || existingNames.has(lower)) continue;
        const request = requestById.get(line.request_id as string);
        if (!request) continue;
        const job = jobById.get(request.job_id as string);
        if (!job || job.kind !== "job") continue;

        const qty = Math.max(1, Number(line.qty) || 1);
        const blob = `${freeText}|${qty}`;
        let hash = 0;
        for (let i = 0; i < blob.length; i++) {
          hash = (hash * 31 + blob.charCodeAt(i)) | 0;
        }
        const contentRevision = `r${(hash >>> 0).toString(36)}`;
        let skuBase = freeText
          .toUpperCase()
          .replace(/[^A-Z0-9]+/g, "-")
          .replace(/^-+|-+$/g, "")
          .slice(0, 32);
        if (!skuBase) skuBase = "PART";
        let sku = skuBase;
        if (existingSkus.has(sku.toLowerCase())) {
          for (let n = 2; n < 100; n++) {
            const c = `${skuBase.slice(0, 28)}-${n}`;
            if (!existingSkus.has(c.toLowerCase())) {
              sku = c;
              break;
            }
          }
        }
        existingSkus.add(sku.toLowerCase());
        const customerName =
          names.get(job.customer_id as string) || "Customer";
        const jobTitle =
          (job.title as string) || (job.service as string) || "Job";
        const fingerprint = `parts.catalogize:${request.id}:${line.id}:${contentRevision}`;
        out.push({
          id: fingerprint,
          type: "parts.catalogize_propose",
          skill: "parts",
          fingerprint,
          entityType: "parts_request",
          entityId: request.id as string,
          reasonHint: `${jobTitle}: unmatched “${freeText}” — create SKU, set sell price, order stub.`,
          payload: {
            title: `Catalogize ${freeText} — ${customerName}`,
            partsRequestId: request.id,
            lineId: line.id,
            jobId: job.id,
            jobTitle,
            customerId: job.customer_id || "",
            customerName,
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
            quoteServiceId: null,
            quoteUpdatedAtAtPropose: null,
            orderMode: "partner",
            partnerName: "",
            partnerNote: `Backoffice catalogize — ${freeText}`,
            poLocationId: warehouseId,
            needsPricing: true,
          },
          summary: `catalogize ${freeText} on ${request.id}`,
        });
      }
    }
  }

  // --- return-visit unlock (fingerprint: parts.return_visit_unlock:${requestId})
  if (wantsType(types, "parts.return_visit_unlock_propose")) {
    const { data: requests, error } = await sb
      .from("parts_requests")
      .select("id, job_id, status, quote_id")
      .eq("organization_id", orgId)
      .eq("status", "ready")
      .not("quote_id", "is", null)
      .limit(100);
    if (error) throw error;
    noteCap("parts.return_visit_unlock_propose", (requests ?? []).length, 100);

    if (requests?.length) {
      const { data: quotes, error: qErr } = await sb
        .from("quotes")
        .select("id, status, number")
        .eq("organization_id", orgId)
        .in(
          "id",
          requests.map((r) => r.quote_id as string),
        )
        .eq("status", "accepted")
        .limit(100);
      if (qErr) throw qErr;
      const quoteById = new Map(
        (quotes ?? []).map((q) => [q.id as string, q]),
      );

      const { data: jobs, error: jErr } = await sb
        .from("jobs")
        .select(
          "id, title, service, customer_id, status, kind, work_order_phase, visits",
        )
        .eq("organization_id", orgId)
        .in(
          "id",
          requests.map((r) => r.job_id as string),
        )
        .limit(100);
      if (jErr) throw jErr;
      const jobById = new Map((jobs ?? []).map((j) => [j.id as string, j]));
      const names = await customerNames(
        sb,
        orgId,
        (jobs ?? []).map((j) => j.customer_id as string),
      );

      for (const request of requests) {
        const quote = quoteById.get(request.quote_id as string);
        if (!quote) continue;
        const job = jobById.get(request.job_id as string);
        if (!job || job.kind !== "job") continue;
        if (job.status === "cancelled" || job.status === "done") continue;
        if (
          job.work_order_phase === "return_scheduled" ||
          job.work_order_phase === "completed" ||
          job.work_order_phase === "parts_ready"
        ) {
          continue;
        }
        const visits = Array.isArray(job.visits) ? job.visits : [];
        const visit1 =
          (visits as { index?: number; outcome?: string }[]).find(
            (v) => Number(v.index) === 1,
          ) || (visits[0] as { outcome?: string } | undefined);
        if (!visit1 || visit1.outcome !== "parts_needed") continue;

        const customerName = names.get(job.customer_id as string) || "Customer";
        const jobTitle =
          (job.title as string) || (job.service as string) || "Job";
        const fingerprint = `parts.return_visit_unlock:${request.id}`;
        out.push({
          id: fingerprint,
          type: "parts.return_visit_unlock_propose",
          skill: "parts",
          fingerprint,
          entityType: "job",
          entityId: job.id as string,
          reasonHint: `${jobTitle}: parts covered and quote accepted — unlock return-visit scheduling.`,
          payload: {
            title: `Parts ready — unlock return · ${customerName}`,
            jobId: job.id,
            jobTitle,
            customerId: job.customer_id || "",
            customerName,
            partsRequestId: request.id,
            quoteId: quote.id,
            quoteNumber: quote.number ?? null,
            requestStatusAtPropose: request.status,
          },
          summary: `return unlock ${job.id}`,
        });
      }
    }
  }

  // --- #6 margin drift (fingerprint: price.margin_drift:${bookId}:${cost}:${proposed})
  // Mostly rules. LLM only matches receipt lines when no SKU / inventory link.
  if (wantsType(types, "price.margin_drift")) {
    const targetMarginBps = normalizeTargetMarginBps(
      parseTargetMarginBps(orgSettings.targetMarginBps),
    );

    const bookSelectWithLink =
      "id, name, unit_cents, item_type, inventory_item_id, archived";
    const bookSelectBare = "id, name, unit_cents, item_type, archived";
    let bookRows: Array<Record<string, unknown>> = [];
    {
      const linked = await sb
        .from("price_book_items")
        .select(bookSelectWithLink)
        .eq("organization_id", orgId)
        .eq("archived", false)
        .limit(limL);
      if (
        linked.error &&
        /inventory_item_id|column/i.test(linked.error.message) &&
        /does not exist|schema cache/i.test(linked.error.message)
      ) {
        const bare = await sb
          .from("price_book_items")
          .select(bookSelectBare)
          .eq("organization_id", orgId)
          .eq("archived", false)
          .limit(limL);
        if (bare.error) throw bare.error;
        bookRows = (bare.data ?? []) as Array<Record<string, unknown>>;
        noteCap("price.margin_drift", bookRows.length, limL);
      } else if (linked.error) {
        throw linked.error;
      } else {
        bookRows = (linked.data ?? []) as Array<Record<string, unknown>>;
        noteCap("price.margin_drift", bookRows.length, limL);
      }
    }

    const { data: invRows, error: invErr } = await sb
      .from("inventory_items")
      .select("id, sku, name, cost_cents, last_cost_cents, supplier_sku, active")
      .eq("organization_id", orgId)
      .eq("active", true)
      .limit(limL);
    if (invErr) throw invErr;
    noteCap("price.margin_drift", (invRows ?? []).length, limL);

    const invById = new Map(
      (invRows ?? []).map((row) => [row.id as string, row]),
    );
    const invBySku = new Map<string, (typeof invRows)[number]>();
    for (const row of invRows ?? []) {
      const sku = String(row.sku || "")
        .trim()
        .toLowerCase();
      if (sku) invBySku.set(sku, row);
      const supplierSku = String(row.supplier_sku || "")
        .trim()
        .toLowerCase();
      if (supplierSku) invBySku.set(supplierSku, row);
    }

    const bookByInv = new Map<string, (typeof bookRows)[number]>();
    const materialBooks = bookRows.filter(
      (b) => (b.item_type as string) === "material" || b.inventory_item_id,
    );
    for (const book of bookRows) {
      const link = book.inventory_item_id as string | null | undefined;
      if (link) bookByInv.set(link, book);
    }

    const seenBookIds = new Set<string>();

    const pushDrift = (
      book: Record<string, unknown>,
      opts: {
        costCents: number;
        priorCostCents?: number | null;
        inventoryItemId: string | null;
        inventorySku: string;
        costSource: "inventory_last_cost" | "expense_line";
        expenseId: string | null;
        expenseLineDescription: string | null;
        matchMethod: "inventory_link" | "sku" | "ai_match";
      },
    ) => {
      const bookId = String(book.id || "");
      if (!bookId || seenBookIds.has(bookId)) return;
      const built = buildMarginDriftCandidate({
        priceBookItemId: bookId,
        priceBookItemName: String(book.name || ""),
        currentUnitCents: Number(book.unit_cents) || 0,
        costCents: opts.costCents,
        targetMarginBps,
        inventoryItemId: opts.inventoryItemId,
        inventorySku: opts.inventorySku,
        priorCostCents: opts.priorCostCents ?? null,
        costSource: opts.costSource,
        expenseId: opts.expenseId,
        expenseLineDescription: opts.expenseLineDescription,
        matchMethod: opts.matchMethod,
      });
      if (!built) return;
      seenBookIds.add(bookId);
      out.push({
        id: built.fingerprint,
        type: "price.margin_drift",
        skill: "price",
        fingerprint: built.fingerprint,
        entityType: "price_book_item",
        entityId: bookId,
        reasonHint: built.reasonHint,
        payload: {
          title: built.title,
          priceBookItemId: built.priceBookItemId,
          priceBookItemName: built.priceBookItemName,
          inventoryItemId: built.inventoryItemId ?? null,
          inventorySku: built.inventorySku ?? "",
          currentUnitCents: built.currentUnitCents,
          costCents: built.costCents,
          currentMarginBps: built.currentMarginBps,
          targetMarginBps: built.targetMarginBps,
          proposedUnitCents: built.proposedUnitCents,
          costDeltaPct: built.costDeltaPct,
          costSource: built.costSource,
          expenseId: built.expenseId ?? null,
          expenseLineDescription: built.expenseLineDescription ?? null,
          matchMethod: built.matchMethod,
        },
        summary: `margin drift ${bookId}: ${built.currentMarginBps}→${built.targetMarginBps} bps`,
      });
    };

    // 1) Linked book ↔ inventory last_cost
    for (const book of bookRows) {
      const invId = book.inventory_item_id as string | null | undefined;
      if (!invId) continue;
      const inv = invById.get(invId);
      if (!inv) continue;
      const cost =
        Number(inv.last_cost_cents) || Number(inv.cost_cents) || 0;
      const prior = Number(inv.cost_cents) || null;
      pushDrift(book, {
        costCents: cost,
        priorCostCents:
          prior && prior !== cost && prior > 0 ? prior : null,
        inventoryItemId: invId,
        inventorySku: String(inv.sku || ""),
        costSource: "inventory_last_cost",
        expenseId: null,
        expenseLineDescription: null,
        matchMethod: "inventory_link",
      });
    }

    // 2) Recent expense lines — SKU match, then optional LLM match
    const expenseLim = sweep ? 40 : 20;
    const { data: expenses, error: expErr } = await sb
      .from("expenses")
      .select("id, vendor, line_hints, status, updated_at")
      .eq("organization_id", orgId)
      .neq("status", "void")
      .order("updated_at", { ascending: false })
      .limit(expenseLim);
    if (expErr) throw expErr;
    noteCap("price.margin_drift", (expenses ?? []).length, expenseLim);

    type PendingAiLine = {
      expenseId: string;
      vendor: string;
      description: string;
      productCode: string;
      amountCents: number | null;
      quantity: number | null;
      unitCost: number;
    };
    const pendingAi: PendingAiLine[] = [];

    for (const expense of expenses ?? []) {
      const lines = Array.isArray(expense.line_hints)
        ? expense.line_hints
        : [];
      for (const raw of lines) {
        if (!raw || typeof raw !== "object") continue;
        const line = raw as Record<string, unknown>;
        const description =
          typeof line.description === "string" ? line.description.trim() : "";
        const productCode =
          typeof line.productCode === "string"
            ? line.productCode.trim()
            : typeof line.product_code === "string"
              ? line.product_code.trim()
              : "";
        const amountCents =
          typeof line.amountCents === "number"
            ? line.amountCents
            : typeof line.amount_cents === "number"
              ? line.amount_cents
              : null;
        const quantity =
          typeof line.quantity === "number" ? line.quantity : null;
        const unitCost = expenseLineUnitCostCents({
          amountCents,
          quantity,
        });
        if (!unitCost || (!description && !productCode)) continue;

        const skuKey = productCode.toLowerCase();
        const inv = skuKey ? invBySku.get(skuKey) : undefined;
        if (inv) {
          const book =
            bookByInv.get(inv.id as string) ||
            materialBooks.find((b) => {
              const name = String(b.name || "").trim().toLowerCase();
              const invName = String(inv.name || "").trim().toLowerCase();
              // Exact name only — substring match bumps the wrong book item.
              return Boolean(name && invName && name === invName);
            });
          if (book) {
            const listCost =
              Number(inv.last_cost_cents) || Number(inv.cost_cents) || 0;
            pushDrift(book, {
              costCents: unitCost,
              priorCostCents: listCost > 0 ? listCost : null,
              inventoryItemId: inv.id as string,
              inventorySku: String(inv.sku || ""),
              costSource: "expense_line",
              expenseId: expense.id as string,
              expenseLineDescription: description || productCode,
              matchMethod: "sku",
            });
            continue;
          }
        }

        if (description) {
          pendingAi.push({
            expenseId: expense.id as string,
            vendor: String(expense.vendor || ""),
            description,
            productCode,
            amountCents,
            quantity,
            unitCost,
          });
        }
      }
    }

    // Sweep: cache/rules only (cron-never-OpenAI). Ask: OpenAI for cache misses.
    // Budget counts fresh OpenAI calls only — cached hits do not consume budget
    // so older lines are not starved by the same top-N updated_at every pass.
    const aiBudget = sweep ? 0 : 8;
    const allowOpenAi = !sweep && isOpenAiConfigured();
    if (
      pendingAi.length &&
      (materialBooks.length || (invRows ?? []).length)
    ) {
      const matchCandidates: ReceiptLineMatchCandidate[] = [
        ...(invRows ?? []).slice(0, 30).map((row) => ({
          id: `inv:${row.id}`,
          kind: "inventory" as const,
          label: String(row.name || row.sku || row.id),
          sku: String(row.sku || ""),
        })),
        ...materialBooks.slice(0, 30).map((row) => ({
          id: `book:${row.id}`,
          kind: "price_book" as const,
          label: String(row.name || row.id),
        })),
      ];

      let openAiUsed = 0;
      let unscanned = 0;
      for (const line of pendingAi) {
        const canCallOpenAi = allowOpenAi && openAiUsed < aiBudget;
        // On sweep (or ask budget exhausted), still apply cache hits so prior
        // AI matches keep regenerating fingerprints and do not expire.
        const matched = await matchReceiptLineToItemCached(
          sb,
          {
            organizationId: orgId,
            expenseId: line.expenseId,
            description: line.description,
            productCode: line.productCode || undefined,
            vendor: line.vendor || undefined,
            amountCents: line.amountCents,
            quantity: line.quantity,
            candidates: matchCandidates,
          },
          { allowOpenAi: canCallOpenAi },
        );

        if (
          matched.ok &&
          matched.reason === "cache_miss_no_openai"
        ) {
          unscanned += 1;
          continue;
        }
        if (matched.ok && !matched.cached && canCallOpenAi) {
          openAiUsed += 1;
        }
        if (!matched.ok || !matched.matched) continue;

        let book: (typeof bookRows)[number] | undefined;
        let invId: string | null = null;
        let invSku = "";
        if (matched.candidateId.startsWith("inv:")) {
          invId = matched.candidateId.slice(4);
          const inv = invById.get(invId);
          if (!inv) continue;
          invSku = String(inv.sku || "");
          book =
            bookByInv.get(invId) ||
            materialBooks.find((b) => {
              const name = String(b.name || "").trim().toLowerCase();
              const invName = String(inv.name || "").trim().toLowerCase();
              // Exact name only — substring match bumps the wrong book item.
              return Boolean(name && invName && name === invName);
            });
        } else if (matched.candidateId.startsWith("book:")) {
          const bookId = matched.candidateId.slice(5);
          book = bookRows.find((b) => b.id === bookId);
          const link = book?.inventory_item_id as string | null | undefined;
          if (link) {
            invId = link;
            invSku = String(invById.get(link)?.sku || "");
          }
        }
        if (!book) continue;

        const priorInv = invId ? invById.get(invId) : undefined;
        const listCost = priorInv
          ? Number(priorInv.last_cost_cents) ||
            Number(priorInv.cost_cents) ||
            0
          : 0;
        pushDrift(book, {
          costCents: line.unitCost,
          priorCostCents: listCost > 0 ? listCost : null,
          inventoryItemId: invId,
          inventorySku: invSku,
          costSource: "expense_line",
          expenseId: line.expenseId,
          expenseLineDescription: line.description,
          matchMethod: "ai_match",
        });
      }
      if (unscanned > 0) incompleteTypes.add("price.margin_drift");
    }
  }

  // --- expense categorize (fingerprint: expense.categorize:${expenseId})
  if (wantsType(types, "expense.categorize_propose")) {
    const expenseLim = sweep ? 80 : 30;
    const { data: expenses, error: expErr } = await sb
      .from("expenses")
      .select(
        "id, vendor, total_cents, currency, category, job_id, is_shop_cost, notes, line_hints, status",
      )
      .eq("organization_id", orgId)
      .eq("status", "saved")
      .order("updated_at", { ascending: false })
      .limit(expenseLim);
    if (expErr) throw expErr;
    noteCap("expense.categorize_propose", (expenses ?? []).length, expenseLim);

    const needsWork = (expenses ?? []).filter((e) => {
      const cat = String(e.category || "").trim();
      const jobId = e.job_id as string | null;
      const shopCost = e.is_shop_cost === true;
      return !cat || (!jobId && !shopCost);
    });

    const jobLim = sweep ? 200 : 80;
    const { data: jobs, error: jobErr } = await sb
      .from("jobs")
      .select(
        "id, title, service, notes, status, customer_id, date, kind",
      )
      .eq("organization_id", orgId)
      .eq("kind", "job")
      .neq("status", "cancelled")
      .gte("date", since)
      .limit(jobLim);
    if (jobErr) throw jobErr;
    noteCap("expense.categorize_propose", (jobs ?? []).length, jobLim);
    const expenseJobStaff = await jobStaffNotes(
      sb,
      orgId,
      (jobs ?? []).map((job) => job.id as string),
    );

    const names = await customerNames(
      sb,
      orgId,
      (jobs ?? []).map((j) => j.customer_id as string),
    );
    const jobCandidates: ExpenseJobCandidate[] = (jobs ?? []).map((j) => ({
      id: j.id as string,
      title: String(j.title || j.service || "Visit"),
      service: (j.service as string | null) ?? null,
      notes: (j.notes as string | null) ?? null,
      internalNotes: expenseJobStaff.get(j.id as string)?.internal_notes ?? null,
      status: String(j.status || ""),
      customerId: (j.customer_id as string | null) ?? null,
      customerName: names.get(j.customer_id as string) ?? null,
      date: (j.date as string | null) ?? null,
    }));
    const jobById = new Map(jobCandidates.map((j) => [j.id, j]));

    for (const expense of needsWork) {
      const lineHints = Array.isArray(expense.line_hints)
        ? (expense.line_hints as Array<{
            description?: string;
            productCode?: string;
          }>)
        : [];
      const currentCategory = String(expense.category || "");
      const currentJobId = (expense.job_id as string | null) ?? null;
      const suggestedCat =
        suggestExpenseCategory({
          vendor: String(expense.vendor || ""),
          notes: (expense.notes as string | null) ?? null,
          lineHints,
          currentCategory,
        }) || (currentCategory.trim() ? null : "Other");

      let proposedJobId = currentJobId;
      let proposedJobTitle: string | null = currentJobId
        ? jobById.get(currentJobId)?.title ?? null
        : null;
      let proposedCustomerId: string | null = currentJobId
        ? jobById.get(currentJobId)?.customerId ?? null
        : null;
      let proposedCustomerName: string | null = currentJobId
        ? jobById.get(currentJobId)?.customerName ?? null
        : null;
      let matchReason: string | null = null;

      if (!currentJobId && expense.is_shop_cost !== true) {
        const match = suggestJobForExpense({
          vendor: String(expense.vendor || ""),
          notes: (expense.notes as string | null) ?? null,
          lineHints,
          jobs: jobCandidates,
        });
        if (match) {
          proposedJobId = match.job.id;
          proposedJobTitle = match.job.title;
          proposedCustomerId = match.job.customerId;
          proposedCustomerName = match.job.customerName;
          matchReason = match.reason;
        }
      }

      const built = buildExpenseCategorizeCandidate({
        expenseId: expense.id as string,
        vendor: String(expense.vendor || ""),
        totalCents: Number(expense.total_cents) || 0,
        currency: String(expense.currency || "USD"),
        notes: (expense.notes as string | null) ?? null,
        lineHints,
        currentCategory,
        currentJobId,
        currentJobTitle: currentJobId
          ? jobById.get(currentJobId)?.title ?? null
          : null,
        proposedCategory:
          suggestedCat ||
          (currentCategory.trim() ? currentCategory.trim() : null),
        proposedJobId,
        proposedJobTitle,
        proposedCustomerId,
        proposedCustomerName,
        matchReason,
      });
      if (!built) continue;
      out.push({
        id: built.fingerprint,
        type: "expense.categorize_propose",
        skill: "expense",
        fingerprint: built.fingerprint,
        entityType: "expense",
        entityId: expense.id as string,
        reasonHint: built.reasonHint,
        payload: built.payload,
        summary: `expense categorize ${expense.id}: ${built.payload.vendor}`,
      });
    }
  }

  // --- job-cost gap vs billable (fingerprint: expense.job_cost_gap:${jobId})
  if (wantsType(types, "expense.job_cost_gap_flag")) {
    const expenseLim = sweep ? 200 : 80;
    const { data: expenses, error: expErr } = await sb
      .from("expenses")
      .select("id, job_id, total_cents, status")
      .eq("organization_id", orgId)
      .eq("status", "saved")
      .not("job_id", "is", null)
      .limit(expenseLim);
    if (expErr) throw expErr;
    noteCap("expense.job_cost_gap_flag", (expenses ?? []).length, expenseLim);

    const expenseByJob = new Map<string, number>();
    for (const e of expenses ?? []) {
      const jobId = e.job_id as string;
      if (!jobId) continue;
      expenseByJob.set(
        jobId,
        (expenseByJob.get(jobId) || 0) + (Number(e.total_cents) || 0),
      );
    }
    const jobIds = [...expenseByJob.keys()];
    if (jobIds.length) {
      const { data: jobs, error: jobErr } = await sb
        .from("jobs")
        .select("id, title, service, customer_id, price_cents, status, kind")
        .eq("organization_id", orgId)
        .eq("kind", "job")
        .in("id", jobIds);
      if (jobErr) throw jobErr;

      const { data: invoices, error: invErr } = await sb
        .from("invoices")
        .select("id, number, job_id, status, line_items")
        .eq("organization_id", orgId)
        .in("job_id", jobIds)
        .neq("status", "void");
      if (invErr) throw invErr;

      const laborByJob = new Map<string, number>();
      const { data: entries, error: tsErr } = await sb
        .from("timesheet_entries")
        .select("job_id, hours, cost_rate_cents")
        .eq("organization_id", orgId)
        .in("job_id", jobIds);
      if (!tsErr) {
        for (const row of entries ?? []) {
          const jobId = row.job_id as string | null;
          if (!jobId) continue;
          const hours = Number(row.hours) || 0;
          const rate = Number(row.cost_rate_cents) || 0;
          if (hours <= 0 || rate <= 0) continue;
          laborByJob.set(
            jobId,
            (laborByJob.get(jobId) || 0) + Math.round(hours * rate),
          );
        }
      }

      const invoiceByJob = new Map<
        string,
        { id: string; number: number; billed: number }
      >();
      for (const inv of invoices ?? []) {
        const jobId = inv.job_id as string | null;
        if (!jobId) continue;
        const lines = Array.isArray(inv.line_items) ? inv.line_items : [];
        const billed = lines.reduce(
          (sum: number, line: { quantity?: number; unitCents?: number }) => {
            const q = Number.isFinite(line?.quantity) ? Number(line.quantity) : 0;
            const u = Number.isFinite(line?.unitCents) ? Number(line.unitCents) : 0;
            return sum + Math.round(q * u);
          },
          0,
        );
        const prev = invoiceByJob.get(jobId);
        if (!prev || billed > prev.billed) {
          invoiceByJob.set(jobId, {
            id: inv.id as string,
            number: Number(inv.number) || 0,
            billed,
          });
        }
      }

      const names = await customerNames(
        sb,
        orgId,
        (jobs ?? []).map((j) => j.customer_id as string),
      );

      for (const job of jobs ?? []) {
        if (String(job.status) === "cancelled") continue;
        const jobId = job.id as string;
        const expensesCost = expenseByJob.get(jobId) || 0;
        const laborCost = laborByJob.get(jobId) || 0;
        const inv = invoiceByJob.get(jobId);
        let billableCents = 0;
        let billableSource: "invoice" | "job_price" | "quote" = "job_price";
        if (inv && inv.billed > 0) {
          billableCents = inv.billed;
          billableSource = "invoice";
        } else {
          billableCents = Number(job.price_cents) || 0;
          billableSource = "job_price";
        }
        const label =
          String(job.title || "").trim() ||
          String(job.service || "").trim() ||
          "Visit";
        const built = buildJobCostGapCandidate({
          jobId,
          jobTitle: label,
          customerId: (job.customer_id as string | null) ?? null,
          customerName: names.get(job.customer_id as string) ?? "Customer",
          billableCents,
          billableSource,
          expensesCostCents: expensesCost,
          laborCostCents: laborCost,
          partsCostCents: 0,
          invoiceId: inv?.id ?? null,
          invoiceNumber: inv?.number ?? null,
        });
        if (!built) continue;
        out.push({
          id: built.fingerprint,
          type: "expense.job_cost_gap_flag",
          skill: "expense",
          fingerprint: built.fingerprint,
          entityType: "job",
          entityId: jobId,
          reasonHint: built.reasonHint,
          payload: built.payload,
          summary: `job-cost gap ${jobId}: ${money(built.payload.gapCents)}`,
        });
      }
    }
  }

  return { candidates: out, incompleteTypes };
}
