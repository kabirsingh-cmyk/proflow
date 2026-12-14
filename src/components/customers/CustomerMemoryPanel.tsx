"use client";

import {
  startTransition,
  useEffect,
  useState,
  useSyncExternalStore,
} from "react";
import {
  getWorkspaceState,
  subscribeWorkspace,
} from "@/lib/workspace/store";

type Props = {
  customerId: string | null | undefined;
  /** Compact block for the job visit card. */
  compact?: boolean;
};

type ReadyMemory = {
  lines: string[];
  cached: boolean;
  empty: boolean;
};

type MemoryState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "ready"; memory: ReadyMemory }
  | { status: "error"; message: string };

/**
 * #8 Customer memory — labelled AI summary (read-only, no confirm).
 * Loads on mount; regenerates server-side when source facts change.
 */
export function CustomerMemoryPanel({ customerId, compact = false }: Props) {
  const workspace = useSyncExternalStore(
    subscribeWorkspace,
    getWorkspaceState,
    getWorkspaceState,
  );
  const [state, setState] = useState<MemoryState>({ status: "idle" });

  const orgId = workspace.orgId?.trim() || "";
  const cusId = customerId?.trim() || "";
  const canFetch = Boolean(orgId && cusId && workspace.ready);

  useEffect(() => {
    if (!canFetch) return;

    let cancelled = false;
    startTransition(() => {
      setState({ status: "loading" });
    });

    void (async () => {
      try {
        const res = await fetch("/api/ai/customer-memory", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            organizationId: orgId,
            customerId: cusId,
          }),
        });
        const json = (await res.json()) as {
          ok?: boolean;
          lines?: string[];
          summary?: string;
          cached?: boolean;
          empty?: boolean;
          reason?: string;
          error?: string;
        };
        if (cancelled) return;
        if (!res.ok || !json.ok) {
          if (
            json.reason === "openai_key_missing" ||
            json.reason === "supabase_not_configured" ||
            json.reason === "not_signed_in" ||
            json.reason === "no_org" ||
            res.status === 401 ||
            res.status === 503
          ) {
            startTransition(() => setState({ status: "idle" }));
            return;
          }
          startTransition(() =>
            setState({
              status: "error",
              message: json.error || json.reason || "Could not load memory",
            }),
          );
          return;
        }
        const lines =
          Array.isArray(json.lines) && json.lines.length
            ? json.lines.filter((l): l is string => typeof l === "string")
            : typeof json.summary === "string"
              ? json.summary
                  .split(/\n+/)
                  .map((l) => l.trim())
                  .filter(Boolean)
              : [];
        if (!lines.length) {
          startTransition(() => setState({ status: "idle" }));
          return;
        }
        startTransition(() =>
          setState({
            status: "ready",
            memory: {
              lines,
              cached: Boolean(json.cached),
              empty: Boolean(json.empty),
            },
          }),
        );
      } catch {
        if (!cancelled) {
          startTransition(() => setState({ status: "idle" }));
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [canFetch, orgId, cusId]);

  if (!canFetch || state.status === "idle") return null;

  if (state.status === "loading") {
    return (
      <section
        className={`customer-memory-panel${compact ? " is-compact" : ""}`}
        aria-busy="true"
        aria-live="polite"
      >
        <p className="section-kicker">AI · customer memory</p>
        <p className="customer-memory-loading">Loading summary…</p>
      </section>
    );
  }

  if (state.status === "error") {
    return (
      <section
        className={`customer-memory-panel${compact ? " is-compact" : ""}`}
        aria-live="polite"
      >
        <p className="section-kicker">AI · customer memory</p>
        <p className="customer-memory-error">{state.message}</p>
      </section>
    );
  }

  const { memory } = state;

  return (
    <section
      className={`customer-memory-panel${compact ? " is-compact" : ""}${memory.empty ? " is-empty" : ""}`}
      aria-label="AI customer memory"
    >
      <header className="customer-memory-head">
        <p className="section-kicker">AI · customer memory</p>
        {memory.cached && !memory.empty ? (
          <span className="customer-memory-cached" title="Served from cache">
            Cached
          </span>
        ) : null}
      </header>
      <ul className="customer-memory-lines">
        {memory.lines.map((line, index) => (
          <li key={`${index}-${line.slice(0, 24)}`}>{line}</li>
        ))}
      </ul>
    </section>
  );
}
