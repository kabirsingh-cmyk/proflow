/** Snapshot a visit handoff before the clock or assignee can move again. */

type JobLike = {
  id: string;
  assigneeId: string | null;
  status: string;
  currentVisitIndex?: number;
  onSiteAccumulatedMs?: number;
  startedAt?: string | null;
};

type Capture = (
  before: JobLike,
  after: JobLike,
  orgId: string | null,
) => void;

let registeredCapture: Capture | null = null;

export function registerVisitHandoffCapture(capture: Capture) {
  registeredCapture = capture;
}

type Handoff = {
  id: string;
  jobId: string;
  visitIndex: number;
  outgoingMemberId: string;
  incomingMemberId: string | null;
  elapsedMs: number;
  priorElapsedMs: number;
  outgoingStartMs: number;
  incomingStartMs: number;
  outgoingTotalMs: number | null;
};

type Cursor = {
  jobId: string;
  visitIndex: number;
  lastHandoffElapsedMs: number;
  segmentStartMs: Record<string, number>;
  assigneeId?: string | null;
  rowMs?: Record<string, number>;
};

type Row = {
  id: string;
  memberId: string | null;
  jobId: string | null;
  visitIndex: number | null;
  durationMs: number;
  hours: number;
  source: string;
  status: string;
  endedAt: string | null;
  updatedAt: string;
};

function storageKey(base: string, orgId: string | null): string {
  return orgId ? `${base}:${orgId}` : base;
}

function readJson<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function laborHours(ms: number): number {
  if (!ms || ms <= 0) return 0;
  return Math.max(0.25, Math.round((ms / 3_600_000) * 4) / 4);
}

function visitRows(entries: Row[], jobId: string, visitIndex: number): Row[] {
  return entries.filter(
    (entry) =>
      entry.source === "visit" &&
      entry.jobId === jobId &&
      (entry.visitIndex || 1) === visitIndex,
  );
}

function elapsedMs(job: JobLike, nowMs: number): number {
  if (job.status === "in_progress" && job.startedAt) {
    const started = Date.parse(job.startedAt);
    const running = Number.isFinite(started) ? Math.max(0, nowMs - started) : 0;
    return Math.max(0, Math.round((job.onSiteAccumulatedMs || 0) + running));
  }
  return Math.max(0, Math.round(job.onSiteAccumulatedMs || 0));
}

