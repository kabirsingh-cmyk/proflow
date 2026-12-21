/**
 * Server-side draft quotes for Flow.
 * Browser save lives in workspaceUpsertQuote ("use client"). This writes the
 * same row shape with quoteToRow and the signed-in server client.
 *
 * Numbering is max+1 with one retry on conflict. The real build needs a
 * create_quote RPC with an advisory lock, like create_invoice.
 */

import { loadOrgPriceBookItems } from "@/lib/ai/load-org-price-book";
import { openAiChat } from "@/lib/ai/openai";
import { getAiModelForFeature } from "@/lib/ai/env";
import { createEntityId } from "@/lib/ids";
import { formatMoney } from "@/lib/invoices";
import {
  createQuoteId,
  createServiceId,
  quoteTotalCents,
  type Quote,
  type QuoteService,
} from "@/lib/quotes";
import { sessionOrgId, type FlowContext, type FlowSupabase } from "@/lib/flow/context";
import { quoteStaffToRow, quoteToRow } from "@/lib/workspace/mappers";
import type { PriceBookItem } from "@/lib/price-book";

const DEFAULT_TERMS =
  "This quote is valid for 30 days. Work begins after written acceptance. Customer is responsible for site access and any required permits unless otherwise noted.";

export type DraftQuoteResult =
  | {
      ok: true;
      quoteId: string;
      number: number;
      totalCents: number;
      lineCount: number;
      unpricedCount: number;
      message: string;
    }
  | { ok: false; reason: string };

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function addDaysIso(days: number): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export async function findJobForQuote(
  sb: FlowSupabase,
  ctx: FlowContext,
  query: string,
): Promise<
  | { ok: true; job: Record<string, unknown> }
  | { ok: false; reason: string; candidates?: Array<{ id: string; title: string }> }
> {
  const orgId = sessionOrgId(ctx, null);
  const jobsRes = await sb
    .from("jobs")
    .select("id, title, service, customer_id, site_id, notes, address, status")
    .eq("organization_id", orgId)
    .limit(200);
  if (jobsRes.error) return { ok: false, reason: jobsRes.error.message };

  const customersRes = await sb
    .from("customers")
    .select("id, company_name, first_name, last_name")
    .eq("organization_id", orgId)
    .limit(300);
  if (customersRes.error) return { ok: false, reason: customersRes.error.message };

  const customerName = new Map<string, string>();
  for (const row of (customersRes.data ?? []) as Array<Record<string, unknown>>) {
    const name = [text(row.company_name), text(row.first_name), text(row.last_name)]
      .filter(Boolean)
      .join(" ");
    customerName.set(text(row.id), name);
  }

  const needle = query.trim().toLowerCase();
  const jobs = (jobsRes.data ?? []) as Array<Record<string, unknown>>;
  const exact = jobs.find((job) => text(job.id) === query.trim());
  if (exact) return { ok: true, job: exact };

  const matches = jobs.filter((job) => {
    const hay = [
      text(job.title),
      text(job.service),
      text(job.notes),
      text(job.address),
      customerName.get(text(job.customer_id)) ?? "",
    ]
      .join(" ")
      .toLowerCase();
    return needle && hay.includes(needle);
  });
  if (matches.length === 1) return { ok: true, job: matches[0]! };
  if (!matches.length) return { ok: false, reason: "No job matched that description." };
  return {
    ok: false,
    reason: "Several jobs matched. Say which one.",
    candidates: matches.slice(0, 6).map((job) => ({
      id: text(job.id),
      title: text(job.title) || text(job.service) || text(job.id),
    })),
  };
}

async function nextQuoteNumber(sb: FlowSupabase, orgId: string): Promise<number> {
  const res = await sb
    .from("quotes")
    .select("number")
    .eq("organization_id", orgId)
    .order("number", { ascending: false })
    .limit(1);
  if (res.error) throw new Error(res.error.message);
  const top = ((res.data ?? []) as Array<Record<string, unknown>>)[0];
  const max = typeof top?.number === "number" ? top.number : 1039;
  return Math.max(max, 1039) + 1;
}

