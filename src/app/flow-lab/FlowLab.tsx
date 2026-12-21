"use client";

import { useCallback, useEffect, useState } from "react";

type Message = { id: string; role: string; text: string };
type Approval = { id: string; summary: string };

const THREAD_KEY = "flow-lab-thread";

export function FlowLab({ orgName }: { orgName: string }) {
  const [threadId, setThreadId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [approvals, setApprovals] = useState<Approval[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async (id: string) => {
    const res = await fetch(`/api/flow/threads/${id}`);
    const json = (await res.json()) as {
      ok?: boolean;
      messages?: Message[];
      pendingApprovals?: Approval[];
      error?: string;
    };
    if (!res.ok || !json.ok) {
      setError(json.error || "Could not load the thread");
      return;
    }
    setMessages(json.messages ?? []);
    setApprovals(json.pendingApprovals ?? []);
  }, []);

  useEffect(() => {
    const fromUrl = new URLSearchParams(window.location.search).get("thread");
    const saved = fromUrl || window.localStorage.getItem(THREAD_KEY);
    if (!saved) return;
    setThreadId(saved);
    void refresh(saved);
  }, [refresh]);

  useEffect(() => {
    if (!threadId) return;
    window.localStorage.setItem(THREAD_KEY, threadId);
    const url = new URL(window.location.href);
    if (url.searchParams.get("thread") !== threadId) {
      url.searchParams.set("thread", threadId);
      window.history.replaceState(null, "", url);
    }
    const timer = window.setInterval(() => {
      void refresh(threadId);
    }, 4000);
    return () => window.clearInterval(timer);
  }, [threadId, refresh]);

  async function send() {
    const message = draft.trim();
    if (!message || busy) return;
    setBusy(true);
    setError(null);
    setDraft("");
    try {
      const res = await fetch("/api/flow/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ threadId, message }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        threadId?: string;
        text?: string;
        pendingApprovals?: Approval[];
        error?: string;
      };
      if (!res.ok || !json.ok || !json.threadId) {
        setError(json.error || "Flow could not reply");
        return;
      }
      setThreadId(json.threadId);
      await refresh(json.threadId);
    } finally {
      setBusy(false);
    }
  }

  async function decide(id: string, decision: "approve" | "reject") {
    if (!threadId) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/flow/approvals/${encodeURIComponent(id)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision, threadId }),
      });
      const json = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) {
        setError(json.error || "Could not record that decision");
        return;
      }
      await refresh(threadId);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main style={{ padding: 24, maxWidth: 760, margin: "0 auto" }}>
      <h1 style={{ marginBottom: 4 }}>Flow lab</h1>
      <p style={{ color: "#5F6670", marginTop: 0 }}>
        Spike chat for {orgName || "this shop"}. Drafts only. Not in the main nav.
      </p>
      <div
        style={{
          border: "1px solid #E6E7EA",
          borderRadius: 12,
          minHeight: 280,
          padding: 16,
          background: "#fff",
        }}
      >
        {messages.length === 0 ? (
          <p style={{ color: "#6B7280" }}>Ask about stock, a quote, or a draft PO.</p>
        ) : (
          messages.map((message) => (
            <p key={message.id} style={{ margin: "0 0 12px" }}>
              <strong>{message.role === "user" ? "You" : "Flow"}: </strong>
              {message.text}
            </p>
          ))
        )}
      </div>
      {approvals.map((approval) => (
        <div
          key={approval.id}
          style={{
            marginTop: 12,
            padding: 12,
            border: "1px solid #E6E7EA",
            borderRadius: 12,
            background: "#FFF4E0",
          }}
        >
          <p style={{ marginTop: 0 }}>{approval.summary}</p>
          <button type="button" disabled={busy} onClick={() => void decide(approval.id, "approve")}>
            Approve
          </button>{" "}
          <button type="button" disabled={busy} onClick={() => void decide(approval.id, "reject")}>
            Reject
          </button>
        </div>
      ))}
      {error ? <p style={{ color: "#B42318" }}>{error}</p> : null}
      <form
        style={{ display: "flex", gap: 8, marginTop: 16 }}
        onSubmit={(event) => {
          event.preventDefault();
          void send();
        }}
      >
        <input
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder="do we have a 45/5 capacitor?"
          style={{ flex: 1, padding: 10 }}
        />
        <button type="submit" disabled={busy}>
          Send
        </button>
      </form>
    </main>
  );
}
