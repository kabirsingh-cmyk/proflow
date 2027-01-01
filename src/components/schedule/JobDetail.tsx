"use client";

import Link from "next/link";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  useTransition,
} from "react";
import { useRouter } from "next/navigation";
import { JobRetentionPanel } from "@/components/schedule/JobRetentionPanel";
import { VisitOfflineBanner } from "@/components/schedule/VisitOfflineBanner";
import { SmsDeliveryFailures } from "@/components/sms/SmsDeliveryFailures";
import {
  rememberVisitJob,
  restoreLocalVisitPhotos,
  techAssignedToJob,
} from "@/lib/visit-offline";
import { isFieldTech } from "@/lib/permissions";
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
  getJob,
  deleteJobChecked,
  enRouteNotSentMessage,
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
  resumeVisit,
  scheduleTimeZone,
  startVisit,
  statusTone,
  updateVisitFields,
  type Job,
  type VisitCharge,
  getScheduleSnapshot,
  getServerScheduleSnapshot,
  subscribeSchedule,
  WORK_ORDER_PHASE_LABELS,
  VISIT_BILLING_MODE_LABELS,
} from "@/lib/schedule";
import {
  createOrOpenInvoiceForJob,
  formatInvoiceNumber,
  laterVisitNeedsInvoice,
  liveInvoiceForJob,
  formatMoney as formatInvoiceMoney,
  effectiveStatus,
  fixedPriceCents,
  statusLabel as invoiceStatusLabel,
  getInvoicesSnapshot,
  getServerInvoicesSnapshot,
  invoiceRevenueCents,
  invoiceTotalCents,
  lineNeedsPrice,
  parseMoneyInput,
  subscribeInvoices,
} from "@/lib/invoices";
import { retentionPercentLabel } from "@/lib/retention";
import {
  getServerTeamSnapshot,
  getTeamSnapshot,
  subscribeTeam,
} from "@/lib/team";
import {
  consumePartsOnJob,
  ensureInventoryHydrated,
  reloadInventoryStock,
  partUsesStillCounted,
  waitForPartsSave,
  getInventorySnapshot,
  getRefusedPartsMessage,
  subscribeInventory,
  truckForPartsUse,
} from "@/lib/inventory";
import {
  emptyPartsDraft,
  JobPartsPicker,
  type JobPartsDraft,
} from "@/components/inventory/JobPartsPicker";
import { UnbilledPartsNotice } from "@/components/invoices/UnbilledPartsNotice";
import { PartsRequestPanel } from "@/components/parts/PartsRequestPanel";
import { JobExpensesPanel } from "@/components/expenses/JobExpensesPanel";
import { JobEquipmentPanel } from "@/components/schedule/JobEquipmentPanel";
import { CustomerMemoryPanel } from "@/components/customers/CustomerMemoryPanel";
import { JobCostPanel } from "@/components/timesheets/JobCostPanel";
import { ensureTimesheetsHydrated } from "@/lib/timesheets";
import {
  ensurePartsDemoSeeds,
  abandonJobPartsReload,
  closePartsRequestOnReturn,
  completePartsDraft,
  reloadJobPartsRequest,
} from "@/lib/parts-requests";
import {
  EnRouteEtaSecureContextNote,
  EnRouteEtaTracker,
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
  createPriceBookLineId,
  ensurePriceBookHydrated,
  formatPriceBookMoney,
  ITEM_TYPE_LABELS,
  priceBookLineSubtotalCents,
  priceBookLinesTotalCents,
  snapshotJobLine,
  type JobBillingType,
  type JobPriceBookLine,
  type PriceBookItem,
} from "@/lib/price-book";
import { getDuplicateJobBlockReason } from "@/lib/duplicate-job";
import { shouldAutoInvoiceOnComplete } from "@/lib/recurring";
import {
  formatQuoteNumber,
  getQuotesSnapshot,
  getServerQuotesSnapshot,
  statusLabel as quoteStatusLabel,
  subscribeQuotes,
  upsertQuote,
  type Quote,
} from "@/lib/quotes";
import {
  changeOrderTotalCents,
  changeOrdersForJob,
  formatChangeOrderLabel,
  formatSignedMoney,
  jobChangeOrderTotals,
} from "@/lib/change-orders";
import { effectiveStatus as quoteEffectiveStatus } from "@/lib/quotes";
import { RecurringSchedulePanel } from "@/components/schedule/RecurringSchedulePanel";
import { VoiceWrapUpControls } from "@/components/schedule/VoiceWrapUpControls";
import { WorkspaceBootStatus } from "@/components/workspace/WorkspaceBootStatus";
import {
  getServerWorkspaceState,
  getWorkspaceState,
  subscribeWorkspace,
} from "@/lib/workspace/store";
import {
  deliverServiceReportSend,
  jobSupportsServiceReport,
} from "@/lib/service-report-send";
import {
  isMessagingNotApproved,
  MESSAGING_NOT_APPROVED_MESSAGE,
} from "@/lib/notify/messaging-approval";
import { useNotifyProviderStatus } from "@/lib/notify/status-client";
import {
  getNotifySentLog,
  getServerNotifySentLog,
  subscribeNotifySentLog,
} from "@/lib/notify/sent-log";

type Props = {
  jobId: string;
};


