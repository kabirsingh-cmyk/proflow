/**
 * Jobsflow background worker scaffold.
 * Boots, verifies Supabase env presence, heartbeats, and exits cleanly on SIGTERM.
 * No queue product yet — replace the tick loop when real jobs land.
 */

const HEARTBEAT_MS = Number(process.env.WORKER_HEARTBEAT_MS || 30_000);
const SUPABASE_URL = process.env.SUPABASE_URL?.trim() || "";
const SUPABASE_SERVICE_ROLE_KEY =
  process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || "";

let shuttingDown = false;
let heartbeatTimer = null;
let tick = 0;

function envReady() {
  return Boolean(SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY);
}

function log(level, message, extra = {}) {
  const line = {
    ts: new Date().toISOString(),
    level,
    service: "proflow-worker",
    message,
    ...extra,
  };
  const out = level === "error" ? console.error : console.log;
  out(JSON.stringify(line));
}

async function healthCheck() {
  const ready = envReady();
  if (!ready) {
    return {
      ok: false,
      reason: "missing_supabase_env",
      hasUrl: Boolean(SUPABASE_URL),
      hasServiceRoleKey: Boolean(SUPABASE_SERVICE_ROLE_KEY),
    };
  }

  try {
    const base = SUPABASE_URL.replace(/\/$/, "");
    const res = await fetch(`${base}/auth/v1/health`, {
      headers: {
        apikey: SUPABASE_SERVICE_ROLE_KEY,
        Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
      },
      signal: AbortSignal.timeout(8_000),
    });
    return {
      ok: res.ok,
      status: res.status,
      supabaseReachable: res.ok,
    };
  } catch (err) {
    return {
      ok: false,
      reason: "supabase_unreachable",
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

async function onHeartbeat() {
  if (shuttingDown) return;
  tick += 1;
  const health = await healthCheck();
  log(health.ok ? "info" : "warn", "heartbeat", {
    tick,
    health,
  });
}

function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  log("info", "shutdown_begin", { signal });
  if (heartbeatTimer) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }
  log("info", "shutdown_complete", { ticks: tick });
  process.exit(0);
}

async function main() {
  log("info", "boot", {
    node: process.version,
    envReady: envReady(),
    hasUrl: Boolean(SUPABASE_URL),
    hasServiceRoleKey: Boolean(SUPABASE_SERVICE_ROLE_KEY),
    heartbeatMs: HEARTBEAT_MS,
  });

  const initial = await healthCheck();
  log(initial.ok ? "info" : "warn", "health_check", { health: initial });

  if (!envReady()) {
    log(
      "warn",
      "waiting_for_env",
      {
        hint: "Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in the Render Dashboard.",
      },
    );
  }

  heartbeatTimer = setInterval(() => {
    void onHeartbeat();
  }, HEARTBEAT_MS);

  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}

main().catch((err) => {
  log("error", "fatal", {
    error: err instanceof Error ? err.message : String(err),
  });
  process.exit(1);
});
