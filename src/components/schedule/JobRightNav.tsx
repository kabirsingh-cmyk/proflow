"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useCan } from "@/components/auth/RoleGate";
import {
  displayName,
  getCustomersSnapshot,
  getServerCustomersSnapshot,
  siteCoords,
  siteLabel,
  siteTitle,
  subscribeCustomers,
  type ContactPreference,
  type Customer,
} from "@/lib/customers";
import {
  formatInvoiceNumber,
  formatMoney,
  getInvoicesSnapshot,
  getServerInvoicesSnapshot,
  invoiceBalanceCents,
  invoiceStatusText,
  subscribeInvoices,
} from "@/lib/invoices";
import {
  availableDates,
  availableStartTimes,
  crewFitsSlot,
  paneDurationMinutes,
  paneScheduleDate,
  techFitsSlot,
} from "@/lib/job-pane-availability";
import { liveInvoiceForJob } from "@/lib/invoice-job-reuse";
import {
  BILLING_TYPE_LABELS,
  BILLING_TYPE_SHORT_LABELS,
} from "@/lib/price-book";
import {
  formatQuoteNumber,
  getQuotesSnapshot,
  getServerQuotesSnapshot,
  quoteTotalCents,
  statusLabel as quoteStatusLabel,
  subscribeQuotes,
} from "@/lib/quotes";
import {
  PRIORITY_LABELS,
  STATUS_LABELS,
  VISIT_BILLING_MODE_LABELS,
  endTime,
  formatDayHeading,
  formatDayShort,
  formatTime,
  getJob,
  getScheduleSnapshot,
  getServerScheduleSnapshot,
  isAnytimeJob,
  rescheduleJobToSlot,
  resizeJobWindow,
  statusTone,
  updateVisitFields,
  upsertJob,
  type Job,
  type JobPriority,
  type JobStatus,
  subscribeSchedule,
} from "@/lib/schedule";
import {
  getServerTeamSnapshot,
  getTeamSnapshot,
  memberDisplayName,
  subscribeTeam,
} from "@/lib/team";
import { jobHref } from "@/lib/jobs-page";
import { canRescheduleVisit } from "@/lib/week-grid-dnd";
import {
  getPaneAvailabilityState,
  getServerPaneAvailabilityState,
  loadPaneAvailabilityJobs,
  subscribeWorkspace,
} from "@/lib/workspace/store";

type Props = {
  job: Job | null;
  canEdit: boolean;
  onClose: () => void;
  onStatusChange: (jobId: string, status: JobStatus) => void;
};

const STATUS_OPTIONS = Object.entries(STATUS_LABELS) as [JobStatus, string][];

function contactPreferenceLabel(value: ContactPreference): string {
  if (value === "calls") return "Prefers calls";
  if (value === "text") return "Prefers text";
  return "No preference";
}

