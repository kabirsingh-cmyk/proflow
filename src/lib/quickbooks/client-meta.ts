"use client";

import { QB_CLIENT_META_KEY } from "@/lib/quickbooks/constants";
import type { QuickBooksConnectionMeta } from "@/lib/quickbooks/types";

export type ClientQuickBooksMeta = QuickBooksConnectionMeta;

const CHANGE_EVENT = "proflow-quickbooks-change";

const EMPTY: ClientQuickBooksMeta = {
  connected: false,
  mode: null,
  realmId: null,
  companyName: null,
  environment: null,
  connectedAt: null,
  lastSyncAt: null,
  lastSyncCustomers: 0,
  lastSyncInvoices: 0,
  configured: false,
  missingEnv: [],
  configuredEnvironment: null,
  legacyEnvAliases: [],
  storage: null,
};

let cachedRaw: string | null = null;
let cachedSnapshot: ClientQuickBooksMeta = EMPTY;

function empty(): ClientQuickBooksMeta {
  return EMPTY;
}

function parse(raw: string | null): ClientQuickBooksMeta {
  if (!raw) return empty();
  try {
    return { ...empty(), ...(JSON.parse(raw) as ClientQuickBooksMeta) };
  } catch {
    return empty();
  }
}

export function readClientQuickBooksMeta(): ClientQuickBooksMeta {
  if (typeof window === "undefined") return empty();
  const raw = window.localStorage.getItem(QB_CLIENT_META_KEY);
  if (raw === cachedRaw) return cachedSnapshot;
  cachedRaw = raw;
  cachedSnapshot = parse(raw);
  return cachedSnapshot;
}

export function writeClientQuickBooksMeta(
  patch: Partial<ClientQuickBooksMeta>,
): ClientQuickBooksMeta {
  const next = { ...readClientQuickBooksMeta(), ...patch };
  const raw = JSON.stringify(next);
  window.localStorage.setItem(QB_CLIENT_META_KEY, raw);
  cachedRaw = raw;
  cachedSnapshot = next;
  window.dispatchEvent(new Event(CHANGE_EVENT));
  return next;
}

export function clearClientQuickBooksMeta(): void {
  window.localStorage.removeItem(QB_CLIENT_META_KEY);
  cachedRaw = null;
  cachedSnapshot = empty();
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

export function subscribeQuickBooksMeta(onStoreChange: () => void): () => void {
  const handler = () => onStoreChange();
  window.addEventListener(CHANGE_EVENT, handler);
  window.addEventListener("storage", handler);
  return () => {
    window.removeEventListener(CHANGE_EVENT, handler);
    window.removeEventListener("storage", handler);
  };
}

export function getServerQuickBooksMeta(): ClientQuickBooksMeta {
  return empty();
}
