"use client";

import { createEntityId } from "@/lib/ids";
import { getWorkspaceState } from "@/lib/workspace/store";
import type {
  BackofficeProposal,
  BackofficeProposalStatus,
  BackofficeProposalType,
  BackofficeSkill,
} from "@/lib/backoffice/types";

export const BACKOFFICE_STORAGE_KEY = "proflow.backoffice.proposals.v1";
export const BACKOFFICE_CHANGE_EVENT = "proflow-backoffice-proposals-change";

const MAX_ENTRIES = 400;

type StoreState = {
  proposals: BackofficeProposal[];
  updatedAt: string | null;
};

const EMPTY: StoreState = { proposals: [], updatedAt: null };
const SERVER_SNAPSHOT: BackofficeProposal[] = [];

let memoryState: StoreState = EMPTY;
let hydrated = false;

function emitChange() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(BACKOFFICE_CHANGE_EVENT));
}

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

function ensureHydrated(): StoreState {
  if (typeof window === "undefined") return EMPTY;
  if (!hydrated) {
    memoryState = readFromStorage();
    hydrated = true;
  }
  return memoryState;
}

function writeRaw(state: StoreState): StoreState {
  memoryState = state;
  hydrated = true;
  if (typeof window === "undefined") return state;
  window.localStorage.setItem(BACKOFFICE_STORAGE_KEY, JSON.stringify(state));
  emitChange();
  return state;
}

function currentOrgId(): string | null {
  if (typeof window === "undefined") return null;
  return getWorkspaceState().orgId;
}

export function getBackofficeProposals(): BackofficeProposal[] {
  return ensureHydrated().proposals;
}

export function getServerBackofficeProposals(): BackofficeProposal[] {
  return SERVER_SNAPSHOT;
}

export function subscribeBackofficeProposals(onChange: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  ensureHydrated();
  const onStorage = (event: StorageEvent) => {
    if (event.key && event.key !== BACKOFFICE_STORAGE_KEY) return;
    memoryState = readFromStorage();
    hydrated = true;
    onChange();
  };
  window.addEventListener(BACKOFFICE_CHANGE_EVENT, onChange);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(BACKOFFICE_CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onStorage);
  };
}

export function getBackofficeProposalById(
  id: string,
): BackofficeProposal | null {
  return ensureHydrated().proposals.find((p) => p.id === id) ?? null;
}

/** Org-scoped pending proposals (tenant isolation). */
export function listPendingProposals(
  opts?: { skill?: BackofficeSkill; type?: BackofficeProposalType },
): BackofficeProposal[] {
  const orgId = currentOrgId();
  return ensureHydrated()
    .proposals.filter((p) => {
      if (p.status !== "pending") return false;
      if (orgId && p.orgId && p.orgId !== orgId) return false;
      if (!orgId && p.orgId) return false;
      if (opts?.skill && p.skill !== opts.skill) return false;
      if (opts?.type && p.type !== opts.type) return false;
      return true;
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function upsertBackofficeProposal(
  proposal: BackofficeProposal,
): BackofficeProposal {
  const current = ensureHydrated();
  const proposals = [
    proposal,
    ...current.proposals.filter((p) => p.id !== proposal.id),
  ].slice(0, MAX_ENTRIES);
  writeRaw({ proposals, updatedAt: new Date().toISOString() });
  return proposal;
}

export function patchBackofficeProposal(
  id: string,
  patch: Partial<BackofficeProposal>,
): BackofficeProposal | null {
  const current = ensureHydrated();
  const existing = current.proposals.find((p) => p.id === id);
  if (!existing) return null;
  const orgId = currentOrgId();
  if (orgId && existing.orgId && existing.orgId !== orgId) return null;
  const next = { ...existing, ...patch, id: existing.id };
  const proposals = current.proposals.map((p) => (p.id === id ? next : p));
  writeRaw({ proposals, updatedAt: new Date().toISOString() });
  return next;
}

export function createProposalId(): string {
  return createEntityId("boprop");
}

export type CreateProposalInput = {
  skill: BackofficeSkill;
  type: BackofficeProposalType;
  fingerprint: string;
  payload: Record<string, unknown>;
  reason: string;
  confidence?: number;
  sourceFlowEventId?: string | null;
  entityType?: string | null;
  entityId?: string | null;
};

/**
 * Insert pending proposal if fingerprint not already pending for this org.
 * Returns existing pending match when present (idempotent sync).
 */
export function ensurePendingProposal(
  input: CreateProposalInput,
): { proposal: BackofficeProposal; created: boolean } {
  const orgId = currentOrgId();
  const existing = ensureHydrated().proposals.find(
    (p) =>
      p.status === "pending" &&
      p.fingerprint === input.fingerprint &&
      ((orgId && p.orgId === orgId) || (!orgId && !p.orgId)),
  );
  if (existing) return { proposal: existing, created: false };

  const proposal: BackofficeProposal = {
    id: createProposalId(),
    orgId,
    skill: input.skill,
    type: input.type,
    status: "pending",
    fingerprint: input.fingerprint,
    payload: input.payload,
    reason: input.reason.trim(),
    confidence: input.confidence ?? 0.7,
    sourceFlowEventId: input.sourceFlowEventId ?? null,
    entityType: input.entityType ?? null,
    entityId: input.entityId ?? null,
    createdAt: new Date().toISOString(),
    decidedAt: null,
    decidedBy: null,
    decisionNote: null,
  };
  upsertBackofficeProposal(proposal);
  return { proposal, created: true };
}

export function setProposalStatus(
  id: string,
  status: BackofficeProposalStatus,
  opts?: { decidedBy?: string; note?: string },
): BackofficeProposal | null {
  return patchBackofficeProposal(id, {
    status,
    decidedAt: new Date().toISOString(),
    decidedBy: opts?.decidedBy ?? "Office",
    decisionNote: opts?.note ?? null,
  });
}
