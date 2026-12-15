"use client";

import Link from "next/link";
import {
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  useTransition,
} from "react";
import { useRouter } from "next/navigation";
import {
  displayName,
  getCustomersSnapshot,
  getServerCustomersSnapshot,
  siteLabel,
  subscribeCustomers,
} from "@/lib/customers";
import {
  PRIORITY_LABELS,
  RECURRENCE_LABELS,
  STATUS_LABELS,
  cancelThisVisit,
  chargesTotalCents,
  completeVisit,
  createJobId,
  deleteJob,
  duplicateJob,
  endTime,
  formatDayHeading,
  formatDuration,
  formatLiveEta,
  formatMoney,
  formatOnSiteClock,
  formatTime,
  formatWallTimeIso,
  mapsUrlForSite,
  markEnRoute,
  pauseVisit,
  priorityTone,
  resumeVisit,
  startVisit,
  statusTone,
  updateVisitFields,
  type Job,
  type VisitCharge,
  getScheduleSnapshot,
  getServerScheduleSnapshot,
  subscribeSchedule,
  WORK_ORDER_PHASE_LABELS,
} from "@/lib/schedule";
import {
  createLineId,
  createOrOpenInvoiceForJob,
  formatInvoiceNumber,
  formatMoney as formatInvoiceMoney,
  effectiveStatus,
  statusLabel as invoiceStatusLabel,
  getInvoicesSnapshot,
  getServerInvoicesSnapshot,
  invoiceTotalCents,
  subscribeInvoices,
} from "@/lib/invoices";
import {
  getServerTeamSnapshot,
  getTeamSnapshot,
  subscribeTeam,
} from "@/lib/team";
import {
  consumePartsOnJob,
  ensureInventoryHydrated,
  getInventorySnapshot,
  truckForMember,
} from "@/lib/inventory";
import {
  emptyPartsDraft,
  JobPartsPicker,
  type JobPartsDraft,
} from "@/components/inventory/JobPartsPicker";
import { PartsRequestPanel } from "@/components/parts/PartsRequestPanel";
import { JobExpensesPanel } from "@/components/expenses/JobExpensesPanel";
import { JobEquipmentPanel } from "@/components/schedule/JobEquipmentPanel";
import { CustomerMemoryPanel } from "@/components/customers/CustomerMemoryPanel";
import { JobCostPanel } from "@/components/timesheets/JobCostPanel";
import { ensureTimesheetsHydrated } from "@/lib/timesheets";
import {
  ensurePartsDemoSeeds,
  getPartsRequestsSnapshot,
  linesForRequest,
  markRequestFulfilledOnReturn,
} from "@/lib/parts-requests";
import {
  EnRouteEtaSecureContextNote,
  EnRouteEtaTracker,
  LiveEtaBadge,
} from "@/components/schedule/EnRouteEtaTracker";
import { VisitChecklistsPanel } from "@/components/checklists/VisitChecklistsPanel";
import { EntityCustomFieldsPanel } from "@/components/custom-fields/EntityCustomFieldsPanel";
import { useCan } from "@/components/auth/RoleGate";
import { PriceBookPicker } from "@/components/price-book/PriceBookPicker";
import {
  attachedChecklistsReady,
  ensureChecklistsHydrated,
  requiredChecklistBlockers,
} from "@/lib/checklists";
import {
  BILLING_TYPE_LABELS,
  billingInvoiceHint,
  ensurePriceBookHydrated,
  formatPriceBookMoney,
  ITEM_TYPE_LABELS,
  priceBookLineSubtotalCents,
  priceBookLinesTotalCents,
  snapshotJobLine,
  type JobBillingType,
  type PriceBookItem,
} from "@/lib/price-book";
import { getDuplicateJobBlockReason } from "@/lib/duplicate-job";
import { shouldAutoInvoiceOnComplete } from "@/lib/recurring";
import { RecurringSchedulePanel } from "@/components/schedule/RecurringSchedulePanel";
import { VoiceWrapUpControls } from "@/components/schedule/VoiceWrapUpControls";
import { WorkspaceBootStatus } from "@/components/workspace/WorkspaceBootStatus";
import {
  getWorkspaceState,
  subscribeWorkspace,
} from "@/lib/workspace/store";
import {
  deliverServiceReportSend,
  jobSupportsServiceReport,
} from "@/lib/service-report-send";
import { useNotifyProviderStatus } from "@/lib/notify/status-client";
import {
  getNotifySentLog,
  getServerNotifySentLog,
  subscribeNotifySentLog,
} from "@/lib/notify/sent-log";

type TabId = "visit" | "details" | "notes";

type Props = {
  jobId: string;
};

