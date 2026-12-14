/**
 * flow_events consumer — polls flow_events.seq with a durable cursor in
 * worker_cursors, then asks the Next.js shared rulebook to re-run affected
 * sweeps for that org (`POST /api/backoffice/cron`).
 *
 * Why polling, not Realtime: Realtime has no replay; this cursor is restart-safe.
 */

import { postBackofficeCron } from "./app-sweep.js";
import { KIND_TO_SWEEPS } from "./sweep-meta.js";

const CURSOR = "backoffice-events";
const BATCH = 500;

async function readCursor(sb) {
  const { data, error } = await sb
    .from("worker_cursors")
    .select("last_seq")
    .eq("name", CURSOR)
    .maybeSingle();
  if (error) throw error;
  return data ? Number(data.last_seq) : null;
}

async function writeCursor(sb, seq) {
  const { error } = await sb
    .from("worker_cursors")
    .upsert({ name: CURSOR, last_seq: seq, updated_at: new Date().toISOString() });
  if (error) throw error;
}

/**
 * One pass. Returns { events, sweeps } processed. The cursor only advances
 * after every triggered sweep succeeded, so a failure retries next pass.
 */
export async function consumeEvents(sb, ctx, log) {
  const { appUrl, serviceRoleKey } = ctx;
  let cursor = await readCursor(sb);
  if (cursor === null) {
    // First boot: don't replay history — the boot sweep covers current state.
    const { data, error } = await sb
      .from("flow_events")
      .select("seq")
      .order("seq", { ascending: false })
      .limit(1);
    if (error) throw error;
    cursor = data[0] ? Number(data[0].seq) : 0;
    await writeCursor(sb, cursor);
    log("info", "event_cursor_initialized", { cursor });
    return { events: 0, sweeps: 0 };
  }

  const { data: events, error } = await sb
    .from("flow_events")
    .select("seq, id, organization_id, kind")
    .gt("seq", cursor)
    .order("seq", { ascending: true })
    .limit(BATCH);
  if (error) throw error;
  if (!events.length) return { events: 0, sweeps: 0 };

  // org → sweep name → latest triggering event id
  const work = new Map();
  for (const ev of events) {
    for (const sweep of KIND_TO_SWEEPS[ev.kind] ?? []) {
      const perOrg = work.get(ev.organization_id) ?? new Map();
      perOrg.set(sweep, ev.id);
      work.set(ev.organization_id, perOrg);
    }
  }

  let sweeps = 0;
  for (const [orgId, perOrg] of work) {
    const names = [...perOrg.keys()];
    // One source event id is enough for audit; use the latest among this batch.
    let sourceFlowEventId = null;
    for (const id of perOrg.values()) sourceFlowEventId = id;
    const json = await postBackofficeCron({
      appUrl,
      serviceRoleKey,
      body: {
        mode: "org",
        organizationId: orgId,
        sweeps: names,
        sourceFlowEventId,
      },
      log,
    });
    sweeps += json.sweeps?.length ?? names.length;
    for (const s of json.sweeps ?? []) {
      if (s.created || s.expired || s.superseded) {
        log("info", "event_sweep", { orgId, ...s });
      }
    }
  }

  const last = Number(events[events.length - 1].seq);
  await writeCursor(sb, last);
  return { events: events.length, sweeps, cursor: last };
}
