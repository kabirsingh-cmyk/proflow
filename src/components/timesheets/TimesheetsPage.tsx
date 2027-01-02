"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type FormEvent,
} from "react";
import { AppDialog } from "@/components/AppDialog";
import { useCan, useMembershipRole } from "@/components/auth/RoleGate";
import {
  displayName,
  getCustomersSnapshot,
} from "@/lib/customers";
import {
  approveAllSubmitted,
  approveTimesheetPerson,
  downloadPayPeriodCsv,
  ensureTimesheetsHydrated,
  syncFinishedVisitDrafts,
  getServerTimesheetsSnapshot,
  getTimesheetsSnapshot,
  getTimesheetsSyncError,
  formatMoney,
  jobLabel,
  linkedTeamMemberId,
  lockApprovedInPeriod,
  memberLabel,
  payPeriodContaining,
  refreshTimesheetsFromRemote,
  correctFinishedVisitHours,
  reopenTimesheet,
  rollupPayPeriodByMember,
  shiftPayPeriod,
  submitTimesheetWeek,
  subscribeTimesheets,
  timesheetShopLocalDate,
  todayIsoDate,
  upsertManualEntry,
  visibleEntriesForRole,
  withLiveDurations,
  type PayPeriod,
  type TimesheetEntry,
} from "@/lib/timesheets";
import {
  clockLeftOn,
  comparePersonWeeks,
  dayHoursLabel,
  finishedWeekRows,
  formatWeekHours,
  keepPersonOrder,
  lockWeekSummary,
  missingPayRateLine,
  parseTimesheetWeekParam,
  personStatusLabel,
  personWeekStatus,
  techWeekStatus,
  timesheetRowIsOpen,
  weekHeading,
  type PersonWeekStatus,
} from "@/lib/timesheet-week";
import {
  getServerTeamSnapshot,
  getTeamSnapshot,
  memberDisplayName,
  subscribeTeam,
} from "@/lib/team";
import { isFieldTech, isOfficeOrAbove } from "@/lib/permissions";
import {
  formatWallTimeIso,
  getJob,
  getScheduleSnapshot,
  getServerScheduleSnapshot,
  subscribeSchedule,
  weekDates,
} from "@/lib/schedule";
import {
  getServerWorkspaceState,
  getWorkspaceState,
  subscribeWorkspace,
} from "@/lib/workspace/store";

function shortWeekday(isoDate: string): string {
  try {
    const [y, m, d] = isoDate.split("-").map(Number);
    return new Intl.DateTimeFormat("en-US", {
      weekday: "short",
      timeZone: "UTC",
    }).format(new Date(Date.UTC(y, m - 1, d)));
  } catch {
    return isoDate;
  }
}

function dayNumber(isoDate: string): string {
  return String(Number(isoDate.slice(8, 10)));
}

function customerName(jobId: string | null): string {
  if (!jobId) return "";
  const job = getJob(jobId);
  if (!job?.customerId) return "";
  const customer = getCustomersSnapshot().customers.find(
    (item) => item.id === job.customerId,
  );
  return customer ? displayName(customer) : "";
}

function visitOpenKind(entry: TimesheetEntry): "running" | "paused" | null {
  const job = entry.jobId ? getJob(entry.jobId) : null;
  if (!timesheetRowIsOpen(entry, job)) return null;
  return job?.status === "paused" ? "paused" : "running";
}

function visitTimeLabel(entry: TimesheetEntry, open: "running" | "paused" | null): string {
  if (entry.source === "manual") return "Added by hand";
  const end =
    open === "running" ? "now" : formatWallTimeIso(entry.endedAt) || "";
  return end
    ? `${formatWallTimeIso(entry.startedAt)} – ${end}`
    : formatWallTimeIso(entry.startedAt);
}

function openVisitSubmitNote(
  entries: TimesheetEntry[],
  kindOf: (entry: TimesheetEntry) => "running" | "paused" | null,
): string {
  const named = (entry: TimesheetEntry) =>
    getJob(entry.jobId || "")?.title || "A visit";
  const running = entries.filter((entry) => kindOf(entry) === "running");
  const paused = entries.filter((entry) => kindOf(entry) === "paused");
  const parts: string[] = [];
  if (running.length) {
    parts.push(
      `${running.map(named).join(", ")} ${running.length === 1 ? "is" : "are"} still running`,
    );
  }
  if (paused.length) {
    parts.push(
      `${paused.map(named).join(", ")} ${paused.length === 1 ? "is" : "are"} still paused`,
    );
  }
  const count = running.length + paused.length;
  return `${parts.join(", and ")}, so ${count === 1 ? "it is" : "they are"} not included. Submit ${count === 1 ? "it" : "them"} once ${count === 1 ? "it is" : "they are"} done.`;
}

type PersonGroup = {
  id: string;
  memberId: string | null;
  name: string;
  entries: TimesheetEntry[];
  finished: TimesheetEntry[];
  status: PersonWeekStatus;
  totalHours: number;
  otHours: number;
  note: string | null;
};

