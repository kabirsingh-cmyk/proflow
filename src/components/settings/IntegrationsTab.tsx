"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, useTransition } from "react";
import { SectionCard, Toast } from "@/components/settings/ui";

type KeyRow = {
  id?: string;
  name: string;
  key_prefix?: string;
  prefix?: string;
  provider?: string;
  created_at?: string;
  createdAt?: string;
  demo?: boolean;
};

type KeysResponse = {
  ok: boolean;
  mode: "live" | "demo";
  keys: KeyRow[];
  demoKey?: string;
  liveError?: string;
};

export function IntegrationsTab() {
  const [toast, setToast] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const [keysData, setKeysData] = useState<KeysResponse | null>(null);
  const [revealedKey, setRevealedKey] = useState<string | null>(null);
  const [connected, setConnected] = useState(false);

  const flash = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(null), 2400);
  }, []);

  const refresh = useCallback(() => {
    startTransition(async () => {
      const res = await fetch("/api/agent/v1/keys");
      const json = (await res.json()) as KeysResponse;
      setKeysData(json);
      const hasLive = (json.keys ?? []).length > 0;
      const hasDemo = Boolean(json.demoKey);
      setConnected(hasLive || hasDemo);
    });
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  function connectBecca(preferDemo: boolean) {
    startTransition(async () => {
      const res = await fetch("/api/agent/v1/keys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "GetBecca",
          provider: "becca",
          preferDemo,
        }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        key?: string;
        warning?: string;
        mode?: string;
      };
      if (!json.ok || !json.key) {
        flash("Could not mint Becca key");
        return;
      }
      setRevealedKey(json.key);
      setConnected(true);
      flash(json.warning || `Becca key ready (${json.mode})`);
      refresh();
    });
  }

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      flash("Copied");
    } catch {
      flash("Copy failed — select the key manually");
    }
  }

  async function revoke(id: string) {
    startTransition(async () => {
      const res = await fetch(`/api/agent/v1/keys?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      const json = (await res.json()) as { ok?: boolean; error?: string };
      if (!json.ok) {
        flash(json.error || "Revoke failed");
        return;
      }
      flash("Key revoked");
      refresh();
    });
  }

  const baseUrl =
    typeof window !== "undefined" ? window.location.origin : "https://your-host";

  return (
    <div className="tab-stack integrations-tab">
      <SectionCard
        id="becca"
        title="GetBecca"
        description="Plug-in virtual receptionist — Becca calls Proflow’s agent API to list the day board, assign/rebalance, and run the status loop. We do not rebuild the receptionist inside FSM."
      >
        <div className="integration-hero">
          <div>
            <p className="integration-status">
              {connected ? (
                <>
                  <span className="integration-dot is-on" aria-hidden="true" />
                  Connector ready
                </>
              ) : (
                <>
                  <span className="integration-dot" aria-hidden="true" />
                  Not connected
                </>
              )}
            </p>
            <p className="field-hint">
              Auth is a Bearer API key (<code>pf_becca_…</code>). Live keys bind to
              your org via Supabase RPCs; the built-in demo key proves board
              mutations without Twilio or a receptionist rebuild.
            </p>
          </div>
          <div className="integration-actions">
            <button
              type="button"
              className="btn btn-primary"
              disabled={isPending}
              onClick={() => connectBecca(false)}
            >
              Connect Becca
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              disabled={isPending}
              onClick={() => connectBecca(true)}
            >
              Mint demo key
            </button>
          </div>
        </div>

        {revealedKey ? (
          <div className="integration-secret" role="status">
            <p className="field-label">New API key (copy once)</p>
            <code className="integration-key">{revealedKey}</code>
            <div className="panel-actions form-actions">
              <button
                type="button"
                className="btn btn-primary btn-tiny"
                onClick={() => void copy(revealedKey)}
              >
                Copy key
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-tiny"
                onClick={() => setRevealedKey(null)}
              >
                Hide
              </button>
            </div>
          </div>
        ) : null}

        <div className="integration-endpoints">
          <p className="field-label">Agent endpoints</p>
          <ul className="integration-endpoint-list">
            <li>
              <code>GET {baseUrl}/api/agent/v1/dispatch/board?date=YYYY-MM-DD</code>
            </li>
            <li>
              <code>POST {baseUrl}/api/agent/v1/dispatch/assign</code>
            </li>
            <li>
              <code>POST {baseUrl}/api/agent/v1/dispatch/status</code>
            </li>
          </ul>
          <p className="field-hint">
            Header: <code>Authorization: Bearer &lt;key&gt;</code>
          </p>
        </div>

        {keysData?.demoKey ? (
          <div className="integration-demo-chip">
            <span>Built-in demo key</span>
            <code>{keysData.demoKey}</code>
            <button
              type="button"
              className="btn btn-ghost btn-tiny"
              onClick={() => void copy(keysData.demoKey!)}
            >
              Copy
            </button>
          </div>
        ) : null}

        {(keysData?.keys?.length ?? 0) > 0 ? (
          <ul className="integration-key-list">
            {keysData!.keys.map((row) => {
              const prefix = row.key_prefix || row.prefix || "pf_becca_…";
              const id = row.id;
              return (
                <li key={id || prefix}>
                  <div>
                    <strong>{row.name}</strong>
                    <span className="field-hint">
                      {prefix}… · {row.provider || "becca"}
                    </span>
                  </div>
                  {id ? (
                    <button
                      type="button"
                      className="btn btn-ghost btn-tiny"
                      disabled={isPending}
                      onClick={() => void revoke(id)}
                    >
                      Revoke
                    </button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : null}

        {keysData?.liveError ? (
          <p className="field-hint integration-warn">
            Live keys unavailable yet ({keysData.liveError}). Demo key still
            mutates the in-memory board.
          </p>
        ) : null}

        <p className="field-hint">
          Open the{" "}
          <Link href="/integrations/becca" className="text-link">
            Becca mock client
          </Link>{" "}
          to list → assign → status against the API.
        </p>
      </SectionCard>

      <SectionCard
        title="Other receptionists"
        description="Same agent API surface — mint a generic key when wiring a third-party virtual receptionist. Thumbtack / accounting / payments stay later in the backlog."
      >
        <p className="field-hint">
          Priority order stays: AI receptionists → lead marketplaces →
          accounting → payments → reputation.
        </p>
      </SectionCard>

      {toast ? <Toast>{toast}</Toast> : null}
    </div>
  );
}
