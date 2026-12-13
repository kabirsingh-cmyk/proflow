/**
 * Jobsflow background worker — Backoffice Agent runtime.
 *
 * Loop (serial, one tick at a time):
 *  - every WORKER_POLL_MS: consume new flow_events (durable cursor) and
 *    re-run the sweeps those events affect, for that org only;
 *  - every WORKER_SWEEP_MS (and once at boot): run every sweep for every org;
 *  - every QUICKBOOKS_SYNC_MS: ask the web app to sync QuickBooks for every
 *    connected org (POST JOBSFLOW_APP_URL/api/integrations/quickbooks/cron,
 *    bearer = the service role key). Runs on its own timer so a slow pull
 *    never holds up events or sweeps. Off when JOBSFLOW_APP_URL is unset.
 *
 * Writes backoffice_proposals (source = agent) + a flow_events row per
 * proposal. Never mutates money/stock: the office confirms on the
 * Exception desk. Service role bypasses RLS — all tenant queries filter by
 * organization_id.
 *
 * `node index.js --once` runs one event pass + one full sweep and exits.
 */

import { createClient } from "@supabase/supabase-js";
import { getAiModel, isOpenAiConfigured } from "./lib/ai-propose.js";
import { consumeEvents } from "./lib/events.js";
import { CONFIG, runSweep, SWEEPS } from "./lib/sweeps.js";

const POLL_MS = Number(process.env.WORKER_POLL_MS || 15_000);
const SWEEP_MS = Number(process.env.WORKER_SWEEP_MS || 15 * 60_000);
const SUPABASE_URL = process.env.SUPABASE_URL?.trim() || "";
const SUPABASE_SERVICE_ROLE_KEY =
  process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || "";
const ONCE = process.argv.includes("--once");
const APP_URL = (process.env.JOBSFLOW_APP_URL?.trim() || "").replace(/\/+$/, "");
const QBO_SYNC_MS = Number(process.env.QUICKBOOKS_SYNC_MS || 15 * 60_000);
const DEFAULT_TZ = "America/Los_Angeles";

let shuttingDown = false;
let timer = null;
let tickPromise = null;
let nextSweepAt = 0;
let ticks = 0;
let qboTimer = null;

function log(level, message, extra = {}) {
  const line = {
    ts: new Date().toISOString(),
    level,
    service: "proflow-worker",
    message,
    ...extra,
  };
  (level === "error" ? console.error : console.log)(JSON.stringify(line));
}

function errInfo(err) {
  if (err && typeof err === "object" && "message" in err) {
    return { error: err.message, code: err.code ?? null };
  }
  return { error: String(err) };
}

const sb =
  SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY
    ? createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
        auth: { persistSession: false, autoRefreshToken: false },
      })
    : null;

function toOrg(row) {
  const tz = row.settings?.timezone;
  return { id: row.id, timeZone: typeof tz === "string" && tz ? tz : DEFAULT_TZ };
}

async function loadOrg(orgId) {
  const { data, error } = await sb
    .from("organizations")
    .select("id, settings")
    .eq("id", orgId)
    .maybeSingle();
  if (error) throw error;
  return data ? toOrg(data) : null;
}

async function fullSweep() {
  const started = Date.now();
  const { data: orgs, error } = await sb.from("organizations").select("id, settings");
  if (error) throw error;
  const totals = { orgs: orgs.length, created: 0, duplicate: 0, blocked: 0, expired: 0, superseded: 0, failed: 0 };
  for (const row of orgs) {
    const org = toOrg(row);
    for (const name of Object.keys(SWEEPS)) {
      if (shuttingDown) return totals;
      try {
        const stats = await runSweep(sb, name, org, { log });
        for (const k of ["created", "duplicate", "blocked", "expired", "superseded"]) {
          totals[k] += stats[k];
        }
        if (stats.created || stats.expired || stats.superseded) {
          log("info", "sweep", { orgId: org.id, sweep: name, ...stats });
        }
      } catch (err) {
        // One org/sweep failing must not starve the rest.
        totals.failed += 1;
        log("error", "sweep_failed", { orgId: org.id, sweep: name, ...errInfo(err) });
      }
    }
  }
  log("info", "full_sweep_done", { ms: Date.now() - started, ...totals });
  return totals;
}

async function tick() {
  ticks += 1;
  try {
    const res = await consumeEvents(sb, loadOrg, log);
    if (res.events) log("info", "events_consumed", res);
  } catch (err) {
    log("error", "events_failed", errInfo(err));
  }
  if (!shuttingDown && Date.now() >= nextSweepAt) {
    nextSweepAt = Date.now() + SWEEP_MS;
    try {
      await fullSweep();
    } catch (err) {
      log("error", "full_sweep_failed", errInfo(err));
    }
  }
}

async function syncQuickBooks() {
  const started = Date.now();
  try {
    const res = await fetch(`${APP_URL}/api/integrations/quickbooks/cron`, {
      method: "POST",
      headers: { authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}` },
      signal: AbortSignal.timeout(5 * 60_000),
    });
    const body = await res.json().catch(() => null);
    if (!res.ok || !body?.ok) {
      log("error", "qbo_sync_failed", { status: res.status, error: body?.error ?? null });
      return;
    }
    for (const org of body.orgs ?? []) {
      log(org.ok ? "info" : "error", "qbo_sync_org", org);
    }
    log("info", "qbo_sync_done", { ms: Date.now() - started, orgs: body.orgs?.length ?? 0 });
  } catch (err) {
    log("error", "qbo_sync_failed", errInfo(err));
  }
}

function scheduleQuickBooks() {
  if (shuttingDown || !APP_URL) return;
  qboTimer = setTimeout(() => {
    void syncQuickBooks().finally(scheduleQuickBooks);
  }, QBO_SYNC_MS);
}

function schedule() {
  if (shuttingDown) return;
  timer = setTimeout(() => {
    tickPromise = tick().finally(() => {
      tickPromise = null;
      schedule();
    });
  }, POLL_MS);
}

async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  log("info", "shutdown_begin", { signal });
  if (timer) clearTimeout(timer);
  if (qboTimer) clearTimeout(qboTimer);
  if (tickPromise) await tickPromise; // finish in-flight writes (render.yaml allows 30s)
  // An in-flight QuickBooks sync runs on the web app; it finishes there.
  log("info", "shutdown_complete", { ticks });
  process.exit(0);
}

async function main() {
  log("info", "boot", {
    node: process.version,
    envReady: Boolean(sb),
    pollMs: POLL_MS,
    sweepMs: SWEEP_MS,
    quickbooksSync: APP_URL ? { appUrl: APP_URL, everyMs: QBO_SYNC_MS } : "off (JOBSFLOW_APP_URL unset)",
    once: ONCE,
    config: CONFIG,
    openai: isOpenAiConfigured()
      ? { configured: true, model: getAiModel() }
      : { configured: false },
  });

  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));

  if (!sb) {
    // Stay up so Render can redeploy once secrets are set.
    log("warn", "waiting_for_env", {
      hint: "Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in the Render Dashboard.",
    });
    if (ONCE) process.exit(1);
    setInterval(() => log("warn", "waiting_for_env"), 60_000);
    return;
  }

  if (ONCE) {
    await tick();
    process.exit(0);
  }

  tickPromise = tick().finally(() => {
    tickPromise = null;
    schedule();
  });
  scheduleQuickBooks();
}

main().catch((err) => {
  log("error", "fatal", errInfo(err));
  process.exit(1);
});
