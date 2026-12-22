/**
 * Jobsflow background worker — thin scheduler for the shared Exception rulebook.
 *
 * Loop (serial, one tick at a time):
 *  - every WORKER_POLL_MS: consume new flow_events (durable cursor) and
 *    ask the web app to re-run affected sweeps for that org;
 *  - every WORKER_SWEEP_MS (and once at boot): full shared rulebook sweep
 *    via POST JOBSFLOW_APP_URL/api/backoffice/cron
 *    (bearer = JOBSFLOW_CRON_SECRET);
 *  - every QUICKBOOKS_SYNC_MS: QuickBooks cron on the web app.
 *
 * Eligibility / fingerprints live in the Next.js app (`ai-candidates.ts`).
 * This process does not call OpenAI and does not duplicate propose rules.
 *
 * `node index.js --once` runs one event pass + one full sweep and exits.
 */

import { createClient } from "@supabase/supabase-js";
import { postBackofficeCron } from "./lib/app-sweep.js";
import { consumeEvents } from "./lib/events.js";

const POLL_MS = Number(process.env.WORKER_POLL_MS || 15_000);
const SWEEP_MS = Number(process.env.WORKER_SWEEP_MS || 15 * 60_000);
const SUPABASE_URL = process.env.SUPABASE_URL?.trim() || "";
const SUPABASE_SERVICE_ROLE_KEY =
  process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || "";
const ONCE = process.argv.includes("--once");
const APP_URL = (process.env.JOBSFLOW_APP_URL?.trim() || "").replace(/\/+$/, "");
const CRON_SECRET = process.env.JOBSFLOW_CRON_SECRET?.trim() || "";
const QBO_SYNC_MS = Number(process.env.QUICKBOOKS_SYNC_MS || 15 * 60_000);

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

const cronCtx = {
  appUrl: APP_URL,
  cronSecret: CRON_SECRET,
};

async function fullSweep() {
  const started = Date.now();
  const json = await postBackofficeCron({
    appUrl: APP_URL,
    cronSecret: CRON_SECRET,
    body: { mode: "full" },
    log,
  });
  let created = 0;
  let expired = 0;
  let superseded = 0;
  let failed = 0;
  for (const org of json.results ?? []) {
    if (org.error) {
      failed += 1;
      log("error", "sweep_org_failed", { orgId: org.orgId, error: org.error });
      continue;
    }
    for (const s of org.sweeps ?? []) {
      created += s.created ?? 0;
      expired += s.expired ?? 0;
      superseded += s.superseded ?? 0;
      if (s.created || s.expired || s.superseded) {
        log("info", "sweep", { orgId: org.orgId, ...s });
      }
    }
  }
  log("info", "full_sweep_done", {
    ms: Date.now() - started,
    orgs: json.orgs ?? 0,
    created,
    expired,
    superseded,
    failed,
  });
  return json;
}

async function tick() {
  ticks += 1;
  try {
    const res = await consumeEvents(sb, cronCtx, log);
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
      headers: { authorization: `Bearer ${CRON_SECRET}` },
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
  if (tickPromise) await tickPromise;
  log("info", "shutdown_complete", { ticks });
  process.exit(0);
}

async function main() {
  log("info", "boot", {
    node: process.version,
    envReady: Boolean(sb),
    pollMs: POLL_MS,
    sweepMs: SWEEP_MS,
    appUrl: APP_URL || "off (JOBSFLOW_APP_URL unset)",
    quickbooksSync: APP_URL
      ? { appUrl: APP_URL, everyMs: QBO_SYNC_MS }
      : "off (JOBSFLOW_APP_URL unset)",
    once: ONCE,
    rulebook: "shared via /api/backoffice/cron",
    openaiPropose: "off (Ask AI on web only)",
  });

  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));

  if (!sb) {
    log("warn", "waiting_for_env", {
      hint: "Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in the Render Dashboard.",
    });
    if (ONCE) process.exit(1);
    setInterval(() => log("warn", "waiting_for_env"), 60_000);
    return;
  }

  if (!APP_URL) {
    log("warn", "waiting_for_app_url", {
      hint: "Set JOBSFLOW_APP_URL so Exception sweeps use the shared web rulebook.",
    });
    if (ONCE) process.exit(1);
    setInterval(() => log("warn", "waiting_for_app_url"), 60_000);
    return;
  }

  if (!CRON_SECRET) {
    log("warn", "waiting_for_cron_secret", {
      hint: "Set JOBSFLOW_CRON_SECRET to the same value as the web app. Do not use the service role key.",
    });
    if (ONCE) process.exit(1);
    setInterval(() => log("warn", "waiting_for_cron_secret"), 60_000);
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
