/**
 * Call the Next.js shared Exception rulebook cron.
 * Requires JOBSFLOW_APP_URL + SUPABASE_SERVICE_ROLE_KEY (same as QBO cron).
 */

export async function postBackofficeCron(opts) {
  const { appUrl, serviceRoleKey, body, log, timeoutMs = 5 * 60_000 } = opts;
  if (!appUrl) {
    throw new Error("JOBSFLOW_APP_URL unset — cannot run shared Exception sweeps");
  }
  const res = await fetch(`${appUrl}/api/backoffice/cron`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${serviceRoleKey}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.ok) {
    const err = json?.error ?? `HTTP ${res.status}`;
    log?.("error", "backoffice_cron_failed", { status: res.status, error: err, body });
    throw new Error(err);
  }
  return json;
}