/** Record the handoff immediately, using the rows as they are right now. */
export function captureVisitHandoffNow(
  before: JobLike | null | undefined,
  after: JobLike | null | undefined,
  orgId: string | null,
): void {
  if (typeof window === "undefined" || !before || !after) return;
  if (registeredCapture) {
    registeredCapture(before, after, orgId);
    return;
  }
  if (before.assigneeId === after.assigneeId) return;
  if (!before.assigneeId) return;
  if (before.status !== "in_progress" && before.status !== "paused") return;

  const visitIndex = before.currentVisitIndex || 1;
  const elapsed = elapsedMs(before, Date.now());
  const cursorKey = storageKey("proflow.timesheets.visit-handoff.v1", orgId);
  const pendingKey = storageKey("proflow.timesheets.visit-pending.v1", orgId);
  const rowsKey = storageKey("proflow.timesheets.v1", orgId);
  const savesKey = storageKey("proflow.timesheets.pending.v1", orgId);

  const cursors = readJson<Cursor[]>(cursorKey, []);
  const storedCursor = cursors.find(
    (row) => row.jobId === before.id && row.visitIndex === visitIndex,
  );
  const state = readJson<{ entries?: Row[] }>(rowsKey, { entries: [] });
  const entries = Array.isArray(state.entries) ? state.entries : [];
  const rows = visitRows(entries, before.id, visitIndex);
  const noted = storedCursor?.rowMs ?? {};
  const rowsMatch =
    Boolean(storedCursor) &&
    rows.every((entry) => {
      if (!entry.memberId || entry.memberId === before.assigneeId) return true;
      return noted[entry.memberId] === entry.durationMs;
    }) &&
    Object.entries(noted).every(([memberId, durationMs]) => {
      if (memberId === before.assigneeId) return true;
      const row = rows.find((entry) => entry.memberId === memberId);
      return Boolean(row && row.durationMs === durationMs);
    });
  const cursor =
    storedCursor &&
    storedCursor.assigneeId !== undefined &&
    (storedCursor.assigneeId ?? null) === (before.assigneeId ?? null) &&
    rowsMatch
      ? storedCursor
      : undefined;
  const priorElapsedMs = cursor?.lastHandoffElapsedMs ?? 0;
  const outgoingStartMs = cursor?.segmentStartMs[before.assigneeId] ?? 0;
  const incomingStartMs = after.assigneeId
    ? (rows.find((entry) => entry.memberId === after.assigneeId)?.durationMs ?? 0)
    : 0;
  const outgoing = rows.find((entry) => entry.memberId === before.assigneeId);
  let outgoingTotalMs: number | null = null;
  if (cursor) {
    outgoingTotalMs = Math.max(0, outgoingStartMs + (elapsed - priorElapsedMs));
  } else if (outgoing) {
    const others = rows
      .filter(
        (entry) =>
          entry.memberId &&
          entry.memberId !== before.assigneeId &&
          entry.memberId !== after.assigneeId,
      )
      .reduce((sum, entry) => sum + Math.max(0, entry.durationMs || 0), 0);
    outgoingTotalMs = Math.max(0, elapsed - others - incomingStartMs);
  }

  const handoff: Handoff = {
    id: `${before.id}:${visitIndex}:${before.assigneeId}:${elapsed}:${Date.now()}`,
    jobId: before.id,
    visitIndex,
    outgoingMemberId: before.assigneeId,
    incomingMemberId: after.assigneeId,
    elapsedMs: elapsed,
    priorElapsedMs,
    outgoingStartMs,
    incomingStartMs,
    outgoingTotalMs,
  };
  const pending = readJson<Handoff[]>(pendingKey, []).filter(
    (row) => row.id !== handoff.id,
  );
  pending.push(handoff);
  window.localStorage.setItem(pendingKey, JSON.stringify(pending));

  if (outgoing && outgoingTotalMs != null && outgoing.status === "draft") {
    const nextEntries = entries.map((entry) =>
      entry.id === outgoing.id
        ? {
            ...entry,
            durationMs: outgoingTotalMs,
            hours: outgoingTotalMs > 0 ? laborHours(outgoingTotalMs) : 0,
            endedAt: entry.endedAt || new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          }
        : entry,
    );
    window.localStorage.setItem(
      rowsKey,
      JSON.stringify({ ...state, entries: nextEntries }),
    );
    const saves = readJson<string[]>(savesKey, []);
    if (!saves.includes(outgoing.id)) saves.push(outgoing.id);
    window.localStorage.setItem(savesKey, JSON.stringify(saves));
  }

  const nextCursor: Cursor = {
    jobId: before.id,
    visitIndex,
    lastHandoffElapsedMs: elapsed,
    assigneeId: after.assigneeId,
    rowMs: Object.fromEntries(
      visitRows(
        outgoing && outgoingTotalMs != null
          ? entries.map((entry) =>
              entry.id === outgoing.id
                ? { ...entry, durationMs: outgoingTotalMs }
                : entry,
            )
          : entries,
        before.id,
        visitIndex,
      )
        .filter((entry) => entry.memberId)
        .map((entry) => [entry.memberId as string, Math.max(0, entry.durationMs || 0)]),
    ),
    segmentStartMs: {
      ...(cursor?.segmentStartMs ?? {}),
      [before.assigneeId]: outgoingTotalMs ?? outgoingStartMs,
      ...(after.assigneeId ? { [after.assigneeId]: incomingStartMs } : {}),
    },
  };
  window.localStorage.setItem(
    cursorKey,
    JSON.stringify([
      ...cursors.filter(
        (row) => !(row.jobId === before.id && row.visitIndex === visitIndex),
      ),
      nextCursor,
    ]),
  );
}
