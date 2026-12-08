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
import {
  clearClientQuickBooksMeta,
  getServerQuickBooksMeta,
  readClientQuickBooksMeta,
  subscribeQuickBooksMeta,
  writeClientQuickBooksMeta,
  type ClientQuickBooksMeta,
} from "@/lib/quickbooks/client-meta";
import type { Customer } from "@/lib/customers";
import type { Invoice } from "@/lib/invoices";
import { SectionCard, Toast } from "@/components/settings/ui";

type StatusResponse = ClientQuickBooksMeta & { ok?: boolean };

type SyncResponse =
  | {
      ok: true;
      mode: "demo" | "live";
      companyName: string | null;
      realmId: string;
      customers: Customer[];
      invoices: Invoice[];
      syncedAt: string;
    }
  | { ok: false; error: string };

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
        });
        const contentType = res.headers.get("content-type") || "";
        if (!res.ok || !contentType.includes("application/json")) {
          throw new Error(
            "Could not read QuickBooks status. Refresh this page, then try Connect again.",
          );
        }
        const json = (await res.json()) as StatusResponse;
        const local = readClientQuickBooksMeta();
        const next: ClientQuickBooksMeta = {
          ...local,
          connected: Boolean(json.connected || local.connected),
          mode: json.mode ?? local.mode,
          realmId: json.realmId ?? local.realmId,
          companyName: json.companyName ?? local.companyName,
          environment: json.environment ?? local.environment,
          connectedAt: json.connectedAt ?? local.connectedAt,
          configured: Boolean(json.configured),
          missingEnv: json.missingEnv ?? [],
          lastSyncAt: local.lastSyncAt,
          lastSyncCustomers: local.lastSyncCustomers,
          lastSyncInvoices: local.lastSyncInvoices,
        };
        writeClientQuickBooksMeta(next);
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
  }, [refreshStatus]);

  function connect(demo: boolean) {
    startTransition(async () => {
      if (demo) {
        const res = await fetch("/api/integrations/quickbooks/connect", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ demo: true }),
        });
        const json = (await res.json()) as {
          ok?: boolean;
          companyName?: string;
          realmId?: string;
        };
        if (!json.ok) {
          flash("Could not start demo connect");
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
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ demo: false }),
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
      });
      const json = (await res.json()) as SyncResponse;
      if (!json.ok) {
        flash(json.error || "Sync failed");
        return;
      }
      const counts = applyQuickBooksSync({
        mode: json.mode,
        companyName: json.companyName,
        realmId: json.realmId,
        customers: json.customers,
        invoices: json.invoices,
        syncedAt: json.syncedAt,
        connectedAt: meta.connectedAt,
        environment: meta.environment,
      });
      flash(
        `Synced ${counts.customers} customers · ${counts.invoices} invoices`,
      );
    });
  }

  function disconnect() {
    startTransition(async () => {
      await fetch("/api/integrations/quickbooks/disconnect", { method: "POST" });
      clearClientQuickBooksMeta();
      flash("QuickBooks disconnected");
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
                    ? "Demo connected"
                    : "QuickBooks connected"}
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
          After sync, open{" "}
          <Link href="/invoices" className="text-link">
            Money → Invoices
          </Link>{" "}
          or{" "}
          <Link href="/customers" className="text-link">
            Customers
          </Link>
          . IDs stay namespaced as <code>qb-cus-*</code> / <code>qb-inv-*</code>.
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