export function TimesheetsPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const role = useMembershipRole();
  const canApprove = useCan("action.approveTimesheets");
  const canViewMargins = useCan("action.viewJobMargins");
  const canViewPayRates = useCan("action.editPayRates");
  const fieldTech = isFieldTech(role);

  const state = useSyncExternalStore(
    subscribeTimesheets,
    getTimesheetsSnapshot,
    getServerTimesheetsSnapshot,
  );
  const schedule = useSyncExternalStore(
    subscribeSchedule,
    getScheduleSnapshot,
    getServerScheduleSnapshot,
  );
  const team = useSyncExternalStore(
    subscribeTeam,
    getTeamSnapshot,
    getServerTeamSnapshot,
  );
  const workspace = useSyncExternalStore(
    subscribeWorkspace,
    getWorkspaceState,
    getServerWorkspaceState,
  );

  const today = todayIsoDate();
  const weekParam = parseTimesheetWeekParam(searchParams.get("week"));
  const period = payPeriodContaining(weekParam || today);
  const currentPeriod = payPeriodContaining(today);
  const lastPeriod = shiftPayPeriod(currentPeriod, -1);
  const weekDays = weekDates(period.start);

  const [nowMs, setNowMs] = useState(() => Date.now());
  const [toast, setToast] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);
  const [lockOpen, setLockOpen] = useState(false);
  const [submitOpen, setSubmitOpen] = useState(false);
  const [manualHours, setManualHours] = useState("1");
  const [manualDate, setManualDate] = useState(today);
  const [manualMemberId, setManualMemberId] = useState("");
  const [manualNotes, setManualNotes] = useState("");
  const [openChoice, setOpenChoice] = useState<{ week: string; id: string } | null>(
    null,
  );
  const [phoneChoice, setPhoneChoice] = useState<{ week: string; day: string } | null>(
    null,
  );
  const [personOrder, setPersonOrder] = useState<{ week: string; ids: string[] }>({
    week: "",
    ids: [],
  });
  const openPerson = openChoice?.week === period.start ? openChoice.id : null;
  const defaultPhoneDay =
    period.start <= today && today <= period.end ? today : period.start;
  const phoneDay =
    phoneChoice?.week === period.start ? phoneChoice.day : defaultPhoneDay;

  const linkedMemberId = useMemo(() => {
    void workspace.userId;
    void team.members;
    void role;
    return linkedTeamMemberId();
  }, [workspace.userId, team.members, role]);

  useEffect(() => {
    void ensureTimesheetsHydrated().then(() => syncFinishedVisitDrafts());
    const refresh = () => {
      void refreshTimesheetsFromRemote().then(() => syncFinishedVisitDrafts());
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  useEffect(() => {
    const tab = searchParams.get("tab");
    if (tab === "jobs") {
      const params = new URLSearchParams(searchParams.toString());
      params.delete("tab");
      params.set("tab", "margins");
      router.replace(`/?${params.toString()}`, { scroll: false });
      return;
    }
    if (tab === "period" || tab === "timesheets") {
      const params = new URLSearchParams(searchParams.toString());
      params.delete("tab");
      const query = params.toString();
      router.replace(query ? `/timesheets?${query}` : "/timesheets", {
        scroll: false,
      });
    }
  }, [router, searchParams]);

  function flash(message: string) {
    setActionError(null);
    setToast(message);
    window.setTimeout(() => setToast(null), 2800);
  }

  function showWeek(next: PayPeriod, history: "push" | "replace" = "replace") {
    const params = new URLSearchParams(searchParams.toString());
    params.delete("tab");
    if (next.start === currentPeriod.start) params.delete("week");
    else params.set("week", next.start);
    const query = params.toString();
    const href = query ? `/timesheets?${query}` : "/timesheets";
    if (history === "push") router.push(href, { scroll: false });
    else router.replace(href, { scroll: false });
  }

  const roleScoped = useMemo(
    () =>
      visibleEntriesForRole(state.entries, {
        role,
        memberId: linkedMemberId,
      }),
    [state.entries, role, linkedMemberId],
  );

  const liveScoped = useMemo(() => {
    void schedule;
    void nowMs;
    return withLiveDurations(roleScoped, nowMs);
  }, [roleScoped, schedule, nowMs]);

  const weekStart = period.start;
  const weekEnd = period.end;
  const weekEntries = useMemo(
    () =>
      liveScoped.filter(
        (entry) => entry.workDate >= weekStart && entry.workDate <= weekEnd,
      ),
    [liveScoped, weekStart, weekEnd],
  );

  const runningEntries = weekEntries.filter(
    (entry) => visitOpenKind(entry) === "running",
  );

  useEffect(() => {
    if (runningEntries.length === 0) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [runningEntries.length]);

  const rollups = useMemo(
    () =>
      rollupPayPeriodByMember(liveScoped, {
        start: weekStart,
        end: weekEnd,
        label: "",
      }),
    [liveScoped, weekStart, weekEnd],
  );
  const rollupByMember = useMemo(() => {
    const map = new Map<string, (typeof rollups)[number]>();
    for (const row of rollups) map.set(row.memberId || "__unassigned__", row);
    return map;
  }, [rollups]);

  const scheduleJobs = schedule.jobs;
  const finished = useMemo(() => {
    void scheduleJobs;
    return finishedWeekRows(weekEntries, (jobId) => getJob(jobId));
  }, [weekEntries, scheduleJobs]);

  const sortedGroups = useMemo(() => {
    void scheduleJobs;
    const byMember = new Map<string, TimesheetEntry[]>();
    for (const entry of weekEntries) {
      const key = entry.memberId || "__unassigned__";
      const list = byMember.get(key) ?? [];
      list.push(entry);
      byMember.set(key, list);
    }
    const built: PersonGroup[] = Array.from(byMember.entries()).map(
      ([key, entries]) => {
        const memberId = key === "__unassigned__" ? null : key;
        const finishedRows = finishedWeekRows(entries, (jobId) => getJob(jobId));
        const openRows = entries.filter((entry) => visitOpenKind(entry));
        const rollup = rollupByMember.get(key);
        const leftOn = entries.find((entry) =>
          clockLeftOn(
            entry,
            entry.jobId ? getJob(entry.jobId) : null,
            today,
            timesheetShopLocalDate,
          ),
        );
        let note: string | null = null;
        if (leftOn) {
          const day = leftOn.startedAt
            ? shortWeekday(
                timesheetShopLocalDate(leftOn.startedAt) || leftOn.workDate,
              )
            : shortWeekday(leftOn.workDate);
          note = `Clock left on, ${day} ${formatWallTimeIso(leftOn.startedAt)}`;
        } else if (openRows.some((entry) => visitOpenKind(entry) === "running")) {
          note = "On a visit now";
        } else if (openRows.some((entry) => visitOpenKind(entry) === "paused")) {
          note = "Visit paused";
        }
        return {
          id: key,
          memberId,
          name: memberLabel(memberId),
          entries: entries.sort(
            (a, b) =>
              a.workDate.localeCompare(b.workDate) ||
              (a.startedAt || "").localeCompare(b.startedAt || ""),
          ),
          finished: finishedRows,
          status: personWeekStatus(finishedRows, openRows.length),
          totalHours: rollup?.totalHours ?? 0,
          otHours: rollup?.otHours ?? 0,
          note,
        };
      },
    );
    return [...built].sort((a, b) =>
      comparePersonWeeks(
        { status: a.status, name: a.name },
        { status: b.status, name: b.name },
      ),
    );
  }, [weekEntries, rollupByMember, scheduleJobs, today]);

  const sortedIds = sortedGroups.map((group) => group.id);
  const orderedIds =
    personOrder.week === weekStart
      ? keepPersonOrder(personOrder.ids, sortedIds, sortedIds)
      : sortedIds;
  if (
    personOrder.week !== weekStart ||
    orderedIds.join("|") !== personOrder.ids.join("|")
  ) {
    setPersonOrder({ week: weekStart, ids: orderedIds });
  }
  const groupById = new Map(sortedGroups.map((group) => [group.id, group]));
  const groups = orderedIds
    .map((id) => groupById.get(id))
    .filter((group): group is PersonGroup => Boolean(group));

  const weekHours = rollups.reduce((sum, row) => sum + row.totalHours, 0);
  const weekOt = rollups.reduce((sum, row) => sum + row.otHours, 0);
  const weekCost = rollups.reduce((sum, row) => sum + row.totalCostCents, 0);
  const weekBillable = rollups.reduce(
    (sum, row) => sum + row.billableLaborCents,
    0,
  );
  const missingRates = rollups
    .filter((row) => row.missingCostRate)
    .map((row) => row.memberName);

  const clocksLeftOn = weekEntries.filter((entry) =>
    clockLeftOn(
      entry,
      entry.jobId ? getJob(entry.jobId) : null,
      today,
      timesheetShopLocalDate,
    ),
  ).length;
  const peopleToApprove = groups.filter((group) =>
    group.finished.some((entry) => entry.status === "submitted"),
  ).length;
  const peopleToSubmit = groups.filter((group) =>
    group.finished.some((entry) => entry.status === "draft"),
  ).length;
  const submittedHours = finished
    .filter((entry) => entry.status === "submitted")
    .reduce((sum, entry) => sum + entry.hours, 0);
  const heading = weekHeading({
    rowCount: weekEntries.length,
    peopleToApprove,
    peopleToSubmit,
    finishedCount: finished.length,
    approvedCount: finished.filter((entry) => entry.status === "approved").length,
    lockedCount: finished.filter((entry) => entry.status === "locked").length,
    openCount: weekEntries.length - finished.length,
    clocksLeftOn,
  });

  const approvedFinished = finished.filter((entry) => entry.status === "approved");
  const lockDisabled = approvedFinished.length === 0;
  const lockPrimary =
    !lockDisabled &&
    !finished.some(
      (entry) => entry.status === "draft" || entry.status === "submitted",
    );
  const lockPeople = new Set(
    approvedFinished.map((entry) => entry.memberId || "__unassigned__"),
  ).size;
  const lockHours = approvedFinished.reduce((sum, entry) => sum + entry.hours, 0);
  const unapprovedHours = finished
    .filter((entry) => entry.status === "draft" || entry.status === "submitted")
    .reduce((sum, entry) => sum + entry.hours, 0);
  const runningClocks = weekEntries.filter(
    (entry) => visitOpenKind(entry) === "running",
  ).length;
  const pausedVisits = weekEntries.filter(
    (entry) => visitOpenKind(entry) === "paused",
  ).length;
  const lockCopy = lockWeekSummary({
    lockHours,
    people: lockPeople,
    unapprovedHours,
    runningClocks,
    pausedVisits,
  });

  const techDrafts = finished.filter((entry) => entry.status === "draft");
  const techDraftHours = techDrafts.reduce((sum, entry) => sum + entry.hours, 0);
  const techOpen = weekEntries
    .filter((entry) => visitOpenKind(entry))
    .sort((a, b) => {
      const aRun = visitOpenKind(a) === "running" ? 0 : 1;
      const bRun = visitOpenKind(b) === "running" ? 0 : 1;
      return aRun - bRun;
    });

  const activeMembers = useMemo(
    () =>
      team.members
        .filter((member) => member.status === "active" || member.status === "pending")
        .sort((a, b) =>
          memberDisplayName(a).localeCompare(memberDisplayName(b)),
        ),
    [team.members],
  );

  const syncError = getTimesheetsSyncError();
  const weekCaption =
    period.start === currentPeriod.start
      ? "This week"
      : period.start === lastPeriod.start
        ? "Last week"
        : null;
  const nextDisabled = period.start >= currentPeriod.start;

  async function onCorrectHours(entry: TimesheetEntry, hours: number) {
    if (saving) return;
    setSaving(true);
    try {
      const result = await correctFinishedVisitHours(entry.id, hours);
      if (!result.ok) {
        setToast(null);
        setActionError(result.reason);
        return;
      }
      flash(result.message || "Hours saved.");
    } finally {
      setSaving(false);
    }
  }

  async function onApprovePerson(group: PersonGroup) {
    const shown = approveHours(group);
    if (!shown || saving) return;
    setSaving(true);
    try {
      await syncFinishedVisitDrafts();
      const result = await approveTimesheetPerson(group.memberId, period, {
        ids: shown.ids,
        status: shown.status,
      });
      if (!result.ok) {
        setToast(null);
        setActionError(result.reason);
        return;
      }
      flash(`Approved ${formatWeekHours(result.hours, true)} for ${group.name}.`);
    } finally {
      setSaving(false);
    }
  }

  async function onApproveAll() {
    if (saving) return;
    const ids = finished
      .filter((entry) => entry.status === "submitted")
      .map((entry) => entry.id);
    setSaving(true);
    try {
      await syncFinishedVisitDrafts();
      const result = await approveAllSubmitted(ids);
      if (!result.ok) {
        setToast(null);
        setActionError(result.reason);
        return;
      }
      flash(`Approved ${formatWeekHours(submittedHours, true)}.`);
    } finally {
      setSaving(false);
    }
  }

  async function onLockWeek() {
    if (saving) return;
    setSaving(true);
    setDialogError(null);
    try {
      const result = await lockApprovedInPeriod(period);
      if (!result.ok) {
        setToast(null);
        setDialogError(result.reason);
        return;
      }
      setLockOpen(false);
      flash(`Locked ${formatWeekHours(lockHours, true)}.`);
    } finally {
      setSaving(false);
    }
  }

  async function onSubmitWeek() {
    if (saving) return;
    setSaving(true);
    setDialogError(null);
    try {
      const result = await submitTimesheetWeek(period);
      if (!result.ok) {
        setToast(null);
        setDialogError(result.reason);
        return;
      }
      setSubmitOpen(false);
      flash(`Submitted ${formatWeekHours(result.hours, true)}.`);
    } finally {
      setSaving(false);
    }
  }

  async function onReopen(entry: TimesheetEntry) {
    if (saving) return;
    setSaving(true);
    try {
      if (!(await reopenTimesheet(entry.id))) {
        setToast(null);
        setActionError(getTimesheetsSyncError() || "Could not send that time back.");
        return;
      }
      flash("Sent back to draft.");
    } finally {
      setSaving(false);
    }
  }

  function onExportCsv() {
    downloadPayPeriodCsv(roleScoped, period, {
      includeCostRates: canViewPayRates,
    });
    flash("Downloaded pay-period CSV.");
  }

  function openManual() {
    const inCurrent = period.start <= today && today <= period.end;
    setManualDate(inCurrent ? today : period.start);
    setManualHours("1");
    setManualNotes("");
    setManualMemberId("");
    setDialogError(null);
    setManualOpen(true);
  }

  function onAddManual(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    if (!form.reportValidity()) return;
    const hours = Number(manualHours);
    const memberId = fieldTech ? linkedMemberId : manualMemberId || null;
    if (fieldTech && !memberId) {
      setDialogError("Link your roster row (accept invite) before adding time.");
      return;
    }
    if (!fieldTech && !memberId) {
      setDialogError("Choose a person.");
      return;
    }
    const result = upsertManualEntry({
      workDate: manualDate,
      hours,
      memberId,
      notes: manualNotes,
    });
    if (!result.ok) {
      setToast(null);
      setDialogError(result.reason);
      return;
    }
    setManualOpen(false);
    showWeek(payPeriodContaining(manualDate));
    flash(`Added ${formatWeekHours(result.entry.hours, true)}.`);
  }

  function dayTotal(date: string): string {
    const hours = finished
      .filter((entry) => entry.workDate === date)
      .reduce((sum, entry) => sum + entry.hours, 0);
    return hours > 0 ? formatWeekHours(hours) : "–";
  }

  function personDay(group: PersonGroup, date: string): string {
    const hours = group.finished
      .filter((entry) => entry.workDate === date)
      .reduce((sum, entry) => sum + entry.hours, 0);
    const hasOpen = group.entries.some(
      (entry) => entry.workDate === date && visitOpenKind(entry),
    );
    return dayHoursLabel(hours, hasOpen);
  }

  function approveHours(group: PersonGroup): {
    hours: number;
    primary: boolean;
    ids: string[];
    status: "draft" | "submitted";
  } | null {
    const submitted = group.finished.filter((entry) => entry.status === "submitted");
    if (submitted.length) {
      return {
        hours: submitted.reduce((sum, entry) => sum + entry.hours, 0),
        primary: true,
        ids: submitted.map((entry) => entry.id),
        status: "submitted",
      };
    }
    const drafts = group.finished.filter((entry) => entry.status === "draft");
    if (drafts.length) {
      return {
        hours: drafts.reduce((sum, entry) => sum + entry.hours, 0),
        primary: false,
        ids: drafts.map((entry) => entry.id),
        status: "draft",
      };
    }
    return null;
  }

  const techStatusLine =
    techDrafts.length > 0
      ? `${formatWeekHours(techDraftHours, true)} not sent to office yet`
      : finished.length > 0 && finished.every((entry) => entry.status === "locked")
        ? "Locked. Office has closed this week."
        : finished.length > 0
          ? "Sent to office"
          : "No time this week";

  if (fieldTech && workspace.ready && team.members.length > 0 && !linkedMemberId) {
    return (
      <div className="profile-page settings-page timesheets-page">
        <header className="page-hero">
          <h1 className="page-title">Timesheets</h1>
        </header>
        <div className="timesheets-empty">
          <h2>Roster link needed</h2>
          <p>
            Accept a team invite so your Auth user links to a roster row — then
            your drafts appear here.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="profile-page settings-page timesheets-page timesheets-week-page">
      <header className="timesheets-top">
        <div>
          <h1 className="page-title">Timesheets</h1>
          <div className="timesheets-week-nav">
            <button
              type="button"
              className="btn"
              aria-label="Previous week"
              onClick={() => showWeek(shiftPayPeriod(period, -1), "push")}
            >
              ‹
            </button>
            <div>
              <strong>{period.label}</strong>
              {weekCaption ? <p className="timesheets-week-caption">{weekCaption}</p> : null}
            </div>
            <button
              type="button"
              className="btn"
              aria-label="Next week"
              disabled={nextDisabled}
              onClick={() => showWeek(shiftPayPeriod(period, 1), "push")}
            >
              ›
            </button>
          </div>
        </div>
        <div className="timesheets-top-actions">
          <button type="button" className="btn" onClick={openManual}>
            Add time
          </button>
          {canApprove ? (
            <>
              <button type="button" className="btn timesheets-desktop-action" onClick={onExportCsv}>
                Export CSV
              </button>
              <button
                type="button"
                className={`btn timesheets-desktop-action${lockPrimary ? " btn-primary" : ""}`}
                disabled={lockDisabled || saving}
                onClick={() => {
                  setDialogError(null);
                  setLockOpen(true);
                }}
              >
                Lock week
              </button>
            </>
          ) : null}
        </div>
      </header>

      {syncError ? (
        <p className="timesheets-sync-error" role="status">
          Sync: {syncError}
        </p>
      ) : null}
      {actionError ? (
        <p className="timesheets-action-error" role="alert">
          {actionError}
        </p>
      ) : null}

      {canApprove ? (
        <section className="timesheets-next">
          <h2>{heading.heading}</h2>
          {heading.detail ? <p>{heading.detail}</p> : null}
          {submittedHours > 0 ? (
            <button
              type="button"
              className="btn btn-primary"
              disabled={saving}
              onClick={() => void onApproveAll()}
            >
              Approve all {formatWeekHours(submittedHours, true)}
            </button>
          ) : null}
        </section>
      ) : (
        <section className="timesheets-tech-total">
          <p className="timesheets-tech-hours">{formatWeekHours(weekHours, true)}</p>
          <p>{techStatusLine}</p>
        </section>
      )}

      {!canApprove && techOpen.length > 0 ? (
        <div className="timesheets-open-strip">
          {techOpen.map((entry) => {
            const job = entry.jobId ? getJob(entry.jobId) : null;
            const paused = visitOpenKind(entry) === "paused";
            return (
              <div key={entry.id} className="timesheets-open-card">
                <strong>
                  {paused
                    ? "Paused"
                    : `On the clock. Started ${formatWallTimeIso(entry.startedAt)}`}
                </strong>
                <span>{job?.title || jobLabel(entry.jobId)}</span>
                <span>{customerName(entry.jobId)}</span>
                {entry.jobId ? (
                  <Link className="btn" href={`/jobs/${entry.jobId}`}>
                    Open visit
                  </Link>
                ) : null}
              </div>
            );
          })}
        </div>
      ) : null}

      {canApprove ? (
        <>
          <div className="timesheets-table-wrap timesheets-office-table">
            <table className="timesheets-table timesheets-people-table">
              <thead>
                <tr>
                  <th>Person</th>
                  {weekDays.map((date) => (
                    <th key={date}>
                      {shortWeekday(date)} {dayNumber(date)}
                    </th>
                  ))}
                  <th>Total</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {groups.map((group) => {
                  const action = approveHours(group);
                  const expanded = openPerson === group.id;
                  return (
                    <PersonRows
                      key={group.id}
                      group={group}
                      weekDays={weekDays}
                      expanded={expanded}
                      action={action}
                      saving={saving}
                      personDay={personDay}
                      onToggle={() =>
                        setOpenChoice((current) =>
                          current?.week === period.start && current.id === group.id
                            ? null
                            : { week: period.start, id: group.id },
                        )
                      }
                      onApprove={() => void onApprovePerson(group)}
                      onReopen={(entry) => void onReopen(entry)}
                      canCorrect={isOfficeOrAbove(role) && !fieldTech}
                      onCorrectHours={(entry, hours) =>
                        void onCorrectHours(entry, hours)
                      }
                    />
                  );
                })}
              </tbody>
              <tfoot>
                <tr>
                  <th>Shop</th>
                  {weekDays.map((date) => (
                    <td key={date}>{dayTotal(date)}</td>
                  ))}
                  <td>
                    <strong>{formatWeekHours(weekHours, true)}</strong>
                    {weekOt > 0 ? (
                      <span className="timesheets-ot">{formatWeekHours(weekOt, true)} OT</span>
                    ) : null}
                  </td>
                  <td />
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>

          <div className="timesheets-office-blocks">
            {groups.map((group) => {
              const action = approveHours(group);
              const expanded = openPerson === group.id;
              return (
                <article key={group.id} className="timesheets-person-block">
                  <button
                    type="button"
                    className="timesheets-person-button"
                    aria-expanded={expanded}
                    onClick={() =>
                      setOpenChoice((current) =>
                        current?.week === period.start && current.id === group.id
                          ? null
                          : { week: period.start, id: group.id },
                      )
                    }
                  >
                    <strong>{group.name}</strong>
                    {group.note ? <span>{group.note}</span> : null}
                  </button>
                  <p>
                    {personStatusLabel(group.status)} · {formatWeekHours(group.totalHours, true)}
                    {group.otHours > 0
                      ? ` · ${formatWeekHours(group.otHours, true)} OT`
                      : ""}
                  </p>
                  <div className="timesheets-mini-days">
                    {weekDays.map((date) => (
                      <span key={date}>
                        <small>{shortWeekday(date)}</small>
                        {personDay(group, date)}
                      </span>
                    ))}
                  </div>
                  {action ? (
                    <button
                      type="button"
                      className={`btn timesheets-full-approve${action.primary ? " btn-primary" : ""}`}
                      disabled={saving}
                      onClick={() => void onApprovePerson(group)}
                    >
                      Approve {formatWeekHours(action.hours, true)}
                    </button>
                  ) : null}
                  {expanded
                    ? group.entries.map((entry) => (
                        <VisitLine
                          key={entry.id}
                          entry={entry}
                          personStatus={group.status}
                          saving={saving}
                          onReopen={(row) => void onReopen(row)}
                          canCorrect={isOfficeOrAbove(role) && !fieldTech}
                          onCorrectHours={(row, hours) =>
                            void onCorrectHours(row, hours)
                          }
                        />
                      ))
                    : null}
                </article>
              );
            })}
          </div>
          <p className="timesheets-footnote">Overtime starts after 40h.</p>
          {canViewPayRates ? (
            <p className="timesheets-cost">
              Labor cost {formatMoney(weekCost)}
              {missingPayRateLine(missingRates)
                ? `. ${missingPayRateLine(missingRates)}`
                : ""}
            </p>
          ) : null}
          {canViewMargins ? (
            <p className="timesheets-cost">Billable labor {formatMoney(weekBillable)}</p>
          ) : null}
        </>
      ) : (
        <>
          <div className="timesheets-tech-days">
            {weekDays.map((date) => (
              <section key={date} className="timesheets-tech-day">
                <h2>
                  {shortWeekday(date)} {dayNumber(date)}
                </h2>
                <p className="timesheets-tech-day-hours">{dayTotal(date)}</p>
                {weekEntries
                  .filter((entry) => entry.workDate === date)
                  .map((entry) => (
                    <TechVisit key={entry.id} entry={entry} />
                  ))}
              </section>
            ))}
          </div>
          <div className="timesheets-tech-phone">
            <div className="timesheets-day-buttons">
              {weekDays.map((date) => (
                <button
                  key={date}
                  type="button"
                  className={`btn${phoneDay === date ? " btn-primary" : ""}`}
                  aria-pressed={phoneDay === date}
                  onClick={() => setPhoneChoice({ week: period.start, day: date })}
                >
                  <span>{shortWeekday(date)}</span>
                  <span>{dayTotal(date)}</span>
                </button>
              ))}
            </div>
            {weekEntries
              .filter((entry) => entry.workDate === phoneDay)
              .map((entry) => (
                <TechVisit key={entry.id} entry={entry} />
              ))}
          </div>
          {techDrafts.length > 0 ? (
            <button
              type="button"
              className="btn btn-primary timesheets-submit-desktop"
              disabled={saving}
              onClick={() => {
                setDialogError(null);
                setSubmitOpen(true);
              }}
            >
              Submit my week, {formatWeekHours(techDraftHours, true)}
            </button>
          ) : null}
        </>
      )}

      {canApprove ? (
        <div className="timesheets-bottom-bar">
          <button type="button" className="btn" onClick={onExportCsv}>
            Export CSV
          </button>
          <button
            type="button"
            className={`btn${lockPrimary ? " btn-primary" : ""}`}
            disabled={lockDisabled || saving}
            onClick={() => {
              setDialogError(null);
              setLockOpen(true);
            }}
          >
            Lock week
          </button>
        </div>
      ) : techDrafts.length > 0 ? (
        <div className="timesheets-bottom-bar">
          <button
            type="button"
            className="btn btn-primary"
            disabled={saving}
            onClick={() => {
              setDialogError(null);
              setSubmitOpen(true);
            }}
          >
            Submit my week, {formatWeekHours(techDraftHours, true)}
          </button>
        </div>
      ) : null}

      {manualOpen ? (
        <AppDialog title="Add time" onClose={() => setManualOpen(false)}>
          <form className="timesheets-manual-form" onSubmit={onAddManual}>
            {!fieldTech ? (
              <label className="field">
                <span className="field-label">Person</span>
                <select
                  className="field-control"
                  value={manualMemberId}
                  onChange={(event) => setManualMemberId(event.target.value)}
                  required
                >
                  <option value="">Choose a person</option>
                  {activeMembers.map((member) => (
                    <option key={member.id} value={member.id}>
                      {memberDisplayName(member)}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            <label className="field">
              <span className="field-label">Date</span>
              <input
                className="field-control"
                type="date"
                value={manualDate}
                onChange={(event) => setManualDate(event.target.value)}
                required
              />
            </label>
            <label className="field">
              <span className="field-label">Hours</span>
              <input
                className="field-control"
                type="number"
                min="0.25"
                step="0.25"
                value={manualHours}
                onChange={(event) => setManualHours(event.target.value)}
                required
              />
            </label>
            <label className="field">
              <span className="field-label">Note</span>
              <input
                className="field-control"
                value={manualNotes}
                onChange={(event) => setManualNotes(event.target.value)}
              />
            </label>
            {dialogError ? (
              <p className="timesheets-action-error" role="alert">
                {dialogError}
              </p>
            ) : null}
            <button type="submit" className="btn btn-primary" disabled={saving}>
              Save
            </button>
          </form>
        </AppDialog>
      ) : null}

      {lockOpen ? (
        <AppDialog title="Lock this week?" onClose={() => setLockOpen(false)}>
          <p>{lockCopy.body}</p>
          {lockCopy.stayOpen ? <p>{lockCopy.stayOpen}</p> : null}
          {dialogError ? (
            <p className="timesheets-action-error" role="alert">
              {dialogError}
            </p>
          ) : null}
          <div className="timesheets-dialog-actions">
            <button type="button" className="btn" disabled={saving} onClick={() => setLockOpen(false)}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={saving}
              onClick={() => void onLockWeek()}
            >
              Lock week
            </button>
          </div>
        </AppDialog>
      ) : null}

      {submitOpen ? (
        <AppDialog title="Submit your week?" onClose={() => setSubmitOpen(false)}>
          <p>
            {techDrafts.length} finished {techDrafts.length === 1 ? "entry" : "entries"},{" "}
            {formatWeekHours(techDraftHours, true)}. Office reviews it next. To
            change something after this, ask office to send it back.
          </p>
          {techOpen.length > 0 ? (
            <p>{openVisitSubmitNote(techOpen, visitOpenKind)}</p>
          ) : null}
          {dialogError ? (
            <p className="timesheets-action-error" role="alert">
              {dialogError}
            </p>
          ) : null}
          <div className="timesheets-dialog-actions">
            <button type="button" className="btn" disabled={saving} onClick={() => setSubmitOpen(false)}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={saving}
              onClick={() => void onSubmitWeek()}
            >
              Submit my week
            </button>
          </div>
        </AppDialog>
      ) : null}

      {toast ? <div className="toast">{toast}</div> : null}
    </div>
  );
}

function PersonRows({
  group,
  weekDays,
  expanded,
  action,
  saving,
  personDay,
  onToggle,
  onApprove,
  onReopen,
  canCorrect,
  onCorrectHours,
}: {
  group: PersonGroup;
  weekDays: string[];
  expanded: boolean;
  action: { hours: number; primary: boolean } | null;
  saving: boolean;
  personDay: (group: PersonGroup, date: string) => string;
  onToggle: () => void;
  onApprove: () => void;
  onReopen: (entry: TimesheetEntry) => void;
  canCorrect: boolean;
  onCorrectHours: (entry: TimesheetEntry, hours: number) => void;
}) {
  return (
    <>
      <tr>
        <td>
          <button
            type="button"
            className="timesheets-person-button"
            aria-expanded={expanded}
            onClick={onToggle}
          >
            <strong>{group.name}</strong>
            {group.note ? <span>{group.note}</span> : null}
          </button>
        </td>
        {weekDays.map((date) => (
          <td key={date}>{personDay(group, date)}</td>
        ))}
        <td>
          <strong>{formatWeekHours(group.totalHours, true)}</strong>
          {group.otHours > 0 ? (
            <span className="timesheets-ot">{formatWeekHours(group.otHours, true)} OT</span>
          ) : null}
        </td>
        <td>{personStatusLabel(group.status)}</td>
        <td>
          {action ? (
            <button
              type="button"
              className={`btn${action.primary ? " btn-primary" : ""}`}
              disabled={saving}
              onClick={onApprove}
            >
              Approve {formatWeekHours(action.hours, true)}
            </button>
          ) : null}
        </td>
      </tr>
      {expanded
        ? group.entries.map((entry) => {
            const job = entry.jobId ? getJob(entry.jobId) : null;
            const open = visitOpenKind(entry);
            const rowStatus = open
              ? "in-progress"
              : personWeekStatus([entry], 0);
            const showStatus = rowStatus !== group.status;
            return (
              <tr key={entry.id} className="timesheets-visit-row">
                <td>
                  {entry.jobId ? (
                    <Link href={`/jobs/${entry.jobId}`}>
                      {job?.title || jobLabel(entry.jobId)}
                    </Link>
                  ) : (
                    <strong>{entry.notes || "Manual time"}</strong>
                  )}
                  <span className="timesheets-visit-meta">
                    {visitTimeLabel(entry, open)}
                  </span>
                </td>
                {weekDays.map((date) => (
                  <td key={date}>
                    {entry.workDate === date ? formatWeekHours(entry.hours) : ""}
                  </td>
                ))}
                <td />
                <td>{showStatus ? personStatusLabel(rowStatus) : ""}</td>
                <td>
                  {entry.status === "submitted" && !open ? (
                    <button
                      type="button"
                      className="btn"
                      disabled={saving}
                      onClick={() => onReopen(entry)}
                    >
                      Send back
                    </button>
                  ) : null}
                  {entry.status === "approved" && !open ? (
                    <button
                      type="button"
                      className="btn"
                      disabled={saving}
                      onClick={() => onReopen(entry)}
                    >
                      Reopen
                    </button>
                  ) : null}
                  {open && entry.jobId ? (
                    <Link className="btn" href={`/jobs/${entry.jobId}`}>
                      Open visit
                    </Link>
                  ) : null}
                  {canCorrect &&
                  entry.source === "visit" &&
                  entry.status === "draft" &&
                  entry.endedAt &&
                  !open ? (
                    <HoursCorrector
                      entry={entry}
                      saving={saving}
                      onSave={(hours) => onCorrectHours(entry, hours)}
                    />
                  ) : null}
                </td>
              </tr>
            );
          })
        : null}
    </>
  );
}

function HoursCorrector({
  entry,
  saving,
  onSave,
}: {
  entry: TimesheetEntry;
  saving: boolean;
  onSave: (hours: number) => void;
}) {
  const [value, setValue] = useState(String(entry.hours));
  return (
    <span className="timesheets-hours-correct">
      <input
        aria-label="Hours"
        name="hours"
        className="field-control"
        inputMode="decimal"
        value={value}
        onChange={(event) => setValue(event.target.value)}
      />
      <button
        type="button"
        className="btn"
        disabled={saving}
        onClick={() => onSave(Number(value))}
      >
        Save hours
      </button>
    </span>
  );
}

function VisitLine({
  entry,
  personStatus,
  saving,
  onReopen,
  canCorrect,
  onCorrectHours,
}: {
  entry: TimesheetEntry;
  personStatus: PersonWeekStatus;
  saving: boolean;
  onReopen: (entry: TimesheetEntry) => void;
  canCorrect: boolean;
  onCorrectHours: (entry: TimesheetEntry, hours: number) => void;
}) {
  const job = entry.jobId ? getJob(entry.jobId) : null;
  const open = visitOpenKind(entry);
  const rowStatus = open ? "in-progress" : personWeekStatus([entry], 0);
  return (
    <div className="timesheets-visit-line">
      {entry.jobId ? (
        <Link href={`/jobs/${entry.jobId}`}>{job?.title || jobLabel(entry.jobId)}</Link>
      ) : (
        <strong>{entry.notes || "Manual time"}</strong>
      )}
      <span>{visitTimeLabel(entry, open)}</span>
      <span>{formatWeekHours(entry.hours, true)}</span>
      {rowStatus !== personStatus ? <span>{personStatusLabel(rowStatus)}</span> : null}
      {entry.status === "submitted" && !open ? (
        <button
          type="button"
          className="btn"
          disabled={saving}
          onClick={() => onReopen(entry)}
        >
          Send back
        </button>
      ) : null}
      {entry.status === "approved" && !open ? (
        <button
          type="button"
          className="btn"
          disabled={saving}
          onClick={() => onReopen(entry)}
        >
          Reopen
        </button>
      ) : null}
      {open && entry.jobId ? (
        <Link className="btn" href={`/jobs/${entry.jobId}`}>
          Open visit
        </Link>
      ) : null}
      {canCorrect &&
      entry.source === "visit" &&
      entry.status === "draft" &&
      entry.endedAt &&
      !open ? (
        <HoursCorrector
          entry={entry}
          saving={saving}
          onSave={(hours) => onCorrectHours(entry, hours)}
        />
      ) : null}
    </div>
  );
}

function TechVisit({ entry }: { entry: TimesheetEntry }) {
  const job = entry.jobId ? getJob(entry.jobId) : null;
  const open = visitOpenKind(entry);
  return (
    <article className="timesheets-tech-visit">
      {entry.jobId ? (
        <Link href={`/jobs/${entry.jobId}`}>{job?.title || jobLabel(entry.jobId)}</Link>
      ) : (
        <strong>{entry.notes || "Manual time"}</strong>
      )}
      <span>{customerName(entry.jobId)}</span>
      <span>{visitTimeLabel(entry, open)}</span>
      <span>{formatWeekHours(entry.hours, true)}</span>
      <span>{techWeekStatus(entry, open)}</span>
    </article>
  );
}