function lineFromBook(item: PriceBookItem, quantity: number, note?: string): QuoteService {
  return {
    id: createServiceId(),
    name: item.name,
    description: note?.trim() || item.description,
    quantity,
    unitCents: item.unitCents,
    scheduleNote: "",
    priceBookItemId: item.id,
    itemType: item.itemType,
    optional: false,
    tier: null,
  };
}

async function pickPriceBookLines(opts: {
  jobTitle: string;
  notes: string;
  book: PriceBookItem[];
}): Promise<{
  lines: Array<{ priceBookItemId: string; quantity: number; note?: string }>;
  unmatched: string[];
}> {
  const catalog = opts.book
    .slice(0, 300)
    .map(
      (item) =>
        `- id=${item.id} | ${item.itemType} | ${item.name} | ${(item.unitCents / 100).toFixed(2)}`,
    )
    .join("\n");
  const run = await openAiChat({
    model: getAiModelForFeature("flow"),
    jsonSchema: {
      name: "flow_quote_lines",
      description: "Quote lines priced only with priceBookItemId values from the catalog",
      strict: true,
      schema: {
        type: "object",
        additionalProperties: false,
        properties: {
          lines: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              properties: {
                priceBookItemId: { type: "string" },
                quantity: { type: "number" },
                note: { type: "string" },
              },
              required: ["priceBookItemId", "quantity", "note"],
            },
          },
          unmatched: { type: "array", items: { type: "string" } },
        },
        required: ["lines", "unmatched"],
      },
    },
    messages: [
      {
        role: "system",
        content:
          "Pick quote lines for one HVAC job. Every priced line MUST use a priceBookItemId from the catalog. Never invent ids or prices. If something is needed but not in the book, put its name in unmatched. Return JSON only.",
      },
      {
        role: "user",
        content: `Job: ${opts.jobTitle}\nNotes:\n${opts.notes || "(none)"}\n\nPrice book:\n${catalog}`,
      },
    ],
  });
  if (!run.ok) {
    return { lines: [], unmatched: [`Could not draft lines (${run.reason})`] };
  }
  const content =
    typeof run.message.content === "string" ? run.message.content : "";
  let parsed: Record<string, unknown> = {};
  try {
    parsed = JSON.parse(content) as Record<string, unknown>;
  } catch {
    parsed = {};
  }
  const lines: Array<{ priceBookItemId: string; quantity: number; note?: string }> = [];
  if (Array.isArray(parsed.lines)) {
    for (const row of parsed.lines) {
      if (!row || typeof row !== "object") continue;
      const rec = row as Record<string, unknown>;
      const priceBookItemId = text(rec.priceBookItemId).trim();
      const quantity =
        typeof rec.quantity === "number" && Number.isFinite(rec.quantity)
          ? Math.max(1, Math.round(rec.quantity))
          : 1;
      if (!priceBookItemId) continue;
      lines.push({
        priceBookItemId,
        quantity,
        note: text(rec.note) || undefined,
      });
    }
  }
  const unmatched = Array.isArray(parsed.unmatched)
    ? parsed.unmatched.filter((item): item is string => typeof item === "string" && item.trim().length > 0)
    : [];
  return { lines, unmatched };
}

