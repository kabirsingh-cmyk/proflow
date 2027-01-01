"use client";

import Link from "next/link";
import { useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { RequestReference } from "@/components/requests/RequestReference";
import { SitePickerList } from "@/components/customers/SitePickerList";
import { PriceBookPicker } from "@/components/price-book/PriceBookPicker";
import {
  convertRequestToJob,
  getRequest,
  requestAlreadyConverted,
  requestPrivateNote,
  getRequestsSnapshot,
  getServerRequestsSnapshot,
  subscribeRequests,
} from "@/lib/requests";
import {
  displayName,
  getCustomersSnapshot,
  getServerCustomersSnapshot,
  primarySite,
  siteCoords,
  siteLabel,
  siteTitle,
  subscribeCustomers,
  type Customer,
} from "@/lib/customers";
import {
  BILLING_TYPE_LABELS,
  ITEM_TYPE_LABELS,
  formatPriceBookMoney,
  priceBookLineSubtotalCents,
  priceBookLinesTotalCents,
  createPriceBookLineId,
  snapshotJobLine,
  type JobBillingType,
  type JobPriceBookLine,
  type PriceBookItem,
} from "@/lib/price-book";
import { moneyInputValue, parseMoneyInput } from "@/lib/invoices";
import {
  generateUpcomingVisits,
  isRecurringCadence,
  previewSeriesCount,
  VISIT_BILLING_MODE_HINTS,
  type VisitBillingMode,
} from "@/lib/recurring";
import {
  RECURRENCE_LABELS,
  SITE_COORDS,
  VISIT_BILLING_MODE_LABELS,
  emptyJob,
  formatTime,
  getScheduleSnapshot,
  getServerScheduleSnapshot,
  isGhostStatus,
  sortOrderForStartTime,
  suggestStartTime,
  subscribeSchedule,
  todayIsoDate,
  upsertJob,
  type Job,
  type RecurrenceKind,
} from "@/lib/schedule";
import {
  getServerTeamSnapshot,
  getTeamSnapshot,
  subscribeTeam,
} from "@/lib/team";

const STEPS = [
  "Customer",
  "Site",
  "Service",
  "Schedule",
  "Confirm",
] as const;

const SERVICE_PRESETS = [
  { name: "HVAC", duration: 90 },
  { name: "RTU / packaged unit", duration: 75 },
  { name: "Chiller / plant", duration: 180 },
  { name: "VAV / controls", duration: 90 },
  { name: "Assessment", duration: 60 },
  { name: "Custom service", duration: 60 },
];

type Props = {
  defaultDate?: string;
  requestId?: string;
};

export function JobWizard({ defaultDate, requestId }: Props) {
  const router = useRouter();
  const customersState = useSyncExternalStore(
    subscribeCustomers,
    getCustomersSnapshot,
    getServerCustomersSnapshot,
  );
  useSyncExternalStore(
    subscribeRequests,
    getRequestsSnapshot,
    getServerRequestsSnapshot,
  );
  const teamState = useSyncExternalStore(
    subscribeTeam,
    getTeamSnapshot,
    getServerTeamSnapshot,
  );
  const schedule = useSyncExternalStore(
    subscribeSchedule,
    getScheduleSnapshot,
    getServerScheduleSnapshot,
  );
  const hydrated = useSyncExternalStore(
    () => () => undefined,
    () => true,
    () => false,
  );

  const sourceRequest = requestId ? getRequest(requestId) : undefined;
  const [step, setStep] = useState(sourceRequest ? 1 : 0);
  const [customerQuery, setCustomerQuery] = useState("");
  const [customerId, setCustomerId] = useState<string | null>(
    sourceRequest?.customerId || null,
  );
  const [siteId, setSiteId] = useState<string | null>(sourceRequest?.siteId || null);
  const [service, setService] = useState("HVAC");
  const [title, setTitle] = useState(sourceRequest?.title || "");
  const [appliedRequestId, setAppliedRequestId] = useState(
    sourceRequest ? requestId : null,
  );
  if (requestId && sourceRequest && appliedRequestId !== requestId) {
    setAppliedRequestId(requestId);
    setCustomerId(sourceRequest.customerId);
    setSiteId(sourceRequest.siteId || null);
    if (sourceRequest.title) setTitle(sourceRequest.title);
    setStep(1);
  }
  const [durationMinutes, setDurationMinutes] = useState(90);
  const [priceCents, setPriceCents] = useState<number | null>(null);
  const [priceDraft, setPriceDraft] = useState<string | null>(null);
  const [billingType, setBillingType] =
    useState<JobBillingType>("time_and_materials");
  const [priceBookLines, setPriceBookLines] = useState<JobPriceBookLine[]>([]);
  const [bookOpen, setBookOpen] = useState(false);
  const [date, setDate] = useState(defaultDate || todayIsoDate());
  const [startTime, setStartTime] = useState("09:00");
  const [crewId, setCrewId] = useState<string>("");
  const [assigneeId, setAssigneeId] = useState<string>("");
  const [recurrence, setRecurrence] = useState<RecurrenceKind>("one_off");
  const [onDemand, setOnDemand] = useState(false);
  const [recurrenceEndDate, setRecurrenceEndDate] = useState("");
  const [visitBillingMode, setVisitBillingMode] =
    useState<VisitBillingMode>("per_visit");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const createdRef = useRef(false);

  const bookTotal = priceBookLinesTotalCents(priceBookLines);

  function fixedPriceLine(cents: number): JobPriceBookLine {
    return {
      id: createPriceBookLineId(),
      priceBookItemId: "",
      name: service.trim() || title.trim() || "Service",
      description: "",
      quantity: 1,
      unitCents: cents,
      itemType: "labor",
    };
  }

  function addBookLine(item: PriceBookItem) {
    const line = snapshotJobLine(item, 1);
    let next = [...priceBookLines];
    if (
      billingType === "flat_rate" &&
      (priceCents ?? 0) > 0 &&
      next.length === 0
    ) {
      next = [fixedPriceLine(priceCents!), ...next];
    }
    next = [...next, line];
    setPriceBookLines(next);
    if (billingType === "flat_rate") {
      setPriceCents(priceBookLinesTotalCents(next) || null);
    }
  }

  function removeBookLine(lineId: string) {
    const next = priceBookLines.filter((line) => line.id !== lineId);
    setPriceBookLines(next);
    if (billingType === "flat_rate") {
      setPriceCents(
        next.length
          ? priceBookLinesTotalCents(next) || null
          : priceCents != null &&
              priceBookLinesTotalCents(priceBookLines) !== priceCents
            ? priceCents
            : null,
      );
    }
  }

  function chooseBillingType(mode: JobBillingType) {
    setBillingType(mode);
    if (mode !== "flat_rate") return;
    const bookTotal = priceBookLinesTotalCents(priceBookLines);
    if ((priceCents ?? 0) > 0 && priceBookLines.length && (priceCents ?? 0) > bookTotal) {
      const next = [fixedPriceLine(priceCents!), ...priceBookLines];
      setPriceBookLines(next);
      setPriceCents(priceBookLinesTotalCents(next) || null);
      return;
    }
    if (priceBookLines.length) {
      setPriceCents(bookTotal || null);
    }
  }

  const customers = useMemo(
    () =>
      customersState.customers
        .filter((customer) => !customer.archived)
        .sort((a, b) => displayName(a).localeCompare(displayName(b))),
    [customersState.customers],
  );

  const filteredCustomers = useMemo(() => {
    const q = customerQuery.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter((customer) => {
      const hay = [
        displayName(customer),
        customer.phone,
        customer.email,
        ...customer.sites.map((site) => siteLabel(site)),
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [customers, customerQuery]);

  const selectedCustomer: Customer | undefined = customers.find(
    (customer) => customer.id === customerId,
  );

  const activeMembers = useMemo(
    () =>
      teamState.members
        .filter((member) => member.status === "active")
        .sort((a, b) => a.fullName.localeCompare(b.fullName)),
    [teamState.members],
  );

  const crewMembers = useMemo(() => {
    if (!crewId) return activeMembers;
    const crew = teamState.crews.find((item) => item.id === crewId);
    if (!crew) return activeMembers;
    const inCrew = activeMembers.filter((member) =>
      crew.memberIds.includes(member.id),
    );
    return inCrew.length ? inCrew : activeMembers;
  }, [activeMembers, crewId, teamState.crews]);

  const selectedCrew = useMemo(
    () => teamState.crews.find((crew) => crew.id === crewId),
    [teamState.crews, crewId],
  );

  const crewDayJobs = useMemo(
    () =>
      schedule.jobs
        .filter(
          (job) =>
            job.date === date &&
            !isGhostStatus(job.status) &&
            (crewId ? job.crewId === crewId : true),
        )
        .sort((a, b) => a.startTime.localeCompare(b.startTime)),
    [schedule.jobs, date, crewId],
  );

  const suggestion = useMemo(
    () => suggestStartTime(crewDayJobs, selectedCrew),
    [crewDayJobs, selectedCrew],
  );

  function pickCustomer(id: string) {
    setCustomerId(id);
    const customer = customers.find((item) => item.id === id);
    setSiteId(primarySite(customer?.sites ?? [])?.id || null);
    setError(null);
    setStep(1);
  }

  function pickService(preset: (typeof SERVICE_PRESETS)[number]) {
    setService(preset.name === "Custom service" ? "" : preset.name);
    setTitle(
      preset.name === "Custom service"
        ? ""
        : preset.name === "Assessment"
          ? "Property assessment"
          : `${preset.name} visit`,
    );
    setDurationMinutes(preset.duration);
  }

  function next() {
    setError(null);
    if (step === 0 && !customerId) {
      setError("Pick a customer.");
      return;
    }
    if (step === 1 && !siteId) {
      setError("Pick a site / property.");
      return;
    }
    if (step === 2 && (!title.trim() || !service.trim())) {
      setError("Name the job and service.");
      return;
    }
    if (step === 3 && (!date || !startTime)) {
      setError("Set date and start time.");
      return;
    }
    setStep((current) => Math.min(STEPS.length - 1, current + 1));
  }

  function back() {
    setError(null);
    setStep((current) => Math.max(0, current - 1));
  }

  function create() {
    if (createdRef.current) return;
    if (!customerId || !siteId || !title.trim()) {
      setError("Finish customer, site, and title.");
      return;
    }
    createdRef.current = true;
    setSaving(true);
    const site = selectedCustomer?.sites.find((item) => item.id === siteId);
    const coords = site
      ? siteCoords(site, SITE_COORDS)
      : SITE_COORDS[siteId] ?? null;
    const cadence: RecurrenceKind = onDemand ? "on_demand" : recurrence;
    const recurring = isRecurringCadence(cadence);
    const requestForNotes = requestId ? getRequest(requestId) : undefined;
    const job: Job = emptyJob({
      kind: "job",
      title: title.trim(),
      service: service.trim(),
      customerId,
      siteId,
      address: site ? [site.line1, site.city, site.state].filter(Boolean).join(", ") : "",
      accessNotes: site?.accessNotes || "",
      crewId: crewId || null,
      assigneeId: assigneeId || null,
      date,
      startTime,
      durationMinutes: Math.max(15, durationMinutes),
      priceCents:
        billingType === "flat_rate" && bookTotal > 0 ? bookTotal : priceCents,
      billingType,
      priceBookLines,
      recurrence: cadence,
      onDemand,
      recurrenceEndDate: recurring ? recurrenceEndDate || null : null,
      visitBillingMode,
      lat: coords?.lat ?? null,
      lng: coords?.lng ?? null,
      notes: notes.trim(),
      internalNotes:
        requestForNotes && !requestAlreadyConverted(requestForNotes)
          ? requestPrivateNote(requestForNotes)
          : "",
      sortOrder: sortOrderForStartTime(date, startTime),
    });
    if (recurring) {
      job.seriesId = job.id;
    }
    upsertJob(job);
    if (recurring) {
      generateUpcomingVisits(job.id, { rebuildScheduled: false });
    }
    const request = requestId ? getRequest(requestId) : undefined;
    if (request && !requestAlreadyConverted(request)) {
      convertRequestToJob(request, job.id);
    }
    setSaving(false);
    router.push(`/jobs/${job.id}`);
  }

  if (sourceRequest && requestAlreadyConverted(sourceRequest)) {
    const href = sourceRequest.jobId
      ? `/jobs/${sourceRequest.jobId}`
      : sourceRequest.quoteId
        ? `/quotes/${sourceRequest.quoteId}`
        : `/requests/${sourceRequest.id}`;
    return (
      <div className="profile-page settings-page">
        <p>
          This request is already converted or archived.{" "}
          <Link href={href} className="text-link">
            {sourceRequest.jobId
              ? "Open the job"
              : sourceRequest.quoteId
                ? "Open the quote"
                : "Open the request"}
          </Link>
        </p>
      </div>
    );
  }

  return (
    <div className={`profile-page settings-page${hydrated ? " is-ready" : ""}`}>
      <section className="hero-band">
        <div>
          <h1 className="page-title">Schedule a job</h1>
        </div>
        <div className="hero-actions">
          <Link href="/jobs?view=day" className="btn btn-ghost">
            Cancel
          </Link>
        </div>
      </section>

      <div className="wizard-steps" role="list">
        {STEPS.map((label, index) => (
          <button
            key={label}
            type="button"
            className={`wizard-step${index === step ? " is-active" : ""}${index < step ? " is-done" : ""}`}
            onClick={() => index <= step && setStep(index)}
          >
            <span>{index + 1}</span>
            {label}
          </button>
        ))}
      </div>

      <section className="panel settings-panel job-form">
        {step === 0 ? (
          <>
            <h2 className="panel-title">Who&apos;s this for?</h2>
            <label className="field">
              <span className="field-label">Search customers</span>
              <input
                className="field-control"
                value={customerQuery}
                placeholder="Name, email, phone, or address"
                onChange={(event) => setCustomerQuery(event.target.value)}
              />
            </label>
            <ul className="wizard-pick-list">
              {filteredCustomers.map((customer) => (
                <li key={customer.id}>
                  <button
                    type="button"
                    className={`wizard-pick${customerId === customer.id ? " is-selected" : ""}`}
                    onClick={() => pickCustomer(customer.id)}
                  >
                    <strong>{displayName(customer)}</strong>
                    <span>
                      {customer.phone || customer.email || "No contact"}
                      {customer.sites.length
                        ? ` · ${customer.sites.length} site${customer.sites.length === 1 ? "" : "s"} · ${siteTitle(primarySite(customer.sites)!)}`
                        : " · No sites yet"}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            <Link href="/customers/new" className="btn btn-ghost">
              New customer
            </Link>
          </>
        ) : null}

        {step === 1 ? (
          <>
            <h2 className="panel-title">Which site?</h2>
            <p className="field-hint">
              For {selectedCustomer ? displayName(selectedCustomer) : "…"}
              {selectedCustomer?.sites.length
                ? ` · ${selectedCustomer.sites.length} site${selectedCustomer.sites.length === 1 ? "" : "s"}`
                : ""}{" "}
              <button type="button" className="text-link" onClick={() => setStep(0)}>
                Change
              </button>
            </p>
            <SitePickerList
              sites={selectedCustomer?.sites ?? []}
              selectedId={siteId}
              onSelect={(id) => {
                setSiteId(id);
                setError(null);
              }}
            />
            {selectedCustomer ? (
              <Link
                href={`/customers/${selectedCustomer.id}`}
                className="btn btn-ghost"
              >
                Manage sites
              </Link>
            ) : null}
          </>
        ) : null}

        {step === 2 ? (
          <>
            <h2 className="panel-title">Service &amp; duration</h2>
            <div className="chip-row" style={{ marginBottom: "1rem" }}>
              {SERVICE_PRESETS.map((preset) => (
                <button
                  key={preset.name}
                  type="button"
                  className={`chip${service === preset.name || (preset.name === "Custom service" && !SERVICE_PRESETS.slice(0, -1).some((p) => p.name === service)) ? " is-selected" : ""}`}
                  onClick={() => pickService(preset)}
                >
                  {preset.name}
                </button>
              ))}
            </div>
            <div className="form-grid-2">
              <label className="field">
                <span className="field-label">Title</span>
                <input
                  className="field-control"
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                />
              </label>
              <label className="field">
                <span className="field-label">Service</span>
                <input
                  className="field-control"
                  value={service}
                  onChange={(event) => setService(event.target.value)}
                />
              </label>
            </div>
            <div className="form-grid-2">
              <label className="field">
                <span className="field-label">Duration (minutes)</span>
                <input
                  type="number"
                  min={15}
                  step={15}
                  className="field-control"
                  value={durationMinutes}
                  onChange={(event) =>
                    setDurationMinutes(Number(event.target.value) || 60)
                  }
                />
              </label>
              <label className="field">
                <span className="field-label">Price ($)</span>
                <input
                  className="field-control"
                  inputMode="decimal"
                  value={
                    priceDraft ??
                    (priceCents == null ? "" : moneyInputValue(priceCents))
                  }
                  placeholder="Optional"
                  onFocus={() =>
                    setPriceDraft(
                      priceCents == null ? "" : moneyInputValue(priceCents),
                    )
                  }
                  onChange={(event) => {
                    const value = event.target.value;
                    setPriceDraft(value);
                    setPriceCents(
                      value.trim() === "" ? null : parseMoneyInput(value),
                    );
                  }}
                  onBlur={() => setPriceDraft(null)}
                />
              </label>
            </div>
            <div className="field">
              <span className="field-label">Billing mode</span>
              <div
                className="settings-tabs inventory-tabs checklists-tabs price-book-billing-tabs"
                role="tablist"
                aria-label="Job billing mode"
              >
                {(
                  ["flat_rate", "time_and_materials"] as JobBillingType[]
                ).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    role="tab"
                    className={`settings-tab${
                      billingType === mode ? " is-active" : ""
                    }`}
                    aria-selected={billingType === mode}
                    onClick={() => chooseBillingType(mode)}
                  >
                    {BILLING_TYPE_LABELS[mode]}
                  </button>
                ))}
              </div>
              <span className="field-hint">
                Flat rate invoices book/fixed price; T&amp;M invoices visit
                labor (book lines still attach as materials).
              </span>
            </div>
            <div className="field job-wizard-book-field">
              <div className="panel-head panel-head-spread">
                <span className="field-label">
                  Price book
                  {bookTotal > 0
                    ? ` · ${formatPriceBookMoney(bookTotal)}`
                    : ""}
                </span>
                <button
                  type="button"
                  className="text-link"
                  onClick={() => setBookOpen(true)}
                >
                  + From book
                </button>
              </div>
              {priceBookLines.length === 0 ? (
                <p className="field-hint">
                  Optional — snap catalog lines now so flat jobs invoice cleanly
                  on complete.
                </p>
              ) : (
                <ul className="visit-charge-list price-book-job-lines">
                  {priceBookLines.map((line) => (
                    <li key={line.id}>
                      <span>
                        {line.name}
                        <span className="field-hint">
                          {" "}
                          · {ITEM_TYPE_LABELS[line.itemType]}
                        </span>
                      </span>
                      <strong>
                        {formatPriceBookMoney(priceBookLineSubtotalCents(line))}
                        <button
                          type="button"
                          className="quote-line-x"
                          aria-label={`Remove ${line.name}`}
                          onClick={() => removeBookLine(line.id)}
                        >
                          ×
                        </button>
                      </strong>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </>
        ) : null}

        {step === 3 ? (
          <>
            <h2 className="panel-title">When &amp; who</h2>
            <div className="form-grid-3">
              <label className="field">
                <span className="field-label">Date</span>
                <input
                  type="date"
                  className="field-control"
                  value={date}
                  onChange={(event) => setDate(event.target.value)}
                />
              </label>
              <label className="field">
                <span className="field-label">Start time</span>
                <input
                  type="time"
                  className="field-control"
                  value={startTime}
                  onChange={(event) => setStartTime(event.target.value)}
                />
              </label>
              <label className="field">
                <span className="field-label">Frequency</span>
                <select
                  className="field-control"
                  value={onDemand ? "on_demand" : recurrence}
                  onChange={(event) => {
                    const value = event.target.value as RecurrenceKind;
                    if (value === "on_demand") {
                      setOnDemand(true);
                      setRecurrence("on_demand");
                    } else {
                      setOnDemand(false);
                      setRecurrence(value);
                    }
                  }}
                >
                  {(Object.keys(RECURRENCE_LABELS) as RecurrenceKind[]).map(
                    (kind) => (
                      <option key={kind} value={kind}>
                        {RECURRENCE_LABELS[kind]}
                      </option>
                    ),
                  )}
                </select>
              </label>
            </div>
            {isRecurringCadence(onDemand ? "on_demand" : recurrence) ? (
              <div className="form-grid-2" style={{ marginTop: "0.75rem" }}>
                <label className="field">
                  <span className="field-label">End date (optional)</span>
                  <input
                    type="date"
                    className="field-control"
                    value={recurrenceEndDate}
                    min={date}
                    onChange={(event) =>
                      setRecurrenceEndDate(event.target.value)
                    }
                  />
                  <span className="field-hint">
                    Blank = one year ·{" "}
                    {previewSeriesCount(
                      date,
                      recurrence,
                      recurrenceEndDate || null,
                    )}{" "}
                    visits after the first.
                  </span>
                </label>
                <div className="field">
                  <span className="field-label">Visit billing</span>
                  <div
                    className="settings-tabs inventory-tabs checklists-tabs price-book-billing-tabs"
                    role="tablist"
                    aria-label="Visit billing schedule"
                  >
                    {(
                      ["per_visit", "manual"] as VisitBillingMode[]
                    ).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        role="tab"
                        className={`settings-tab${
                          visitBillingMode === mode ? " is-active" : ""
                        }`}
                        aria-selected={visitBillingMode === mode}
                        onClick={() => setVisitBillingMode(mode)}
                      >
                        {mode === "per_visit" ? "After each visit" : "Manual"}
                      </button>
                    ))}
                  </div>
                  <span className="field-hint">
                    {VISIT_BILLING_MODE_HINTS[visitBillingMode]}
                  </span>
                </div>
              </div>
            ) : null}
            <div className="form-grid-2">
              <label className="field">
                <span className="field-label">Crew</span>
                <select
                  className="field-control"
                  value={crewId}
                  onChange={(event) => {
                    setCrewId(event.target.value);
                    setAssigneeId("");
                  }}
                >
                  <option value="">Decide later</option>
                  {teamState.crews.map((crew) => (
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
                  value={assigneeId}
                  onChange={(event) => setAssigneeId(event.target.value)}
                >
                  <option value="">Unassigned</option>
                  {crewMembers.map((member) => (
                    <option key={member.id} value={member.id}>
                      {member.fullName}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="crew-day-coach panel settings-panel">
              <div className="crew-day-coach-head">
                <p className="field-label">
                  {selectedCrew
                    ? `${selectedCrew.name}'s day`
                    : "Day occupancy"}
                </p>
                <button
                  type="button"
                  className="btn btn-ghost btn-tiny"
                  onClick={() => setStartTime(suggestion.time)}
                >
                  Use suggested
                </button>
              </div>
              <p className="suggest-time-line">{suggestion.label}</p>
              {suggestion.routeNote ? (
                <p className="field-hint route-coach-note">
                  {suggestion.routeNote}
                </p>
              ) : selectedCrew?.startLocation ? (
                <p className="field-hint route-coach-note">
                  Route from {selectedCrew.startLocation}
                </p>
              ) : (
                <p className="field-hint route-coach-note">
                  Pick a crew to see start-address route coaching.
                </p>
              )}
              <div className="day-occupancy">
                {crewDayJobs.length === 0 ? (
                  <p className="body-copy">Nothing else booked this day{crewId ? " for this crew" : ""}.</p>
                ) : (
                  <ul className="occupancy-list">
                    {crewDayJobs.map((job) => (
                      <li key={job.id}>
                        <strong>{formatTime(job.startTime)}</strong>
                        <span>
                          {job.kind === "assessment"
                            ? "Assessment"
                            : job.kind === "stop"
                              ? "Stop"
                              : "Job"}{" "}
                          · {job.title}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>

            <label className="field">
              <span className="field-label">Notes</span>
              <textarea
                className="field-control field-textarea"
                rows={3}
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
              />
            </label>
          </>
        ) : null}

        {step === 4 ? (
          <>
            <h2 className="panel-title">Confirm</h2>
            <dl className="detail-dl">
              <div>
                <dt>Customer</dt>
                <dd>
                  {selectedCustomer ? displayName(selectedCustomer) : "—"}
                </dd>
              </div>
              <div>
                <dt>Site</dt>
                <dd>
                  {selectedCustomer?.sites.find((s) => s.id === siteId)
                    ? siteLabel(
                        selectedCustomer.sites.find((s) => s.id === siteId)!,
                      )
                    : "—"}
                </dd>
              </div>
              <div>
                <dt>Job</dt>
                <dd>
                  {title} · {service} · {durationMinutes}m
                </dd>
              </div>
              <div>
                <dt>Billing</dt>
                <dd>
                  {BILLING_TYPE_LABELS[billingType]}
                  {priceBookLines.length
                    ? ` · ${priceBookLines.length} book line${
                        priceBookLines.length === 1 ? "" : "s"
                      } (${formatPriceBookMoney(bookTotal)})`
                    : priceCents != null
                      ? ` · ${formatPriceBookMoney(priceCents)}`
                      : " · No price yet"}
                </dd>
              </div>
              <div>
                <dt>When</dt>
                <dd>
                  {date} · {startTime} ·{" "}
                  {onDemand
                    ? "On demand"
                    : RECURRENCE_LABELS[recurrence]}
                  {isRecurringCadence(recurrence) && !onDemand
                    ? ` · ${VISIT_BILLING_MODE_LABELS[visitBillingMode]}${
                        recurrenceEndDate ? ` · ends ${recurrenceEndDate}` : ""
                      }`
                    : ""}
                </dd>
              </div>
              <div>
                <dt>Assignment</dt>
                <dd>
                  {crewId
                    ? teamState.crews.find((c) => c.id === crewId)?.name
                    : "Decide later"}
                  {assigneeId
                    ? ` · ${activeMembers.find((m) => m.id === assigneeId)?.fullName}`
                    : ""}
                </dd>
              </div>
            </dl>
          </>
        ) : null}

        {error ? <p className="form-error">{error}</p> : null}

        <div className="panel-actions form-actions">
          {step > 0 ? (
            <button type="button" className="btn btn-ghost" onClick={back}>
              Back
            </button>
          ) : null}
          {step < STEPS.length - 1 ? (
            <button type="button" className="btn btn-primary" onClick={next}>
              Continue
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-primary"
              disabled={saving}
              onClick={create}
            >
              {saving ? "Creating…" : "Create job"}
            </button>
          )}
        </div>
      </section>

      {requestId ? <RequestReference requestId={requestId} /> : null}

      <PriceBookPicker
        open={bookOpen}
        onClose={() => setBookOpen(false)}
        onPick={(item) => {
          addBookLine(item);
          setBookOpen(false);
        }}
        title="Attach to new job"
      />
    </div>
  );
}
