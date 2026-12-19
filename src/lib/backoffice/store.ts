"use client";

import type { RealtimeChannel, SupabaseClient } from "@supabase/supabase-js";
import { createEntityId } from "@/lib/ids";
import { isOfficeOrAbove } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { getWorkspaceState, subscribeWorkspace } from "@/lib/workspace/store";
import type {
  BackofficeProposal,
  BackofficeProposalSource,
  BackofficeProposalStatus,
  BackofficeProposalType,
  BackofficeSkill,
} from "@/lib/backoffice/types";

/**
 * Backoffice proposal store.
 *
 * - **remote** (signed-in org + Supabase configured): Postgres
 *   `backoffice_proposals` is the source of truth. Reads come from an
 *   in-memory cache hydrated from Postgres and kept live via org-scoped
 *   Realtime; writes go to Postgres first and update the cache from the
 *   returned row.
 * - **local** (no session / Supabase not configured): DEMO ONLY. Proposals
 *   live in this browser's localStorage and are not shared with anyone.
 */

/** Legacy / demo-only localStorage key. Cleared once an org goes remote. */
export const BACKOFFICE_STORAGE_KEY = "proflow.backoffice.proposals.v1";
export const BACKOFFICE_CHANGE_EVENT = "proflow-backoffice-proposals-change";

const MAX_ENTRIES = 400;
const TABLE = "backoffice_proposals";

export type BackofficeStoreMode = "remote" | "local";

type StoreState = {
  proposals: BackofficeProposal[];
  updatedAt: string | null;
};

type ProposalRow = {
  id: string;
  organization_id: string;
  skill: string;
  type: string;
  status: string;
  fingerprint: string;
  payload: Record<string, unknown> | null;
  reason: string;
  confidence: number | string;
  source: string;
  source_flow_event_id: string | null;
  entity_type: string | null;
  entity_id: string | null;
  created_at: string;
  decided_at: string | null;
  decided_by: string | null;
  decision_note: string | null;
  ai_run_id?: string | null;
  reject_reason?: string | null;
  original_payload?: Record<string, unknown> | null;
};

const EMPTY: StoreState = { proposals: [], updatedAt: null };
const SERVER_SNAPSHOT: BackofficeProposal[] = [];

let memoryState: StoreState = EMPTY;
/** Which source memoryState currently reflects: "local" or an org id. */
let loadedFor: string | null = null;
let hydratePromise: Promise<void> | null = null;
let realtimeChannel: RealtimeChannel | null = null;
let supabaseRef: SupabaseClient | null = null;

function client(): SupabaseClient {
  if (!supabaseRef) supabaseRef = createClient();
  return supabaseRef;
}

function emitChange() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(BACKOFFICE_CHANGE_EVENT));
}

function currentOrgId(): string | null {
  if (typeof window === "undefined") return null;
  return getWorkspaceState().orgId;
}

export function getBackofficeStoreMode(): BackofficeStoreMode {
  if (typeof window === "undefined") return "local";
  const ws = getWorkspaceState();
  return ws.orgId && !ws.portalOnly && isSupabaseConfigured()
    ? "remote"
    : "local";
}

function rowToProposal(row: ProposalRow): BackofficeProposal {
  return {
    id: row.id,
    orgId: row.organization_id,
    skill: row.skill as BackofficeSkill,
    type: row.type as BackofficeProposalType,
    status: row.status as BackofficeProposalStatus,
    fingerprint: row.fingerprint,
    payload: row.payload ?? {},
    reason: row.reason ?? "",
    shortReason:
      typeof row.payload?.shortReason === "string"
        ? row.payload.shortReason
        : undefined,
    confidence: Number(row.confidence),
    source: (row.source ?? "app") as BackofficeProposalSource,
    sourceFlowEventId: row.source_flow_event_id,
    entityType: row.entity_type,
    entityId: row.entity_id,
    createdAt: row.created_at,
    decidedAt: row.decided_at,
    decidedBy: row.decided_by,
    decisionNote: row.decision_note,
    aiRunId: row.ai_run_id ?? null,
    rejectReason: row.reject_reason ?? null,
    originalPayload: row.original_payload ?? null,
  };
}

function proposalToRow(p: BackofficeProposal, orgId: string): ProposalRow {
  return {
    id: p.id,
    organization_id: orgId,
    skill: p.skill,
    type: p.type,
    status: p.status,
    fingerprint: p.fingerprint,
    payload: p.shortReason
      ? { ...p.payload, shortReason: p.shortReason }
      : p.payload,
    reason: p.reason,
    confidence: p.confidence,
    source: p.source,
    source_flow_event_id: p.sourceFlowEventId,
    entity_type: p.entityType,
    entity_id: p.entityId,
    created_at: p.createdAt,
    decided_at: p.decidedAt,
    decided_by: p.decidedBy,
    decision_note: p.decisionNote,
    ai_run_id: p.aiRunId ?? null,
    reject_reason: p.rejectReason ?? null,
    original_payload: p.originalPayload ?? null,
  };
}

