/**
 * #8 Customer memory — short read-only summary for the job card.
 * Cached per customer; regenerated when source fingerprint changes.
 * Uses F6 equipment when present. No propose→confirm (display only).
 */

import { createHash } from "crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isOpenAiConfigured } from "@/lib/ai/env";
import { runAi } from "@/lib/ai/run";
import {
  CUSTOMER_MEMORY_FEATURE,
  CUSTOMER_MEMORY_FORCE_COOLDOWN_MS,
  CUSTOMER_MEMORY_PROMPT_VERSION,
} from "@/lib/ai/customer-memory-types";
import { createEntityId } from "@/lib/ids";
import { isFieldTech, type MembershipRole } from "@/lib/permissions";
import { createAdminClient } from "@/lib/supabase/admin";
import { readTable } from "@/lib/workspace/price-free";

export {
  CUSTOMER_MEMORY_FEATURE,
  CUSTOMER_MEMORY_FORCE_COOLDOWN_MS,
  CUSTOMER_MEMORY_PROMPT_VERSION,
} from "@/lib/ai/customer-memory-types";
export type { CustomerMemorySummary } from "@/lib/ai/customer-memory-types";

const MAX_RECENT_VISITS = 5;
const MAX_EQUIPMENT = 12;
const MAX_NOTES = 8;
const MAX_SITES = 6;

export type CustomerMemoryVisit = {
  date: string;
  service: string;
  title: string;
  visitNotes: string;
  customerReportNotes: string;
  status: string;
};

export type CustomerMemoryEquipment = {
  kind: string;
  manufacturer: string;
  model: string;
  serial: string;
  locationNote: string;
  siteId: string | null;
};

export type CustomerMemoryNote = {
  body: string;
  scope: string;
};

export type CustomerMemorySite = {
  label: string;
  lockedGate: boolean;
  dogOnSite: boolean;
  accessNotes: string;
};

export type CustomerMemoryContext = {
  customerId: string;
  customerName: string;
  customerType: string;
  tags: string[];
  unpaidCents: number;
  lastVisitAt: string | null;
  sites: CustomerMemorySite[];
  notes: CustomerMemoryNote[];
  equipment: CustomerMemoryEquipment[];
  recentVisits: CustomerMemoryVisit[];
};

export type CustomerMemoryResult =
  | {
      ok: true;
      summary: string;
      lines: string[];
      cached: boolean;
      empty: boolean;
      /** True when force regen was ignored due to cooldown. */
      throttled?: boolean;
      aiRunId: string | null;
      model: string | null;
      generatedAt: string;
      fingerprint: string;
    }
  | { ok: false; reason: string; aiRunId: string | null };

const MEMORY_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    lines: {
      type: "array",
      items: { type: "string" },
      minItems: 1,
      maxItems: 5,
    },
  },
  required: ["lines"],
} as const;

function moneyUsd(cents: number): string {
  return `$${(Math.max(0, cents) / 100).toFixed(2)}`;
}

