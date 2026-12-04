"use client";

import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import type { AgentBoard, AgentJob } from "@/lib/agent/types";

const DEMO_KEY = "pf_becca_demo_local";
const DEFAULT_DATE = "2026-12-04";

type LogEntry = {
  id: string;
  at: string;
  label: string;
  ok: boolean;
  body: unknown;
};

export function BeccaMockClient() {
  const [apiKey, setApiKey] = useState(DEMO_KEY);
  const [date, setDate] = useState(DEFAULT_DATE);
  const [board, setBoard] = useState<AgentBoard | null>(null);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [isPending, startTransition] = useTransition();

  const unassigned = useMemo(
    () => board?.lanes.find((lane) => lane.kind === "unassigned")?.jobs ?? [],
    [board],
  );

  function pushLog(label: string, ok: boolean, body: unknown) {
    setLogs((prev) => [
      {
        id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
        at: new Date().toLocaleTimeString("en-US", {
          timeZone: "America/Los_Angeles",
        }),
        label,
        ok,
        body,
      },
      ...prev,
    ].slice(0, 12));
  }

  async function agentFetch(path: string, init?: RequestInit) {
    const res = await fetch(path, {
      ...init,
      headers: {
        Authorization: `Bearer ${apiKey.trim()}`,
        "Content-Type": "application/json",
        ...(init?.headers || {}),
      },
    });
    const json = await res.json();
    return { res, json };
  }

  function listBoard() {
    startTransition(async () => {
      const { res, json } = await agentFetch(
        `/api/agent/v1/dispatch/board?date=${encodeURIComponent(date)}`,
      );
      pushLog("GET board", res.ok, json);
      if (res.ok && json.board) setBoard(json.board as AgentBoard);
    });
  }

  function assignJob(job: AgentJob, crewId = "crew-bay") {
    startTransition(async () => {
      const { res, json } = await agentFetch("/api/agent/v1/dispatch/assign", {
        method: "POST",
        body: JSON.stringify({
          jobId: job.id,
          date,
          mode: "crew",
          crewId,
          force: true,
        }),
      });
      pushLog(`POST assign ${job.title}`, res.ok, json);
      if (res.ok) listBoard();
    });
  }

  function setStatus(job: AgentJob, status: string) {
    startTransition(async () => {
      const { res, json } = await agentFetch("/api/agent/v1/dispatch/status", {
        method: "POST",
        body: JSON.stringify({ jobId: job.id, status }),
      });
      pushLog(`POST status → ${status}`, res.ok, json);
      if (res.ok) listBoard();
    });
  }

  function runProofLoop() {
    startTransition(async () => {
      await agentFetch("/api/agent/v1/demo/reset", { method: "POST" });
      const boardRes = await agentFetch(
        `/api/agent/v1/dispatch/board?date=${encodeURIComponent(date)}`,
      );
      pushLog("Proof · board", boardRes.res.ok, boardRes.json);
      const boardData = boardRes.json.board as AgentBoard | undefined;
      if (!boardData) return;
      setBoard(boardData);

      const target =
        boardData.lanes.find((lane) => lane.kind === "unassigned")?.jobs[0] ||
        boardData.jobs.find((job) => !job.crewId && !job.assigneeId);

      if (!target) {
        pushLog("Proof · no unassigned job", false, { error: "empty pool" });
        return;
      }

      const assignRes = await agentFetch("/api/agent/v1/dispatch/assign", {
        method: "POST",
        body: JSON.stringify({
          jobId: target.id,
          date,
          mode: "crew",
          crewId: "crew-bay",
          force: true,
        }),
      });
      pushLog("Proof · assign → Bay", assignRes.res.ok, assignRes.json);

      const statusRes = await agentFetch("/api/agent/v1/dispatch/status", {
        method: "POST",
        body: JSON.stringify({ jobId: target.id, status: "en_route" }),
      });
      pushLog("Proof · status → en_route", statusRes.res.ok, statusRes.json);

      const finalBoard = await agentFetch(
        `/api/agent/v1/dispatch/board?date=${encodeURIComponent(date)}`,
      );
      pushLog("Proof · board after mutations", finalBoard.res.ok, finalBoard.json);
      if (finalBoard.json.board) setBoard(finalBoard.json.board as AgentBoard);
    });
  }

  function resetDemo() {
    startTransition(async () => {
      const { res, json } = await agentFetch("/api/agent/v1/demo/reset", {
        method: "POST",
      });
      pushLog("POST demo/reset", res.ok, json);
      if (res.ok) listBoard();
    });
  }

  return (
    <div className="becca-mock">
      <section className="hero-band">
        <div>
          <p className="section-kicker">Integrations · Becca</p>
          <h1 className="page-title">Mock agent client</h1>
          <p className="page-lede">
            Calls the real Proflow agent API with a Bearer key — list the day
            board, assign/rebalance, and push status. Same path GetBecca (or any
            receptionist plug-in) will use.
          </p>
        </div>
        <Link href="/profile#integrations" className="btn btn-ghost">
          Integrations settings
        </Link>
      </section>

      <section className="panel becca-mock-controls">
        <div className="field-grid-2">
          <label className="field">
            <span className="field-label">API key</span>
            <input
              className="field-control"
              value={apiKey}
              onChange={(event) => setApiKey(event.target.value)}
              spellCheck={false}
            />
          </label>
          <label className="field">
            <span className="field-label">Board date</span>
            <input
              className="field-control"
              type="date"
              value={date}
              onChange={(event) => setDate(event.target.value)}
            />
          </label>
        </div>
        <div className="panel-actions form-actions">
          <button
            type="button"
            className="btn btn-primary"
            disabled={isPending}
            onClick={listBoard}
          >
            List board
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={isPending}
            onClick={runProofLoop}
          >
            Run proof loop
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            disabled={isPending}
            onClick={resetDemo}
          >
            Reset demo board
          </button>
        </div>
      </section>

      {board ? (
        <section className="panel">
          <div className="panel-head panel-head-spread">
            <div>
              <h2 className="panel-title">
                {board.org.name} · {board.date}
              </h2>
              <p className="field-hint">
                mode={board.mode} · {board.jobs.length} jobs ·{" "}
                {unassigned.length} unassigned
              </p>
            </div>
          </div>
          <div className="becca-lane-grid">
            {board.lanes.map((lane) => (
              <div key={lane.id} className="becca-lane">
                <header>
                  <strong>{lane.label}</strong>
                  <span>{lane.jobs.length}</span>
                </header>
                <ul>
                  {lane.jobs.map((job) => (
                    <li key={job.id}>
                      <div>
                        <strong>{job.title}</strong>
                        <span>
                          {job.startTime} · {job.status}
                        </span>
                      </div>
                      <div className="becca-job-actions">
                        {lane.kind === "unassigned" ? (
                          <button
                            type="button"
                            className="btn btn-primary btn-tiny"
                            disabled={isPending}
                            onClick={() => assignJob(job)}
                          >
                            Assign Bay
                          </button>
                        ) : null}
                        <button
                          type="button"
                          className="btn btn-ghost btn-tiny"
                          disabled={isPending}
                          onClick={() => setStatus(job, "en_route")}
                        >
                          En route
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-tiny"
                          disabled={isPending}
                          onClick={() => setStatus(job, "in_progress")}
                        >
                          Arrive
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      <section className="panel">
        <h2 className="panel-title">API log</h2>
        {logs.length === 0 ? (
          <p className="field-hint">
            Run <strong>List board</strong> or <strong>Run proof loop</strong>{" "}
            to prove mutations.
          </p>
        ) : (
          <ul className="becca-log">
            {logs.map((entry) => (
              <li key={entry.id} className={entry.ok ? "is-ok" : "is-bad"}>
                <div className="becca-log-head">
                  <span>{entry.at} PT</span>
                  <strong>{entry.label}</strong>
                  <span>{entry.ok ? "ok" : "error"}</span>
                </div>
                <pre>{JSON.stringify(entry.body, null, 2)}</pre>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