// --- local (demo) persistence ------------------------------------------------

function readFromStorage(): StoreState {
  if (typeof window === "undefined") return EMPTY;
  try {
    const raw = window.localStorage.getItem(BACKOFFICE_STORAGE_KEY);
    if (!raw) return EMPTY;
    const parsed = JSON.parse(raw) as Partial<StoreState>;
    const proposals = Array.isArray(parsed.proposals)
      ? (parsed.proposals as BackofficeProposal[])
      : [];
    return {
      proposals,
      updatedAt:
        typeof parsed.updatedAt === "string" ? parsed.updatedAt : null,
    };
  } catch {
    return EMPTY;
  }
}

function setMemory(proposals: BackofficeProposal[]) {
  memoryState = {
    proposals: proposals.slice(0, MAX_ENTRIES),
    updatedAt: new Date().toISOString(),
  };
  if (loadedFor === "local" && typeof window !== "undefined") {
    window.localStorage.setItem(
      BACKOFFICE_STORAGE_KEY,
      JSON.stringify(memoryState),
    );
  }
  emitChange();
}

function mergeIntoMemory(proposal: BackofficeProposal) {
  setMemory([
    proposal,
    ...memoryState.proposals.filter((p) => p.id !== proposal.id),
  ]);
}

// --- hydration ---------------------------------------------------------------

function detachRealtime() {
  if (realtimeChannel) {
    void client().removeChannel(realtimeChannel);
    realtimeChannel = null;
  }
}

function attachRealtime(orgId: string) {
  detachRealtime();
  realtimeChannel = client()
    .channel(`backoffice-proposals-org-${orgId}`)
    .on(
      "postgres_changes",
      {
        event: "*",
        schema: "public",
        table: TABLE,
        filter: `organization_id=eq.${orgId}`,
      },
      (payload) => {
        if (loadedFor !== orgId) return;
        if (payload.eventType === "DELETE") {
          const oldRow = payload.old as { id?: string };
          if (!oldRow?.id) return;
          setMemory(memoryState.proposals.filter((p) => p.id !== oldRow.id));
          return;
        }
        const row = payload.new as ProposalRow;
        if (!row?.id) return;
        mergeIntoMemory(rowToProposal(row));
      },
    )
    .subscribe();
}

async function loadRemote(orgId: string): Promise<void> {
  const { data, error } = await client()
    .from(TABLE)
    .select("*")
    .eq("organization_id", orgId)
    .eq("status", "pending")
    .order("created_at", { ascending: false })
    .limit(MAX_ENTRIES);
  if (error) throw error;
  if (loadedFor !== orgId) return;
  setMemory((data as ProposalRow[]).map(rowToProposal));
}

/**
 * Point the cache at the current source (local demo or the signed-in org)
 * and, for remote, load pending proposals from Postgres + subscribe.
 * Safe to call repeatedly; resolves once the cache reflects the source.
 */
export function ensureBackofficeHydrated(): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  if (!getWorkspaceState().ready) {
    if (loadedFor !== null || memoryState.proposals.length > 0) {
      detachRealtime();
      loadedFor = null;
      memoryState = EMPTY;
      emitChange();
    }
    return Promise.resolve();
  }

  if (getBackofficeStoreMode() === "local") {
    if (loadedFor !== "local") {
      detachRealtime();
      loadedFor = "local";
      memoryState = readFromStorage();
      emitChange();
    }
    return Promise.resolve();
  }

  const orgId = currentOrgId()!;
  if (loadedFor === orgId) return hydratePromise ?? Promise.resolve();

  loadedFor = orgId;
  memoryState = EMPTY;
  // Org sessions never use localStorage as source of truth. Proposals there
  // were per-browser heuristic output that the parts sync regenerates.
  window.localStorage.removeItem(BACKOFFICE_STORAGE_KEY);
  emitChange();
  attachRealtime(orgId);

  const promise = loadRemote(orgId)
    .catch((err) => {
      console.error("[backoffice] load proposals failed", err);
    })
    .finally(() => {
      if (hydratePromise === promise) hydratePromise = null;
    });
  hydratePromise = promise;
  return promise;
}

// --- reads -------------------------------------------------------------------

export function getBackofficeProposals(): BackofficeProposal[] {
  if (typeof window !== "undefined" && !getWorkspaceState().ready) {
    return SERVER_SNAPSHOT;
  }
  return memoryState.proposals;
}

export function getServerBackofficeProposals(): BackofficeProposal[] {
  return SERVER_SNAPSHOT;
}