function jobNumber(jobId: string): string {
  let hash = 2166136261;
  for (let i = 0; i < jobId.length; i += 1) {
    hash ^= jobId.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `J-${1000 + ((hash >>> 0) % 9000)}`;
}

function JobRightNavForm({
  job,
  canEdit,
  onClose,
  onStatusChange,
}: {
  job: Job;
  canEdit: boolean;
  onClose: () => void;
  onStatusChange: (jobId: string, status: JobStatus) => void;
}) {
  const canSeePrices = useCan("nav.priceBook");
  const customersState = useSyncExternalStore(
    subscribeCustomers,
    getCustomersSnapshot,
    getServerCustomersSnapshot,
  );
  const teamState = useSyncExternalStore(
    subscribeTeam,
    getTeamSnapshot,
    getServerTeamSnapshot,
  );
  const quotesState = useSyncExternalStore(
    subscribeQuotes,
    getQuotesSnapshot,
    getServerQuotesSnapshot,
  );
  const invoicesState = useSyncExternalStore(
    subscribeInvoices,
    getInvoicesSnapshot,
    getServerInvoicesSnapshot,
  );
  const scheduleState = useSyncExternalStore(
    subscribeSchedule,
    getScheduleSnapshot,
    getServerScheduleSnapshot,
  );
  const paneAvailability = useSyncExternalStore(
    subscribeWorkspace,
    getPaneAvailabilityState,
    getServerPaneAvailabilityState,
  );

  const [draft, setDraft] = useState<Job>(() => ({ ...job }));
  const [dateText, setDateText] = useState(job.date);
  const [startText, setStartText] = useState(job.startTime);
  const [minutesText, setMinutesText] = useState(String(job.durationMinutes));
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const whenTextRef = useRef({ dateText, startText, minutesText });
  whenTextRef.current = { dateText, startText, minutesText };
  const syncedStamp = `${job.id}:${job.updatedAt}`;
  const [draftStamp, setDraftStamp] = useState(syncedStamp);
  const syncedJobRef = useRef(job);
  if (draftStamp !== syncedStamp) {
    const previous = syncedJobRef.current;
    setDraftStamp(syncedStamp);
    syncedJobRef.current = job;
    if (previous.id !== job.id) {
      setDraft({ ...job });
      setDateText(job.date);
      setStartText(job.startTime);
      setMinutesText(String(job.durationMinutes));
    } else {
      setDraft((current) => ({
        ...job,
        title: current.title !== previous.title ? current.title : job.title,
        notes: current.notes !== previous.notes ? current.notes : job.notes,
        internalNotes:
          current.internalNotes !== previous.internalNotes
            ? current.internalNotes
            : job.internalNotes,
        visitNotes:
          current.visitNotes !== previous.visitNotes
            ? current.visitNotes
            : job.visitNotes,
        accessNotes:
          current.accessNotes !== previous.accessNotes
            ? current.accessNotes
            : job.accessNotes,
      }));
      setDateText((text) => (text !== previous.date ? text : job.date));
      setStartText((text) => (text !== previous.startTime ? text : job.startTime));
      setMinutesText((text) =>
        text !== String(previous.durationMinutes)
          ? text
          : String(job.durationMinutes),
      );
    }
  }

  const paneJobsReady =
    paneAvailability.status === "ready" &&
    paneAvailability.key === `${job.id}:${job.date}`;

  useEffect(() => {
    void loadPaneAvailabilityJobs(job.id);
  }, [job.id, job.date]);

  const customers = useMemo(
    () =>
      customersState.customers
        .filter((customer) => !customer.archived)
        .sort((a, b) => displayName(a).localeCompare(displayName(b))),
    [customersState.customers],
  );
  const customer: Customer | undefined = customersState.customers.find(
    (item) => item.id === draft.customerId,
  );
  const site = customer?.sites.find((item) => item.id === draft.siteId) ?? null;
  const activeMembers = useMemo(
    () =>
      teamState.members
        .filter((member) => member.status === "active")
        .sort((a, b) => a.fullName.localeCompare(b.fullName)),
    [teamState.members],
  );
  const selectedCrew =
    teamState.crews.find((item) => item.id === draft.crewId) ?? null;
  const slot = {
    date: draft.date,
    startTime: draft.startTime,
    durationMinutes: draft.durationMinutes,
    crewId: draft.crewId,
    jobId: draft.id,
  };
  const availableCrews = paneJobsReady
    ? teamState.crews.filter(
        (crew) => crew.id === draft.crewId || crewFitsSlot(crew, slot),
      )
    : teamState.crews.filter((crew) => crew.id === draft.crewId);
  const crewMembers = useMemo(() => {
    if (!paneJobsReady) {
      return activeMembers.filter((member) => member.id === draft.assigneeId);
    }
    const currentSlot = {
      date: draft.date,
      startTime: draft.startTime,
      durationMinutes: draft.durationMinutes,
      crewId: draft.crewId,
      jobId: draft.id,
    };
    const pool = !draft.crewId
      ? activeMembers
      : activeMembers.filter((member) =>
          selectedCrew ? selectedCrew.memberIds.includes(member.id) : true,
        );
    return pool.filter(
      (member) =>
        member.id === draft.assigneeId ||
        techFitsSlot(member, currentSlot, scheduleState.jobs, selectedCrew),
    );
  }, [
    activeMembers,
    draft.assigneeId,
    draft.crewId,
    draft.date,
    draft.durationMinutes,
    draft.id,
    draft.startTime,
    paneJobsReady,
    scheduleState.jobs,
    selectedCrew,
  ]);
  const selectedTech =
    teamState.members.find((member) => member.id === draft.assigneeId) ?? null;
  const dateOptions = !selectedTech
    ? []
    : paneJobsReady
      ? availableDates(
          selectedTech,
          slot,
          scheduleState.jobs,
          selectedCrew,
          job.date,
        )
      : [draft.date];
  const timeOptions = !selectedTech
    ? []
    : paneJobsReady
      ? availableStartTimes(selectedTech, slot, scheduleState.jobs, selectedCrew)
      : [draft.startTime];

  const linkedQuote =
    (draft.partsQuoteId
      ? quotesState.quotes.find((item) => item.id === draft.partsQuoteId)
      : undefined) ||
    quotesState.quotes.find((item) => item.convertedJobId === draft.id) ||
    null;
  const linkedInvoice = liveInvoiceForJob(invoicesState.invoices, draft);
  const scheduleEditable = canEdit && canRescheduleVisit(draft);
  const when = isAnytimeJob(draft)
    ? `${formatDayHeading(draft.date)} · Anytime · ${draft.durationMinutes} min`
    : `${formatDayHeading(draft.date)} · ${formatTime(draft.startTime)}–${formatTime(endTime(draft.startTime, draft.durationMinutes))} · ${draft.durationMinutes} min`;
  const lineItems = draft.priceBookLines || [];
  const charges = draft.charges || [];
  const siteFlags = [
    site?.lockedGate ? "Locked gate" : null,
    site?.dogOnSite ? "Dog on site" : null,
  ].filter((flag): flag is string => Boolean(flag));

  function saveDraft(next: Job) {
    setDraft(next);
    upsertJob({
      ...next,
      title: next.title.trim() || job.title,
      service: next.service.trim(),
      notes: next.notes,
      internalNotes: next.internalNotes,
      visitNotes: next.visitNotes,
      accessNotes: next.accessNotes,
      durationMinutes: Math.max(15, Number(next.durationMinutes) || 60),
    });
  }

  function patchDraft<K extends keyof Job>(key: K, value: Job[K]) {
    saveDraft({ ...draft, [key]: value });
  }

  function saveWhen(
    next: Pick<Job, "date" | "startTime" | "durationMinutes">,
    startChanged = false,
  ) {
    setDraft((current) => ({ ...current, ...next }));
    setDateText(next.date);
    setStartText(next.startTime);
    setMinutesText(String(next.durationMinutes));
    const moved = rescheduleJobToSlot(draft.id, next.date, next.startTime);
    if (!moved.ok) {
      window.alert(moved.reason);
      const latest = getJob(draft.id);
      if (latest) {
        setDraft(latest);
        setDateText(latest.date);
        setStartText(latest.startTime);
        setMinutesText(String(latest.durationMinutes));
      }
      return;
    }
    const sized = resizeJobWindow(
      draft.id,
      next.startTime,
      next.durationMinutes,
    );
    if (!sized.ok) {
      window.alert(sized.reason);
      const latest = getJob(draft.id);
      if (latest) {
        setDraft(latest);
        setDateText(latest.date);
        setStartText(latest.startTime);
        setMinutesText(String(latest.durationMinutes));
      }
      return;
    }
    if (startChanged) {
      const latest = getJob(draft.id);
      if (latest && isAnytimeJob(latest)) {
        const scheduled = {
          ...latest,
          onDemand: false,
          recurrence:
            latest.recurrence === "on_demand" ? "one_off" : latest.recurrence,
        };
        setDraft(scheduled);
        upsertJob(scheduled);
      }
    }
  }

  function commitWhenInputs() {
    const latest = getJob(draft.id) ?? draftRef.current;
    const date = paneScheduleDate(whenTextRef.current.dateText);
    const duration = paneDurationMinutes(whenTextRef.current.minutesText);
    const startTime = whenTextRef.current.startText;
    if (!date || duration == null || !/^\d{2}:\d{2}$/.test(startTime)) {
      setDateText(latest.date);
      setStartText(latest.startTime);
      setMinutesText(String(latest.durationMinutes));
      return;
    }
    if (
      date === latest.date &&
      startTime === latest.startTime &&
      duration === latest.durationMinutes
    ) {
      return;
    }
    saveWhen(
      { date, startTime, durationMinutes: duration },
      startTime !== latest.startTime,
    );
  }

  function flushPaneEdits() {
    const latest = getJob(draftRef.current.id);
    if (!latest) return;
    const current = draftRef.current;
    if (
      current.notes !== latest.notes ||
      current.internalNotes !== latest.internalNotes ||
      current.visitNotes !== latest.visitNotes ||
      current.accessNotes !== latest.accessNotes
    ) {
      saveNotes({
        notes: current.notes,
        internalNotes: current.internalNotes,
        visitNotes: current.visitNotes,
        accessNotes: current.accessNotes,
      });
    }
    commitWhenInputs();
  }

  function saveAssignment(crewId: string | null, assigneeId: string | null) {
    const latest = getJob(draft.id) ?? draft;
    const current = draftRef.current;
    setDraft({
      ...latest,
      title: current.title,
      notes: current.notes,
      internalNotes: current.internalNotes,
      visitNotes: current.visitNotes,
      accessNotes: current.accessNotes,
      crewId,
      assigneeId,
    });
    upsertJob({ ...latest, crewId, assigneeId });
  }

  function saveNotes(
    patch: Partial<
      Pick<Job, "notes" | "internalNotes" | "visitNotes" | "accessNotes">
    >,
  ) {
    const current = draftRef.current;
    const next = { ...current, ...patch };
    setDraft(next);
    draftRef.current = next;
    if ("accessNotes" in patch) {
      upsertJob({ ...next, accessNotes: next.accessNotes });
      return;
    }
    updateVisitFields(current.id, patch);
  }

  const flushRef = useRef(flushPaneEdits);
  flushRef.current = flushPaneEdits;

  useEffect(() => {
    return () => {
      flushRef.current();
    };
  }, []);

  function onCustomerChange(customerId: string) {
    const nextCustomer = customers.find((item) => item.id === customerId);
    const firstSite =
      nextCustomer?.sites.find((item) => item.isPrimary) ??
      nextCustomer?.sites[0];
    const coords = firstSite ? siteCoords(firstSite) : null;
    saveDraft({
      ...draft,
      customerId: customerId || null,
      siteId: firstSite?.id || null,
      accessNotes: firstSite?.accessNotes || draft.accessNotes,
      address: firstSite
        ? [firstSite.line1, firstSite.city, firstSite.state]
            .filter(Boolean)
            .join(", ")
        : draft.address,
      lat: coords?.lat ?? null,
      lng: coords?.lng ?? null,
    });
  }

  function onSiteChange(siteId: string) {
    const nextSite = customer?.sites.find((item) => item.id === siteId);
    const coords = nextSite ? siteCoords(nextSite) : null;
    saveDraft({
      ...draft,
      siteId: siteId || null,
      accessNotes: nextSite?.accessNotes || "",
      address: nextSite
        ? [nextSite.line1, nextSite.city, nextSite.state]
            .filter(Boolean)
            .join(", ")
        : draft.address,
      lat: coords?.lat ?? null,
      lng: coords?.lng ?? null,
    });
  }

  function onCrewChange(crewId: string) {
    const next = { ...draft, crewId: crewId || null };
    if (crewId && draft.assigneeId) {
      const crew = teamState.crews.find((item) => item.id === crewId);
      if (crew && !crew.memberIds.includes(draft.assigneeId)) {
        next.assigneeId = null;
      }
    }
    saveAssignment(next.crewId, next.assigneeId);
  }

  return (
    <>
      <div className="job-right-nav-head">
        <div>
          <span className={`job-status ${statusTone(draft.status)}`}>
            {STATUS_LABELS[draft.status]}
          </span>
          <p className="job-right-nav-kicker">
            {jobNumber(draft.id)}
            {draft.kind === "assessment" ? " · Assessment" : ""}
            {draft.kind === "stop" ? " · Stop" : ""}
          </p>
          {canEdit ? (
            <label className="field">
              <span className="field-label">Title</span>
              <input
                className="field-control"
                value={draft.title}
                onChange={(event) =>
                  setDraft((current) => ({
                    ...current,
                    title: event.target.value,
                  }))
                }
                onBlur={(event) =>
                  saveDraft({ ...draft, title: event.target.value })
                }
              />
            </label>
          ) : (
            <h2>{draft.kind === "assessment" ? "Assessment" : draft.title}</h2>
          )}
          <p className="page-summary">{draft.service || "No service listed"}</p>
        </div>
        <button type="button" className="btn btn-ghost" onClick={onClose}>
          Close
        </button>
      </div>

      <div className="job-right-nav-grid">
        <div>
          <span>Customer</span>
          {canEdit ? (
            <select
              className="field-control"
              value={draft.customerId || ""}
              onChange={(event) => onCustomerChange(event.target.value)}
              disabled={draft.kind === "stop"}
            >
              <option value="">
                {draft.kind === "stop" ? "No customer" : "Select customer…"}
              </option>
              {customers.map((item) => (
                <option key={item.id} value={item.id}>
                  {displayName(item)}
                </option>
              ))}
            </select>
          ) : (
            <strong>{customer ? displayName(customer) : "No customer"}</strong>
          )}
          {customer ? (
            <Link href={`/customers/${customer.id}`} className="text-link">
              Open customer
            </Link>
          ) : null}
        </div>

        <div>
          <span>Contact</span>
          <strong>
            {customer?.phone || "No phone"}
            {customer?.email ? ` · ${customer.email}` : ""}
          </strong>
          {customer ? (
            <p className="field-hint">
              {contactPreferenceLabel(customer.contactPreference)}
            </p>
          ) : null}
        </div>

        <div>
          <span>Site</span>
          {canEdit && customer ? (
            <select
              className="field-control"
              value={draft.siteId || ""}
              onChange={(event) => onSiteChange(event.target.value)}
            >
              <option value="">Select site…</option>
              {customer.sites.map((item) => (
                <option key={item.id} value={item.id}>
                  {siteTitle(item)}
                  {item.isPrimary ? " · Primary" : ""}
                </option>
              ))}
            </select>
          ) : (
            <strong>
              {site ? siteLabel(site) : draft.address || "No site"}
            </strong>
          )}
          {site ? (
            <p className="field-hint">{siteLabel(site)}</p>
          ) : draft.address ? (
            <p className="field-hint">{draft.address}</p>
          ) : null}
          {siteFlags.length ? (
            <p className="field-hint">{siteFlags.join(" · ")}</p>
          ) : null}
          {site?.note ? <p className="field-hint">{site.note}</p> : null}
        </div>

        <div>
          <span>When</span>
          <strong>{when}</strong>
          {paneAvailability.status === "error" ? (
            <p className="field-hint">
              {paneAvailability.error ||
                "Could not load availability for this job."}
            </p>
          ) : null}
          {scheduleEditable ? (
            <div className="job-right-nav-fields">
              <label className="field">
                <span className="field-label">Date</span>
                {selectedTech ? (
                  <select
                    className="field-control"
                    value={draft.date}
                    onChange={(event) =>
                      saveWhen({
                        date: event.target.value,
                        startTime: draft.startTime,
                        durationMinutes: draft.durationMinutes,
                      })
                    }
                  >
                    {dateOptions.map((date) => (
                      <option key={date} value={date}>
                        {formatDayShort(date)}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="date"
                    className="field-control"
                    value={dateText}
                    onChange={(event) => setDateText(event.target.value)}
                    onBlur={() => commitWhenInputs()}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        commitWhenInputs();
                      }
                    }}
                  />
                )}
              </label>
              <label className="field">
                <span className="field-label">Start</span>
                {selectedTech ? (
                  <select
                    className="field-control"
                    value={draft.startTime}
                    onChange={(event) =>
                      saveWhen(
                        {
                          date: draft.date,
                          startTime: event.target.value,
                          durationMinutes: draft.durationMinutes,
                        },
                        event.target.value !== draft.startTime,
                      )
                    }
                  >
                    {timeOptions.map((time) => (
                      <option key={time} value={time}>
                        {formatTime(time)}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="time"
                    className="field-control"
                    value={startText}
                    onChange={(event) => setStartText(event.target.value)}
                    onBlur={() => commitWhenInputs()}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        commitWhenInputs();
                      }
                    }}
                  />
                )}
              </label>
              <label className="field">
                <span className="field-label">Minutes</span>
                <input
                  type="number"
                  min={15}
                  step={15}
                  className="field-control"
                  value={minutesText}
                  onChange={(event) => setMinutesText(event.target.value)}
                  onBlur={() => commitWhenInputs()}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      commitWhenInputs();
                    }
                  }}
                />
              </label>
            </div>
          ) : null}
        </div>

        <div>
          <span>Team</span>
          {canEdit ? (
            <div className="job-right-nav-fields">
              <label className="field">
                <span className="field-label">Crew</span>
                <select
                  className="field-control"
                  value={draft.crewId || ""}
                  onChange={(event) => onCrewChange(event.target.value)}
                >
                  <option value="">Unassigned</option>
                  {availableCrews.map((crew) => (
                    <option key={crew.id} value={crew.id}>
                      {crew.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span className="field-label">Tech</span>
                <select
                  className="field-control"
                  value={draft.assigneeId || ""}
                  onChange={(event) =>
                    saveAssignment(draft.crewId, event.target.value || null)
                  }
                >
                  <option value="">Unassigned</option>
                  {crewMembers.map((member) => (
                    <option key={member.id} value={member.id}>
                      {memberDisplayName(member)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          ) : (
            <strong>
              {[
                teamState.crews.find((crew) => crew.id === draft.crewId)?.name,
                teamState.members.find((member) => member.id === draft.assigneeId)
                  ? memberDisplayName(
                      teamState.members.find(
                        (member) => member.id === draft.assigneeId,
                      )!,
                    )
                  : null,
              ]
                .filter(Boolean)
                .join(" · ") || "Unassigned"}
            </strong>
          )}
        </div>

        <div>
          <span>Status</span>
          <select
            className="field-control jobs-status-select"
            value={draft.status}
            disabled={!canEdit}
            onChange={(event) =>
              onStatusChange(draft.id, event.target.value as JobStatus)
            }
          >
            {STATUS_OPTIONS.map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <span>Priority</span>
          {canEdit ? (
            <select
              className="field-control"
              value={draft.priority}
              onChange={(event) =>
                patchDraft("priority", event.target.value as JobPriority)
              }
            >
              {(Object.keys(PRIORITY_LABELS) as JobPriority[]).map(
                (priority) => (
                  <option key={priority} value={priority}>
                    {PRIORITY_LABELS[priority]}
                  </option>
                ),
              )}
            </select>
          ) : (
            <strong>{PRIORITY_LABELS[draft.priority]}</strong>
          )}
        </div>

        {customer?.tags.length ? (
          <div>
            <span>Tags</span>
            <strong>{customer.tags.join(" · ")}</strong>
          </div>
        ) : null}

        <div>
          <span>Line items</span>
          {lineItems.length || charges.length ? (
            <ul className="job-right-nav-lines">
              {lineItems.map((line) => (
                <li key={line.id}>
                  {line.name} × {line.quantity}
                </li>
              ))}
              {charges.map((charge) => (
                <li key={charge.id}>
                  {charge.label}
                  {charge.kind === "discount" ? " · discount" : ""}
                </li>
              ))}
            </ul>
          ) : (
            <strong>None on this job</strong>
          )}
        </div>

        <div>
          <span>Quote</span>
          {linkedQuote ? (
            <strong>
              {canSeePrices ? (
                <Link href={`/quotes/${linkedQuote.id}`} className="text-link">
                  {formatQuoteNumber(linkedQuote.number)}
                </Link>
              ) : (
                formatQuoteNumber(linkedQuote.number)
              )}
              {` · ${quoteStatusLabel(linkedQuote.status)}`}
              {canSeePrices
                ? ` · ${formatMoney(quoteTotalCents(linkedQuote))}`
                : ""}
            </strong>
          ) : (
            <strong>—</strong>
          )}
        </div>

        {canSeePrices ? (
          <div>
            <span>Invoice</span>
            {linkedInvoice ? (
              <strong>
                <Link href={`/invoices/${linkedInvoice.id}`} className="text-link">
                  {formatInvoiceNumber(linkedInvoice.number)}
                </Link>
                {` · ${invoiceStatusText(linkedInvoice, linkedInvoice.status)} · ${formatMoney(invoiceBalanceCents(linkedInvoice))} owed`}
              </strong>
            ) : (
              <strong>No invoice yet</strong>
            )}
          </div>
        ) : null}

        <div>
          <span>Billing</span>
          <strong>
            {BILLING_TYPE_LABELS[draft.billingType] ||
              BILLING_TYPE_SHORT_LABELS[draft.billingType]}
            {canSeePrices && draft.priceCents != null
              ? ` · ${formatMoney(draft.priceCents)}`
              : ""}
            {` · ${VISIT_BILLING_MODE_LABELS[draft.visitBillingMode]}`}
          </strong>
        </div>
      </div>

      <div className="job-right-nav-notes">
        <label className="field">
          <span className="field-label">Instructions</span>
          <textarea
            className="field-control"
            rows={3}
            value={draft.notes}
            disabled={!canEdit}
            onChange={(event) =>
              setDraft((current) => ({ ...current, notes: event.target.value }))
            }
            onBlur={(event) => saveNotes({ notes: event.target.value })}
            placeholder="Visit instructions…"
          />
        </label>
        <label className="field">
          <span className="field-label">Internal notes</span>
          <textarea
            className="field-control"
            rows={3}
            value={draft.internalNotes}
            disabled={!canEdit}
            onChange={(event) =>
              setDraft((current) => ({
                ...current,
                internalNotes: event.target.value,
              }))
            }
            onBlur={(event) =>
              saveNotes({ internalNotes: event.target.value })
            }
            placeholder="Office notes…"
          />
        </label>
        <label className="field">
          <span className="field-label">Crew notes</span>
          <textarea
            className="field-control"
            rows={3}
            value={draft.visitNotes}
            disabled={!canEdit}
            onChange={(event) =>
              setDraft((current) => ({
                ...current,
                visitNotes: event.target.value,
              }))
            }
            onBlur={(event) => saveNotes({ visitNotes: event.target.value })}
            placeholder="Notes for this visit…"
          />
        </label>
        <label className="field">
          <span className="field-label">Access notes</span>
          <textarea
            className="field-control"
            rows={3}
            value={draft.accessNotes}
            disabled={!canEdit}
            onChange={(event) =>
              setDraft((current) => ({
                ...current,
                accessNotes: event.target.value,
              }))
            }
            onBlur={(event) =>
              saveNotes({ accessNotes: event.target.value })
            }
            placeholder="Gate, pets, arrival…"
          />
        </label>
      </div>

      <Link href={jobHref(draft.id)} className="btn btn-primary">
        Open job
      </Link>
    </>
  );
}

export function JobRightNav({ job, canEdit, onClose, onStatusChange }: Props) {
  return (
    <aside
      className={`job-right-nav${job ? "" : " is-empty"}`}
      aria-label="Job detail"
    >
      {job ? (
        <JobRightNavForm
          key={job.id}
          job={job}
          canEdit={canEdit}
          onClose={onClose}
          onStatusChange={onStatusChange}
        />
      ) : (
        <div className="job-right-nav-empty">
          <h2>Job</h2>
          <p className="page-summary">Select a job on the schedule.</p>
        </div>
      )}
    </aside>
  );
}
