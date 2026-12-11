/**
 * Pure helpers for en_route.notify_propose — late vs scheduled window.
 * Worker mirrors the fingerprint/stage math in sweeps.js.
 */

export const EN_ROUTE_LATE_GRACE_MINUTES = 10;
/** One-shot stages: re-propose only when lateness crosses the next bucket. */
export const EN_ROUTE_LATE_STAGES = [10, 20, 40] as const;

export type EnRouteLateJob = {
  id: string;
  date: string;
  startTime: string;
  durationMinutes: number;
  liveEtaMinutes: number | null;
  liveEtaStatus: "ok" | "unavailable" | null;
  status: string;
};

export function enRouteNotifyFingerprint(
  jobId: string,
  lateStage: number,
): string {
  return `en_route.notify:${jobId}:late${lateStage}`;
}

export function stageForMinutesLate(minutesLate: number): number | null {
  if (minutesLate < EN_ROUTE_LATE_GRACE_MINUTES) return null;
  let stage: number = EN_ROUTE_LATE_STAGES[0];
  for (const s of EN_ROUTE_LATE_STAGES) {
    if (minutesLate >= s) stage = s;
  }
  return stage;
}

/** HH:mm → minutes from midnight. */
export function wallTimeToMinutes(hhmm: string): number | null {
  if (!/^\d{2}:\d{2}$/.test(hhmm)) return null;
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

/**
 * Minutes late vs scheduled window start: projected arrival (now + ETA)
 * minus window start, in the job's calendar day / org timezone.
 * Returns null when ETA isn't usable.
 */
export function minutesLateVsWindow(
  job: Pick<
    EnRouteLateJob,
    "date" | "startTime" | "liveEtaMinutes" | "liveEtaStatus"
  >,
  opts?: { nowMs?: number; timeZone?: string },
): number | null {
  if (job.liveEtaStatus !== "ok") return null;
  if (
    typeof job.liveEtaMinutes !== "number" ||
    !Number.isFinite(job.liveEtaMinutes)
  ) {
    return null;
  }
  const startMins = wallTimeToMinutes(job.startTime);
  if (startMins == null || !/^\d{4}-\d{2}-\d{2}$/.test(job.date)) return null;

  const nowMs = opts?.nowMs ?? Date.now();
  const timeZone = opts?.timeZone || "America/Los_Angeles";

  // Local wall clock in org tz for "now".
  let localNow: string;
  try {
    localNow = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(new Date(nowMs));
  } catch {
    localNow = new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Los_Angeles",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(new Date(nowMs));
  }
  // en-CA with hour12:false → "YYYY-MM-DD, HH:MM" (comma varies by engine)
  const cleaned = localNow.replace(",", "");
  const [datePart, timePart] = cleaned.split(/\s+/);
  if (!datePart || !timePart) return null;
  const nowDate = datePart;
  const nowMins = wallTimeToMinutes(timePart.slice(0, 5));
  if (nowMins == null) return null;

  // Only compare when we're on the visit day (or past it).
  if (nowDate < job.date) return null;

  const eta = Math.max(0, Math.round(job.liveEtaMinutes));
  // Days after the scheduled date count as full days late past start.
  const daySkew =
    nowDate > job.date
      ? (() => {
          const a = Date.UTC(
            Number(job.date.slice(0, 4)),
            Number(job.date.slice(5, 7)) - 1,
            Number(job.date.slice(8, 10)),
          );
          const b = Date.UTC(
            Number(nowDate.slice(0, 4)),
            Number(nowDate.slice(5, 7)) - 1,
            Number(nowDate.slice(8, 10)),
          );
          return Math.round((b - a) / 86_400_000) * 24 * 60;
        })()
      : 0;

  const projectedArrivalMins = nowMins + eta + daySkew;
  return projectedArrivalMins - startMins;
}

export function buildEnRouteLateCandidate(
  job: EnRouteLateJob,
  opts?: { nowMs?: number; timeZone?: string },
): { minutesLate: number; lateStage: number } | null {
  if (job.status !== "en_route") return null;
  const minutesLate = minutesLateVsWindow(job, opts);
  if (minutesLate == null) return null;
  const lateStage = stageForMinutesLate(minutesLate);
  if (lateStage == null) return null;
  return { minutesLate: Math.round(minutesLate), lateStage };
}

export function draftEnRouteLateMessage(input: {
  customerFirst: string;
  businessName: string;
  service: string;
  etaMinutes: number;
  scheduledStart: string;
  minutesLate: number;
}): string {
  const eta = Math.max(1, Math.round(input.etaMinutes));
  const late = Math.max(1, Math.round(input.minutesLate));
  return [
    `Hi ${input.customerFirst},`,
    "",
    `${input.businessName} is still en route for ${input.service}.`,
    `Updated ETA ~${eta} min (about ${late} min past the ${input.scheduledStart} window start).`,
    "",
    `— ${input.businessName}`,
  ].join("\n");
}