function str(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function bool(value: unknown): boolean {
  return value === true;
}

function siteLabel(row: Record<string, unknown>): string {
  const name = str(row.name);
  const line1 = str(row.line1);
  const city = str(row.city);
  if (name) return name;
  if (line1 && city) return `${line1}, ${city}`;
  return line1 || city || "Site";
}

/**
 * Stable fingerprint of the facts we feed the model. Same facts → cache hit.
 * Includes prompt version so prompt bumps force regen.
 */
export function fingerprintCustomerMemory(
  ctx: CustomerMemoryContext,
  promptVersion = CUSTOMER_MEMORY_PROMPT_VERSION,
): string {
  const payload = {
    v: promptVersion,
    customerId: ctx.customerId,
    name: ctx.customerName,
    type: ctx.customerType,
    tags: [...ctx.tags].sort(),
    unpaidCents: ctx.unpaidCents,
    lastVisitAt: ctx.lastVisitAt,
    sites: ctx.sites.map((s) => ({
      label: s.label,
      lockedGate: s.lockedGate,
      dogOnSite: s.dogOnSite,
      accessNotes: s.accessNotes,
    })),
    notes: ctx.notes.map((n) => ({ body: n.body, scope: n.scope })),
    equipment: ctx.equipment.map((e) => ({
      kind: e.kind,
      manufacturer: e.manufacturer,
      model: e.model,
      serial: e.serial,
      locationNote: e.locationNote,
      siteId: e.siteId,
    })),
    visits: ctx.recentVisits.map((v) => ({
      date: v.date,
      service: v.service,
      title: v.title,
      visitNotes: v.visitNotes,
      customerReportNotes: v.customerReportNotes,
      status: v.status,
    })),
  };
  return createHash("sha256").update(JSON.stringify(payload)).digest("hex").slice(0, 40);
}

/** True when there is enough signal to bother calling the model. */
export function hasMemorableContext(ctx: CustomerMemoryContext): boolean {
  if (ctx.unpaidCents > 0) return true;
  if (ctx.equipment.length > 0) return true;
  if (ctx.notes.some((n) => n.body.trim())) return true;
  if (
    ctx.sites.some(
      (s) => s.lockedGate || s.dogOnSite || s.accessNotes.trim(),
    )
  ) {
    return true;
  }
  if (
    ctx.recentVisits.some(
      (v) =>
        v.visitNotes.trim() ||
        v.customerReportNotes.trim() ||
        v.service.trim() ||
        v.title.trim(),
    )
  ) {
    return true;
  }
  return false;
}

export async function loadCustomerMemoryContext(
  sb: SupabaseClient,
  organizationId: string,
  customerId: string,
  role: MembershipRole | null = null,
): Promise<CustomerMemoryContext | null> {
  const orgId = organizationId.trim();
  const cusId = customerId.trim();
  if (!orgId || !cusId) return null;

  const { data: customer, error: cusErr } = await sb
    .from(readTable("customers", role))
    .select("*")
    .eq("organization_id", orgId)
    .eq("id", cusId)
    .maybeSingle();
  if (cusErr || !customer) return null;
  const { data: customerStaff } = await sb
    .from("customer_staff")
    .select("tags")
    .eq("organization_id", orgId)
    .eq("customer_id", cusId)
    .maybeSingle();

  const company = str(customer.company_name);
  const first = str(customer.first_name);
  const last = str(customer.last_name);
  const person = [first, last].filter(Boolean).join(" ").trim();
  const customerName = company || person || "Customer";

  const [sitesRes, notesRes, equipmentRes, jobsRes] = await Promise.all([
    sb
      .from("sites")
      .select(
        "id, name, line1, city, locked_gate, dog_on_site",
      )
      .eq("organization_id", orgId)
      .eq("customer_id", cusId)
      .order("sort_index", { ascending: true })
      .limit(MAX_SITES),
    sb
      .from("customer_notes")
      .select("body, scope")
      .eq("organization_id", orgId)
      .eq("customer_id", cusId)
      .order("created_at", { ascending: false })
      .limit(MAX_NOTES),
    sb
      .from("equipment")
      .select(
        "kind, manufacturer, model, serial, location_note, site_id, archived",
      )
      .eq("organization_id", orgId)
      .eq("customer_id", cusId)
      .eq("archived", false)
      .limit(MAX_EQUIPMENT),
    sb
      .from(readTable("jobs", role))
      .select(
        "id, date, service, title, customer_report_notes, status, completed_at",
      )
      .eq("organization_id", orgId)
      .eq("customer_id", cusId)
      .in("status", ["done", "in_progress", "paused", "en_route", "scheduled"])
      .order("date", { ascending: false })
      .limit(MAX_RECENT_VISITS + 4),
  ]);

  // Equipment table may not be applied yet — soft-empty.
  if (equipmentRes.error) {
    console.error("[customer_memory] equipment load", equipmentRes.error.message);
  }

  const siteRows = (sitesRes.data ?? []) as Record<string, unknown>[];
  const noteRows = (notesRes.data ?? []) as Record<string, unknown>[];
  const eqRows = ((equipmentRes.data ?? []) as Record<string, unknown>[]).filter(
    (row) => !bool(row.archived),
  );
  const jobRows = (jobsRes.data ?? []) as Record<string, unknown>[];
  const siteIds = siteRows.map((row) => str(row.id)).filter(Boolean);
  const jobIds = jobRows.map((row) => str(row.id)).filter(Boolean);
  const [{ data: siteStaffRows }, { data: jobStaffRows }] = await Promise.all([
    siteIds.length
      ? sb
          .from("site_staff")
          .select("site_id, access_notes")
          .eq("organization_id", orgId)
          .in("site_id", siteIds)
      : Promise.resolve({ data: [] }),
    jobIds.length
      ? sb
          .from("job_staff")
          .select("job_id, visit_notes")
          .eq("organization_id", orgId)
          .in("job_id", jobIds)
      : Promise.resolve({ data: [] }),
  ]);
  const accessBySite = new Map<string, string>();
  for (const row of (siteStaffRows ?? []) as Record<string, unknown>[]) {
    accessBySite.set(str(row.site_id), str(row.access_notes));
  }
  const visitNotesByJob = new Map<string, string>();
  for (const row of (jobStaffRows ?? []) as Record<string, unknown>[]) {
    visitNotesByJob.set(str(row.job_id), str(row.visit_notes));
  }

  // Prefer completed visits for history; fill with recent if short.
  const done = jobRows.filter((j) => str(j.status) === "done");
  const others = jobRows.filter((j) => str(j.status) !== "done");
  const picked = [...done, ...others].slice(0, MAX_RECENT_VISITS);

  const tags = Array.isArray(customerStaff?.tags)
    ? (customerStaff.tags as unknown[]).filter(
        (t): t is string => typeof t === "string" && t.trim().length > 0,
      )
    : [];

  return {
    customerId: cusId,
    customerName,
    customerType: str(customer.customer_type) || "residential",
    tags,
    unpaidCents:
      typeof customer.unpaid_cents === "number" &&
      Number.isFinite(customer.unpaid_cents)
        ? Math.max(0, Math.round(customer.unpaid_cents))
        : 0,
    lastVisitAt:
      typeof customer.last_visit_at === "string" ? customer.last_visit_at : null,
    sites: siteRows.map((row) => ({
      label: siteLabel(row),
      lockedGate: bool(row.locked_gate),
      dogOnSite: bool(row.dog_on_site),
      accessNotes: accessBySite.get(str(row.id)) ?? "",
    })),
    notes: noteRows
      .map((row) => ({
        body: str(row.body),
        scope: str(row.scope) || "customer",
      }))
      .filter((n) => n.body),
    equipment: eqRows.map((row) => ({
      kind: str(row.kind) || "other",
      manufacturer: str(row.manufacturer),
      model: str(row.model),
      serial: str(row.serial),
      locationNote: str(row.location_note),
      siteId: typeof row.site_id === "string" ? row.site_id : null,
    })),
    recentVisits: picked.map((row) => ({
      date: str(row.date),
      service: str(row.service),
      title: str(row.title),
      visitNotes: visitNotesByJob.get(str(row.id)) ?? "",
      customerReportNotes: str(row.customer_report_notes),
      status: str(row.status),
    })),
  };
}

type CacheRow = {
  id: string;
  summary: string;
  source_fingerprint: string;
  prompt_version: string;
  model: string;
  ai_run_id: string | null;
  generated_at: string;
};

/** The office summary can mention an unpaid balance, so techs get their own. */
function cacheTable(role: MembershipRole | null): string {
  return isFieldTech(role) ? "customer_memory_tech" : "customer_memory";
}

async function readCache(
  organizationId: string,
  customerId: string,
  role: MembershipRole | null,
): Promise<CacheRow | null> {
  const admin = createAdminClient();
  if (!admin) return null;
  const { data, error } = await admin
    .from(cacheTable(role))
    .select(
      "id, summary, source_fingerprint, prompt_version, model, ai_run_id, generated_at",
    )
    .eq("organization_id", organizationId)
    .eq("customer_id", customerId)
    .maybeSingle();
  if (error) {
    // Table missing / RLS — soft-fail like ai_runs.
    console.error("[customer_memory] read failed", error.message);
    return null;
  }
  if (!data) return null;
  return data as CacheRow;
}

async function writeCache(opts: {
  organizationId: string;
  customerId: string;
  summary: string;
  fingerprint: string;
  promptVersion: string;
  model: string;
  aiRunId: string | null;
  role: MembershipRole | null;
}): Promise<void> {
  const admin = createAdminClient();
  if (!admin) return;
  const existing = await readCache(opts.organizationId, opts.customerId, opts.role);
  const id = existing?.id ?? createEntityId("cmem");
  const now = new Date().toISOString();
  const { error } = await admin.from(cacheTable(opts.role)).upsert(
    {
      id,
      organization_id: opts.organizationId,
      customer_id: opts.customerId,
      summary: opts.summary,
      source_fingerprint: opts.fingerprint,
      prompt_version: opts.promptVersion,
      model: opts.model,
      ai_run_id: opts.aiRunId,
      generated_at: now,
      updated_at: now,
    },
    { onConflict: "organization_id,customer_id" },
  );
  if (error) {
    console.error("[customer_memory] upsert failed", error.message);
  }
}

function normalizeLines(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((line): line is string => typeof line === "string")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter((line) => line.length > 0)
    .slice(0, 5);
}

function linesToSummary(lines: string[]): string {
  return lines.join("\n");
}

function cachedResultFromRow(
  cached: CacheRow,
  fingerprint: string,
  now: string,
  extra?: { throttled?: boolean },
): Extract<CustomerMemoryResult, { ok: true }> {
  const lines = cached.summary
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean);
  return {
    ok: true,
    summary: cached.summary,
    lines,
    cached: true,
    empty: false,
    throttled: extra?.throttled,
    aiRunId: cached.ai_run_id,
    model: cached.model || null,
    generatedAt: cached.generated_at || now,
    fingerprint,
  };
}

