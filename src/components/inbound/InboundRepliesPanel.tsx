"use client";

import { useEffect, useState } from "react";
import {
  getWorkspaceState,
  subscribeWorkspace,
} from "@/lib/workspace/store";

type InboundMessage = {
  id: string;
  fromEmail: string;
  fromName: string;
  subject: string;
  bodyText: string;
  receivedAt: string;
  classification: string | null;
};

type Props = {
  entityType: "invoice" | "quote" | "customer";
  entityId: string;
  customerId?: string | null;
};

function formatReceivedAt(iso: string): string {
  try {
    return new Intl.DateTimeFormat("en-US", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "America/Los_Angeles",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

/**
 * Lists stored F4 inbound replies for a quote/invoice (bug #19 UI).
 */
export function InboundRepliesPanel({
  entityType,
  entityId,
  customerId,
}: Props) {
  const [messages, setMessages] = useState<InboundMessage[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      const orgId = getWorkspaceState().orgId;
      if (!orgId || !entityId) {
        if (!cancelled) setMessages([]);
        return;
      }
      const params = new URLSearchParams({
        organizationId: orgId,
        entityType,
        entityId,
      });
      if (customerId) params.set("customerId", customerId);
      try {
        const res = await fetch(`/api/inbound/messages?${params.toString()}`);
        const json = (await res.json()) as {
          ok?: boolean;
          messages?: InboundMessage[];
          error?: string;
        };
        if (cancelled) return;
        if (!res.ok || !json.ok) {
          setError(json.error || "Could not load replies");
          setMessages([]);
          return;
        }
        setError(null);
        setMessages(Array.isArray(json.messages) ? json.messages : []);
      } catch {
        if (!cancelled) {
          setError("Could not load replies");
          setMessages([]);
        }
      }
    };
    void load();
    const unsub = subscribeWorkspace(() => {
      void load();
    });
    return () => {
      cancelled = true;
      unsub();
    };
  }, [entityType, entityId, customerId]);

  if (messages === null) {
    return (
      <section className="panel settings-panel" aria-label="Customer replies">
        <h2 className="panel-title">Customer replies</h2>
        <p className="field-hint">Loading…</p>
      </section>
    );
  }

  return (
    <section className="panel settings-panel" aria-label="Customer replies">
      <h2 className="panel-title">Customer replies</h2>
      {error ? <p className="field-hint">{error}</p> : null}
      {messages.length === 0 ? (
        <p className="field-hint">
          No inbound email replies threaded here yet.
        </p>
      ) : (
        <ul className="quote-activity-list quote-send-list">
          {messages.map((m) => (
            <li key={m.id}>
              <strong>
                {m.fromName || m.fromEmail || "Customer"}
                {m.subject ? ` — ${m.subject}` : ""}
              </strong>
              <span>{formatReceivedAt(m.receivedAt)}</span>
              {m.bodyText.trim() ? (
                <p className="exception-desk-reason">
                  {m.bodyText.trim().length > 320
                    ? `${m.bodyText.trim().slice(0, 319)}…`
                    : m.bodyText.trim()}
                </p>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
