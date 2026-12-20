"use client";

import Link from "next/link";
import {
  useCallback,
  useEffect,
  useState,
  useSyncExternalStore,
  useTransition,
} from "react";
import { applyQuickBooksSync } from "@/lib/quickbooks/apply-sync";
import type { QuickBooksImportResult } from "@/lib/quickbooks/server-import";
import { workspaceReloadAfterQuickBooksSync } from "@/lib/workspace/store";
import {
  clearClientQuickBooksMeta,
  getServerQuickBooksMeta,
  readClientQuickBooksMeta,
  subscribeQuickBooksMeta,
  writeClientQuickBooksMeta,
  type ClientQuickBooksMeta,
} from "@/lib/quickbooks/client-meta";
import { QB_ORG_HEADER } from "@/lib/quickbooks/constants";
import {
  getWorkspaceState,
  subscribeWorkspace,
} from "@/lib/workspace/store";
import type { Customer } from "@/lib/customers";
import type { Invoice } from "@/lib/invoices";
import { SectionCard, Toast } from "@/components/settings/ui";

type StatusResponse = ClientQuickBooksMeta & {
  ok?: boolean;
  error?: string;
  code?: string;
};

function orgHeaders(extra?: Record<string, string>): Record<string, string> {
  const orgId = getWorkspaceState().orgId;
  return { ...(orgId ? { [QB_ORG_HEADER]: orgId } : {}), ...(extra || {}) };
}

type SyncResponse =
  | {
      ok: true;
      mode: "demo" | "live";
      companyName: string | null;
      realmId: string;
      customers: Customer[];
      invoices: Invoice[];
      imported: QuickBooksImportResult | null;
      counts: { customers: number; invoices: number; payments: number };
      syncedAt: string;
      tokenRefreshed?: boolean;
      connectedAt?: string | null;
      environment?: "sandbox" | "production" | null;
    }
  | { ok: false; error: string; code?: string };

