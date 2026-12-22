/**
 * Call the Next.js shared Exception rulebook cron.
 * Requires JOBSFLOW_APP_URL + JOBSFLOW_CRON_SECRET.
 */

export async function postBackofficeCron(opts) {
  const { appUrl, cronSecret, body, log, timeoutMs = 5 * 60_000 } = opts;
  if (!appUrl) {
    throw new Error("JOBSFLOW_APP_URL unset — cannot run shared Exception sweeps");
  }
  if (!cronSecret) {
    throw new Error("JOBSFLOW_CRON_SECRET unset — cannot call the web cron");
  }
  const res = await fetch(`${appUrl}/api/backoffice/cron`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${cronSecret}`,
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