export async function createDraftQuoteForJob(
  sb: FlowSupabase,
  ctx: FlowContext,
  jobId: string,
): Promise<DraftQuoteResult> {
  const orgId = sessionOrgId(ctx, { jobId });
  const jobRes = await sb
    .from("jobs")
    .select("id, title, service, customer_id, site_id, notes, visit_notes")
    .eq("organization_id", orgId)
    .eq("id", jobId)
    .maybeSingle();
  if (jobRes.error) return { ok: false, reason: jobRes.error.message };
  if (!jobRes.data) return { ok: false, reason: "Job not found." };
  const job = jobRes.data as Record<string, unknown>;

  const staffRes = await sb
    .from("job_staff")
    .select("internal_notes, visit_notes, diagnose_notes")
    .eq("organization_id", orgId)
    .eq("job_id", jobId)
    .maybeSingle();

  const customerId = text(job.customer_id);
  const siteId = text(job.site_id);
  if (!customerId) return { ok: false, reason: "That job has no customer." };

  const bookLoad = await loadOrgPriceBookItems(sb as never, orgId);
  if (!bookLoad.ok) return { ok: false, reason: bookLoad.reason };
  const book = new Map(bookLoad.items.map((item) => [item.id, item]));

  const staff = (staffRes.data ?? {}) as Record<string, unknown>;
  const notes = [
    text(job.notes),
    text(job.visit_notes),
    text(staff.internal_notes),
    text(staff.visit_notes),
    text(staff.diagnose_notes),
  ]
    .filter(Boolean)
    .join("\n");

  const picked = await pickPriceBookLines({
    jobTitle: text(job.title) || text(job.service) || "Job",
    notes,
    book: bookLoad.items,
  });

  const services: QuoteService[] = [];
  const unmatched = [...picked.unmatched];
  for (const draft of picked.lines) {
    const item = book.get(draft.priceBookItemId);
    if (!item || item.archived) {
      unmatched.push(draft.note || draft.priceBookItemId);
      continue;
    }
    services.push(lineFromBook(item, draft.quantity, draft.note));
  }
  for (const name of unmatched) {
    services.push({
      id: createServiceId(),
      name,
      description: "Not in the price book — no price.",
      quantity: 1,
      unitCents: 0,
      scheduleNote: "",
      priceBookItemId: null,
      itemType: "other",
      optional: false,
      tier: null,
    });
  }

  const settingsRes = await sb
    .from("organizations")
    .select("settings")
    .eq("id", orgId)
    .maybeSingle();
  const settings = ((settingsRes.data as Record<string, unknown> | null)?.settings ??
    {}) as Record<string, unknown>;
  const terms =
    typeof settings.quoteTerms === "string" && settings.quoteTerms.trim()
      ? settings.quoteTerms
      : DEFAULT_TERMS;

  const now = new Date().toISOString();
  let number = await nextQuoteNumber(sb, orgId);
  const quote: Quote = {
    id: createQuoteId(),
    number,
    kind: "quote",
    jobId: null,
    parentQuoteId: null,
    changeOrderNumber: null,
    customerId,
    siteId,
    status: "draft",
    title: text(job.title) || text(job.service) || "Draft quote",
    services,
    customerMessage: "",
    privateNotes: `Flow draft from job ${jobId}.`,
    terms,
    validUntil: addDaysIso(30),
    depositCents: 0,
    taxRateBps: 875,
    sentVia: null,
    convertedJobId: null,
    sentAt: null,
    acceptedAt: null,
    declinedAt: null,
    approvedVia: null,
    approvedByUserId: null,
    approvedMethod: null,
    approvedByName: null,
    approvalNote: null,
    activity: [{ id: createEntityId("act"), at: now, label: "Created by Flow" }],
    customFieldValues: {},
    createdAt: now,
    updatedAt: now,
  };

  const insertOnce = async (n: number) => {
    quote.number = n;
    return sb.from("quotes").insert(quoteToRow(quote, orgId)).select("id").maybeSingle();
  };

  let inserted = await insertOnce(number);
  if (inserted.error && /duplicate|unique/i.test(inserted.error.message)) {
    number = (await nextQuoteNumber(sb, orgId)) + 1;
    inserted = await insertOnce(number);
  }
  if (inserted.error || !inserted.data) {
    return { ok: false, reason: inserted.error?.message || "Could not save the draft quote." };
  }

  const staffPatch = quoteStaffToRow(quote, orgId);
  delete staffPatch.quote_id;
  delete staffPatch.organization_id;
  await sb
    .from("quote_staff")
    .update(staffPatch)
    .eq("quote_id", quote.id)
    .eq("organization_id", orgId);

  const unpricedCount = services.filter((line) => !line.priceBookItemId).length;
  const totalCents = quoteTotalCents(quote);
  const pricedLines = services.length;
  const message = `Done: Q-${quote.number}, ${formatMoney(totalCents)}, ${pricedLines} line${pricedLines === 1 ? "" : "s"}${unpricedCount ? ` (${unpricedCount} unpriced)` : ""}. Open it? /quotes/${quote.id}`;

  return {
    ok: true,
    quoteId: quote.id,
    number: quote.number,
    totalCents,
    lineCount: pricedLines,
    unpricedCount,
    message,
  };
}
