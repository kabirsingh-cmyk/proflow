/** Week grouping, status, totals labels, and headings for the Timesheets page. */

import type { Job } from "./schedule";

export type WeekVisit = Pick<Job, "status" | "currentVisitIndex" | "startedAt">;

export type WeekEntry = {
  id: string;
  memberId: string | null;
  jobId: string | null;
  visitIndex: number | null;
  workDate: string;
  startedAt: string | null;
  hours: number;
  source: "visit" | "manual";
  status: "draft" | "submitted" | "approved" | "locked";
  notes: string;
};

export type PersonWeekStatus =
  | "to-approve"
  | "not-submitted"
  | "in-progress"
  | "approved"
  | "locked";

const STATUS_ORDER: PersonWeekStatus[] = [
  "to-approve",
  "not-submitted",
  "in-progress",
  "approved",
  "locked",
];

export function timesheetRowIsOpen(
  entry: Pick<WeekEntry, "source" | "jobId" | "visitIndex">,
  job: WeekVisit | null | undefined,
): boolean {
  if (entry.source !== "visit" || !entry.jobId || !job) return false;
  const visitIndex = entry.visitIndex || 1;
  if (visitIndex !== (job.currentVisitIndex || 1)) return false;
  return job.status === "in_progress" || job.status === "paused";
}

export function clockLeftOn(
  entry: Pick<WeekEntry, "source" | "jobId" | "visitIndex" | "startedAt">,
  job: WeekVisit | null | undefined,
  today: string,
  localDate: (iso: string) => string | null,
): boolean {
  if (!job || job.status !== "in_progress") return false;
  if (!timesheetRowIsOpen(entry, job)) return false;
  const started = entry.startedAt || job.startedAt;
  if (!started) return false;
  const day = localDate(started);
  return Boolean(day && day < today);
}

export function finishedWeekRows<T extends WeekEntry>(
  entries: T[],
  jobFor: (jobId: string) => WeekVisit | null | undefined,
): T[] {
  return entries.filter(
    (entry) => !timesheetRowIsOpen(entry, entry.jobId ? jobFor(entry.jobId) : null),
  );
}

/** Decimal hours, up to two places, no trailing zeros. */
export function formatWeekHours(hours: number, suffix = false): string {
  const safe = Number.isFinite(hours) ? hours : 0;
  const rounded = Math.round(safe * 100) / 100;
  const text = String(rounded);
  return suffix ? `${text}h` : text;
}

export function dayHoursLabel(finishedHours: number, hasOpen: boolean): string {
  if (finishedHours > 0 && hasOpen) return `${formatWeekHours(finishedHours)} +`;
  if (finishedHours > 0) return formatWeekHours(finishedHours);
  if (hasOpen) return "On";
  return "–";
}

export function personWeekStatus(
  finished: Pick<WeekEntry, "status">[],
  openCount: number,
): PersonWeekStatus {
  if (finished.some((entry) => entry.status === "submitted")) return "to-approve";
  if (finished.some((entry) => entry.status === "draft")) return "not-submitted";
  if (finished.length === 0 && openCount > 0) return "in-progress";
  if (finished.some((entry) => entry.status === "approved")) return "approved";
  if (finished.length > 0 && finished.every((entry) => entry.status === "locked")) {
    return "locked";
  }
  if (openCount > 0) return "in-progress";
  return "not-submitted";
}

export function personStatusLabel(status: PersonWeekStatus): string {
  if (status === "to-approve") return "To approve";
  if (status === "not-submitted") return "Not submitted";
  if (status === "in-progress") return "In progress";
  if (status === "approved") return "Approved";
  return "Locked";
}

export function comparePersonWeeks(
  a: { status: PersonWeekStatus; name: string },
  b: { status: PersonWeekStatus; name: string },
): number {
  const rank = STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status);
  if (rank !== 0) return rank;
  return a.name.localeCompare(b.name);
}

