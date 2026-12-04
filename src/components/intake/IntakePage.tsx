"use client";

import Link from "next/link";
import {
  FormEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
} from "react";
import { useRouter } from "next/navigation";
import {
  applyChatTurn,
  assistantReplyForDraft,
  commitIntakeDraft,
  emptyIntakeDraft,
  intakeDraftReady,
  intakeGreeting,
  intakeMissingFields,
  type IntakeChatMessage,
  type IntakeDraft,
  type IntakeMode,
} from "@/lib/intake";
import { createId, displayName } from "@/lib/customers";
import { todayIsoDate } from "@/lib/schedule";

const STARTERS = [
  "Jordan Lee at Bay HVAC Partners — lobby AC out at 900 Market St, San Francisco, CA 94102. Urgent. Call (415) 555-0177.",
  "Residential: Sam Patel, (408) 555-0112 — sprinkler zone stuck on at 12 Castro St, Mountain View. Needs irrigation today.",
  "Facilities walk for North Campus — punch list, contact Maya Chen maya@northcampus.com, flexible timing.",
];

export function IntakePage() {
  const router = useRouter();
  const [mode, setMode] = useState<IntakeMode>("chat");
  const [draft, setDraft] = useState<IntakeDraft>(() => emptyIntakeDraft());
  const [messages, setMessages] = useState<IntakeChatMessage[]>(() => [
    intakeGreeting(),
  ]);
  const [chatInput, setChatInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [handoffOpen, setHandoffOpen] = useState(false);
  const [committedJobId, setCommittedJobId] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const threadRef = useRef<HTMLDivElement>(null);

  const missing = useMemo(() => intakeMissingFields(draft), [draft]);
  const ready = missing.length === 0;
  const dispatchHref = `/schedule?view=dispatch&date=${draft.date || todayIsoDate()}`;

  useEffect(() => {
    const el = threadRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [messages, mode]);

  function patchDraft(patch: Partial<IntakeDraft>) {
    setDraft((current) => ({ ...current, ...patch }));
    setError(null);
    setCommittedJobId(null);
  }

  function sendChat(raw: string) {
    const text = raw.trim();
    if (!text) return;

    const userMsg: IntakeChatMessage = {
      id: createId("msg"),
      role: "user",
      body: text,
      createdAt: new Date().toISOString(),
    };
    const { draft: next, reply } = applyChatTurn(draft, text);
    const assistantMsg: IntakeChatMessage = {
      id: createId("msg"),
      role: "assistant",
      body: reply,
      createdAt: new Date().toISOString(),
    };

    setMessages((prev) => [...prev, userMsg, assistantMsg]);
    setDraft(next);
    setChatInput("");
    setError(null);
    setCommittedJobId(null);
  }

  function onChatSubmit(event: FormEvent) {
    event.preventDefault();
    sendChat(chatInput);
  }

  function openHandoff() {
    setError(null);
    if (!ready) {
      setError(`Still need ${missing.join(", ")}.`);
      return;
    }
    setHandoffOpen(true);
  }

  function confirmHandoff() {
    setError(null);
    if (!ready) {
      setError(`Still need ${missing.join(", ")}.`);
      return;
    }

    startTransition(() => {
      try {
        const result = commitIntakeDraft(draft);
        setCommittedJobId(result.job.id);
        setHandoffOpen(false);
        const who = displayName(result.customer);
        setMessages((prev) => [
          ...prev,
          {
            id: createId("msg"),
            role: "assistant",
            body: `Sent to Dispatch (unassigned). ${who} · ${result.job.title}. Assign a crew when you’re ready.`,
            createdAt: new Date().toISOString(),
          },
        ]);
        router.push(dispatchHref);
      } catch (err) {
        setError(
          err instanceof Error ? err.message : "Could not create the job.",
        );
      }
    });
  }

  function resetIntake() {
    setDraft(emptyIntakeDraft());
    setMessages([intakeGreeting()]);
    setChatInput("");
    setError(null);
    setHandoffOpen(false);
    setCommittedJobId(null);
  }

  return (
    <div className="intake-page is-ready">
      <section className="intake-hero" aria-labelledby="intake-title">
        <div className="intake-hero-copy">
          <p className="section-kicker">AI capture · human handoff</p>
          <h1 id="intake-title" className="intake-title">
            Intake
          </h1>
          <p className="page-lede intake-lede">
            Capture a service request, draft the customer and job, then land it
            in the Dispatch unassigned pool. Plug-in receptionists (GetBecca+)
            come later — this is the in-app path.
          </p>
          <div className="intake-mode-toggle" role="tablist" aria-label="Intake mode">
            <button
              type="button"
              role="tab"
              aria-selected={mode === "chat"}
              className={`intake-mode-btn${mode === "chat" ? " is-active" : ""}`}
              onClick={() => setMode("chat")}
            >
              Chat capture
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "form"}
              className={`intake-mode-btn${mode === "form" ? " is-active" : ""}`}
              onClick={() => setMode("form")}
            >
              Form portal
            </button>
          </div>
        </div>

        <aside className="intake-draft-card" aria-label="Draft request">
          <header className="intake-draft-head">
            <h2 className="panel-title">Draft</h2>
            <span
              className={`intake-ready-chip${ready ? " is-ready" : ""}`}
            >
              {ready ? "Ready for handoff" : "Collecting"}
            </span>
          </header>
          <dl className="intake-draft-grid">
            <div>
              <dt>Customer</dt>
              <dd>
                {draft.companyName.trim() ||
                  `${draft.firstName} ${draft.lastName}`.trim() ||
                  "—"}
                {draft.matchedCustomerId ? (
                  <span className="intake-match"> · matched</span>
                ) : null}
              </dd>
            </div>
            <div>
              <dt>Contact</dt>
              <dd>{draft.phone || draft.email || "—"}</dd>
            </div>
            <div>
              <dt>Site</dt>
              <dd>
                {[draft.line1, draft.city, draft.state, draft.zip]
                  .filter(Boolean)
                  .join(", ") || "—"}
              </dd>
            </div>
            <div>
              <dt>Service</dt>
              <dd>{draft.service || draft.title || "—"}</dd>
            </div>
            <div>
              <dt>Priority</dt>
              <dd className={`intake-priority is-${draft.priority}`}>
                {draft.priority}
              </dd>
            </div>
            <div>
              <dt>When</dt>
              <dd>
                {draft.date} · {draft.startTime} · {draft.durationMinutes}m
              </dd>
            </div>
          </dl>
          {!ready ? (
            <p className="intake-missing">Need {missing.join(", ")}.</p>
          ) : (
            <p className="intake-missing is-ok">
              Lands in Dispatch unassigned — no crew assigned yet.
            </p>
          )}
          <div className="intake-draft-actions">
            <button
              type="button"
              className="btn btn-primary"
              disabled={!ready || isPending}
              onClick={openHandoff}
            >
              Review &amp; send to Dispatch
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={resetIntake}
            >
              Reset
            </button>
          </div>
          {committedJobId ? (
            <p className="intake-committed">
              Job created.{" "}
              <Link href={dispatchHref}>Open Dispatch</Link>
              {" · "}
              <Link href={`/schedule/${committedJobId}`}>View job</Link>
            </p>
          ) : null}
        </aside>
      </section>

      {mode === "chat" ? (
        <section className="intake-chat" aria-label="Chat capture">
          <div className="intake-chat-panel">
            <div className="intake-thread" ref={threadRef}>
              {messages.map((message) => (
                <div
                  key={message.id}
                  className={`intake-bubble is-${message.role}`}
                >
                  <p>{message.body}</p>
                </div>
              ))}
            </div>
            <div className="intake-starters" aria-label="Try a sample">
              {STARTERS.map((sample) => (
                <button
                  key={sample.slice(0, 24)}
                  type="button"
                  className="intake-starter"
                  onClick={() => sendChat(sample)}
                >
                  {sample.slice(0, 72)}…
                </button>
              ))}
            </div>
            <form className="intake-chat-form" onSubmit={onChatSubmit}>
              <label className="sr-only" htmlFor="intake-chat-input">
                Describe the service request
              </label>
              <textarea
                id="intake-chat-input"
                rows={3}
                value={chatInput}
                onChange={(event) => setChatInput(event.target.value)}
                placeholder="Paste a call note or type the request…"
              />
              <button
                type="submit"
                className="btn btn-primary"
                disabled={!chatInput.trim()}
              >
                Send
              </button>
            </form>
          </div>
        </section>
      ) : (
        <section className="intake-form-section" aria-label="Form portal">
          <IntakeForm draft={draft} onChange={patchDraft} onSubmit={openHandoff} />
        </section>
      )}

      {error ? <p className="intake-error">{error}</p> : null}

      {handoffOpen ? (
        <div
          className="modal-backdrop"
          role="presentation"
          onClick={() => setHandoffOpen(false)}
        >
          <div
            className="modal-sheet intake-handoff-sheet"
            role="dialog"
            aria-label="Human handoff to Dispatch"
            onClick={(event) => event.stopPropagation()}
          >
            <header className="modal-head">
              <h2 className="panel-title">Human handoff</h2>
              <button
                type="button"
                className="btn btn-ghost btn-tiny"
                onClick={() => setHandoffOpen(false)}
              >
                Close
              </button>
            </header>
            <p className="intake-handoff-lede">
              AI drafted this request. Confirm to create the customer (if new)
              and drop an unassigned job on today&apos;s Dispatch board.
            </p>
            <ul className="intake-handoff-list">
              <li>
                <strong>Customer</strong>
                <span>
                  {draft.companyName.trim() ||
                    `${draft.firstName} ${draft.lastName}`.trim()}
                  {draft.matchedCustomerId ? " (existing)" : " (new)"}
                </span>
              </li>
              <li>
                <strong>Job</strong>
                <span>{draft.title || draft.service}</span>
              </li>
              <li>
                <strong>Pool</strong>
                <span>Dispatch · Unassigned · {draft.date}</span>
              </li>
            </ul>
            <p className="intake-handoff-hint">
              {assistantReplyForDraft(draft, false)}
            </p>
            <div className="intake-draft-actions">
              <button
                type="button"
                className="btn btn-primary"
                disabled={isPending}
                onClick={confirmHandoff}
              >
                {isPending ? "Sending…" : "Confirm → Dispatch"}
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setHandoffOpen(false)}
              >
                Keep editing
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function IntakeForm({
  draft,
  onChange,
  onSubmit,
}: {
  draft: IntakeDraft;
  onChange: (patch: Partial<IntakeDraft>) => void;
  onSubmit: () => void;
}) {
  return (
    <form
      className="intake-form"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <div className="intake-form-grid">
        <label>
          Company
          <input
            value={draft.companyName}
            onChange={(e) => onChange({ companyName: e.target.value })}
            placeholder="Bay HVAC Partners"
          />
        </label>
        <label>
          Type
          <select
            value={draft.customerType}
            onChange={(e) =>
              onChange({
                customerType: e.target.value as IntakeDraft["customerType"],
              })
            }
          >
            <option value="commercial">Commercial</option>
            <option value="residential">Residential</option>
          </select>
        </label>
        <label>
          First name
          <input
            value={draft.firstName}
            onChange={(e) => onChange({ firstName: e.target.value })}
          />
        </label>
        <label>
          Last name
          <input
            value={draft.lastName}
            onChange={(e) => onChange({ lastName: e.target.value })}
          />
        </label>
        <label>
          Phone
          <input
            value={draft.phone}
            onChange={(e) => onChange({ phone: e.target.value })}
            placeholder="(415) 555-0177"
          />
        </label>
        <label>
          Email
          <input
            type="email"
            value={draft.email}
            onChange={(e) => onChange({ email: e.target.value })}
          />
        </label>
        <label className="is-wide">
          Address
          <input
            value={draft.line1}
            onChange={(e) => onChange({ line1: e.target.value })}
            placeholder="900 Market St"
          />
        </label>
        <label>
          City
          <input
            value={draft.city}
            onChange={(e) => onChange({ city: e.target.value })}
          />
        </label>
        <label>
          State
          <input
            value={draft.state}
            onChange={(e) => onChange({ state: e.target.value })}
            maxLength={2}
          />
        </label>
        <label>
          ZIP
          <input
            value={draft.zip}
            onChange={(e) => onChange({ zip: e.target.value })}
          />
        </label>
        <label>
          Service
          <input
            value={draft.service}
            onChange={(e) =>
              onChange({
                service: e.target.value,
                title: draft.title || `${e.target.value} request`,
              })
            }
            placeholder="HVAC"
          />
        </label>
        <label>
          Job title
          <input
            value={draft.title}
            onChange={(e) => onChange({ title: e.target.value })}
            placeholder="Lobby HVAC triage"
          />
        </label>
        <label>
          Priority
          <select
            value={draft.priority}
            onChange={(e) =>
              onChange({
                priority: e.target.value as IntakeDraft["priority"],
              })
            }
          >
            <option value="normal">Normal</option>
            <option value="high">High</option>
            <option value="urgent">Urgent</option>
          </select>
        </label>
        <label>
          Date
          <input
            type="date"
            value={draft.date}
            onChange={(e) => onChange({ date: e.target.value })}
          />
        </label>
        <label>
          Start
          <input
            type="time"
            value={draft.startTime}
            onChange={(e) => onChange({ startTime: e.target.value })}
          />
        </label>
        <label>
          Duration (min)
          <input
            type="number"
            min={15}
            step={15}
            value={draft.durationMinutes}
            onChange={(e) =>
              onChange({ durationMinutes: Number(e.target.value) || 60 })
            }
          />
        </label>
        <label className="is-wide">
          Notes / request
          <textarea
            rows={3}
            value={draft.notes}
            onChange={(e) => onChange({ notes: e.target.value })}
            placeholder="What they asked for…"
          />
        </label>
        <label className="is-wide">
          Access notes
          <input
            value={draft.accessNotes}
            onChange={(e) => onChange({ accessNotes: e.target.value })}
            placeholder="Gate code, dock hours…"
          />
        </label>
      </div>
      <div className="intake-draft-actions">
        <button type="submit" className="btn btn-primary">
          Review &amp; send to Dispatch
        </button>
      </div>
    </form>
  );
}
