import { cookies } from "next/headers";
import {
  QB_STATE_COOKIE,
  QB_TOKEN_COOKIE,
} from "@/lib/quickbooks/constants";
import { openJson, sealJson } from "@/lib/quickbooks/crypto";
import {
  isIntuitConfigured,
  missingIntuitEnvKeys,
} from "@/lib/quickbooks/env";
import type {
  QuickBooksConnectionMeta,
  QuickBooksTokenBundle,
} from "@/lib/quickbooks/types";

export {
  QB_CLIENT_META_KEY,
  QB_STATE_COOKIE,
  QB_TOKEN_COOKIE,
} from "@/lib/quickbooks/constants";

export function emptyConnectionMeta(): QuickBooksConnectionMeta {
  return {
    connected: false,
    mode: null,
    realmId: null,
    companyName: null,
    environment: null,
    connectedAt: null,
    lastSyncAt: null,
    lastSyncCustomers: 0,
    lastSyncInvoices: 0,
    configured: isIntuitConfigured(),
    missingEnv: missingIntuitEnvKeys(),
  };
}

export function metaFromBundle(
  bundle: QuickBooksTokenBundle | null,
  sync?: Partial<
    Pick<
      QuickBooksConnectionMeta,
      "lastSyncAt" | "lastSyncCustomers" | "lastSyncInvoices"
    >
  >,
): QuickBooksConnectionMeta {
  const base = emptyConnectionMeta();
  if (!bundle) return base;
  return {
    ...base,
    connected: true,
    mode: bundle.mode,
    realmId: bundle.realmId,
    companyName: bundle.companyName,
    environment: bundle.environment,
    connectedAt: bundle.connectedAt,
    lastSyncAt: sync?.lastSyncAt ?? null,
    lastSyncCustomers: sync?.lastSyncCustomers ?? 0,
    lastSyncInvoices: sync?.lastSyncInvoices ?? 0,
  };
}

export async function readTokenBundle(): Promise<QuickBooksTokenBundle | null> {
  const jar = await cookies();
  const raw = jar.get(QB_TOKEN_COOKIE)?.value;
  if (!raw) return null;
  return openJson<QuickBooksTokenBundle>(raw);
}

export async function writeTokenBundle(
  bundle: QuickBooksTokenBundle,
): Promise<void> {
  const jar = await cookies();
  jar.set(QB_TOKEN_COOKIE, sealJson(bundle), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 100, // ~100 days (refresh lifetime)
  });
}

export async function clearTokenBundle(): Promise<void> {
  const jar = await cookies();
  jar.delete(QB_TOKEN_COOKIE);
}

export async function writeOAuthState(state: string): Promise<void> {
  const jar = await cookies();
  jar.set(QB_STATE_COOKIE, state, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 15,
  });
}

export async function consumeOAuthState(): Promise<string | null> {
  const jar = await cookies();
  const state = jar.get(QB_STATE_COOKIE)?.value ?? null;
  jar.delete(QB_STATE_COOKIE);
  return state;
}

export function createDemoBundle(
  companyName = "Edwards HVAC Demo Books",
): QuickBooksTokenBundle {
  const now = Date.now();
  return {
    mode: "demo",
    realmId: "demo-realm",
    accessToken: "demo-access",
    refreshToken: "demo-refresh",
    accessTokenExpiresAt: now + 60 * 60 * 1000,
    refreshTokenExpiresAt: now + 100 * 24 * 60 * 60 * 1000,
    companyName,
    environment: "sandbox",
    connectedAt: new Date().toISOString(),
  };
}