export function JobDetail({ jobId }: Props) {
  const router = useRouter();
  const schedule = useSyncExternalStore(
    subscribeSchedule,
    getScheduleSnapshot,
    getServerScheduleSnapshot,
  );
  const customers = useSyncExternalStore(
    subscribeCustomers,
    getCustomersSnapshot,
    getServerCustomersSnapshot,
  );
  const team = useSyncExternalStore(
    subscribeTeam,
    getTeamSnapshot,
    getServerTeamSnapshot,
  );
  const invoices = useSyncExternalStore(
    subscribeInvoices,
    getInvoicesSnapshot,
    getServerInvoicesSnapshot,
  );
  const hydrated = useSyncExternalStore(
    () => () => undefined,
    () => true,
    () => false,
  );
  const workspace = useSyncExternalStore(
    subscribeWorkspace,
    getWorkspaceState,
    getWorkspaceState,
  );

  const [toast, setToast] = useState<string | null>(null);
  const [tab, setTab] = useState<TabId>("visit");
  const [moreOpen, setMoreOpen] = useState(false);
  const [completeOpen, setCompleteOpen] = useState(false);
  const [bookOpen, setBookOpen] = useState(false);
  const [privateNotes, setPrivateNotes] = useState("");
  const [reportNotes, setReportNotes] = useState("");
  const [emailReport, setEmailReport] = useState(true);
  const [includeBeforePhotos, setIncludeBeforePhotos] = useState(false);
  const [partsDraft, setPartsDraft] = useState<JobPartsDraft>(emptyPartsDraft());
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [photosOpen, setPhotosOpen] = useState<"before" | "after" | null>(
    "before",
  );
  const [isSendingReport, startReportTransition] = useTransition();
  const { resendReady } = useNotifyProviderStatus();
  const sentLog = useSyncExternalStore(
    subscribeNotifySentLog,
    getNotifySentLog,
    getServerNotifySentLog,
  );
  const canInvoiceMoney = useCan("action.invoiceMoney");
  const canCompleteInvoice = useCan("action.completeVisitInvoice");
  const canEditPriceBook = useCan("action.editPriceBook");
  const canEditSchedule = useCan("action.createJobs");

  const job = useMemo(
    () => schedule.jobs.find((item) => item.id === jobId),
    [schedule.jobs, jobId],
  );

  const customer = useMemo(
    () =>
      job?.customerId
        ? customers.customers.find((item) => item.id === job.customerId)
        : undefined,
    [customers.customers, job],
  );
  const site = customer?.sites.find((item) => item.id === job?.siteId);
  const crew = job?.crewId
    ? team.crews.find((item) => item.id === job.crewId)
    : undefined;
  const assignee = job?.assigneeId
    ? team.members.find((item) => item.id === job.assigneeId)
    : undefined;
  const mapsUrl = mapsUrlForSite(site);
  const customerEmail = customer?.email?.trim() || "";
  const supportsServiceReport = job ? jobSupportsServiceReport(job) : false;
  const reportAlreadySent = useMemo(() => {
    if (!job) return false;
    return sentLog.some(
      (entry) =>
        entry.kind === "service_report" &&
        entry.entityId === job.id &&
        entry.ok &&
        !entry.skipped,
    );
  }, [sentLog, job]);

  const liveClock =
    job?.status === "in_progress" || job?.status === "paused";

  useEffect(() => {
    if (!liveClock) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [liveClock, job?.id, job?.status]);

  useEffect(() => {
    if (!job) return;
    setPrivateNotes(job.visitNotes || job.internalNotes || "");
    setReportNotes(job.customerReportNotes || "");
  }, [job?.id, job?.visitNotes, job?.internalNotes, job?.customerReportNotes]);

  useEffect(() => {
    void ensureInventoryHydrated();
    void ensureChecklistsHydrated();
    void ensurePriceBookHydrated();
    void ensureTimesheetsHydrated();
    ensurePartsDemoSeeds();
  }, []);

  function flash(message: string) {
    setToast(message);
    window.setTimeout(() => setToast(null), 2200);
  }

  function setBillingType(billingType: JobBillingType) {
    if (!job) return;
    const bookTotal = priceBookLinesTotalCents(job.priceBookLines || []);
    updateVisitFields(job.id, {
      billingType,
      priceCents:
        billingType === "flat_rate" && bookTotal > 0
          ? bookTotal
          : job.priceCents,
    });
    flash(
      billingType === "flat_rate"
        ? "Billing: flat rate — invoice uses book/fixed price."
        : "Billing: time & materials — invoice uses visit labor.",
    );
  }

  function addBookLine(item: PriceBookItem) {
    if (!job) return;
    const line = snapshotJobLine(item, 1);
    const priceBookLines = [...(job.priceBookLines || []), line];
    const bookTotal = priceBookLinesTotalCents(priceBookLines);
    // Keep the chosen billing mode — T&M jobs may still attach catalog materials.
    updateVisitFields(job.id, {
      priceBookLines,
      priceCents:
        job.billingType === "flat_rate"
          ? bookTotal || job.priceCents
          : job.priceCents,
    });
    flash(
      job.billingType === "flat_rate"
        ? `Added “${item.name}” — flat total updated.`
        : `Added “${item.name}” as a T&M material/charge line.`,
    );
  }

  function removeBookLine(lineId: string) {
    if (!job) return;
    const priceBookLines = (job.priceBookLines || []).filter(
      (line) => line.id !== lineId,
    );
    const bookTotal = priceBookLinesTotalCents(priceBookLines);
    updateVisitFields(job.id, {
      priceBookLines,
      priceCents:
        job.billingType === "flat_rate"
          ? bookTotal || null
          : job.priceCents,
    });
  }

  function onStart() {
    if (!job) return;
    startVisit(job.id);
    flash("Visit started — ON SITE clock running.");
  }

  function onPause() {
    if (!job) return;
    pauseVisit(job.id);
    flash("Visit paused — time isn’t counting.");
  }

  function onResume() {
    if (!job) return;
    resumeVisit(job.id);
    flash("Visit resumed.");
  }

  function onEnRoute() {
    if (!job) return;
    markEnRoute(job.id);
    flash("Marked en route — on-my-way notify queued (mock).");
  }

  function openComplete() {
    if (!job) return;
    const blockers = requiredChecklistBlockers(job.attachedChecklists);
    if (blockers.length) {
      flash(`Finish required checklist items first — ${blockers[0]}`);
      setTab("visit");
      setMoreOpen(false);
      return;
    }
    setPrivateNotes(job.visitNotes || job.internalNotes || "");
    setReportNotes(job.customerReportNotes || "");
    const email = customers.customers
      .find((item) => item.id === job.customerId)
      ?.email?.trim();
    setEmailReport(
      Boolean(email) && jobSupportsServiceReport(job),
    );
    setIncludeBeforePhotos(false);
    const inv = getInventorySnapshot();
    const truck = truckForMember(inv, job.assigneeId);
    const draft = emptyPartsDraft(truck?.id || "");
    // Prefill consume lines from ready parts request on return visits.
    if (
      job.partsRequestId &&
      ((job.currentVisitIndex || 1) > 1 ||
        job.workOrderPhase === "return_scheduled")
    ) {
      const reqLines = linesForRequest(
        getPartsRequestsSnapshot(),
        job.partsRequestId,
      ).filter(
        (line) =>
          line.itemId &&
          line.status !== "cancelled" &&
          line.status !== "consumed",
      );
      draft.lines = reqLines.map((line) => ({
        key: line.id,
        itemId: line.itemId as string,
        qty: line.qty,
        shortageReason: "",
      }));
    }
    setPartsDraft(draft);
    setCompleteOpen(true);
    setMoreOpen(false);
  }

  function sendServiceReportNow(opts?: {
    notes?: string;
    includeBefore?: boolean;
  }) {
    if (!job || !supportsServiceReport) return;
    const notes = (opts?.notes ?? job.customerReportNotes ?? "").trim();
    if (!notes) {
      flash("Add customer notes before sending the service report");
      return;
    }
    if (!customerEmail) {
      flash("Add an email on the customer before sending");
      return;
    }
    startReportTransition(() => {
      void deliverServiceReportSend({
        job,
        customer: customer ?? null,
        channel: "email",
        reportNotes: notes,
        includeBeforePhotos: opts?.includeBefore ?? includeBeforePhotos,
      }).then((result) => {
        flash(result.message);
      });
    });
  }

  async function confirmComplete() {
    if (!job) return;

    if (!attachedChecklistsReady(job.attachedChecklists)) {
      const blockers = requiredChecklistBlockers(job.attachedChecklists);
      flash(
        blockers[0]
          ? `Finish required checklist items — ${blockers[0]}`
          : "Finish required checklist items before completing.",
      );
      setCompleteOpen(false);
      setTab("visit");
      return;
    }

    let partLines:
      | { id: string; description: string; quantity: number; unitCents: number }[]
      | undefined;

    if (partsDraft.lines.length) {
      if (!partsDraft.locationId) {
        flash("Pick a parts location before completing.");
        return;
      }
      const consume = consumePartsOnJob({
        jobId: job.id,
        locationId: partsDraft.locationId,
        lines: partsDraft.lines.map((line) => ({
          itemId: line.itemId,
          qty: line.qty,
          shortageReason: line.shortageReason,
        })),
        actorName: assignee?.fullName || "Tech",
      });
      if (!consume.ok) {
        flash(consume.reason);
        return;
      }
      partLines = consume.invoiceLines.map((line) => ({
        id: createLineId(),
        description: line.description,
        quantity: line.quantity,
        unitCents: line.unitCents,
      }));
    }

    const isReturnRepair =
      (job.currentVisitIndex || 1) > 1 ||
      job.workOrderPhase === "return_scheduled";

    completeVisit(job.id, {
      visitNotes: privateNotes,
      customerReportNotes: reportNotes,
      finalRepair: isReturnRepair,
    });

    if (isReturnRepair && job.partsRequestId) {
      markRequestFulfilledOnReturn(job.id);
    }

    const shouldEmailReport =
      emailReport &&
      jobSupportsServiceReport(job) &&
      Boolean(reportNotes.trim()) &&
      Boolean(customerEmail);

    let reportMessage = "";
    if (shouldEmailReport) {
      const sendResult = await deliverServiceReportSend({
        job: {
          ...job,
          status: "done",
          customerReportNotes: reportNotes,
        },
        customer: customer ?? null,
        channel: "email",
        reportNotes,
        includeBeforePhotos,
      });
      reportMessage = sendResult.message;
    } else if (
      emailReport &&
      jobSupportsServiceReport(job) &&
      !reportNotes.trim()
    ) {
      reportMessage = "Visit done — add customer notes to email the report.";
    } else if (emailReport && jobSupportsServiceReport(job) && !customerEmail) {
      reportMessage = "Visit done — add a customer email to send the report.";
    }

    setCompleteOpen(false);
    setPartsDraft(emptyPartsDraft());

    const autoInvoice =
      job.kind === "job" &&
      job.customerId &&
      canCompleteInvoice &&
      shouldAutoInvoiceOnComplete(job);

    if (autoInvoice) {
      const result = await createOrOpenInvoiceForJob(job.id, { partLines });
      if (result.ok) {
        flash(
          [
            result.created
              ? `Visit done · invoice ${formatInvoiceNumber(result.invoice.number)} drafted`
              : `Visit done · opening ${formatInvoiceNumber(result.invoice.number)}`,
            reportMessage || null,
          ]
            .filter(Boolean)
            .join(" · "),
        );
        router.push(`/invoices/${result.invoice.id}`);
        return;
      }
      flash(
        [result.reason || "Visit completed.", reportMessage || null]
          .filter(Boolean)
          .join(" · "),
      );
      return;
    }

    flash(
      [
        partLines?.length
          ? canCompleteInvoice
            ? shouldAutoInvoiceOnComplete(job)
              ? "Visit completed · parts consumed."
              : "Visit completed · parts consumed. Invoice left for office (manual billing)."
            : "Visit completed · parts consumed. Office will invoice."
          : canCompleteInvoice
            ? shouldAutoInvoiceOnComplete(job)
              ? "Visit completed."
              : "Visit completed. Manual billing — open Invoice when ready."
            : "Visit completed. Office handles the invoice.",
        reportMessage || null,
      ]
        .filter(Boolean)
        .join(" · "),
    );
  }

  async function openLinkedInvoice() {
    if (!job) return;
    if (!canInvoiceMoney) {
      flash("Invoices are office-only — ask dispatch to bill this visit.");
      return;
    }
    const result = await createOrOpenInvoiceForJob(job.id);
    if (!result.ok) {
      flash(result.reason || "Cannot invoice this visit.");
      return;
    }
    flash(
      result.created
        ? `Drafted ${formatInvoiceNumber(result.invoice.number)}`
        : `Opening ${formatInvoiceNumber(result.invoice.number)}`,
    );
    router.push(`/invoices/${result.invoice.id}`);
  }

  function onCancelVisit() {
    if (!job) return;
    if (!window.confirm("Cancel this visit only? Other visits stay.")) return;
    cancelThisVisit(job.id);
    setMoreOpen(false);
    flash("Visit cancelled.");
  }

  function onDelete() {
    if (!job) return;
    if (!window.confirm("Delete this job permanently from the org schedule?"))
      return;
    deleteJob(job.id);
    router.push("/schedule");
  }

  function onDuplicate() {
    if (!job || !canEditSchedule) return;
    const blockReason = getDuplicateJobBlockReason(job);
    if (blockReason) {
      flash(blockReason);
      setMoreOpen(false);
      return;
    }
    const ok = window.confirm(
      [
        "Duplicate this job as a new scheduled visit?",
        "",
        "Copied: customer/site, service & price book lines, duration, billing, crew, access/job notes, checklists (blank answers).",
        "",
        "Not copied: completed visits, photos, charges, timers, invoices/payments, parts requests, or unique IDs.",
      ].join("\n"),
    );
    if (!ok) return;
    const copy = duplicateJob(job.id);
    setMoreOpen(false);
    if (!copy) {
      flash("Couldn’t duplicate this job.");
      return;
    }
    flash("Duplicated as a new scheduled job.");
    router.push(`/schedule/${copy.id}`);
  }

  function persistVisitNotes(value: string) {
    if (!job) return;
    setPrivateNotes(value);
    updateVisitFields(job.id, { visitNotes: value });
  }

  function addCharge(kind: "charge" | "discount") {
    if (!job) return;
    const label = window.prompt(
      kind === "discount" ? "Discount label" : "Charge label",
    );
    if (!label?.trim()) return;
    const amountRaw = window.prompt(
      kind === "discount" ? "Discount amount (USD)" : "Charge amount (USD)",
      "0",
    );
    const dollars = Number.parseFloat(amountRaw || "0");
    if (Number.isNaN(dollars)) return;
    const charge: VisitCharge = {
      id: createJobId().replace("job", "chg"),
      label: label.trim(),
      amountCents: Math.round(Math.abs(dollars) * 100),
      kind,
      priceBookItemId: null,
    };
    updateVisitFields(job.id, { charges: [...(job.charges || []), charge] });
  }

  async function addPhotoStub(which: "before" | "after", file?: File | null) {
    if (!job) return;
    try {
      let stub: {
        id: string;
        label: string;
        createdAt: string;
        path?: string;
        url?: string | null;
      };
      if (file) {
        const { uploadVisitPhoto } = await import("@/lib/workspace/store");
        stub = await uploadVisitPhoto({
          jobId: job.id,
          kind: which,
          file,
        });
      } else {
        const stamp = formatWallTimeIso(new Date().toISOString());
        stub = {
          id: createJobId().replace("job", "pic"),
          label: `${which === "before" ? "Before" : "After"} · ${stamp}`,
          createdAt: new Date().toISOString(),
        };
      }
      if (which === "before") {
        updateVisitFields(job.id, {
          beforePhotos: [...(job.beforePhotos || []), stub],
        });
      } else {
        updateVisitFields(job.id, {
          afterPhotos: [...(job.afterPhotos || []), stub],
        });
      }
      flash(
        file
          ? `${which === "before" ? "Before" : "After"} photo uploaded.`
          : `${which === "before" ? "Before" : "After"} photo stub added.`,
      );
    } catch (error) {
      flash(
        error instanceof Error ? error.message : "Could not add photo",
      );
    }
  }

  // Wait for workspace boot so deep links don't flash "not found".
  if (!workspace.ready) {
    return (
      <div className="profile-page settings-page">
        <section className="panel settings-panel">
          <WorkspaceBootStatus loadingLabel="Loading visit…" />
        </section>
      </div>
    );
  }

  if (!job) {
    return (
      <div className={`profile-page settings-page${hydrated ? " is-ready" : ""}`}>
        <section className="hero-band">
          <div>
            <p className="section-kicker">Missing</p>
            <h1 className="page-title">Visit not found</h1>
            <p className="page-lede">
              That appointment is not in local storage — it may have been
              deleted.
            </p>
          </div>
          <Link href="/schedule" className="btn btn-primary">
            Back to schedule
          </Link>
        </section>
      </div>
    );
  }

  const customerName = customer ? displayName(customer) : "Customer";
  const firstName = customerName.split(" ")[0] || customerName;
  const siteText = site
    ? siteLabel(site)
    : job.address || "No site";
  const slotLabel = `${formatDayHeading(job.date)} · ${formatTime(job.startTime)}–${formatTime(endTime(job.startTime, job.durationMinutes))}`;
  const elapsedMs =
    job.status === "in_progress" || job.status === "paused"
      ? (() => {
          let total = Math.max(0, job.onSiteAccumulatedMs || 0);
          if (job.status === "in_progress" && job.startedAt) {
            const started = Date.parse(job.startedAt);
            if (!Number.isNaN(started) && nowMs > started) {
              total = (job.onSiteAccumulatedMs || 0) + (nowMs - started);
            }
          }
          return total;
        })()
      : job.onSiteAccumulatedMs || 0;
  const isWorking = job.status === "in_progress";
  const isPaused = job.status === "paused";
  const isDone = job.status === "done";
  const isScheduled =
    job.status === "scheduled" || job.status === "en_route";
  const chargeTotal = chargesTotalCents(job);
  const scheduleHref = `/schedule?view=day&date=${encodeURIComponent(job.date)}`;
  const linkedInvoice =
    (job.invoiceId
      ? invoices.invoices.find((item) => item.id === job.invoiceId)
      : undefined) ||
    invoices.invoices.find((item) => item.jobId === job.id) ||
    null;
  const canInvoice =
    canInvoiceMoney && job.kind === "job" && Boolean(job.customerId);
  const duplicateBlockReason = getDuplicateJobBlockReason(job);

  const etaLabel = formatLiveEta(job);
  const isEnRoute = job.status === "en_route";

  return (
    <div
      className={`profile-page settings-page visit-exec${hydrated ? " is-ready" : ""}`}
    >
      {isEnRoute ? <EnRouteEtaTracker job={job} /> : null}
      <nav className="visit-breadcrumb" aria-label="Breadcrumb">
        <Link href="/schedule">Schedule</Link>
        <span aria-hidden>/</span>
        <Link href={scheduleHref}>{formatDayHeading(job.date)}</Link>
        <span aria-hidden>/</span>
        <span>
          {job.kind === "assessment" ? "Assessment" : job.title}
          {customer ? ` · ${customerName}` : ""}
        </span>
      </nav>

      <header className="visit-exec-header">
        <div className="visit-exec-title-block">
          <p className="section-kicker">
            {job.kind === "assessment"
              ? "Assessment visit"
              : job.kind === "stop"
                ? "Route stop"
                : job.workOrderPhase &&
                    job.workOrderPhase !== "open" &&
                    job.status === "done"
                  ? `Visit done · WO ${WORK_ORDER_PHASE_LABELS[job.workOrderPhase].toLowerCase()}`
                  : "Visit execution"}
          </p>
          <h1 className="page-title visit-exec-title">
            {job.kind === "assessment" ? "Assessment" : job.title}
          </h1>
          <div className="visit-exec-badges">
            <span className={`job-status ${statusTone(job.status)}`}>
              {STATUS_LABELS[job.status]}
            </span>
            {job.workOrderPhase && job.workOrderPhase !== "open" ? (
              <span className={`status-badge status-wo-${job.workOrderPhase}`}>
                {WORK_ORDER_PHASE_LABELS[job.workOrderPhase]}
                {job.currentVisitIndex
                  ? ` · V${job.currentVisitIndex}`
                  : ""}
              </span>
            ) : null}
            {job.service ? (
              <span className="visit-trade-pill">{job.service}</span>
            ) : null}
            <span className={`job-prio ${priorityTone(job.priority)}`}>
              {PRIORITY_LABELS[job.priority]}
            </span>
            {toast ? <span className="saved-pill">{toast}</span> : null}
          </div>
          <p className="visit-exec-sub">
            {isWorking || isPaused
              ? `Started ${formatWallTimeIso(job.startedAt)} · est. ${formatDuration(job.durationMinutes)}`
              : isDone && job.completedAt
                ? `Completed ${formatWallTimeIso(job.completedAt)} · ${formatOnSiteClock(elapsedMs)} on site`
                : isEnRoute && etaLabel
                  ? `${slotLabel} · ${etaLabel}`
                  : slotLabel}
          </p>
        </div>
        <div className="hero-actions visit-exec-nav-actions">
          <Link href={scheduleHref} className="btn btn-ghost">
            Day board
          </Link>
          <Link href="/jobs" className="btn btn-ghost">
            All jobs
          </Link>
          <Link href={`/schedule/${job.id}/edit`} className="btn btn-ghost">
            Edit
          </Link>
        </div>
      </header>

      <div className="visit-link-rows" role="list">
        <Link
          href={customer ? `/customers/${customer.id}` : "/customers"}
          className="visit-link-row"
          role="listitem"
        >
          <span className="visit-link-label">Customer</span>
          <span className="visit-link-value">
            {customer ? customerName : "No customer"}
          </span>
          <span className="visit-link-chevron" aria-hidden>
            ›
          </span>
        </Link>
        <Link
          href={
            customer
              ? `/customers/${customer.id}`
              : "/customers"
          }
          className="visit-link-row"
          role="listitem"
        >
          <span className="visit-link-label">Site</span>
          <span className="visit-link-value">{siteText}</span>
          <span className="visit-link-chevron" aria-hidden>
            ›
          </span>
        </Link>
        <Link href={scheduleHref} className="visit-link-row" role="listitem">
          <span className="visit-link-label">Schedule</span>
          <span className="visit-link-value">{slotLabel}</span>
          <span className="visit-link-chevron" aria-hidden>
            ›
          </span>
        </Link>
      </div>

      {job.customerId && job.kind !== "stop" ? (
        <CustomerMemoryPanel customerId={job.customerId} compact />
      ) : null}

      {isEnRoute ? (
        <section className="onsite-hero is-en-route" aria-live="polite">
          <div className="onsite-hero-label">EN ROUTE</div>
          <div className="onsite-hero-clock eta-hero-clock">
            <LiveEtaBadge job={job} />
          </div>
          <p className="onsite-hero-meta">
            Location refreshes about every 45s while this page is open.
            Arrive when you&apos;re on site to stop tracking.
          </p>
          <EnRouteEtaSecureContextNote job={job} />
          <div className="onsite-hero-pulse" aria-hidden />
        </section>
      ) : null}

      {(isWorking || isPaused) && (
        <section
          className={`onsite-hero${isPaused ? " is-paused" : " is-live"}`}
          aria-live="polite"
        >
          <div className="onsite-hero-label">
            {isPaused ? "PAUSED" : "ON SITE"}
          </div>
          <div className="onsite-hero-clock">
            {formatOnSiteClock(elapsedMs)}
          </div>
          <p className="onsite-hero-meta">
            {isPaused
              ? "This time isn’t counting · resume when you’re back on the work"
              : `Started at ${formatWallTimeIso(job.startedAt)} · estimated ${formatDuration(job.durationMinutes)}`}
          </p>
          <div className="onsite-hero-pulse" aria-hidden />
        </section>
      )}

      <div className="visit-primary-actions">
        {isScheduled ? (
          <>
            <div className="visit-secondary-row">
              {mapsUrl ? (
                <a
                  href={mapsUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="btn btn-ghost"
                >
                  Directions
                </a>
              ) : null}
              <button
                type="button"
                className="btn btn-ghost"
                onClick={onEnRoute}
              >
                Text on my way
              </button>
            </div>
            <div className="visit-cta-row">
              <button
                type="button"
                className="btn btn-primary visit-cta-main"
                onClick={onStart}
              >
                {isEnRoute ? "Arrive" : "Start visit"}
              </button>
              <button
                type="button"
                className="btn btn-ghost visit-more-btn"
                aria-expanded={moreOpen}
                onClick={() => setMoreOpen((v) => !v)}
              >
                ···
              </button>
            </div>
          </>
        ) : null}

        {isWorking ? (
          <>
            <div className="visit-cta-row">
              <button
                type="button"
                className="btn btn-primary visit-cta-main"
                onClick={openComplete}
              >
                Complete visit
              </button>
              <button
                type="button"
                className="btn btn-ghost visit-more-btn"
                aria-expanded={moreOpen}
                onClick={() => setMoreOpen((v) => !v)}
              >
                ···
              </button>
            </div>
            <button
              type="button"
              className="visit-pause-link"
              onClick={onPause}
            >
              Pause
            </button>
          </>
        ) : null}

        {isPaused ? (
          <>
            <div className="visit-cta-row">
              <button
                type="button"
                className="btn btn-primary visit-cta-main"
                onClick={openComplete}
              >
                Complete visit
              </button>
              <button
                type="button"
                className="btn btn-ghost visit-more-btn"
                aria-expanded={moreOpen}
                onClick={() => setMoreOpen((v) => !v)}
              >
                ···
              </button>
            </div>
            <button
              type="button"
              className="btn btn-ghost visit-resume-btn"
              onClick={onResume}
            >
              Resume
            </button>
          </>
        ) : null}

        {isDone ? (
          <>
            <div className="visit-cta-row">
              {supportsServiceReport && !canInvoice ? (
                <button
                  type="button"
                  className="btn btn-primary visit-cta-main"
                  disabled={isSendingReport || !customerEmail}
                  onClick={() => sendServiceReportNow()}
                >
                  {isSendingReport
                    ? "Sending…"
                    : reportAlreadySent
                      ? resendReady
                        ? "Send report again"
                        : "Send report again (demo)"
                      : resendReady
                        ? "Send service report"
                        : "Send service report (demo)"}
                </button>
              ) : canInvoice ? (
                <button
                  type="button"
                  className="btn btn-primary visit-cta-main"
                  onClick={openLinkedInvoice}
                >
                  {linkedInvoice
                    ? `Open invoice ${formatInvoiceNumber(linkedInvoice.number)}`
                    : "Create invoice"}
                </button>
              ) : (
                <Link
                  href={scheduleHref}
                  className="btn btn-primary visit-cta-main"
                >
                  Back to day board
                </Link>
              )}
              <button
                type="button"
                className="btn btn-ghost visit-more-btn"
                aria-expanded={moreOpen}
                onClick={() => setMoreOpen((v) => !v)}
              >
                ···
              </button>
            </div>
            {supportsServiceReport && canInvoice ? (
              <button
                type="button"
                className="btn btn-ghost visit-resume-btn"
                disabled={isSendingReport || !customerEmail}
                onClick={() => sendServiceReportNow()}
              >
                {isSendingReport
                  ? "Sending report…"
                  : reportAlreadySent
                    ? "Send report again"
                    : "Send service report"}
              </button>
            ) : null}
            {supportsServiceReport && !customerEmail ? (
              <p className="field-hint">
                Add a customer email to send the service report.
              </p>
            ) : null}
          </>
        ) : null}

        {job.status === "cancelled" || job.status === "rescheduled" ? (
          <div className="visit-cta-row">
            <Link href={scheduleHref} className="btn btn-primary visit-cta-main">
              Day board
            </Link>
          </div>
        ) : null}

            {moreOpen ? (
          <div className="visit-more-menu panel">
            {!isDone && job.status !== "cancelled" ? (
              <button type="button" onClick={openComplete}>
                Complete visit
              </button>
            ) : null}
            {isDone && supportsServiceReport ? (
              <button
                type="button"
                disabled={isSendingReport || !customerEmail}
                onClick={() => {
                  setMoreOpen(false);
                  sendServiceReportNow();
                }}
              >
                {reportAlreadySent
                  ? "Send the report again"
                  : "Send service report"}
              </button>
            ) : null}
            {mapsUrl ? (
              <a href={mapsUrl} target="_blank" rel="noreferrer">
                Directions
              </a>
            ) : null}
            <Link href={`/schedule/${job.id}/edit`}>Change time / edit</Link>
            <Link href={scheduleHref}>Open day schedule</Link>
            {customer ? (
              <Link href={`/customers/${customer.id}`}>Open customer</Link>
            ) : null}
            {canEditSchedule && job.kind !== "stop" ? (
              duplicateBlockReason ? (
                <button
                  type="button"
                  disabled
                  className="is-disabled"
                  title={duplicateBlockReason}
                  aria-label={duplicateBlockReason}
                >
                  Recurring jobs can’t be duplicated
                </button>
              ) : (
                <button type="button" onClick={onDuplicate}>
                  Duplicate job
                </button>
              )
            ) : null}
            {canInvoice ? (
              <button type="button" onClick={openLinkedInvoice}>
                {linkedInvoice
                  ? `Invoice ${formatInvoiceNumber(linkedInvoice.number)}`
                  : "Create / open invoice"}
              </button>
            ) : null}
            {!isDone && job.status !== "cancelled" ? (
              <button type="button" className="is-danger" onClick={onCancelVisit}>
                Cancel this visit
              </button>
            ) : null}
            <button type="button" className="is-danger" onClick={onDelete}>
              Delete job
            </button>
          </div>
        ) : null}
      </div>

      <div className="visit-tabs" role="tablist" aria-label="Visit sections">
        {(
          [
            ["visit", "Visit"],
            ["details", "Details"],
            ["notes", "Notes"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            className={`visit-tab${tab === id ? " is-active" : ""}`}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === "visit" ? (
        <div className="visit-tab-panel">
          <section className="panel settings-panel visit-dense-panel">
            <header className="panel-head panel-head-spread">
              <div>
                <p className="section-kicker">Photos</p>
                <h2 className="panel-title">Before / after</h2>
              </div>
            </header>
            <div className="visit-photo-blocks">
              <button
                type="button"
                className="visit-expander"
                onClick={() =>
                  setPhotosOpen((cur) => (cur === "before" ? null : "before"))
                }
              >
                <span>
                  Before photos
                  <small>
                    {(job.beforePhotos || []).length} stub
                    {(job.beforePhotos || []).length === 1 ? "" : "s"}
                  </small>
                </span>
                <span aria-hidden>{photosOpen === "before" ? "▾" : "▸"}</span>
              </button>
              {photosOpen === "before" ? (
                <div className="visit-expander-body">
                  {(job.beforePhotos || []).length === 0 ? (
                    <p className="field-hint">No before photos yet.</p>
                  ) : (
                    <ul className="visit-photo-list">
                      {(job.beforePhotos || []).map((photo) => (
                        <li key={photo.id}>
                          {photo.url ? (
                            <a href={photo.url} target="_blank" rel="noreferrer">
                              {photo.label}
                            </a>
                          ) : (
                            photo.label
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                  <label className="text-link visit-photo-upload">
                    + Upload before photo
                    <input
                      type="file"
                      accept="image/*"
                      hidden
                      onChange={(event) => {
                        const file = event.target.files?.[0];
                        void addPhotoStub("before", file);
                        event.target.value = "";
                      }}
                    />
                  </label>
                </div>
              ) : null}

              <button
                type="button"
                className="visit-expander"
                onClick={() =>
                  setPhotosOpen((cur) => (cur === "after" ? null : "after"))
                }
              >
                <span>
                  After photos
                  <small>Shared with the customer</small>
                </span>
                <span aria-hidden>{photosOpen === "after" ? "▾" : "▸"}</span>
              </button>
              {photosOpen === "after" ? (
                <div className="visit-expander-body">
                  {(job.afterPhotos || []).length === 0 ? (
                    <p className="field-hint">No after photos yet.</p>
                  ) : (
                    <ul className="visit-photo-list visit-photo-list-thumbs">
                      {(job.afterPhotos || []).map((photo) => (
                        <li key={photo.id}>
                          {photo.url ? (
                            <a href={photo.url} target="_blank" rel="noreferrer">
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img src={photo.url} alt="" />
                              <span>{photo.label}</span>
                            </a>
                          ) : (
                            photo.label
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                  <label className="text-link visit-photo-upload">
                    + Upload after photo
                    <input
                      type="file"
                      accept="image/*"
                      hidden
                      onChange={(event) => {
                        const file = event.target.files?.[0];
                        void addPhotoStub("after", file);
                        event.target.value = "";
                      }}
                    />
                  </label>
                </div>
              ) : null}
            </div>
          </section>

          <VisitChecklistsPanel
            jobId={job.id}
            attachments={job.attachedChecklists || []}
            readOnly={isDone}
            onFlash={flash}
          />

          <EntityCustomFieldsPanel
            appliesTo="job"
            values={job.customFieldValues}
            readOnly={isDone}
            dense
            onChange={(customFieldValues) => {
              updateVisitFields(job.id, { customFieldValues });
            }}
          />

          {job.kind === "job" ? (
            <JobEquipmentPanel
              jobId={job.id}
              customerId={job.customerId}
              siteId={job.siteId}
              compact
            />
          ) : null}

          <section className="panel settings-panel visit-dense-panel">
            <header className="panel-head panel-head-spread">
              <div>
                <p className="section-kicker">Charges</p>
                <h2 className="panel-title">
                  {formatMoney(chargeTotal)} this visit
                </h2>
              </div>
              <div className="panel-actions">
                <button
                  type="button"
                  className="text-link"
                  onClick={() => addCharge("charge")}
                >
                  + Add a charge
                </button>
                <button
                  type="button"
                  className="text-link"
                  onClick={() => addCharge("discount")}
                >
                  + Add discount
                </button>
              </div>
            </header>
            {(job.charges || []).length === 0 ? (
              <p className="field-hint">No charges yet — add lines before complete.</p>
            ) : (
              <ul className="visit-charge-list">
                {(job.charges || []).map((charge) => (
                  <li key={charge.id}>
                    <span>
                      {charge.kind === "discount" ? "− " : ""}
                      {charge.label}
                    </span>
                    <strong>
                      {charge.kind === "discount" ? "−" : ""}
                      {formatMoney(charge.amountCents)}
                    </strong>
                  </li>
                ))}
              </ul>
            )}
            {!isDone ? (
              <p className="field-hint" style={{ marginTop: "0.65rem" }}>
                {job.billingType === "flat_rate"
                  ? "Flat rate: invoice uses price book lines (not visit labor hours)."
                  : "T&M: Completing drafts an invoice with on-site labor + these charges."}
              </p>
            ) : null}
          </section>

          {job.kind === "job" ? (
            <RecurringSchedulePanel
              key={job.id}
              job={job}
              canEdit={canEditSchedule && !isDone}
              onFlash={flash}
            />
          ) : null}

          {job.kind === "job" ? (
            <section className="panel settings-panel visit-dense-panel">
              <header className="panel-head panel-head-spread">
                <div>
                  <p className="section-kicker">Billing</p>
                  <h2 className="panel-title">
                    {formatPriceBookMoney(
                      priceBookLinesTotalCents(job.priceBookLines || []),
                    )}{" "}
                    book
                  </h2>
                </div>
                {canEditPriceBook && !isDone ? (
                  <button
                    type="button"
                    className="text-link"
                    onClick={() => setBookOpen(true)}
                  >
                    + From book
                  </button>
                ) : null}
              </header>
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
                      (job.billingType || "time_and_materials") === mode
                        ? " is-active"
                        : ""
                    }`}
                    aria-selected={
                      (job.billingType || "time_and_materials") === mode
                    }
                    disabled={isDone || !canEditPriceBook}
                    onClick={() => {
                      if (canEditPriceBook) setBillingType(mode);
                    }}
                  >
                    {BILLING_TYPE_LABELS[mode]}
                  </button>
                ))}
              </div>
              <p className="field-hint" style={{ marginTop: "0.65rem" }}>
                {canEditPriceBook
                  ? `Invoice drafts ${billingInvoiceHint(
                      job.billingType || "time_and_materials",
                    )}.`
                  : `Field view · ${
                      BILLING_TYPE_LABELS[
                        job.billingType || "time_and_materials"
                      ]
                    } — office sets mode & book lines.`}
              </p>
              {(job.priceBookLines || []).length === 0 ? (
                <p className="field-hint" style={{ marginTop: "0.5rem" }}>
                  {canEditPriceBook
                    ? "Attach catalog lines for flat packages — or keep T&M and add materials as you go."
                    : "No price book lines on this job yet."}
                </p>
              ) : (
                <ul className="visit-charge-list price-book-job-lines">
                  {(job.priceBookLines || []).map((line) => (
                    <li key={line.id}>
                      <span>
                        {line.name}
                        <span className="field-hint">
                          {" "}
                          · {ITEM_TYPE_LABELS[line.itemType]} · qty{" "}
                          {line.quantity}
                        </span>
                      </span>
                      <strong>
                        {formatPriceBookMoney(priceBookLineSubtotalCents(line))}
                        {canEditPriceBook && !isDone ? (
                          <button
                            type="button"
                            className="quote-line-x"
                            aria-label={`Remove ${line.name}`}
                            onClick={() => removeBookLine(line.id)}
                          >
                            ×
                          </button>
                        ) : null}
                      </strong>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ) : null}

          {job.kind === "job" ? (
            <PartsRequestPanel
              job={job}
              actorName={assignee?.fullName || "Office"}
              actorRole={assignee ? "tech" : "office"}
              onFlash={flash}
              onInvoice={
                canInvoiceMoney
                  ? (invoiceId) => router.push(`/invoices/${invoiceId}`)
                  : () =>
                      flash(
                        "Invoices are office-only — ask dispatch to bill parts.",
                      )
              }
            />
          ) : null}

          {canInvoice ? (
            <section className="panel settings-panel visit-dense-panel visit-invoice-panel">
              <header className="panel-head panel-head-spread">
                <div>
                  <p className="section-kicker">Invoice</p>
                  <h2 className="panel-title">
                    {linkedInvoice
                      ? formatInvoiceNumber(linkedInvoice.number)
                      : "Not linked yet"}
                  </h2>
                </div>
                <button
                  type="button"
                  className="btn btn-ghost btn-tiny"
                  onClick={openLinkedInvoice}
                >
                  {linkedInvoice ? "Open" : "Create"}
                </button>
              </header>
              {linkedInvoice ? (
                <dl className="detail-dl visit-detail-dl">
                  <div>
                    <dt>Status</dt>
                    <dd>
                      <span
                        className={`status-badge status-invoice-${effectiveStatus(linkedInvoice)}`}
                      >
                        {invoiceStatusLabel(effectiveStatus(linkedInvoice))}
                      </span>
                    </dd>
                  </div>
                  <div>
                    <dt>Total</dt>
                    <dd>{formatInvoiceMoney(invoiceTotalCents(linkedInvoice))}</dd>
                  </div>
                  <div>
                    <dt>Customer / site</dt>
                    <dd>
                      {customer ? displayName(customer) : "—"}
                      {site ? ` · ${siteLabel(site)}` : ""}
                    </dd>
                  </div>
                </dl>
              ) : (
                <p className="field-hint">
                  Complete the visit (or create now) to draft AR from{" "}
                  {billingInvoiceHint(
                    job.billingType || "time_and_materials",
                  )}
                  .
                </p>
              )}
            </section>
          ) : null}

          {job.kind === "job" ? (
            <>
              <JobExpensesPanel jobId={job.id} compact />
              <JobCostPanel jobId={job.id} compact />
            </>
          ) : null}
        </div>
      ) : null}

      {tab === "details" ? (
        <div className="visit-tab-panel">
          <section className="panel settings-panel visit-dense-panel">
            <header className="panel-head">
              <div>
                <p className="section-kicker">Service</p>
                <h2 className="panel-title">Plan</h2>
              </div>
            </header>
            <dl className="detail-dl visit-detail-dl">
              <div>
                <dt>Duration</dt>
                <dd>{formatDuration(job.durationMinutes)}</dd>
              </div>
              <div>
                <dt>Frequency</dt>
                <dd>
                  {RECURRENCE_LABELS[job.recurrence]}
                  {job.seriesId ? " · series" : ""}
                  {job.recurrenceEndDate
                    ? ` · ends ${job.recurrenceEndDate}`
                    : ""}
                </dd>
              </div>
              <div>
                <dt>Visit billing</dt>
                <dd>
                  {(job.visitBillingMode || "per_visit") === "manual"
                    ? "Office invoices manually"
                    : "Invoice after each visit"}
                </dd>
              </div>
              <div>
                <dt>Billing</dt>
                <dd>
                  {BILLING_TYPE_LABELS[
                    job.billingType || "time_and_materials"
                  ]}
                </dd>
              </div>
              <div>
                <dt>Price</dt>
                <dd>
                  {job.priceCents != null ? formatMoney(job.priceCents) : "—"}
                  {(job.priceBookLines || []).length
                    ? ` · ${job.priceBookLines.length} book line${
                        job.priceBookLines.length === 1 ? "" : "s"
                      }`
                    : ""}
                </dd>
              </div>
              <div>
                <dt>Crew</dt>
                <dd>
                  {crew ? (
                    <Link href="/team#crews" className="inline-link">
                      {crew.name}
                    </Link>
                  ) : (
                    "Unassigned"
                  )}
                </dd>
              </div>
              <div>
                <dt>Tech</dt>
                <dd>
                  {assignee ? (
                    <Link
                      href={`/team/members/${assignee.id}`}
                      className="inline-link"
                    >
                      {assignee.fullName}
                    </Link>
                  ) : (
                    "Unassigned"
                  )}
                </dd>
              </div>
              <div>
                <dt>Access</dt>
                <dd>{job.accessNotes || site?.accessNotes || "—"}</dd>
              </div>
              <div>
                <dt>Drive</dt>
                <dd>
                  {job.driveMinutes != null
                    ? `${job.driveMinutes} min estimate`
                    : "—"}
                </dd>
              </div>
            </dl>
          </section>
        </div>
      ) : null}

      {tab === "notes" ? (
        <div className="visit-tab-panel">
          <section className="panel settings-panel visit-dense-panel">
            <header className="panel-head">
              <div>
                <p className="section-kicker">This visit</p>
                <h2 className="panel-title">Crew notes</h2>
              </div>
            </header>
            <p className="field-hint">Saves as you type — crew only.</p>
            <textarea
              className="field-control visit-notes-pad"
              rows={6}
              value={privateNotes}
              onChange={(event) => persistVisitNotes(event.target.value)}
              placeholder="Notes for this visit…"
            />
          </section>
          <section className="panel settings-panel visit-dense-panel">
            <header className="panel-head">
              <div>
                <p className="section-kicker">Property</p>
                <h2 className="panel-title">Standing notes</h2>
              </div>
            </header>
            <p className="pre-wrap visit-standing-notes">
              {job.notes || site?.accessNotes || "No property notes yet."}
            </p>
            {job.internalNotes ? (
              <p className="pre-wrap visit-standing-notes is-muted">
                Internal: {job.internalNotes}
              </p>
            ) : null}
          </section>
        </div>
      ) : null}

      {completeOpen ? (
        <div
          className="visit-modal-backdrop"
          role="presentation"
          onClick={() => setCompleteOpen(false)}
        >
          <div
            className="visit-complete-modal panel"
            role="dialog"
            aria-modal="true"
            aria-labelledby="complete-visit-title"
            onClick={(event) => event.stopPropagation()}
          >
            <header className="visit-complete-head">
              <button
                type="button"
                className="btn btn-ghost btn-tiny"
                onClick={() => setCompleteOpen(false)}
              >
                ←
              </button>
              <span>Complete visit</span>
            </header>
            <h2 id="complete-visit-title" className="visit-complete-title">
              Complete visit for {firstName}
            </h2>
            <p className="visit-complete-meta">
              {job.service ? (
                <span className="visit-trade-pill">{job.service}</span>
              ) : null}
              <span>{siteText}</span>
            </p>

            <label className="field">
              <span className="field-label">Visit notes — private</span>
              <textarea
                className="field-control"
                rows={3}
                value={privateNotes}
                onChange={(event) => setPrivateNotes(event.target.value)}
                placeholder="Enter a description…"
              />
              <span className="field-hint">
                Only you and your crew see this — prefilled from your notes pad
              </span>
            </label>

            <label className="field">
              <span className="field-label">
                Customer notes — the service report
              </span>
              <textarea
                className="field-control"
                rows={3}
                value={reportNotes}
                onChange={(event) => setReportNotes(event.target.value)}
                placeholder="Enter a description…"
              />
              <span className="field-hint">Appears on the service report</span>
            </label>

            <div className="voice-wrapup-block">
              <p className="section-kicker">Voice wrap-up</p>
              <VoiceWrapUpControls
                jobId={job.id}
                jobTitle={job.title}
                jobService={job.service}
                billingType={job.billingType}
                existingVisitNotes={privateNotes}
                existingCustomerReportNotes={reportNotes}
                existingBookItemIds={[
                  ...(job.priceBookLines || []).map((line) => line.priceBookItemId),
                  ...(job.charges || []).map((charge) => charge.priceBookItemId || ""),
                ].filter(Boolean)}
                disabled={isDone}
                onFlash={flash}
                onApply={(draft) => {
                  if (draft.visitNotes) {
                    setPrivateNotes(draft.visitNotes);
                  }
                  if (draft.customerReportNotes) {
                    setReportNotes(draft.customerReportNotes);
                  }
                  if (draft.charges.length) {
                    updateVisitFields(job.id, {
                      charges: [...(job.charges || []), ...draft.charges],
                    });
                  }
                }}
              />
            </div>

            {job.kind === "job" ? (
              <JobPartsPicker
                assigneeId={job.assigneeId}
                value={partsDraft}
                onChange={setPartsDraft}
                jobTitle={job.title}
                jobService={job.service}
                jobNotes={job.notes}
                jobInternalNotes={job.internalNotes}
              />
            ) : null}

            {(job.attachedChecklists || []).length > 0 ? (
              <p className="field-hint visit-complete-checklist-hint">
                Checklists ready —{" "}
                {(job.attachedChecklists || [])
                  .map((att) => att.templateName)
                  .join(", ")}
                .
              </p>
            ) : null}

            <div className="visit-report-preview">
              <p className="section-kicker">What {firstName} will see</p>
              <p className="field-hint">
                After photos are shared with the customer. Optionally include
                before photos when you email the report.
              </p>
              <div className="visit-report-card">
                <strong>Your service today</strong>
                <p>
                  {reportNotes.trim() ||
                    "Your customer notes will appear here."}
                </p>
                {(job.afterPhotos || []).length > 0 ? (
                  <ul className="visit-report-photo-grid">
                    {(job.afterPhotos || []).slice(0, 6).map((photo) => (
                      <li key={photo.id}>
                        {photo.url ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={photo.url} alt={photo.label} />
                        ) : (
                          <span>{photo.label}</span>
                        )}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="field-hint">No after photos yet.</p>
                )}
                {includeBeforePhotos &&
                (job.beforePhotos || []).length > 0 ? (
                  <p className="field-hint">
                    + {(job.beforePhotos || []).length} before photo
                    {(job.beforePhotos || []).length === 1 ? "" : "s"}
                  </p>
                ) : null}
              </div>
            </div>

            {supportsServiceReport ? (
              <div className="visit-report-send-opts">
                <label className="visit-check-row">
                  <input
                    type="checkbox"
                    checked={emailReport}
                    disabled={!customerEmail}
                    onChange={(event) => setEmailReport(event.target.checked)}
                  />
                  <span>
                    Email service report
                    {customerEmail ? (
                      <small> → {customerEmail}</small>
                    ) : (
                      <small> — add a customer email first</small>
                    )}
                  </span>
                </label>
                <label className="visit-check-row">
                  <input
                    type="checkbox"
                    checked={includeBeforePhotos}
                    disabled={(job.beforePhotos || []).length === 0}
                    onChange={(event) =>
                      setIncludeBeforePhotos(event.target.checked)
                    }
                  />
                  <span>
                    Include before photos
                    <small>
                      {(job.beforePhotos || []).length
                        ? ` ${(job.beforePhotos || []).length} on this visit`
                        : " — none on this visit"}
                    </small>
                  </span>
                </label>
              </div>
            ) : null}

            {canInvoice && shouldAutoInvoiceOnComplete(job) ? (
              <p className="visit-complete-invoice-hint">
                Next: draft invoice with{" "}
                {job.billingType === "flat_rate"
                  ? "flat-rate book lines"
                  : "on-site labor"}
                {chargeTotal ? ` + ${formatMoney(Math.abs(chargeTotal))} charges` : ""}
                {partsDraft.lines.length
                  ? ` + ${partsDraft.lines.length} part line${partsDraft.lines.length === 1 ? "" : "s"}`
                  : ""}{" "}
                → {customerName}
                {site ? ` · ${siteLabel(site)}` : ""}.
              </p>
            ) : canInvoice ? (
              <p className="visit-complete-invoice-hint">
                Visit billing is manual — completing won&apos;t draft AR.
                Open Invoice from the visit panel when office is ready.
              </p>
            ) : null}

            <button
              type="button"
              className="btn btn-primary visit-cta-main"
              onClick={confirmComplete}
            >
              {canCompleteInvoice &&
              canInvoice &&
              shouldAutoInvoiceOnComplete(job)
                ? "Complete & open invoice"
                : "Complete visit"}
            </button>
          </div>
        </div>
      ) : null}

      <PriceBookPicker
        open={bookOpen}
        onClose={() => setBookOpen(false)}
        onPick={addBookLine}
        title="Attach price book item to job"
      />
    </div>
  );
}

export type { Job };