function visitJobNumber(jobId: string): string {
  let hash = 2166136261;
  for (let i = 0; i < jobId.length; i += 1) {
    hash ^= jobId.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `J-${1000 + ((hash >>> 0) % 9000)}`;
}

let visitPhotoListWrite: Promise<void> = Promise.resolve();

function listVisitPhoto(
  jobId: string,
  which: "before" | "after",
  stub: {
    id: string;
    label: string;
    createdAt: string;
    path?: string;
    url?: string | null;
  },
) {
  const done = visitPhotoListWrite.then(() => {
    const latest = getJob(jobId);
    if (!latest) return;
    const key = which === "before" ? "beforePhotos" : "afterPhotos";
    const photos = [...(latest[key] || [])];
    if (!photos.some((photo) => photo.id === stub.id)) photos.push(stub);
    updateVisitFields(jobId, { [key]: photos });
  });
  visitPhotoListWrite = done.then(
    () => undefined,
    () => undefined,
  );
  return done;
}

function formatActivityTime(iso: string): string {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return "";
  return new Intl.DateTimeFormat("en-US", {
    timeZone: scheduleTimeZone(),
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(ms));
}

function visitActivity(job: Job): { at: string; label: string }[] {
  const rows: { at: string; label: string }[] = [];
  if (job.createdAt) rows.push({ at: job.createdAt, label: "Job created" });
  if (job.startedAt) rows.push({ at: job.startedAt, label: "Visit started" });
  if (job.pausedAt) rows.push({ at: job.pausedAt, label: "Visit paused" });
  for (const visit of job.visits || []) {
    if (visit.completedAt) {
      rows.push({
        at: visit.completedAt,
        label: `Visit ${visit.index} completed`,
      });
    }
  }
  if (job.completedAt) {
    rows.push({ at: job.completedAt, label: "Visit completed" });
  }
  for (const entry of job.activity || []) {
    if (entry?.label) rows.push({ at: entry.at, label: entry.label });
  }
  const seen = new Set<string>();
  return rows
    .filter((row) => {
      const key = `${row.at}|${row.label}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

function JobChangeOrders({
  jobId,
  priceCents,
  quotes,
  canManage,
  onFlash,
  onOpen,
}: {
  jobId: string;
  priceCents: number | null;
  quotes: Quote[];
  canManage: boolean;
  onFlash: (message: string) => void;
  onOpen: (quoteId: string) => void;
}) {
  const [creating, setCreating] = useState(false);
  const rows = changeOrdersForJob(quotes, jobId);
  const parent =
    quotes.find(
      (quote) =>
        quote.kind !== "change_order" &&
        quote.convertedJobId === jobId &&
        quote.status === "accepted",
    ) ?? null;
  const totals = jobChangeOrderTotals(
    { id: jobId, priceCents },
    quotes,
    parent,
  );
  const visible = canManage
    ? rows
    : rows.filter((quote) => quote.status === "accepted");

  async function createChangeOrder() {
    setCreating(true);
    try {
      const workspace = getWorkspaceState();
      if (workspace.orgId) {
        const res = await fetch(
          `/api/jobs/${encodeURIComponent(jobId)}/change-orders`,
          { method: "POST" },
        );
        const json = (await res.json().catch(() => null)) as {
          ok?: boolean;
          message?: string;
          quote?: Quote;
        } | null;
        if (!res.ok || !json?.ok || !json.quote) {
          onFlash(json?.message || "Could not create a change order");
          return;
        }
        upsertQuote(json.quote);
        onOpen(json.quote.id);
        return;
      }
      onFlash("Sign in to a workspace to create a change order");
    } catch {
      onFlash("Could not create a change order");
    } finally {
      setCreating(false);
    }
  }

  return (
    <section className="panel settings-panel visit-dense-panel">
      <header className="panel-head panel-head-spread">
        <div>
          <h2 className="panel-title">Change orders</h2>
          <p className="field-hint">
            Original {formatInvoiceMoney(totals.originalCents)} · Approved changes{" "}
            {formatSignedMoney(totals.approvedChangesCents)} · Job total{" "}
            {formatInvoiceMoney(totals.jobTotalCents)}
          </p>
        </div>
        {canManage ? (
          <button
            type="button"
            className="text-link"
            disabled={creating}
            onClick={() => void createChangeOrder()}
          >
            + Change order
          </button>
        ) : null}
      </header>
      {visible.length === 0 ? (
        <p className="field-hint">
          {canManage
            ? "No change orders yet. Add one when the scope changes mid-job."
            : "No approved change orders on this visit."}
        </p>
      ) : (
        <ul className="visit-charge-list">
          {visible.map((quote) => {
            const parentNumber = quote.parentQuoteId
              ? (quotes.find((item) => item.id === quote.parentQuoteId)?.number ??
                parent?.number ??
                null)
              : null;
            const label = formatChangeOrderLabel(quote, parentNumber);
            const net = changeOrderTotalCents(quote);
            return (
              <li key={quote.id}>
                <span>
                  {canManage ? (
                    <button
                      type="button"
                      className="text-link"
                      onClick={() => onOpen(quote.id)}
                    >
                      {label}
                    </button>
                  ) : (
                    label
                  )}
                  <span className="field-hint">
                    {" "}
                    · {quoteStatusLabel(quoteEffectiveStatus(quote))}
                  </span>
                </span>
                <strong>{formatSignedMoney(net)}</strong>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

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
  const quotes = useSyncExternalStore(
    subscribeQuotes,
    getQuotesSnapshot,
    getServerQuotesSnapshot,
  );
  const hydrated = useSyncExternalStore(
    () => () => undefined,
    () => true,
    () => false,
  );
  const workspace = useSyncExternalStore(
    subscribeWorkspace,
    getWorkspaceState,
    getServerWorkspaceState,
  );

  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<number | undefined>(undefined);
  const [moreOpen, setMoreOpen] = useState(false);
  const [completeOpen, setCompleteOpen] = useState(false);
  const [bookOpen, setBookOpen] = useState(false);
  const [privateNotes, setPrivateNotes] = useState("");
  const [reportNotes, setReportNotes] = useState("");
  const [syncedNotesKey, setSyncedNotesKey] = useState("");
  const [emailReport, setEmailReport] = useState(true);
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
  const refusedParts = useSyncExternalStore(
    subscribeInventory,
    () => getRefusedPartsMessage(jobId),
    () => null,
  );
  const canSeePrices = useCan("nav.priceBook");
  const canInvoiceMoney = useCan("action.invoiceMoney");
  const canCompleteInvoice = useCan("action.completeVisitInvoice");
  const canEditPriceBook = useCan("action.editPriceBook");
  const canEditSchedule = useCan("action.createJobs");
  const workspaceRole = useSyncExternalStore(
    subscribeWorkspace,
    () => getWorkspaceState().membershipRole,
    () => getServerWorkspaceState().membershipRole,
  );
  const canManageChangeOrders =
    workspaceRole === "owner" ||
    workspaceRole === "admin" ||
    workspaceRole === "office" ||
    !workspaceRole;

  const job = useMemo(
    () => schedule.jobs.find((item) => item.id === jobId),
    [schedule.jobs, jobId],
  );
  const jobRef = useRef(job);
  const completingRef = useRef(false);
  const openingCompleteRef = useRef(false);
  const pendingPartMovementIds = useRef<string[]>([]);
  const pendingPartLines = useRef<{
    locationId: string;
    lines: Array<{
      itemId: string;
      qty: number;
      shortageReason?: string;
      movementId?: string;
    }>;
  } | null>(null);
  const [completing, setCompleting] = useState(false);
  const [partsUsedCount, setPartsUsedCount] = useState(0);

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

  const notesSyncKey = job
    ? `${job.id}:${job.visitNotes || ""}:${job.internalNotes || ""}:${job.customerReportNotes || ""}`
    : "";
  if (job && notesSyncKey !== syncedNotesKey) {
    setSyncedNotesKey(notesSyncKey);
    setPrivateNotes(job.visitNotes || job.internalNotes || "");
    setReportNotes(job.customerReportNotes || "");
  }

  useEffect(() => {
    if (!job) return;
    rememberVisitJob(job);
  }, [job]);

  useEffect(() => {
    jobRef.current = job;
  }, [job]);

  useEffect(() => {
    const current = jobRef.current;
    if (!current) return;
    const local = [...(current.beforePhotos || []), ...(current.afterPhotos || [])].some(
      (photo) => photo.path?.startsWith("local:"),
    );
    if (!local) return;
    let cancelled = false;
    void restoreLocalVisitPhotos([current]).then(([restored]) => {
      if (cancelled || !restored) return;
      const latest = jobRef.current;
      if (!latest || latest.id !== current.id) return;
      const same =
        JSON.stringify(restored.beforePhotos) === JSON.stringify(latest.beforePhotos) &&
        JSON.stringify(restored.afterPhotos) === JSON.stringify(latest.afterPhotos);
      if (same) return;
      updateVisitFields(latest.id, {
        beforePhotos: restored.beforePhotos,
        afterPhotos: restored.afterPhotos,
      });
    });
    return () => {
      cancelled = true;
    };
  }, [job?.id]);

  useEffect(() => {
    void ensureInventoryHydrated();
    void ensureChecklistsHydrated();
    void ensurePriceBookHydrated();
    void ensureTimesheetsHydrated();
    ensurePartsDemoSeeds();
  }, []);

  useEffect(() => {
    if (!completeOpen) return;
    void reloadInventoryStock();
  }, [completeOpen]);

  function flash(message: string, long = false) {
    setToast(message);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(
      () => setToast(null),
      long || message === MESSAGING_NOT_APPROVED_MESSAGE ? 6000 : 2200,
    );
  }

  function originalBookLines(lines: JobPriceBookLine[]) {
    return lines.filter((line) => !line.changeOrderId);
  }

  function changeOrderAddedCents(current: Job) {
    return (current.priceCents ?? 0) - fixedPriceCents(current);
  }

  function jobCameFromQuote(current: Job) {
    return getQuotesSnapshot().quotes.some(
      (quote) =>
        quote.convertedJobId === current.id &&
        quote.id !== current.partsQuoteId &&
        quote.kind !== "change_order",
    );
  }

  function fixedPriceLine(current: Job, cents: number): JobPriceBookLine {
    return {
      id: createPriceBookLineId(),
      priceBookItemId: "",
      name: current.service.trim() || current.title.trim() || "Service",
      description: "",
      quantity: 1,
      unitCents: cents,
      itemType: "labor",
    };
  }

  function withFixedPriceKept(
    current: Job,
    lines: JobPriceBookLine[],
  ): { priceBookLines: JobPriceBookLine[]; priceCents: number | null } {
    if (jobCameFromQuote(current) || current.billingType !== "flat_rate") {
      return { priceBookLines: lines, priceCents: current.priceCents };
    }
    const leftover = Math.max(0, fixedPriceCents(current));
    const original = originalBookLines(lines);
    const originalTotal = priceBookLinesTotalCents(original);
    const added = changeOrderAddedCents(current);
    if (original.length === 0) {
      return {
        priceBookLines: lines,
        priceCents: leftover + added || null,
      };
    }
    if (leftover > originalTotal) {
      const next = [fixedPriceLine(current, leftover), ...lines];
      return {
        priceBookLines: next,
        priceCents:
          priceBookLinesTotalCents(originalBookLines(next)) + added || null,
      };
    }
    return {
      priceBookLines: lines,
      priceCents: originalTotal + added || null,
    };
  }

  function setBillingType(billingType: JobBillingType) {
    if (!job) return;
    const kept =
      billingType === "flat_rate"
        ? withFixedPriceKept({ ...job, billingType }, job.priceBookLines || [])
        : { priceBookLines: job.priceBookLines || [], priceCents: job.priceCents };
    updateVisitFields(job.id, {
      billingType,
      priceBookLines: kept.priceBookLines,
      priceCents: kept.priceCents,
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
    let lines = [...(job.priceBookLines || [])];
    const leftover = Math.max(0, fixedPriceCents(job));
    if (
      job.billingType === "flat_rate" &&
      !jobCameFromQuote(job) &&
      leftover > 0 &&
      originalBookLines(lines).length === 0
    ) {
      lines = [fixedPriceLine(job, leftover), ...lines];
    }
    const kept = { priceBookLines: lines };
    const priceBookLines = [...kept.priceBookLines, line];
    const originalTotal = priceBookLinesTotalCents(
      originalBookLines(priceBookLines),
    );
    // Keep the chosen billing mode — T&M jobs may still attach catalog materials.
    updateVisitFields(job.id, {
      priceBookLines,
      priceCents:
        job.billingType === "flat_rate"
          ? originalTotal + changeOrderAddedCents(job) || job.priceCents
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
    const original = originalBookLines(priceBookLines);
    const added = changeOrderAddedCents(job);
    const leftover = Math.max(0, fixedPriceCents(job));
    updateVisitFields(job.id, {
      priceBookLines,
      priceCents:
        job.billingType !== "flat_rate" || jobCameFromQuote(job)
          ? job.priceCents
          : original.length
            ? priceBookLinesTotalCents(original) + added || null
            : leftover + added || null,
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
    markEnRoute(job.id, (result) => {
      if (result && !result.ok && isMessagingNotApproved(result.reason)) {
        flash(MESSAGING_NOT_APPROVED_MESSAGE);
        return;
      }
      const notSent = enRouteNotSentMessage(result);
      if (notSent) flash(notSent, true);
    });
    flash("Marked en route — on-my-way notify queued (mock).");
  }

  async function openComplete() {
    if (!job) return;
    if (openingCompleteRef.current || completeOpen) return;
    openingCompleteRef.current = true;
    try {
      const blockers = requiredChecklistBlockers(job.attachedChecklists);
      if (blockers.length) {
        flash(`Finish required checklist items first — ${blockers[0]}`);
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
      if (job.partsRequestId) {
        let timedOut = false;
        let timer = 0;
        await Promise.race([
          reloadJobPartsRequest(job.id),
          new Promise<void>((resolve) => {
            timer = window.setTimeout(() => {
              timedOut = true;
              abandonJobPartsReload(job.id);
              resolve();
            }, 3000);
          }),
        ]);
        window.clearTimeout(timer);
        if (timedOut) abandonJobPartsReload(job.id);
      }
      const inv = getInventorySnapshot();
      const truck = truckForPartsUse(inv, job.assigneeId);
      const draft = emptyPartsDraft(truck?.id || "");
      if ((truck || workspaceRole !== "tech") && job.partsRequestId && truck) {
        draft.lines = completePartsDraft({
          jobId: job.id,
          locationId: truck.id,
          visitIndex: job.currentVisitIndex || 1,
          returnScheduled: job.workOrderPhase === "return_scheduled",
        }).map((line) => ({
          key: line.lineId,
          itemId: line.itemId,
          qty: line.qty,
          shortageReason: "",
          movementId: line.movementId,
        }));
      }
      const pending = pendingPartLines.current;
      if (pending && partUsesStillCounted(pendingPartMovementIds.current).length) {
        setPartsDraft({
          locationId: pending.locationId,
          lines: pending.lines.map((line, index) => ({
            key: `pending-${line.itemId}-${index}`,
            itemId: line.itemId,
            qty: line.qty,
            shortageReason: line.shortageReason || "",
            movementId: line.movementId,
          })),
        });
      } else {
        setPartsDraft(draft);
      }
      setCompleteOpen(true);
      setMoreOpen(false);
    } finally {
      openingCompleteRef.current = false;
    }
  }

  function sendServiceReportNow() {
    if (!job || !supportsServiceReport) return;
    const notes = (job.customerReportNotes || "").trim();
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
      }).then((result) => {
        flash(result.message);
      });
    });
  }

  /** A second click while the report emails would use and bill the parts twice. */
  async function completeOnce() {
    if (completingRef.current) return;
    completingRef.current = true;
    setCompleting(true);
    try {
      await confirmComplete();
    } finally {
      completingRef.current = false;
      setCompleting(false);
    }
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
      return;
    }

    let justUsedMovementIds: string[] | undefined;
    const pendingUses = partUsesStillCounted(pendingPartMovementIds.current);
    const pendingIds = pendingUses.map((row) => row.id);
    const offline =
      typeof navigator !== "undefined" && navigator.onLine === false;
    const qtyByItem = (
      lines: Array<{ itemId: string; qty: number }>,
    ): Map<string, number> => {
      const qty = new Map<string, number>();
      for (const line of lines) {
        qty.set(line.itemId, (qty.get(line.itemId) ?? 0) + line.qty);
      }
      return qty;
    };

    if (pendingIds.length) {
      // A previous complete used the parts, then the save check failed.
      // Use a part again only if its save was refused and the stock came back.
      pendingPartMovementIds.current = pendingIds;
      const pending = pendingPartLines.current;
      if (pending) {
        if (
          partsDraft.locationId &&
          pending.locationId &&
          partsDraft.locationId !== pending.locationId
        ) {
          flash(
            "The parts location changed after the first use. Put the original location back before completing.",
          );
          return;
        }
        const used = qtyByItem(pendingUses);
        const now = qtyByItem(partsDraft.lines);
        for (const [itemId, qty] of used) {
          if ((now.get(itemId) ?? 0) < qty) {
            flash(
              "A part already used was removed or reduced. Put it back on the list before completing.",
            );
            return;
          }
        }
        const added = [...now.entries()]
          .map(([itemId, qty]) => ({
            itemId,
            qty: qty - (used.get(itemId) ?? 0),
            shortageReason: partsDraft.lines.find((line) => line.itemId === itemId)
              ?.shortageReason,
          }))
          .filter((line) => line.qty > 0);
        if (added.length) {
          const consume = consumePartsOnJob({
            jobId: job.id,
            locationId: pending.locationId || partsDraft.locationId,
            lines: added,
            actorName: assignee?.fullName || "Tech",
          });
          if (!consume.ok) {
            flash(consume.reason);
            return;
          }
          pendingPartMovementIds.current = [
            ...pendingIds,
            ...consume.movementIds,
          ];
          pendingPartLines.current = {
            locationId: pending.locationId,
            lines: partsDraft.lines.map((line) => ({
              itemId: line.itemId,
              qty: line.qty,
              shortageReason: line.shortageReason,
            })),
          };
          setPartsUsedCount((count) => count + 1);
        }
      }
      justUsedMovementIds = pendingPartMovementIds.current;
      const saved = await waitForPartsSave(job.id, pendingPartMovementIds.current);
      if (!saved.ok) {
        flash(saved.reason);
        return;
      }
    } else if (partsDraft.lines.length) {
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
          movementId: line.movementId,
        })),
        actorName: assignee?.fullName || "Tech",
      });
      if (!consume.ok) {
        flash(consume.reason);
        return;
      }
      justUsedMovementIds = consume.movementIds;
      pendingPartMovementIds.current = consume.movementIds;
      pendingPartLines.current = {
        locationId: partsDraft.locationId,
        lines: partsDraft.lines.map((line) => ({
          itemId: line.itemId,
          qty: line.qty,
          shortageReason: line.shortageReason,
          movementId: line.movementId,
        })),
      };
      setPartsUsedCount((count) => count + 1);
      const saved = await waitForPartsSave(job.id, consume.movementIds);
      if (!saved.ok) {
        flash(saved.reason);
        return;
      }
    }

    const isReturnRepair =
      (job.currentVisitIndex || 1) > 1 ||
      job.workOrderPhase === "return_scheduled";

    completeVisit(job.id, {
      visitNotes: privateNotes,
      customerReportNotes: reportNotes,
      finalRepair: isReturnRepair,
    });
    pendingPartMovementIds.current = [];
    pendingPartLines.current = null;
    const partsQueuedOffline = Boolean(offline && justUsedMovementIds?.length);
    const offlinePartsNote = partsQueuedOffline
      ? "Parts will save when you're back online."
      : null;

    closePartsRequestOnReturn(job);

    const shouldEmailReport =
      emailReport &&
      jobSupportsServiceReport(job) &&
      Boolean(reportNotes.trim()) &&
      Boolean(customerEmail);

    let reportMessage = "";
    if (shouldEmailReport) {
      // completeVisit already wrote notes into workspace state; server send
      // flushes that row then loads notes/email/shop from the DB.
      const sendResult = await deliverServiceReportSend({
        job: getScheduleSnapshot().jobs.find((item) => item.id === job.id) || {
          ...job,
          status: "done",
          customerReportNotes: reportNotes,
        },
        customer: customer ?? null,
        channel: "email",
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
      const result = await createOrOpenInvoiceForJob(job.id, {
        justUsedMovementIds,
      });
      if (result.ok) {
        flash(
          [
            result.created
              ? `Visit done · invoice ${formatInvoiceNumber(result.invoice.number)} drafted`
              : `Visit done · opening ${formatInvoiceNumber(result.invoice.number)}`,
            offlinePartsNote,
            reportMessage || null,
          ]
            .filter(Boolean)
            .join(" · "),
        );
        router.push(`/invoices/${result.invoice.id}`);
        return;
      }
      flash(
        [result.reason || "Visit completed.", offlinePartsNote, reportMessage || null]
          .filter(Boolean)
          .join(" · "),
      );
      return;
    }

    flash(
      [
        justUsedMovementIds?.length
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
        offlinePartsNote,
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

  async function onDelete() {
    if (!job || !canEditSchedule) return;
    if (!window.confirm("Delete this job permanently from the org schedule?"))
      return;
    setMoreOpen(false);
    if (await deleteJobChecked(job.id)) router.push("/jobs?view=day");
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
    router.push(`/jobs/${copy.id}`);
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
    const amountRaw = canSeePrices
      ? window.prompt(
          kind === "discount" ? "Discount amount (USD)" : "Charge amount (USD)",
          "0",
        )
      : "0";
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

  function setChargePrice(charge: VisitCharge) {
    if (!job) return;
    const amountCents = parseMoneyInput(
      window.prompt(`Price for ${charge.label} (USD)`) ?? "",
    );
    if (!amountCents) return;
    updateVisitFields(job.id, {
      charges: job.charges.map((row) =>
        row.id === charge.id ? { ...row, amountCents } : row,
      ),
    });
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
      await listVisitPhoto(job.id, which, stub);
      const waiting = Boolean(file && stub.path?.startsWith("local:"));
      flash(
        file
          ? waiting
            ? "Waiting to upload"
            : `${which === "before" ? "Before" : "After"} photo uploaded.`
          : `${which === "before" ? "Before" : "After"} photo stub added.`,
      );
    } catch (error) {
      flash(
        error instanceof Error ? error.message : "Could not add photo",
      );
    }
  }

  // Wait for workspace boot so deep links don't flash "not found".
  if (!hydrated || !workspace.ready) {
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
            <h1 className="page-title">Visit not found</h1>
            <p className="page-lede">
              That appointment is not in local storage — it may have been
              deleted.
            </p>
          </div>
          <Link href="/jobs?view=day" className="btn btn-primary">
            Back to Jobs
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
  const signedInMember = workspace.members.find(
    (member) => member.authUserId && member.authUserId === workspace.userId,
  );
  const canRunVisit =
    !isFieldTech(workspace.membershipRole) ||
    techAssignedToJob(job, signedInMember);
  const isWorking = job.status === "in_progress";
  const isPaused = job.status === "paused";
  const isDone = job.status === "done";
  const isScheduled =
    job.status === "scheduled" || job.status === "en_route";
  const chargeTotal = chargesTotalCents(job);
  const scheduleHref = `/jobs?view=day&date=${encodeURIComponent(job.date)}`;
  const linkedInvoice = laterVisitNeedsInvoice(job, invoices.invoices)
    ? null
    : liveInvoiceForJob(invoices.invoices, job);
  const canInvoice =
    canInvoiceMoney && job.kind === "job" && Boolean(job.customerId);
  const duplicateBlockReason = getDuplicateJobBlockReason(job);

  const etaLabel = formatLiveEta(job);
  const isEnRoute = job.status === "en_route";
  const visitTotal = Math.max(job.visits.length, job.currentVisitIndex || 1, 1);
  const visitIndex = job.currentVisitIndex || 1;
  const jobNumber = visitJobNumber(job.id);
  const siteName = site?.name || job.address || "No site";
  const contact = customer?.phone || customer?.email || "—";
  const linkedQuote =
    (job.partsQuoteId
      ? quotes.quotes.find((item) => item.id === job.partsQuoteId)
      : undefined) ||
    quotes.quotes.find((item) => item.convertedJobId === job.id) ||
    null;
  const activity = visitActivity(job);
  const statusDetail =
    isWorking || isPaused
      ? formatOnSiteClock(elapsedMs)
      : isEnRoute
        ? etaLabel
        : isDone && elapsedMs
          ? formatOnSiteClock(elapsedMs)
          : null;

  return (
    <div
      className={`profile-page settings-page visit-page${hydrated ? " is-ready" : ""}`}
    >
      <VisitOfflineBanner job={job} />
      {isEnRoute ? <EnRouteEtaTracker job={job} /> : null}

      <div className="visit-layout">
        <div className="visit-main">
          <div className="visit-meta">
            <span>
              {jobNumber} · Visit {visitIndex} of {visitTotal}
            </span>
            <span
              className={`job-status ${statusTone(job.status)}`}
              aria-live={isWorking || isPaused || isEnRoute ? "polite" : undefined}
            >
              {STATUS_LABELS[job.status]}
              {statusDetail ? ` · ${statusDetail}` : ""}
            </span>
            {job.workOrderPhase && job.workOrderPhase !== "open" ? (
              <span className={`status-badge status-wo-${job.workOrderPhase}`}>
                {WORK_ORDER_PHASE_LABELS[job.workOrderPhase]}
              </span>
            ) : null}
            {toast ? <span className="saved-pill">{toast}</span> : null}
          </div>

          <h1 className="visit-page-title">
            {job.kind === "assessment" ? "Assessment" : job.title}
          </h1>
          <p className="visit-customer-line">
            {customer ? (
              <Link href={`/customers/${customer.id}`}>{customerName}</Link>
            ) : (
              "No customer"
            )}
            {" · "}
            {siteName}
          </p>

          <div className="visit-action-row">
            {canRunVisit && job.status === "scheduled" ? (
              <>
                <button type="button" className="btn btn-primary" onClick={onEnRoute}>
                  On my way
                </button>
                <button type="button" className="btn btn-ghost" onClick={onStart}>
                  Start
                </button>
              </>
            ) : null}
            {job.kind === "job" &&
            (job.status === "scheduled" || job.status === "en_route") ? (
              <p className="job-cost-sub">
                Start writes a Visit entry on Timesheets. Hours follow the clock
                while it runs.
              </p>
            ) : null}
            {isWorking ? (
              <p className="job-cost-sub">
                Timesheets · Visit · {job.title} · running
              </p>
            ) : null}
            {isPaused ? (
              <p className="job-cost-sub">
                Submit and approve wait until the visit is completed. Resume
                continues the same Visit entry.
              </p>
            ) : null}
            {canRunVisit && isEnRoute ? (
              <button type="button" className="btn btn-primary" onClick={onStart}>
                Start
              </button>
            ) : null}
            {canRunVisit && (isWorking || isPaused) ? (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void openComplete()}
              >
                Complete visit
              </button>
            ) : null}
            {canRunVisit && isWorking ? (
              <button type="button" className="btn btn-ghost" onClick={onPause}>
                Pause
              </button>
            ) : null}
            {canRunVisit && isPaused ? (
              <button type="button" className="btn btn-ghost" onClick={onResume}>
                Resume
              </button>
            ) : null}
            {isDone ? (
              supportsServiceReport && !canInvoice ? (
                <button
                  type="button"
                  className="btn btn-primary"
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
                  className="btn btn-primary"
                  onClick={openLinkedInvoice}
                >
                  {linkedInvoice
                    ? `Open invoice ${formatInvoiceNumber(linkedInvoice.number)}`
                    : "Create invoice"}
                </button>
              ) : (
                <Link href={scheduleHref} className="btn btn-primary">
                  Back to day board
                </Link>
              )
            ) : null}
            {job.status === "cancelled" || job.status === "rescheduled" ? (
              <Link href={scheduleHref} className="btn btn-primary">
                Day board
              </Link>
            ) : null}
            {(isScheduled || isEnRoute) && mapsUrl ? (
              <a
                href={mapsUrl}
                target="_blank"
                rel="noreferrer"
                className="btn btn-ghost"
              >
                Directions
              </a>
            ) : null}
            {isDone && supportsServiceReport && canInvoice ? (
              <button
                type="button"
                className="btn btn-ghost"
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
            <Link href={`/jobs/${job.id}/edit`} className="btn btn-ghost">
              Edit
            </Link>
            <button
              type="button"
              className="btn btn-ghost visit-more-btn"
              aria-expanded={moreOpen}
              onClick={() => setMoreOpen((v) => !v)}
            >
              ···
            </button>
          </div>
          {isDone && supportsServiceReport && !customerEmail ? (
            <p className="field-hint">
              Add a customer email to send the service report.
            </p>
          ) : null}
          {isEnRoute ? <EnRouteEtaSecureContextNote job={job} /> : null}

          {moreOpen ? (
          <div className="visit-more-menu panel">
            {canRunVisit && !isDone && job.status !== "cancelled" ? (
              <button type="button" onClick={() => void openComplete()}>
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
            <Link href={`/jobs/${job.id}/edit`}>Change time / edit</Link>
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
            {canEditSchedule ? (
              <button type="button" className="is-danger" onClick={onDelete}>
                Delete job
              </button>
            ) : null}
          </div>
        ) : null}

          <section className="visit-section">
            <h2 className="visit-section-title">Work order</h2>
            <dl className="visit-work-dl">
              <div>
                <dt>Phase</dt>
                <dd>{WORK_ORDER_PHASE_LABELS[job.workOrderPhase || "open"]}</dd>
              </div>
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
                <dt>Priority</dt>
                <dd>{PRIORITY_LABELS[job.priority]}</dd>
              </div>
              <div>
                <dt>Drive</dt>
                <dd>
                  {job.driveMinutes != null
                    ? `${job.driveMinutes} min estimate`
                    : "—"}
                </dd>
              </div>
              {crew ? (
                <div>
                  <dt>Crew</dt>
                  <dd>
                    <Link href="/team#crews" className="inline-link">
                      {crew.name}
                    </Link>
                  </dd>
                </div>
              ) : null}
            </dl>
            {job.customerId && job.kind !== "stop" ? (
              <CustomerMemoryPanel customerId={job.customerId} compact />
            ) : null}
          </section>

          {job.kind === "job" ? (
            <section className="visit-section">
              <h2 className="visit-section-title">Equipment</h2>
      {job.kind === "job" ? (
        <JobEquipmentPanel
          jobId={job.id}
          customerId={job.customerId}
          siteId={job.siteId}
          compact
        />
      ) : null}

            </section>
          ) : null}

          <section className="visit-section">
            <h2 className="visit-section-title">Parts and labor</h2>
      <section className="panel settings-panel visit-dense-panel">
        <header className="panel-head panel-head-spread">
          <div>
            <h2 className="panel-title">
              {canSeePrices ? `${formatMoney(chargeTotal)} this visit` : "Charges"}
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
            {canSeePrices ? (
              <button
                type="button"
                className="text-link"
                onClick={() => addCharge("discount")}
              >
                + Add discount
              </button>
            ) : null}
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
                {canSeePrices ? (
                  <strong>
                    {charge.kind === "discount" ? "−" : ""}
                    {charge.amountCents !== 0 ? (
                      formatMoney(charge.amountCents)
                    ) : linkedInvoice ? (
                      "Needs price"
                    ) : (
                      <button
                        type="button"
                        className="text-link"
                        onClick={() => setChargePrice(charge)}
                      >
                        Set price
                      </button>
                    )}
                  </strong>
                ) : null}
              </li>
            ))}
          </ul>
        )}
        {!isDone ? (
          <p className="field-hint" style={{ marginTop: "0.65rem" }}>
            {!canSeePrices
              ? "Add what you did. The office sets the price."
              : job.billingType === "flat_rate"
              ? "Flat rate: invoice uses price book lines (not visit labor hours)."
              : "T&M: Completing drafts an invoice with on-site labor + these charges."}
          </p>
        ) : null}
      </section>

      {refusedParts ? (
        <p className="module-sync-error" role="alert">
          {refusedParts}
        </p>
      ) : null}

      {canInvoiceMoney && job.kind === "job" ? (
        <UnbilledPartsNotice
          key={partsUsedCount}
          invoice={linkedInvoice}
          jobId={job.id}
          onFlash={flash}
        />
      ) : null}

      {canSeePrices && job.kind === "job" ? (
        <JobChangeOrders
          jobId={job.id}
          priceCents={job.priceCents}
          quotes={quotes.quotes}
          canManage={canManageChangeOrders}
          onFlash={flash}
          onOpen={(quoteId) => router.push(`/quotes/${quoteId}`)}
        />
      ) : null}

      {job.kind === "job" ? (
        <section className="panel settings-panel visit-dense-panel">
          <header className="panel-head panel-head-spread">
            <div>
              <h2 className="panel-title">
                {canSeePrices
                  ? `${formatPriceBookMoney(
                      priceBookLinesTotalCents(job.priceBookLines || []),
                    )} book`
                  : "Work on this job"}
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
                    {canSeePrices
                      ? formatPriceBookMoney(priceBookLineSubtotalCents(line))
                      : null}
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

      {job.kind === "job" ? (
        <>
          <JobExpensesPanel jobId={job.id} compact />
          <JobCostPanel jobId={job.id} compact />
        </>
      ) : null}
          </section>

          <section className="visit-section">
            <h2 className="visit-section-title">Checklist</h2>
      <VisitChecklistsPanel
        jobId={job.id}
        attachments={job.attachedChecklists || []}
        readOnly={isDone}
        onFlash={flash}
      />

          </section>

          <section className="visit-section">
            <h2 className="visit-section-title">Photos</h2>
      <section className="panel settings-panel visit-dense-panel">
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
                      {photo.path?.startsWith("local:") ? (
                        <span> Waiting to upload</span>
                      ) : null}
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
                      {photo.path?.startsWith("local:") ? (
                        <span> Waiting to upload</span>
                      ) : null}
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
          </section>

          {canInvoice ? (
            <section className="visit-section">
              <h2 className="visit-section-title">Invoice</h2>
              <section className="panel settings-panel visit-dense-panel visit-invoice-panel">
                <header className="panel-head panel-head-spread">
                  <div>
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
                        {linkedInvoice.lineItems.some(lineNeedsPrice) ? (
                          <span className="batch-channel-chip is-blocked">Needs price</span>
                        ) : null}
                      </dd>
                    </div>
                    <div>
                      <dt>Invoiced</dt>
                      <dd>{formatInvoiceMoney(invoiceRevenueCents(linkedInvoice))}</dd>
                    </div>
                    <div>
                      <dt>Amount due now</dt>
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
            </section>
          ) : null}

          {job.kind === "job" && canManageChangeOrders ? (
            <section className="visit-section">
              <h2 className="visit-section-title">Retention</h2>
              <section className="panel settings-panel visit-dense-panel">
                <JobRetentionPanel
                  job={job}
                  invoices={invoices.invoices}
                  onSaved={(retentionBps) => {
                    updateVisitFields(job.id, { retentionBps });
                    flash(
                      retentionBps > 0
                        ? `Retention set to ${retentionPercentLabel(retentionBps)}. Existing invoices keep the rate they were created with.`
                        : "Retention turned off. Existing invoices keep the rate they were created with.",
                    );
                  }}
                  onError={(message) => flash(message)}
                />
              </section>
            </section>
          ) : null}

          <section className="visit-section">
            <h2 className="visit-section-title">Notes</h2>
      <section className="panel settings-panel visit-dense-panel">
        <header className="panel-head">
          <div>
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
          </section>

          {job.kind === "job" ? (
            <section className="visit-section">
              <RecurringSchedulePanel
                key={job.id}
                job={job}
                canEdit={canEditSchedule && !isDone}
                onFlash={flash}
              />
            </section>
          ) : null}

          <section className="visit-section">
            <EntityCustomFieldsPanel
              appliesTo="job"
              values={job.customFieldValues}
              readOnly={isDone}
              dense
              onChange={(customFieldValues) => {
                updateVisitFields(job.id, { customFieldValues });
              }}
            />
          </section>
        </div>

        <aside className="visit-side">
          <h2 className="visit-side-title">Details</h2>
          <dl className="visit-props">
            <div>
              <dt>Customer</dt>
              <dd>
                {customer ? (
                  <Link href={`/customers/${customer.id}`} className="inline-link">
                    {customerName}
                  </Link>
                ) : (
                  "—"
                )}
              </dd>
            </div>
            <div>
              <dt>Contact</dt>
              <dd>{contact}</dd>
            </div>
            <div>
              <dt>Site</dt>
              <dd>{siteText}</dd>
            </div>
            <div>
              <dt>Access</dt>
              <dd>{job.accessNotes || site?.accessNotes || "—"}</dd>
            </div>
            <div>
              <dt>When</dt>
              <dd>
                <Link href={scheduleHref} className="inline-link">
                  {slotLabel}
                </Link>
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
              <dt>Quote</dt>
              <dd>
                {linkedQuote && !canSeePrices ? (
                  formatQuoteNumber(linkedQuote.number)
                ) : linkedQuote ? (
                  <Link
                    href={`/quotes/${linkedQuote.id}`}
                    className="inline-link"
                  >
                    {formatQuoteNumber(linkedQuote.number)}
                  </Link>
                ) : (
                  "—"
                )}
              </dd>
            </div>
            <div>
              <dt>Billing</dt>
              <dd>
                {BILLING_TYPE_LABELS[job.billingType || "time_and_materials"]}
                {canSeePrices && job.priceCents != null ? ` · ${formatMoney(job.priceCents)}` : ""}
                {` · ${VISIT_BILLING_MODE_LABELS[job.visitBillingMode || "per_visit"].replace(/^./, (letter) => letter.toLowerCase())}`}
              </dd>
            </div>
          </dl>

          <SmsDeliveryFailures entityType="job" entityId={job.id} />

          <h2 className="visit-side-title">Activity</h2>
          {activity.length === 0 ? (
            <p className="field-hint">No activity yet.</p>
          ) : (
            <ol className="visit-activity-list">
              {activity.map((item) => (
                <li key={`${item.at}-${item.label}`}>
                  <span>{item.label}</span>
                  <time dateTime={item.at}>{formatActivityTime(item.at)}</time>
                </li>
              ))}
            </ol>
          )}
        </aside>
      </div>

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
                After photos are shared with the customer on the portal report.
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
              disabled={completing}
              onClick={() => void completeOnce()}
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
