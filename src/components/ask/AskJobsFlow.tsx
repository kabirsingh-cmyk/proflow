"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useSyncExternalStore } from "react";
import {
  getWorkspaceState,
  subscribeWorkspace,
} from "@/lib/workspace/store";
type ChatRole = "user" | "assistant";

type ToolTrace = {
  name: string;
  ok: boolean;
  summary: string;
  href?: string | null;
};

type ProposalCreated = {
  id: string;
  type: string;
  reason: string;
  href: string;
};

type ThreadMessage = {
  id: string;
  role: ChatRole;
  content: string;
  toolsUsed?: ToolTrace[];
  proposals?: ProposalCreated[];
  navigations?: string[];
  error?: boolean;
};

function uid(): string {
  return `ask-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

const STARTERS = [
  "Who owes me more than $500 over 30 days?",
  "How many jobs did we finish last week?",
  "What's in my quote pipeline?",
  "Show pending Exception desk proposals",
];

export function AskJobsFlow() {
  const workspace = useSyncExternalStore(
    subscribeWorkspace,
    getWorkspaceState,
    getWorkspaceState,
  );
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [thread, setThread] = useState<ThreadMessage[]>([]);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!open) return;
    const el = scrollerRef.current;
    if (el) el.scrollTop = el.scrollHeight;
    inputRef.current?.focus();
  }, [open, thread, busy]);

  useEffect(() => {
    function openAsk() {
      setOpen(true);
    }
    function onKey(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setOpen(true);
      }
    }
    window.addEventListener("jobsflow:ask-open", openAsk);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("jobsflow:ask-open", openAsk);
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  async function send(text: string) {
    const trimmed = text.trim();
    if (!trimmed || busy) return;

    const userMsg: ThreadMessage = {
      id: uid(),
      role: "user",
      content: trimmed,
    };
    const nextThread = [...thread, userMsg];
    setThread(nextThread);
    setInput("");
    setBusy(true);

    try {
      const history = nextThread
        .filter((m) => !m.error)
        .map((m) => ({ role: m.role, content: m.content }));

      const res = await fetch("/api/ai/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          organizationId: workspace.orgId,
          messages: history,
          timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        answer?: string;
        error?: string;
        toolsUsed?: ToolTrace[];
        proposals?: ProposalCreated[];
        navigations?: string[];
      } | null;

      if (!res.ok || !json?.ok) {
        setThread((prev) => [
          ...prev,
          {
            id: uid(),
            role: "assistant",
            content:
              json?.error ||
              (res.status === 503
                ? "Ask JobsFlow is offline (OpenAI not configured)."
                : "Something went wrong. Try again."),
            error: true,
          },
        ]);
        return;
      }

      setThread((prev) => [
        ...prev,
        {
          id: uid(),
          role: "assistant",
          content: json.answer || "No answer.",
          toolsUsed: json.toolsUsed ?? [],
          proposals: json.proposals ?? [],
          navigations: json.navigations ?? [],
        },
      ]);
    } catch {
      setThread((prev) => [
        ...prev,
        {
          id: uid(),
          role: "assistant",
          content: "Network error — try again in a moment.",
          error: true,
        },
      ]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button
        type="button"
        className={`ask-jobsflow-trigger${open ? " is-open" : ""}`}
        aria-expanded={open}
        aria-controls="ask-jobsflow-panel"
        onClick={() => setOpen((v) => !v)}
      >
        Ask
      </button>

      {open ? (
        <div
          className="ask-jobsflow-layer"
          role="presentation"
          onClick={() => setOpen(false)}
        >
          <aside
            id="ask-jobsflow-panel"
            className="ask-jobsflow-panel"
            role="dialog"
            aria-label="Ask JobsFlow"
            onClick={(e) => e.stopPropagation()}
          >
            <header className="ask-jobsflow-head">
              <div>
                <p className="ask-jobsflow-brand">Ask JobsFlow</p>
                <p className="ask-jobsflow-sub">
                  Answers from your books — actions go to Exception desk
                </p>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-tiny"
                onClick={() => setOpen(false)}
              >
                Close
              </button>
            </header>

            <div className="ask-jobsflow-scroll" ref={scrollerRef}>
              {thread.length === 0 ? (
                <div className="ask-jobsflow-empty">
                  <p className="ask-jobsflow-empty-lead">
                    Ask about AR, jobs, quotes, techs, or price book. I only
                    propose — you confirm.
                  </p>
                  <ul className="ask-jobsflow-starters">
                    {STARTERS.map((s) => (
                      <li key={s}>
                        <button
                          type="button"
                          className="ask-jobsflow-starter"
                          onClick={() => void send(s)}
                          disabled={busy}
                        >
                          {s}
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : (
                <ul className="ask-jobsflow-thread">
                  {thread.map((m) => (
                    <li
                      key={m.id}
                      className={`ask-jobsflow-bubble is-${m.role}${
                        m.error ? " is-error" : ""
                      }`}
                    >
                      <p className="ask-jobsflow-bubble-text">{m.content}</p>
                      {m.toolsUsed && m.toolsUsed.length > 0 ? (
                        <ul className="ask-jobsflow-tools" aria-label="Tools used">
                          {m.toolsUsed.map((t, i) => (
                            <li key={`${m.id}-t-${i}`}>
                              <span
                                className={`ask-jobsflow-tool-pill${
                                  t.ok ? "" : " is-fail"
                                }`}
                              >
                                {t.name}
                              </span>
                              <span className="ask-jobsflow-tool-sum">
                                {t.summary}
                              </span>
                              {t.href ? (
                                <Link
                                  href={t.href}
                                  className="ask-jobsflow-inline-link"
                                  onClick={() => setOpen(false)}
                                >
                                  Open
                                </Link>
                              ) : null}
                            </li>
                          ))}
                        </ul>
                      ) : null}
                      {m.proposals && m.proposals.length > 0 ? (
                        <div className="ask-jobsflow-proposals">
                          {m.proposals.map((p) => (
                            <Link
                              key={p.id}
                              href="/?tab=insights#exception-desk"
                              className="ask-jobsflow-proposal-chip"
                              onClick={() => setOpen(false)}
                            >
                              Proposed {p.type} — confirm on Exception desk
                            </Link>
                          ))}
                        </div>
                      ) : null}
                      {m.navigations && m.navigations.length > 0 ? (
                        <div className="ask-jobsflow-navs">
                          {m.navigations.map((path) => (
                            <Link
                              key={path}
                              href={path}
                              className="ask-jobsflow-inline-link"
                              onClick={() => setOpen(false)}
                            >
                              {path}
                            </Link>
                          ))}
                        </div>
                      ) : null}
                    </li>
                  ))}
                  {busy ? (
                    <li className="ask-jobsflow-bubble is-assistant is-thinking">
                      <p className="ask-jobsflow-bubble-text">Looking…</p>
                    </li>
                  ) : null}
                </ul>
              )}
            </div>

            <form
              className="ask-jobsflow-composer"
              onSubmit={(e) => {
                e.preventDefault();
                void send(input);
              }}
            >
              <textarea
                ref={inputRef}
                className="ask-jobsflow-input"
                rows={2}
                placeholder="Ask about AR, jobs, quotes…"
                value={input}
                disabled={busy}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void send(input);
                  }
                }}
              />
              <button
                type="submit"
                className="btn ask-jobsflow-send"
                disabled={busy || !input.trim()}
              >
                Send
              </button>
            </form>
          </aside>
        </div>
      ) : null}
    </>
  );
}