/**
 * Shape site access for the model: only positive flags / non-empty notes.
 * Omitting lockedGate:false avoids “no locked gate” next to a note-sourced code.
 */
export function sitesForPrompt(sites: CustomerMemorySite[]): Array<{
  label: string;
  lockedGate?: true;
  dogOnSite?: true;
  accessNotes?: string;
}> {
  return sites.map((s) => {
    const shaped: {
      label: string;
      lockedGate?: true;
      dogOnSite?: true;
      accessNotes?: string;
    } = { label: s.label };
    if (s.lockedGate) shaped.lockedGate = true;
    if (s.dogOnSite) shaped.dogOnSite = true;
    if (s.accessNotes.trim()) shaped.accessNotes = s.accessNotes.trim();
    return shaped;
  });
}

function ageMs(iso: string, nowMs: number): number | null {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return null;
  return Math.max(0, nowMs - t);
}

/**
 * Generate (or return cached) customer memory summary.
 */
export async function getOrGenerateCustomerMemory(opts: {
  sb: SupabaseClient;
  organizationId: string;
  customerId: string;
  createdBy?: string | null;
  force?: boolean;
  role: MembershipRole | null;
}): Promise<CustomerMemoryResult> {
  const ctx = await loadCustomerMemoryContext(
    opts.sb,
    opts.organizationId,
    opts.customerId,
    opts.role,
  );
  if (!ctx) {
    return { ok: false, reason: "customer_not_found", aiRunId: null };
  }

  const fingerprint = fingerprintCustomerMemory(ctx);
  const nowMs = Date.now();
  const now = new Date(nowMs).toISOString();
  const cached = await readCache(
    opts.organizationId,
    opts.customerId,
    opts.role,
  );

  if (!opts.force) {
    if (
      cached &&
      cached.source_fingerprint === fingerprint &&
      cached.prompt_version === CUSTOMER_MEMORY_PROMPT_VERSION &&
      cached.summary.trim()
    ) {
      return cachedResultFromRow(cached, fingerprint, now);
    }
  } else if (cached?.summary.trim()) {
    // Explicit force + same facts: short cooldown so spam cannot re-burn tokens.
    // Fingerprint/prompt changes still regenerate (same as a normal cache miss).
    const sameFacts =
      cached.source_fingerprint === fingerprint &&
      cached.prompt_version === CUSTOMER_MEMORY_PROMPT_VERSION;
    const age = ageMs(cached.generated_at, nowMs);
    if (
      sameFacts &&
      age !== null &&
      age < CUSTOMER_MEMORY_FORCE_COOLDOWN_MS
    ) {
      return cachedResultFromRow(cached, fingerprint, now, { throttled: true });
    }
  }

  if (!hasMemorableContext(ctx)) {
    const emptyLines = [
      "No visit history, equipment, balance, or access notes to summarize yet.",
    ];
    return {
      ok: true,
      summary: linesToSummary(emptyLines),
      lines: emptyLines,
      cached: false,
      empty: true,
      aiRunId: null,
      model: null,
      generatedAt: now,
      fingerprint,
    };
  }

  if (!isOpenAiConfigured()) {
    return { ok: false, reason: "openai_key_missing", aiRunId: null };
  }

  const system = [
    "You write a brief customer memory card for a field-service / trades tech.",
    "Output 3 to 5 short factual lines (plain text, no markdown, no bullets characters required — just strings).",
    "Cover what matters on site: recent visit history, equipment on file, open balance if any, and access details when present.",
    "Use only the facts provided. Never invent equipment, amounts, codes, pets, or visits.",
    "Only mention a locked gate or dog when those flags appear as true. Never say \"no locked gate\", \"unlocked\", \"no dog\", or similar negatives.",
    "Access codes or entry instructions from notes/visit notes may be mentioned on their own — do not pair them with locked-gate state unless lockedGate is true.",
    "If a section has no data, skip it — do not say \"unknown\".",
    "Keep each line under ~120 characters. No emojis. No greetings.",
  ].join(" ");

  const result = await runAi({
    feature: CUSTOMER_MEMORY_FEATURE,
    promptVersion: CUSTOMER_MEMORY_PROMPT_VERSION,
    organizationId: opts.organizationId,
    entityType: "customer",
    entityId: opts.customerId,
    createdBy: opts.createdBy ?? null,
    requireJson: true,
    temperature: 0.2,
    jsonSchema: {
      name: "customer_memory_summary",
      description: "3–5 line customer memory for the job card",
      schema: MEMORY_SCHEMA as unknown as Record<string, unknown>,
      strict: true,
    },
    messages: [
      { role: "system", content: system },
      {
        role: "user",
        content: JSON.stringify({
          customerName: ctx.customerName,
          customerType: ctx.customerType,
          tags: ctx.tags,
          openBalanceUsd:
            ctx.unpaidCents > 0 ? moneyUsd(ctx.unpaidCents) : null,
          lastVisitAt: ctx.lastVisitAt,
          sites: sitesForPrompt(ctx.sites),
          notes: ctx.notes,
          equipment: ctx.equipment,
          recentVisits: ctx.recentVisits,
        }),
      },
    ],
  });

  if (!result.ok) {
    return { ok: false, reason: result.reason, aiRunId: result.aiRunId };
  }

  const lines = normalizeLines(result.json?.lines);
  if (!lines.length) {
    return {
      ok: false,
      reason: "empty_summary",
      aiRunId: result.aiRunId,
    };
  }

  const summary = linesToSummary(lines);
  await writeCache({
    organizationId: opts.organizationId,
    customerId: opts.customerId,
    summary,
    fingerprint,
    promptVersion: CUSTOMER_MEMORY_PROMPT_VERSION,
    model: result.model,
    aiRunId: result.aiRunId,
    role: opts.role,
  });

  return {
    ok: true,
    summary,
    lines,
    cached: false,
    empty: false,
    aiRunId: result.aiRunId,
    model: result.model,
    generatedAt: now,
    fingerprint,
  };
}