export function keepPersonOrder(
  previous: string[],
  ids: string[],
  sortedIds: string[],
): string[] {
  if (previous.length === 0) return sortedIds;
  const present = new Set(ids);
  const kept = previous.filter((id) => present.has(id));
  const seen = new Set(kept);
  for (const id of sortedIds) {
    if (!seen.has(id)) kept.push(id);
  }
  return kept;
}

function countLabel(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

export type WeekHeading = {
  heading: string;
  detail: string;
};

export function weekHeading(input: {
  rowCount: number;
  peopleToApprove: number;
  peopleToSubmit: number;
  finishedCount: number;
  approvedCount: number;
  lockedCount: number;
  openCount: number;
  clocksLeftOn: number;
}): WeekHeading {
  const outstanding: string[] = [];
  if (input.peopleToSubmit > 0 && input.peopleToApprove > 0) {
    outstanding.push(
      `${countLabel(input.peopleToSubmit, "person", "people")} still to submit`,
    );
  }
  if (input.clocksLeftOn > 0) {
    outstanding.push(countLabel(input.clocksLeftOn, "clock left on", "clocks left on"));
  }
  const detail = outstanding.length ? `${outstanding.join(", ")}.` : "";

  if (input.rowCount === 0) {
    return { heading: "No time this week", detail: "" };
  }
  if (input.peopleToApprove > 0) {
    return {
      heading: countLabel(input.peopleToApprove, "person to approve", "people to approve"),
      detail,
    };
  }
  if (input.peopleToSubmit > 0) {
    return {
      heading: `Waiting on ${countLabel(input.peopleToSubmit, "person", "people")}`,
      detail: input.clocksLeftOn
        ? `${countLabel(input.clocksLeftOn, "clock left on", "clocks left on")}.`
        : "",
    };
  }
  if (input.approvedCount > 0) {
    return { heading: "Everything is approved", detail };
  }
  if (input.finishedCount > 0 && input.lockedCount === input.finishedCount) {
    return { heading: "This week is locked", detail };
  }
  if (input.openCount > 0 && input.finishedCount === 0) {
    return { heading: "Visits still in progress", detail };
  }
  return { heading: "No time this week", detail: "" };
}

export function lockWeekSummary(input: {
  lockHours: number;
  people: number;
  unapprovedHours: number;
  runningClocks: number;
  pausedVisits: number;
}): { body: string; stayOpen: string | null } {
  const people = countLabel(input.people, "person", "people");
  const body = `${formatWeekHours(input.lockHours, true)} for ${people} will be locked. Locked hours can't change.`;
  const parts: string[] = [];
  if (input.unapprovedHours > 0) {
    parts.push(`${formatWeekHours(input.unapprovedHours, true)} not approved yet`);
  }
  if (input.runningClocks > 0) {
    parts.push(countLabel(input.runningClocks, "clock still running", "clocks still running"));
  }
  if (input.pausedVisits > 0) {
    parts.push(countLabel(input.pausedVisits, "visit still open", "visits still open"));
  }
  if (parts.length === 0) return { body, stayOpen: null };
  const joined =
    parts.length === 1
      ? parts[0]
      : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
  return { body, stayOpen: `${joined} will stay open.` };
}

export function parseTimesheetWeekParam(raw: string | null | undefined): string | null {
  if (!raw || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null;
  const [year, month, day] = raw.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return raw;
}

export function techWeekStatus(
  entry: Pick<WeekEntry, "status">,
  open: "running" | "paused" | null,
): string {
  if (open === "running") return "Running";
  if (open === "paused") return "Paused";
  if (entry.status === "submitted") return "Sent";
  if (entry.status === "approved") return "Approved";
  if (entry.status === "locked") return "Locked";
  return "Not sent";
}

export function missingPayRateLine(names: string[]): string | null {
  if (names.length === 0) return null;
  return `Pay rate missing for ${names.join(", ")}`;
}