export function subscribeBackofficeProposals(onChange: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  void ensureBackofficeHydrated();
  const onStorage = (event: StorageEvent) => {
    if (loadedFor !== "local") return;
    if (event.key && event.key !== BACKOFFICE_STORAGE_KEY) return;
    memoryState = readFromStorage();
    onChange();
  };
  // Re-point the cache when the session's org arrives or changes.
  const unsubscribeWorkspace = subscribeWorkspace(() => {
    void ensureBackofficeHydrated();
  });
  window.addEventListener(BACKOFFICE_CHANGE_EVENT, onChange);
  window.addEventListener("storage", onStorage);
  return () => {
    unsubscribeWorkspace();
    window.removeEventListener(BACKOFFICE_CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onStorage);
  };
}

export function getBackofficeProposalById(
  id: string,
): BackofficeProposal | null {
  return getBackofficeProposals().find((p) => p.id === id) ?? null;
}

function belongsToCurrentSource(p: BackofficeProposal): boolean {
  const orgId = currentOrgId();
  if (orgId) return p.orgId === orgId;
  return !p.orgId;
}

/** Org-scoped pending proposals (tenant isolation). */
export function listPendingProposals(
  opts?: { skill?: BackofficeSkill; type?: BackofficeProposalType },
): BackofficeProposal[] {
  return getBackofficeProposals()
    .filter((p) => {
      if (p.status !== "pending") return false;
      if (!belongsToCurrentSource(p)) return false;
      if (opts?.skill && p.skill !== opts.skill) return false;
      if (opts?.type && p.type !== opts.type) return false;
      return true;
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

// --- writes ------------------------------------------------------------------

export function createProposalId(): string {
  return createEntityId("boprop");
}

export type CreateProposalInput = {
  skill: BackofficeSkill;
  type: BackofficeProposalType;
  fingerprint: string;
  payload: Record<string, unknown>;
  reason: string;
  shortReason?: string;
  confidence?: number;
  sourceFlowEventId?: string | null;
  entityType?: string | null;
  entityId?: string | null;
};

export type EnsurePendingResult =
  | { proposal: BackofficeProposal; created: boolean }
  | null;

/**
 * Statuses that block re-proposing the same fingerprint.
 * Matches the worker (`workers/lib/proposals.js`) and AI propose path:
 * pending / confirmed / rejected never re-propose; expired / superseded do.
 *
 * Without confirmed/rejected in this set, confirm → inventory sync would
 * insert a fresh pending row for the same transfer (unique index only
 * covers status='pending').
 */
const BLOCKING_STATUSES: BackofficeProposalStatus[] = [
  "pending",
  "confirmed",
  "rejected",
];

/**
 * Insert pending proposal if fingerprint is not already pending, confirmed,
 * or rejected for this org. Returns existing pending match when present
 * (idempotent sync). Returns null when blocked by a prior confirm/reject
 * (or when the user may not create proposals / Postgres refuses the write).
 *
 * Remote: `created` is true only when this call's INSERT landed — a
 * concurrent creator (other browser / worker) yields the existing pending
 * row with created=false.
 */
export async function ensurePendingProposal(
  input: CreateProposalInput,
): Promise<EnsurePendingResult> {
  await ensureBackofficeHydrated();
  const orgId = currentOrgId();
  const existing = memoryState.proposals.find(
    (p) =>
      BLOCKING_STATUSES.includes(p.status) &&
      p.fingerprint === input.fingerprint &&
      belongsToCurrentSource(p),
  );
  if (existing) {
    // Confirmed/rejected settle the fingerprint — do not spawn another propose.
    if (existing.status !== "pending") return null;
    return { proposal: existing, created: false };
  }

  const proposal: BackofficeProposal = {
    id: createProposalId(),
    orgId,
    skill: input.skill,
    type: input.type,
    status: "pending",
    fingerprint: input.fingerprint,
    payload: input.shortReason
      ? { ...input.payload, shortReason: input.shortReason.trim() }
      : input.payload,
    reason: input.reason.trim(),
    shortReason: input.shortReason?.trim() || undefined,
    confidence: input.confidence ?? 0.7,
    source: "app",
    sourceFlowEventId: input.sourceFlowEventId ?? null,
    entityType: input.entityType ?? null,
    entityId: input.entityId ?? null,
    createdAt: new Date().toISOString(),
    decidedAt: null,
    decidedBy: null,
    decisionNote: null,
  };

  if (getBackofficeStoreMode() === "local") {
    mergeIntoMemory(proposal);
    return { proposal, created: true };
  }

  if (!isOfficeOrAbove(getWorkspaceState().membershipRole)) return null;

  // Hydration only caches pending rows; confirmed/rejected live in Postgres
  // but may be missing from memory after a reload. Check before INSERT —
  // the partial unique index only covers status='pending'.
  const { data: blocker } = await client()
    .from(TABLE)
    .select("*")
    .eq("organization_id", orgId!)
    .eq("fingerprint", input.fingerprint)
    .in("status", BLOCKING_STATUSES)
    .maybeSingle();
  if (blocker) {
    if (blocker.status !== "pending") return null;
    const p = rowToProposal(blocker as ProposalRow);
    mergeIntoMemory(p);
    return { proposal: p, created: false };
  }

  const { data, error } = await client()
    .from(TABLE)
    .insert(proposalToRow(proposal, orgId!))
    .select("*")
    .single();

  if (error) {
    // 23505 = another browser / the worker created this pending fingerprint.
    if (error.code === "23505") {
      const { data: winner } = await client()
        .from(TABLE)
        .select("*")
        .eq("organization_id", orgId!)
        .eq("fingerprint", input.fingerprint)
        .eq("status", "pending")
        .maybeSingle();
      if (winner) {
        const p = rowToProposal(winner as ProposalRow);
        mergeIntoMemory(p);
        return { proposal: p, created: false };
      }
    }
    console.error("[backoffice] insert proposal failed", error);
    return null;
  }

  const saved = rowToProposal(data as ProposalRow);
  mergeIntoMemory(saved);
  return { proposal: saved, created: true };
}

/**
 * Patch a proposal. `expectStatus` makes the write conditional (claim
 * semantics): remote returns null if the row is no longer in that status,
 * e.g. another office user already confirmed it.
 */
export async function patchBackofficeProposal(
  id: string,
  patch: Partial<
    Pick<
      BackofficeProposal,
      | "status"
      | "decidedAt"
      | "decidedBy"
      | "decisionNote"
      | "entityType"
      | "entityId"
      | "payload"
      | "confidence"
      | "reason"
      | "shortReason"
      | "aiRunId"
      | "originalPayload"
    >
  >,
  opts?: { expectStatus?: BackofficeProposalStatus },
): Promise<BackofficeProposal | null> {
  await ensureBackofficeHydrated();
  const existing = getBackofficeProposalById(id);

  if (getBackofficeStoreMode() === "local") {
    if (!existing || !belongsToCurrentSource(existing)) return null;
    if (opts?.expectStatus && existing.status !== opts.expectStatus) {
      return null;
    }
    const next = { ...existing, ...patch, id: existing.id };
    mergeIntoMemory(next);
    return next;
  }

  const orgId = currentOrgId()!;
  const row: Partial<ProposalRow> = {};
  if (patch.status !== undefined) row.status = patch.status;
  if (patch.decidedAt !== undefined) row.decided_at = patch.decidedAt;
  if (patch.decidedBy !== undefined) row.decided_by = patch.decidedBy;
  if (patch.decisionNote !== undefined) row.decision_note = patch.decisionNote;
  if (patch.entityType !== undefined) row.entity_type = patch.entityType;
  if (patch.entityId !== undefined) row.entity_id = patch.entityId;
  if (patch.payload !== undefined) row.payload = patch.payload;
  if (patch.shortReason !== undefined) {
    row.payload = {
      ...(row.payload ?? existing?.payload ?? {}),
      shortReason: patch.shortReason,
    };
  }
  if (patch.confidence !== undefined) row.confidence = patch.confidence;
  if (patch.reason !== undefined) row.reason = patch.reason;
  if (patch.aiRunId !== undefined) row.ai_run_id = patch.aiRunId;
  if (patch.originalPayload !== undefined) {
    row.original_payload = patch.originalPayload;
  }

  let query = client()
    .from(TABLE)
    .update(row)
    .eq("id", id)
    .eq("organization_id", orgId);
  if (opts?.expectStatus) query = query.eq("status", opts.expectStatus);

  const { data, error } = await query.select("*").maybeSingle();
  if (error) {
    console.error("[backoffice] update proposal failed", error);
    return null;
  }
  if (!data) {
    // Lost the claim (or RLS hid the row) — refresh this row in the cache.
    const { data: fresh } = await client()
      .from(TABLE)
      .select("*")
      .eq("id", id)
      .eq("organization_id", orgId)
      .maybeSingle();
    if (fresh) mergeIntoMemory(rowToProposal(fresh as ProposalRow));
    return null;
  }
  const saved = rowToProposal(data as ProposalRow);
  mergeIntoMemory(saved);
  return saved;
}

/**
 * Decide a pending proposal. Conditional on status still being pending,
 * so two office users can't both confirm the same proposal.
 */
export function setProposalStatus(
  id: string,
  status: BackofficeProposalStatus,
  opts?: { decidedBy?: string; note?: string },
): Promise<BackofficeProposal | null> {
  return patchBackofficeProposal(
    id,
    {
      status,
      decidedAt: new Date().toISOString(),
      decidedBy: opts?.decidedBy ?? "Office",
      decisionNote: opts?.note ?? null,
    },
    { expectStatus: "pending" },
  );
}
