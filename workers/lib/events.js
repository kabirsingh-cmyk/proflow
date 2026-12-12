/**
 * flow_events consumer — polls flow_events.seq with a durable cursor in
 * worker_cursors.
 *
 * Why polling, not Realtime: Realtime has no replay, so anything emitted
 * while the worker is down or reconnecting is lost; we'd need this cursor
 * for catch-up anyway. Polling the indexed seq every few seconds is one
 * cheap query and is restart-safe.
 *
 * Events don't create proposals directly: each relevant kind re-runs the
 * matching sweep for that org right away (e.g. invoice.paid expires the
 * pending follow-up in seconds instead of at the next timed sweep). Sweeps
 * are idempotent, so replaying an event after a crash is harmless.
 *
 * Known gap: identity values are assigned at insert, not commit, so a slow
 * transaction can commit a lower seq after we've moved past it. That event
 * is then skipped by this lane; the timed sweep still picks the condition
 * up (it reads current state, not events).
 *
 * The cursor read is the one cross-org query (it's a global stream); every
 * sweep it triggers is org-scoped.
 */

import { runSweep } from "./sweeps.js";

const CURSOR = "backoffice-events";
const BATCH = 500;

const KIND_TO_SWEEPS = {
  "job.completed": ["invoice_ready"],
  "invoice.created": ["invoice_ready", "invoice_underbill"],
  "invoice.sent": ["invoice_followup", "invoice_underbill"],
  "invoice.paid": ["invoice_followup", "invoice_underbill"],
  "invoice.voided": ["invoice_ready", "invoice_followup", "invoice_underbill"],
  "quote.sent": ["quote_followup"],
  "quote.accepted": ["quote_followup", "parts_return_visit_unlock"],
  "quote.declined": ["quote_followup"],
  "quote.voided": ["quote_followup"],
  "quote.created": ["quote_lines", "parts_catalogize"],
  "assessment.created": ["quote_from_assessment"],
  "assessment.booked": ["quote_from_assessment"],
  "job.en_route": ["en_route_notify"],
  "timesheet.submitted": ["timesheet_submit"],
  "timesheet.approved": ["timesheet_submit"],
  "timesheet.locked": ["timesheet_submit"],
  "job.created": ["parts_job_pick"],
  "job.updated": ["parts_job_pick"],
};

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
export async function consumeEvents(sb, loadOrg, log) {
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
    const org = await loadOrg(orgId);
    if (!org) continue; // org deleted
    for (const [name, eventId] of perOrg) {
      const stats = await runSweep(sb, name, org, { sourceFlowEventId: eventId, log });
      sweeps += 1;
      if (stats.created || stats.expired || stats.superseded) {
        log("info", "event_sweep", { orgId, sweep: name, eventId, ...stats });
      }
    }
  }

  const last = Number(events[events.length - 1].seq);
  await writeCursor(sb, last);
  return { events: events.length, sweeps, cursor: last };
}