function formatSyncStamp(iso: string | null): string {
  if (!iso) return "Never";
  try {
    return new Intl.DateTimeFormat("en-US", {
      timeZone: "America/Los_Angeles",
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function QuickBooksPanel({
  variant = "settings",
  initialError = null,
  initialConnected = null,
}: {
  variant?: "settings" | "page";
  initialError?: string | null;
  initialConnected?: string | null;
}) {
  const [toast, setToast] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const [statusLoading, setStatusLoading] = useState(true);
  const [statusError, setStatusError] = useState<string | null>(null);
  const meta = useSyncExternalStore(
    subscribeQuickBooksMeta,
    readClientQuickBooksMeta,
    getServerQuickBooksMeta,
  );

  const orgId = useSyncExternalStore(
    subscribeWorkspace,
    () => getWorkspaceState().orgId,
    () => null,
  );

  const flash = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(null), 2600);
  }, []);

  const refreshStatus = useCallback(() => {
    startTransition(async () => {
      setStatusLoading(true);
      setStatusError(null);
      try {
        const res = await fetch("/api/integrations/quickbooks/status", {
          cache: "no-store",
          headers: orgHeaders(),
        });
        const contentType = res.headers.get("content-type") || "";
        if (!contentType.includes("application/json")) {
          throw new Error(
            "Could not read QuickBooks status. Refresh this page, then try Connect again.",
          );
        }
        const json = (await res.json()) as StatusResponse;
        if (!res.ok && json.code !== "forbidden") {
          throw new Error(json.error || "QuickBooks status check failed.");
        }
        // Server is the source of truth (org-scoped). Local meta only fills
        // sync counts in local-cookie dev mode, where the server keeps none.
        const local = readClientQuickBooksMeta();
        const cookieMode = json.storage === "browser_cookie";
        const next: ClientQuickBooksMeta = {
          connected: Boolean(json.connected),
          mode: json.mode ?? null,
          realmId: json.realmId ?? null,
          companyName: json.companyName ?? null,
          environment: json.environment ?? null,
          connectedAt: json.connectedAt ?? null,
          configured: Boolean(json.configured),
          missingEnv: json.missingEnv ?? [],
          configuredEnvironment: json.configuredEnvironment ?? null,
          storage: json.storage ?? null,
          lastSyncAt:
            json.lastSyncAt ?? (cookieMode && json.connected ? local.lastSyncAt : null),
          lastSyncCustomers:
            json.lastSyncCustomers ||
            (cookieMode && json.connected ? local.lastSyncCustomers : 0),
          lastSyncInvoices:
            json.lastSyncInvoices ||
            (cookieMode && json.connected ? local.lastSyncInvoices : 0),
        };
        writeClientQuickBooksMeta(next);
        if (json.code === "forbidden") {
          setStatusError(json.error || "Only owners, admins, or office can manage QuickBooks.");
        }
      } catch (error) {
        setStatusError(
          error instanceof Error
            ? error.message
            : "QuickBooks status check failed.",
        );
      } finally {
        setStatusLoading(false);
      }
    });
  }, []);

  useEffect(() => {
    refreshStatus();
  }, [refreshStatus, orgId]);

  function connect(demo: boolean) {
    startTransition(async () => {
      if (demo) {
        const res = await fetch("/api/integrations/quickbooks/connect", {
          method: "POST",
          headers: orgHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify({ demo: true, orgId }),
        });
        const json = (await res.json()) as {
          ok?: boolean;
          companyName?: string;
          realmId?: string;
          error?: string;
        };
        if (!json.ok) {
          flash(json.error || "Could not start demo connect");
          return;
        }
        writeClientQuickBooksMeta({
          connected: true,
          mode: "demo",
          realmId: json.realmId || "demo-realm",
          companyName: json.companyName || "Edwards HVAC Demo Books",
          environment: "sandbox",
          connectedAt: new Date().toISOString(),
        });
        flash("Demo QuickBooks connected");
        refreshStatus();
        return;
      }

      const res = await fetch("/api/integrations/quickbooks/connect", {
        method: "POST",
        headers: orgHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ demo: false, orgId }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        mode?: string;
        authorizeUrl?: string;
        redirectTo?: string;
        error?: string;
        missingEnv?: string[];
      };
      if (!json.ok) {
        const missing = json.missingEnv?.length
          ? ` Missing: ${json.missingEnv.join(", ")}`
          : "";
        flash((json.error || "Could not start QuickBooks OAuth") + missing);
        return;
      }
      if (json.authorizeUrl) {
        window.location.href = json.authorizeUrl;
        return;
      }
      if (json.redirectTo) {
        window.location.href = json.redirectTo;
      }
    });
  }

  function syncNow() {
    startTransition(async () => {
      const res = await fetch("/api/integrations/quickbooks/sync", {
        method: "POST",
        headers: orgHeaders(),
      });
      const json = (await res.json()) as SyncResponse;
      if (!json.ok) {
        flash(json.error || "Sync failed");
        if (json.code === "reauth_required" || json.code === "not_connected") {
          refreshStatus();
        }
        return;
      }
      if (json.imported) {
        await workspaceReloadAfterQuickBooksSync();
        refreshStatus();
        const im = json.imported;
        flash(
          `Synced ${json.counts.customers} customers · ${json.counts.invoices} invoices · ${json.counts.payments} payments` +
            ` (new: ${im.customersAdded} customers, ${im.invoicesAdded} invoices, ${im.paymentsAdded} payments;` +
            ` updated: ${im.customersUpdated + im.invoicesUpdated + im.paymentsChanged})`,
        );
        return;
      }
      const counts = applyQuickBooksSync({
        mode: json.mode,
        companyName: json.companyName,
        realmId: json.realmId,
        customers: json.customers,
        invoices: json.invoices,
        syncedAt: json.syncedAt,
        connectedAt: json.connectedAt ?? meta.connectedAt,
        environment: json.environment ?? meta.environment,
      });
      flash(
        `Synced ${counts.customers} customers · ${counts.invoices} invoices`,
      );
    });
  }

  function disconnect() {
    startTransition(async () => {
      const res = await fetch("/api/integrations/quickbooks/disconnect", {
        method: "POST",
        headers: orgHeaders(),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        revoked?: boolean | null;
      };
      if (!json.ok) {
        flash(json.error || "Disconnect failed");
        return;
      }
      clearClientQuickBooksMeta();
      flash(
        json.revoked === false
          ? "Disconnected (Intuit revoke did not confirm — token is dropped here)"
          : "QuickBooks disconnected",
      );
      refreshStatus();
    });
  }

  const connected = meta.connected;
  const connectDisabled = isPending || connected || statusLoading;
  const disabledReason = connected
    ? "QuickBooks is already connected."
    : statusLoading
      ? "Checking connector status…"
      : isPending
        ? "Request in progress…"
        : null;

  return (
    <div className={`qb-panel${variant === "page" ? " qb-panel-page" : ""}`}>
      <SectionCard
        id="quickbooks"
        title="QuickBooks Online"
        description="Connect Intuit OAuth, then pull customers and invoices into Jobsflow’s Money surface. Xero and Sage stay later."
      >
        {initialError ? (
          <div className="status-banner" role="status">
            QuickBooks connect failed: {initialError}
          </div>
        ) : null}
        {initialConnected === "live" ? (
          <div className="status-banner is-good" role="status">
            QuickBooks connected — now run Sync now
          </div>
        ) : null}
        {initialConnected === "demo" ? (
          <div className="status-banner is-good" role="status">
            Demo QuickBooks connected
          </div>
        ) : null}
        <div className="integration-hero qb-hero">
          <div>
            <p className="integration-status">
              {connected ? (
                <>
                  <span className="integration-dot is-on" aria-hidden="true" />
                  {meta.mode === "demo"
                    ? "Demo books connected (not live QuickBooks)"
                    : `QuickBooks connected · ${meta.environment || "live"}`}
                </>
              ) : (
                <>
                  <span className="integration-dot" aria-hidden="true" />
                  Not connected
                </>
              )}
            </p>
            <p className="field-hint">
              {connected
                ? `${meta.companyName || "Company"} · realm ${meta.realmId || "—"} · ${meta.mode || "—"}`
                : meta.configured
                  ? "Kabir’s Intuit app keys are present — Connect opens Intuit OAuth."
                  : "Intuit app keys not in this environment yet — use demo connect, or set Kabir-only INTUIT_* env + redirect URI."}
            </p>
          </div>
          <div className="integration-actions">
            {connected ? (
              <>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={isPending}
                  onClick={() => syncNow()}
                >
                  {isPending ? "Working…" : "Sync now"}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost"
                  disabled={isPending}
                  onClick={() => disconnect()}
                >
                  Disconnect
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={connectDisabled}
                  onClick={() => connect(false)}
                  title={
                    connectDisabled
                      ? disabledReason || "Connect is temporarily unavailable"
                      : "Open Intuit OAuth"
                  }
                >
                  Connect QuickBooks
                </button>
                <button
                  type="button"
                  className="btn btn-ghost"
                  disabled={isPending}
                  onClick={() => connect(true)}
                >
                  Connect demo books
                </button>
                {disabledReason ? (
                  <p className="field-hint integration-warn" role="status">
                    {disabledReason}
                  </p>
                ) : null}
              </>
            )}
          </div>
        </div>

        {statusError ? (
          <p className="field-hint integration-warn" role="alert">
            {statusError}
          </p>
        ) : null}

        <div className="qb-sync-stats" aria-live="polite">
          <div>
            <p className="field-label">Last sync</p>
            <p className="qb-stat-value">
              {formatSyncStamp(meta.lastSyncAt)}
              <span className="field-hint"> PT</span>
            </p>
          </div>
          <div>
            <p className="field-label">Customers</p>
            <p className="qb-stat-value">{meta.lastSyncCustomers}</p>
          </div>
          <div>
            <p className="field-label">Invoices</p>
            <p className="qb-stat-value">{meta.lastSyncInvoices}</p>
          </div>
        </div>

        {!meta.configured && meta.missingEnv.length > 0 ? (
          <p className="field-hint integration-warn">
            Missing env for live OAuth: {meta.missingEnv.join(", ")}. Kabir
            owns the Intuit developer app + redirect allowlist — do not commit
            secrets.
          </p>
        ) : null}

        <p className="field-hint">
          Retention lines go to the QuickBooks service item named Retention
          (or Retainage). Set that item&apos;s income account to Retainage
          Receivable, an Other Current Asset. JobsFlow does not create the
          item. If it is missing, the invoice stays in JobsFlow and shows
          Retry.
        </p>

        <p className="field-hint">
          After sync, open{" "}
          <Link href="/invoices" className="text-link">
            Money → Invoices
          </Link>{" "}
          or{" "}
          <Link href="/customers" className="text-link">
            Customers
          </Link>
          . IDs stay namespaced per workspace as <code>qb-cus-*</code> /{" "}
          <code>qb-inv-*</code>. Sync is manual — QuickBooks changes appear
          after the next Sync now.
        </p>

        {variant === "settings" ? (
          <p className="field-hint">
            Full connector desk:{" "}
            <Link href="/integrations/quickbooks" className="text-link">
              /integrations/quickbooks
            </Link>
          </p>
        ) : null}
      </SectionCard>

      {toast ? <Toast>{toast}</Toast> : null}
    </div>
  );
}
