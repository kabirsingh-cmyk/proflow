"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  useTransition,
  type ChangeEvent,
  type FocusEvent,
} from "react";
import {
  displayName,
  getCustomersSnapshot,
  getServerCustomersSnapshot,
  personName,
  siteAddress,
  siteLabel,
  siteTitle,
  subscribeCustomers,
} from "@/lib/customers";
import { EntityCustomFieldsPanel } from "@/components/custom-fields/EntityCustomFieldsPanel";
import { PriceBookPicker } from "@/components/price-book/PriceBookPicker";
import {
  QuoteApproveDialog,
  type QuoteApproveDialogValues,
} from "@/components/quotes/QuoteApproveDialog";
import {
  BILLING_TYPE_LABELS,
  type JobBillingType,
} from "@/lib/price-book";
import {
  appendActivity,
  applyOfficeQuoteApproval,
  convertQuoteToJob,
  convertedJobConfirmedMissing,
  createServiceId,
  customerFirstName,
  depositCentsForPercent,
  effectiveStatus,
  emptyService,
  formatActivityAt,
  formatMoney,
  formatQuoteDate,
  formatQuoteLabel,
  isChangeOrder,
  parseSignedMoneyInput,
  formatTaxRate,
  markQuoteDeclined,
  markQuoteVoid,
  moneyInputValue,
  parseMoneyInput,
  parseTaxPercentInput,
  quoteBaseTier,
  quoteCanOfficeApprove,
  quoteHasTiers,
  quoteOptionalServices,
  quoteServicesFromFeePack,
  quoteSubtotalCents,
  quoteTaxCents,
  quoteTierTotalCents,
  quoteTotalCents,
  QUOTE_TIER_LABELS,
  QUOTE_TIERS,
  serviceSubtotalCents,
  statusLabel,
  getQuotesSnapshot,
  getServerQuotesSnapshot,
  subscribeQuotes,
  taxPercentInputValue,
  upsertQuote,
  type Quote,
  type QuoteSendChannel,
  type QuoteService,
  type QuoteTier,
} from "@/lib/quotes";
import { deliverQuoteSend } from "@/lib/quote-send";
import { useNotifyProviderStatus } from "@/lib/notify/status-client";
import {
  getNotifySentLog,
  getServerNotifySentLog,
  subscribeNotifySentLog,
} from "@/lib/notify/sent-log";
import { onPartsQuoteAccepted } from "@/lib/parts-requests";
import { applyChangeOrderLocally } from "@/lib/change-order-local";
import { isOfficeOrAbove } from "@/lib/permissions";
import {
  formatDayShort,
  getScheduleSnapshot,
  getServerScheduleSnapshot,
  subscribeSchedule,
} from "@/lib/schedule";
import {
  getTeamSnapshot,
  getServerTeamSnapshot,
  subscribeTeam,
} from "@/lib/team";
import {
  getSettingsSnapshot,
  pricedQuoteFeePackLines,
} from "@/lib/settings";
import {
  getWorkspaceState,
  subscribeWorkspace,
  workspaceShowQuote,
} from "@/lib/workspace/store";
import { InboundRepliesPanel } from "@/components/inbound/InboundRepliesPanel";
import { WorkspaceBootStatus } from "@/components/workspace/WorkspaceBootStatus";

export function QuoteDetail({ quoteId }: { quoteId: string }) {
  const router = useRouter();
  const quoteState = useSyncExternalStore(
    subscribeQuotes,
    getQuotesSnapshot,
    getServerQuotesSnapshot,
  );
  const customerState = useSyncExternalStore(
    subscribeCustomers,
    getCustomersSnapshot,
    getServerCustomersSnapshot,
  );

  const quote = useMemo(
    () => quoteState.quotes.find((item) => item.id === quoteId) ?? null,
    [quoteState.quotes, quoteId],
  );
  const customer = useMemo(
    () =>
      quote
        ? (customerState.customers.find(
            (item) => item.id === quote.customerId,
          ) ?? null)
        : null,
    [customerState.customers, quote],
  );
  const site = useMemo(
    () =>
      customer && quote?.siteId
        ? (customer.sites.find((item) => item.id === quote.siteId) ?? null)
        : null,
    [customer, quote],
  );

  const [showTerms, setShowTerms] = useState(false);
  const [bookOpen, setBookOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [moneyDrafts, setMoneyDrafts] = useState<Record<string, string>>({});
  const [convertBillingType, setConvertBillingType] =
    useState<JobBillingType | null>(null);
  const [convertTier, setConvertTier] = useState<QuoteTier | null>(null);
  const [missingJobId, setMissingJobId] = useState<string | null>(null);
  const scheduleForStranded = useSyncExternalStore(
    subscribeSchedule,
    getScheduleSnapshot,
    getServerScheduleSnapshot,
  );
  const strandedJobId = quote?.convertedJobId ?? null;
  const strandedJobLoaded = Boolean(
    strandedJobId &&
      scheduleForStranded.jobs.some((job) => job.id === strandedJobId),
  );
  useEffect(() => {
    if (!strandedJobId || !quote || isChangeOrder(quote) || strandedJobLoaded) {
      return;
    }
    let cancel = false;
    void convertedJobConfirmedMissing(strandedJobId).then((missing) => {
      if (!cancel) setMissingJobId(missing ? strandedJobId : null);
    });
    return () => {
      cancel = true;
    };
  }, [quote, strandedJobId, strandedJobLoaded]);
  const strandedJob =
    Boolean(strandedJobId) &&
    !strandedJobLoaded &&
    missingJobId === strandedJobId;
  const feePackBusyRef = useRef(false);
  const [toastMs, setToastMs] = useState(2400);
  const [toastSeq, setToastSeq] = useState(0);

  useEffect(() => {
    if (toast == null) return;
    const id = window.setTimeout(() => setToast(null), toastMs);
    return () => window.clearTimeout(id);
  }, [toast, toastMs, toastSeq]);

  const [feePackBusy, setFeePackBusy] = useState(false);
  const [isPending, startTransition] = useTransition();
  const { resendReady, status: notifyStatus } = useNotifyProviderStatus();
  const sentLog = useSyncExternalStore(
    subscribeNotifySentLog,
    getNotifySentLog,
    getServerNotifySentLog,
  );
  const workspace = useSyncExternalStore(
    subscribeWorkspace,
    getWorkspaceState,
    getWorkspaceState,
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
  const [gbbPending, setGbbPending] = useState(false);
  const [approveOpen, setApproveOpen] = useState(false);
  const [approvePending, setApprovePending] = useState(false);

  function moneyField(
    key: string,
    cents: number,
    commit: (nextCents: number) => void,
  ) {
    return {
      value: moneyDrafts[key] ?? moneyInputValue(cents),
      onFocus: () => {
        setMoneyDrafts((drafts) => ({
          ...drafts,
          [key]: drafts[key] ?? moneyInputValue(cents),
        }));
      },
      onChange: (event: ChangeEvent<HTMLInputElement>) => {
        const value = event.target.value;
        setMoneyDrafts((drafts) => ({ ...drafts, [key]: value }));
      },
      onBlur: (event: FocusEvent<HTMLInputElement>) => {
        commit(
          key === "deposit"
            ? parseMoneyInput(event.target.value)
            : parseSignedMoneyInput(event.target.value),
        );
        setMoneyDrafts((drafts) => {
          const next = { ...drafts };
          delete next[key];
          return next;
        });
      },
    };
  }

  if (!workspace.ready) {
    return (
      <div className="profile-page settings-page">
        <section className="panel settings-panel">
          <WorkspaceBootStatus loadingLabel="Loading quote…" />
        </section>
      </div>
    );
  }

  if (!quote) {
    return (
      <div className="profile-page settings-page is-ready">
        <section className="panel settings-panel empty-state">
          <h2>Quote not found</h2>
          <p className="body-copy">
            It may have been removed from this workspace.
          </p>
          <Link href="/sales?type=quotes&layout=list" className="btn btn-primary">
            Back to quotes
          </Link>
        </section>
      </div>
    );
  }

  const current = quote;
  const status = effectiveStatus(current);
  const firstName = customerFirstName(customer);
  const subtotal = quoteSubtotalCents(current);
  const tax = quoteTaxCents(current);
  const total = quoteTotalCents(current);
  const baseTotal = quoteTotalCents(current, "required");
  // Tiered: totals are the base package ("from"), not every package summed.
  const baseTier = quoteBaseTier(current);
  const optionalLines = quoteOptionalServices(current);
  const locked =
    status === "accepted" ||
    status === "void" ||
    workspace.membershipRole === "tech";
  const preferred: QuoteSendChannel =
    customer?.deliveryPreference === "email" ? "email" : "sms";
  const quoteNotifyEntries = sentLog.filter(
    (entry) =>
      entry.entityId === current.id &&
      (entry.kind === "quote_sent" || entry.kind === "quote_followup"),
  );
  const sendActivity = current.activity.filter((entry) =>
    /sent by|email stub|sms stub|emailed/i.test(entry.label),
  );
  const settings = getSettingsSnapshot();
  const messagesOn = settings.proflowSendsCustomerMessages !== false;
  const feePackLines = pricedQuoteFeePackLines(settings.quoteFeePackLines);
  const feePackConfigured = (settings.quoteFeePackLines ?? []).length > 0;
  const feePackReady = feePackLines.length > 0;

  function flash(message: string) {
    setToast(message);
    setToastMs(
      message ===
        "Customer messages are turned off until your account is approved — contact support."
        ? 6000
        : 2400,
    );
    setToastSeq((seq) => seq + 1);
  }

  function save(next: Quote, message?: string) {
    startTransition(() => {
      upsertQuote({ ...next, updatedAt: new Date().toISOString() });
      if (message) flash(message);
    });
  }

  function patch(partial: Partial<Quote>, message?: string) {
    save({ ...current, ...partial }, message);
  }

  function updateService(
    serviceId: string,
    partial: Partial<QuoteService>,
  ) {
    patch({
      services: current.services.map((service) =>
        service.id === serviceId ? { ...service, ...partial } : service,
      ),
    });
  }

  function addService() {
    const next = emptyService({
      id: createServiceId(),
      name: "",
    });
    save(
      appendActivity(
        { ...current, services: [...current.services, next] },
        "Added service",
      ),
    );
  }

  function draftGbbOptions() {
    if (!workspace.orgId) {
      flash("Sign in to a workspace to draft Good / Better / Best");
      return;
    }
    setGbbPending(true);
    startTransition(() => {
      void fetch("/api/ai/quote-gbb", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          organizationId: workspace.orgId,
          quote: current,
          // Price book loaded server-side from price_book_items (never trust client).
        }),
      })
        .then(async (res) => {
          const json = (await res.json().catch(() => null)) as {
            ok?: boolean;
            error?: string;
            services?: QuoteService[];
            unmatched?: Array<{ tier: string; label: string }>;
            droppedTiers?: Array<{ tier: QuoteTier; reason: string }>;
          } | null;
          if (!res.ok || !json?.ok || !json.services) {
            flash(json?.error || "Could not draft tiers");
            return;
          }
          const droppedTiers = json.droppedTiers ?? [];
          const dropped = droppedTiers
            .map(
              (row) => ` · ${QUOTE_TIER_LABELS[row.tier]} left out: ${row.reason}`,
            )
            .join("");
          // Name what the model wanted but the book can't price (a dropped
          // tier's items are already named in its reason).
          const droppedSet = new Set(droppedTiers.map((row) => row.tier));
          const unpriced = (json.unmatched ?? [])
            .filter((row) => !droppedSet.has(row.tier as QuoteTier))
            .map((row) => row.label);
          const unmatched = unpriced.length
            ? ` · Not in price book: ${unpriced.join(", ")}`
            : "";
          const summary = `Good / Better / Best drafted${unmatched}${dropped}`;
          const next = appendActivity(
            { ...current, services: json.services },
            summary,
          );
          upsertQuote(next);
          flash(summary);
        })
        .catch(() => flash("Could not draft tiers"))
        .finally(() => setGbbPending(false));
    });
  }

  function addFromPriceBook(item: {
    id: string;
    name: string;
    description: string;
    unitCents: number;
    itemType: "labor" | "material" | "other";
  }) {
    const next = emptyService({
      id: createServiceId(),
      name: item.name,
      description: item.description,
      quantity: 1,
      unitCents: item.unitCents,
      priceBookItemId: item.id,
      itemType: item.itemType,
    });
    save(
      appendActivity(
        { ...current, services: [...current.services, next] },
        `Added “${item.name}” from price book`,
      ),
      `Added ${item.name}`,
    );
  }

  function addFeePack() {
    if (feePackBusyRef.current || feePackBusy) return;
    const configured = getSettingsSnapshot().quoteFeePackLines ?? [];
    const pack = quoteServicesFromFeePack(configured);
    if (!pack.length) {
      flash(
        configured.length
          ? "Set rates above $0 in the fee pack before adding"
          : "Configure a fee pack in Business settings first",
      );
      return;
    }
    // Same pack already on this quote (name + rate) — avoid accidental double-add.
    const alreadyOnQuote = pack.every((line) =>
      current.services.some(
        (service) =>
          service.name === line.name && service.unitCents === line.unitCents,
      ),
    );
    if (alreadyOnQuote) {
      flash("Fee pack already on this quote");
      return;
    }
    feePackBusyRef.current = true;
    setFeePackBusy(true);
    save(
      appendActivity(
        { ...current, services: [...current.services, ...pack] },
        `Added fee pack (${pack.length} line${pack.length === 1 ? "" : "s"})`,
      ),
      `Added fee pack (${pack.length})`,
    );
    window.setTimeout(() => {
      feePackBusyRef.current = false;
      setFeePackBusy(false);
    }, 800);
  }

  function removeService(serviceId: string) {
    patch({
      services: current.services.filter((service) => service.id !== serviceId),
    });
  }

  function sendVia(channel: QuoteSendChannel) {
    if (channel === "email" && !messagesOn) {
      flash("Turn on customer messages in Business settings to send");
      return;
    }
    if (channel === "email" && !customer?.email?.trim()) {
      flash("Add an email on the customer before sending");
      return;
    }
    if (channel === "sms" && !customer?.phone?.trim()) {
      flash("Add a phone on the customer before sending");
      return;
    }
    startTransition(() => {
      void deliverQuoteSend({
        quote: current,
        customer,
        channel,
      }).then((result) => {
        flash(result.message);
      });
    });
  }

  function setDepositPercent(percent: number) {
    const depositCents = depositCentsForPercent(baseTotal, percent);
    patch(
      { depositCents },
      depositCents > 0
        ? `Deposit set to ${percent}% (${formatMoney(depositCents)})`
        : "Deposit cleared",
    );
  }

  function runStatus(action: "decline" | "void") {
    startTransition(() => {
      const next =
        action === "decline" ? markQuoteDeclined(current) : markQuoteVoid(current);
      flash(action === "decline" ? "Quote declined" : "Quote voided");
      upsertQuote(next);
    });
  }

  function recorderName(): string {
    const member = team.members.find(
      (item) => item.authUserId && item.authUserId === workspace.userId,
    );
    return (
      member?.fullName.trim() ||
      getSettingsSnapshot().ownerName.trim() ||
      "Office"
    );
  }

  function finishOfficeApproval(next: Quote) {
    if (workspace.orgId) workspaceShowQuote(next);
    else upsertQuote(next);
    onPartsQuoteAccepted(next.id);
    if (!workspace.orgId && isChangeOrder(next)) applyChangeOrderLocally(next);
    setApproveOpen(false);
    flash(
      isChangeOrder(next)
        ? "Change order approved"
        : next.convertedJobId
          ? "Quote approved — return visit unlocks when parts are ready"
          : "Quote approved",
    );
  }

  function approveOnBehalf(values: QuoteApproveDialogValues) {
    setApprovePending(true);
    startTransition(() => {
      void (async () => {
        try {
          if (workspace.orgId) {
            const res = await fetch(
              `/api/quotes/${encodeURIComponent(current.id)}/approve-on-behalf`,
              {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(values),
              },
            );
            const json = (await res.json().catch(() => null)) as {
              ok?: boolean;
              message?: string;
              quote?: Quote;
            } | null;
            if (!res.ok || !json?.ok || !json.quote) {
              flash(json?.message || "Could not approve this quote");
              return;
            }
            finishOfficeApproval(json.quote);
            return;
          }
          const local = applyOfficeQuoteApproval(current, {
            ...values,
            approvedByUserId: workspace.userId,
            recorderName: recorderName(),
          });
          if (!local.ok) {
            flash(local.message);
            return;
          }
          finishOfficeApproval(local.quote);
        } catch {
          flash("Could not approve this quote");
        } finally {
          setApprovePending(false);
        }
      })();
    });
  }

  const defaultConvertBilling: JobBillingType = "flat_rate";
  const jobBillingType = convertBillingType ?? defaultConvertBilling;

  const convertTiers = QUOTE_TIERS.filter((tier) =>
    current.services.some((service) => service.tier === tier),
  );
  const needsTier = convertTiers.length > 0 && !convertTier;
  const canApproveForCustomer =
    quoteCanOfficeApprove(current) && isOfficeOrAbove(workspace.membershipRole);
  const linkedJob = current.convertedJobId
    ? (schedule.jobs.find((job) => job.id === current.convertedJobId) ?? null)
    : null;
  const customerApproveName = customer
    ? personName(customer) || customer.companyName.trim()
    : "";

  function convertToJob() {
    if (needsTier) return;
    startTransition(() => {
      const { job } = convertQuoteToJob(current, {
        billingType: jobBillingType,
        tier: convertTier ?? undefined,
      });
      flash(
        `Job created · ${BILLING_TYPE_LABELS[jobBillingType]}`,
      );
      router.push(`/jobs/${job.id}`);
    });
  }

  return (
    <div className="profile-page settings-page is-ready">
      {toast ? <div className="toast">{toast}</div> : null}

      <section className="hero-band">
        <div>
          <p className="section-kicker">
            {isChangeOrder(current) && current.jobId ? (
              <Link href={`/jobs/${current.jobId}`} className="text-link">
                Job
              </Link>
            ) : (
              <Link href="/sales?type=quotes&layout=list" className="text-link">
                Quotes
              </Link>
            )}
          </p>
          {isChangeOrder(current) ? (
            <p className="page-summary">
              Change order for{" "}
              {schedule.jobs.find((job) => job.id === current.jobId)?.title?.trim() ||
                schedule.jobs.find((job) => job.id === current.jobId)?.service ||
                "job"}
              {current.jobId ? (
                <>
                  {" · "}
                  <Link href={`/jobs/${current.jobId}`} className="text-link">
                    Back to job
                  </Link>
                </>
              ) : null}
              {current.parentQuoteId ? (
                <>
                  {" · "}
                  <Link
                    href={`/quotes/${current.parentQuoteId}`}
                    className="text-link"
                  >
                    Original quote
                  </Link>
                </>
              ) : null}
            </p>
          ) : null}
          <div className="quote-title-row">
            {locked ? (
              <h1 className="page-title customer-title">
                {current.title || "Quote"}
              </h1>
            ) : (
              <input
                className="page-title customer-title quote-title-input"
                value={current.title}
                aria-label="Quote title"
                onChange={(event) => patch({ title: event.target.value })}
              />
            )}
            <span className={`status-badge status-quote-${status}`}>
              {statusLabel(status)}
            </span>
          </div>
          <p className="page-summary">
            {formatQuoteLabel(
              current,
              current.parentQuoteId
                ? (quoteState.quotes.find((item) => item.id === current.parentQuoteId)
                    ?.number ?? null)
                : null,
            )}
            {customer ? (
              <>
                {" · "}
                <Link href={`/customers/${customer.id}`} className="text-link">
                  {displayName(customer)}
                </Link>
              </>
            ) : (
              " · Customer missing"
            )}
            {site ? ` · ${siteTitle(site)}` : ""}
            {current.sentVia ? ` · Last send ${current.sentVia.toUpperCase()}` : ""}
          </p>
          {current.approvedVia === "office" &&
          isOfficeOrAbove(workspace.membershipRole) ? (
            <p className="page-summary">
              {current.approvedMethod === "phone"
                ? "Approved by phone"
                : current.approvedMethod === "in_person"
                  ? "Approved in person"
                  : current.approvedMethod === "email"
                    ? "Approved by email"
                    : "Approved"}
              {current.approvedByName ? ` for ${current.approvedByName}` : ""}
              {current.recordedByName
                ? ` · recorded by ${current.recordedByName}`
                : ""}
              {current.approvalNote ? ` · ${current.approvalNote}` : ""}
            </p>
          ) : null}
          {status === "accepted" && !isChangeOrder(current) ? (
            linkedJob ? (
              <Link
                href={`/jobs/${linkedJob.id}`}
                className="quote-job-link"
              >
                Job: {linkedJob.title?.trim() || linkedJob.service || "Job"} ·{" "}
                {formatDayShort(linkedJob.date)} →
              </Link>
            ) : current.convertedJobId ? (
              <Link
                href={`/jobs/${current.convertedJobId}`}
                className="quote-job-link"
              >
                Job: Open job →
              </Link>
            ) : (
              <button
                type="button"
                className="quote-job-link"
                disabled={isPending || needsTier}
                onClick={convertToJob}
              >
                Convert to job
              </button>
            )
          ) : null}
        </div>
        <div className="hero-actions quote-hero-actions">
          {!locked && !isChangeOrder(current) ? (
            <button
              type="button"
              className="btn btn-ghost"
              disabled={isPending || gbbPending || !workspace.orgId}
              title={
                workspace.orgId
                  ? "Draft Good / Better / Best from your price book"
                  : "Sign in to a workspace to draft tiers"
              }
              onClick={draftGbbOptions}
            >
              {gbbPending
                ? "Drafting options…"
                : quoteHasTiers(current)
                  ? "Re-draft Good / Better / Best"
                  : "Draft Good / Better / Best"}
            </button>
          ) : null}
          {customer ? (
            <Link
              href={`/portal/quotes/${current.id}?as=${customer.id}`}
              className="btn btn-ghost"
            >
              Preview in portal
            </Link>
          ) : null}
          {status === "sent" || status === "expired" ? (
            <span className="batch-channel-chip">Awaiting portal reply</span>
          ) : null}
          {status === "draft" || status === "sent" || status === "expired" ? (
            <div className="quote-send-group" role="group" aria-label="Send quote">
              <button
                type="button"
                className={`btn ${preferred === "email" ? "btn-primary" : "btn-ghost"}`}
                disabled={
                  isPending ||
                  current.services.length === 0 ||
                  !customer?.email?.trim()
                }
                title={
                  !customer?.email?.trim()
                    ? "Add customer email first"
                    : resendReady
                      ? "Send quote via Resend"
                      : notifyStatus.resend.keyPresent
                        ? "Set RESEND_FROM_EMAIL to enable live send"
                        : "Resend not configured — demo mock send"
                }
                onClick={() => sendVia("email")}
              >
                {status === "draft"
                  ? resendReady
                    ? "Send email"
                    : "Send email (demo)"
                  : resendReady
                    ? "Resend email"
                    : "Resend email (demo)"}
              </button>
              <button
                type="button"
                className={`btn ${preferred === "sms" ? "btn-primary" : "btn-ghost"}`}
                disabled={
                  isPending ||
                  current.services.length === 0 ||
                  !customer?.phone?.trim()
                }
                title={
                  notifyStatus.twilio.configured
                    ? "Send quote by text via Twilio"
                    : "Twilio is not configured — send will fail"
                }
                onClick={() => sendVia("sms")}
              >
                {status === "draft" ? "Send text" : "Resend text"}
              </button>
            </div>
          ) : null}
          {canApproveForCustomer ? (
            <button
              type="button"
              className="btn btn-primary"
              disabled={isPending || approvePending || current.services.length === 0}
              onClick={() => setApproveOpen(true)}
            >
              Approve for customer
            </button>
          ) : null}
          {status === "sent" || status === "expired" ? (
            <button
              type="button"
              className="btn btn-ghost"
              disabled={isPending}
              onClick={() => runStatus("decline")}
            >
              Decline
            </button>
          ) : null}
          {status === "accepted" && isChangeOrder(current) && current.jobId ? (
            <Link
              href={`/jobs/${current.jobId}`}
              className="btn btn-primary"
            >
              Open job
            </Link>
          ) : status === "accepted" ? (
            current.convertedJobId && !strandedJob ? (
              <Link
                href={`/jobs/${current.convertedJobId}`}
                className="btn btn-primary"
              >
                Open job
              </Link>
            ) : (
              <div className="quote-convert-billing">
                {convertTiers.length > 0 ? (
                  <div
                    className="settings-tabs inventory-tabs checklists-tabs price-book-billing-tabs"
                    role="tablist"
                    aria-label="Package the customer chose"
                  >
                    {convertTiers.map((tier) => (
                      <button
                        key={tier}
                        type="button"
                        role="tab"
                        className={`settings-tab${
                          convertTier === tier ? " is-active" : ""
                        }`}
                        aria-selected={convertTier === tier}
                        disabled={isPending}
                        onClick={() => setConvertTier(tier)}
                      >
                        {QUOTE_TIER_LABELS[tier]}{" "}
                        {formatMoney(quoteTierTotalCents(current, tier))}
                      </button>
                    ))}
                  </div>
                ) : null}
                <div
                  className="settings-tabs inventory-tabs checklists-tabs price-book-billing-tabs"
                  role="tablist"
                  aria-label="Job billing mode on convert"
                >
                  {(
                    ["flat_rate", "time_and_materials"] as JobBillingType[]
                  ).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      role="tab"
                      className={`settings-tab${
                        jobBillingType === mode ? " is-active" : ""
                      }`}
                      aria-selected={jobBillingType === mode}
                      disabled={isPending}
                      onClick={() => setConvertBillingType(mode)}
                    >
                      {BILLING_TYPE_LABELS[mode]}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={isPending || needsTier}
                  title={needsTier ? "Pick the package the customer chose" : undefined}
                  onClick={convertToJob}
                >
                  Convert to job
                </button>
              </div>
            )
          ) : null}
        </div>
      </section>

      <section className="summary-grid summary-grid-dense quote-summary-strip">
        <div className="panel settings-panel">
          <p className="field-label">
            {baseTier
              ? `Total from (${QUOTE_TIER_LABELS[baseTier]})`
              : optionalLines.length > 0
                ? "Total (all options)"
                : "Total"}
          </p>
          <p className="summary-value">{formatMoney(total)}</p>
          {baseTier ? (
            <p className="field-hint quote-strip-hint">
              {QUOTE_TIERS.filter((tier) =>
                current.services.some((service) => service.tier === tier),
              )
                .map(
                  (tier) =>
                    `${QUOTE_TIER_LABELS[tier]} ${formatMoney(quoteTierTotalCents(current, tier))}`,
                )
                .join(" · ")}
            </p>
          ) : null}
          {optionalLines.length > 0 ? (
            <p className="field-hint quote-strip-hint">
              Base {formatMoney(baseTotal)} · {optionalLines.length} optional
            </p>
          ) : null}
        </div>
        <div className="panel settings-panel quote-deposit-panel">
          <label className="field quote-strip-field">
            <span className="field-label">Deposit due ($)</span>
            <input
              className="field-control"
              disabled={locked}
              inputMode="decimal"
              {...moneyField("deposit", current.depositCents, (depositCents) =>
                patch({ depositCents }),
              )}
            />
          </label>
          {!locked ? (
            <div className="quote-deposit-presets" role="group" aria-label="Deposit presets">
              {[25, 50].map((percent) => (
                <button
                  key={percent}
                  type="button"
                  className="text-link"
                  disabled={isPending || baseTotal <= 0}
                  onClick={() => setDepositPercent(percent)}
                >
                  {percent}%
                </button>
              ))}
              <button
                type="button"
                className="text-link"
                disabled={isPending || current.depositCents === 0}
                onClick={() => patch({ depositCents: 0 }, "Deposit cleared")}
              >
                Clear
              </button>
            </div>
          ) : null}
          <p className="field-hint quote-strip-hint">
            {current.depositCents > 0
              ? "Shown on portal — collect after approve (no financing)"
              : "Optional hold amount for the schedule"}
          </p>
        </div>
        <div className="panel settings-panel">
          <label className="field quote-strip-field">
            <span className="field-label">Tax (%)</span>
            <input
              className="field-control"
              disabled={locked}
              inputMode="decimal"
              value={taxPercentInputValue(current.taxRateBps)}
              onChange={(event) =>
                patch({ taxRateBps: parseTaxPercentInput(event.target.value) })
              }
            />
          </label>
        </div>
        <div className="panel settings-panel">
          <label className="field quote-strip-field">
            <span className="field-label">Valid until</span>
            <input
              className="field-control"
              type="date"
              disabled={locked}
              value={current.validUntil ?? ""}
              onChange={(event) =>
                patch({ validUntil: event.target.value || null })
              }
            />
          </label>
          <p className="field-hint quote-strip-hint">
            Status · {statusLabel(status)}
            {current.sentAt
              ? ` · Sent ${formatActivityAt(current.sentAt)}`
              : " · Not sent"}
          </p>
        </div>
      </section>

      <div className="quote-detail-grid quote-detail-grid-dense">
        <section className="panel settings-panel quote-party-card">
          <div className="quote-party-head">
            <div>
              <p className="field-label">Customer & property</p>
              <p className="summary-value">
                {customer ? displayName(customer) : "Missing customer"}
              </p>
            </div>
            {customer ? (
              <Link
                href={`/customers/${customer.id}`}
                className="btn btn-ghost btn-tiny"
              >
                Open
              </Link>
            ) : null}
          </div>
          {site ? (
            <p className="body-copy quote-site-line">
              <strong>{siteTitle(site)}</strong>
              <span>{siteAddress(site) || siteLabel(site)}</span>
            </p>
          ) : (
            <p className="form-error">No property on this quote.</p>
          )}
          {customer ? (
            <div className="quote-contact-row">
              <span>{customer.phone || "No phone"}</span>
              <span>{customer.email || "No email"}</span>
              <span>
                Prefers{" "}
                {customer.deliveryPreference === "email" ? "email" : "text"}
              </span>
            </div>
          ) : null}
        </section>

        <section className="panel settings-panel quote-lines-panel">
          <div className="quote-section-head">
            <h2 className="panel-title">
              Line items
              {current.services.length > 0
                ? ` (${current.services.length})`
                : ""}
            </h2>
            {!locked ? (
              <div className="panel-actions">
                <button
                  type="button"
                  className="text-link"
                  disabled={!feePackReady || feePackBusy || isPending}
                  title={
                    feePackReady
                      ? "Add your org fee pack lines"
                      : feePackConfigured
                        ? "Set rates above $0 in Business settings"
                        : "Set up a fee pack in Business settings"
                  }
                  onClick={addFeePack}
                >
                  {feePackBusy ? "Adding…" : "+ Fee pack"}
                </button>
                <button
                  type="button"
                  className="text-link"
                  onClick={() => setBookOpen(true)}
                >
                  + From price book
                </button>
                <button type="button" className="text-link" onClick={addService}>
                  + Custom line
                </button>
              </div>
            ) : null}
          </div>

          {current.services.length === 0 ? (
            <div className="empty-inline quote-empty-lines">
              <p className="field-hint">
                Pull fixed rates from the price book, add your fee pack in one
                click, or add a custom line.
                {!feePackReady ? (
                  <>
                    {" "}
                    <Link href="/profile#quote-fee-pack" className="text-link">
                      {feePackConfigured
                        ? "Set fee pack rates"
                        : "Configure fee pack"}
                    </Link>
                  </>
                ) : null}
              </p>
              {!locked ? (
                <div className="panel-actions">
                  {feePackReady ? (
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={feePackBusy || isPending}
                      onClick={addFeePack}
                    >
                      {feePackBusy ? "Adding…" : "Add fee pack"}
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className={feePackReady ? "btn btn-ghost" : "btn btn-primary"}
                    onClick={() => setBookOpen(true)}
                  >
                    Add from price book
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={addService}
                  >
                    Custom line
                  </button>
                </div>
              ) : null}
            </div>
          ) : (
            <div className="quote-line-editor">
              {current.services.map((service, index) => (
                <div
                  key={service.id}
                  className={`quote-line-row${service.optional ? " is-optional" : ""}${service.tier ? ` is-tier-${service.tier}` : ""}`}
                >
                  <label className="field quote-line-name">
                    <span className="field-label">
                      {index === 0 ? "Service" : "\u00a0"}
                      {service.tier ? (
                        <span className={`quote-tier-chip tier-${service.tier}`}>
                          {QUOTE_TIER_LABELS[service.tier]}
                        </span>
                      ) : null}
                      {service.optional ? (
                        <span className="quote-optional-chip">Optional</span>
                      ) : null}
                    </span>
                    <input
                      className="field-control"
                      disabled={locked}
                      value={service.name}
                      placeholder="Service name"
                      onChange={(event) =>
                        updateService(service.id, { name: event.target.value })
                      }
                    />
                  </label>
                  <label className="field quote-line-qty">
                    <span className="field-label">
                      {index === 0 ? "Qty" : "\u00a0"}
                    </span>
                    <input
                      className="field-control"
                      type="number"
                      min={0}
                      step={1}
                      disabled={locked}
                      value={service.quantity}
                      onChange={(event) =>
                        updateService(service.id, {
                          quantity: Number(event.target.value) || 0,
                        })
                      }
                    />
                  </label>
                  <label className="field quote-line-unit">
                    <span className="field-label">
                      {index === 0 ? "Unit ($)" : "\u00a0"}
                    </span>
                    <input
                      className="field-control"
                      disabled={locked}
                      inputMode="decimal"
                      {...moneyField(
                        `unit-${service.id}`,
                        service.unitCents,
                        (unitCents) => updateService(service.id, { unitCents }),
                      )}
                    />
                  </label>
                  <div className="field quote-line-total">
                    <span className="field-label">
                      {index === 0 ? "Line" : "\u00a0"}
                    </span>
                    <div className="field-value quote-line-amount">
                      {formatMoney(serviceSubtotalCents(service))}
                      {!locked ? (
                        <button
                          type="button"
                          className="quote-line-x"
                          aria-label={`Remove ${service.name || "service"}`}
                          onClick={() => removeService(service.id)}
                        >
                          ×
                        </button>
                      ) : null}
                    </div>
                  </div>
                  <label className="field quote-line-desc">
                    <span className="field-label">
                      {index === 0 ? "Description" : "\u00a0"}
                    </span>
                    <input
                      className="field-control"
                      disabled={locked}
                      value={service.description}
                      placeholder="Scope / materials"
                      onChange={(event) =>
                        updateService(service.id, {
                          description: event.target.value,
                        })
                      }
                    />
                  </label>
                  <label className="field quote-line-schedule">
                    <span className="field-label">
                      {index === 0 ? "Schedule note" : "\u00a0"}
                    </span>
                    <input
                      className="field-control"
                      disabled={locked}
                      value={service.scheduleNote}
                      placeholder="e.g. 2-day · mornings"
                      onChange={(event) =>
                        updateService(service.id, {
                          scheduleNote: event.target.value,
                        })
                      }
                    />
                  </label>
                  {!locked ? (
                    <label className="quote-line-optional">
                      <input
                        type="checkbox"
                        checked={service.optional}
                        onChange={(event) =>
                          updateService(service.id, {
                            optional: event.target.checked,
                          })
                        }
                      />
                      <span>Optional / alternate — customer can skip on approve</span>
                    </label>
                  ) : null}
                </div>
              ))}
            </div>
          )}

          <div className="invoice-totals quote-totals">
            <div>
              <dt>Subtotal</dt>
              <dd>{formatMoney(subtotal)}</dd>
            </div>
            <div>
              <dt>Tax ({formatTaxRate(current.taxRateBps)})</dt>
              <dd>{formatMoney(tax)}</dd>
            </div>
            {optionalLines.length > 0 ? (
              <div>
                <dt>Base (required)</dt>
                <dd>{formatMoney(baseTotal)}</dd>
              </div>
            ) : null}
            {current.depositCents > 0 ? (
              <div>
                <dt>Deposit due</dt>
                <dd>{formatMoney(current.depositCents)}</dd>
              </div>
            ) : null}
            <div className="invoice-totals-grand">
              <dt>{baseTier ? "Total from" : "Total"}</dt>
              <dd>{formatMoney(total)}</dd>
            </div>
          </div>
        </section>
      </div>

      <div className="quote-extra-grid">
        <section className="panel settings-panel">
          <h2 className="panel-title">Message for {firstName}</h2>
          <label className="field">
            <span className="field-label">Shown on the quote</span>
            <textarea
              className="field-control"
              rows={3}
              disabled={locked}
              value={current.customerMessage}
              placeholder={`Add a message for ${firstName}`}
              onChange={(event) =>
                patch({ customerMessage: event.target.value })
              }
            />
          </label>
        </section>

        <section className="panel settings-panel">
          <h2 className="panel-title">Private notes</h2>
          <label className="field">
            <span className="field-label">Internal only</span>
            <textarea
              className="field-control"
              rows={3}
              disabled={locked}
              value={current.privateNotes}
              placeholder="Crew constraints, deposit expectations…"
              onChange={(event) =>
                patch({ privateNotes: event.target.value })
              }
            />
          </label>
        </section>
      </div>

      <EntityCustomFieldsPanel
        appliesTo="quote"
        values={current.customFieldValues}
        readOnly={locked}
        onChange={(customFieldValues) => patch({ customFieldValues })}
      />

      <section className="panel settings-panel quote-meta-panel">
        <div className="quote-meta-row quote-meta-row-dense">
          <div>
            <p className="field-label">Terms</p>
            <button
              type="button"
              className="text-link"
              onClick={() => setShowTerms((value) => !value)}
            >
              {showTerms ? "Hide" : "Show"}
            </button>
          </div>
          <p className="quote-meta-aside">
            Valid{" "}
            {current.validUntil
              ? formatQuoteDate(current.validUntil)
              : "—"}
            {current.depositCents > 0
              ? ` · Deposit ${formatMoney(current.depositCents)}`
              : ""}
            {current.convertedJobId ? " · Linked job" : ""}
          </p>
        </div>
        {showTerms ? (
          locked ? (
            <p className="body-copy quote-terms-copy">{current.terms}</p>
          ) : (
            <label className="field">
              <span className="field-label">Quote terms</span>
              <textarea
                className="field-control"
                rows={4}
                value={current.terms}
                onChange={(event) => patch({ terms: event.target.value })}
              />
            </label>
          )
        ) : null}
      </section>

      <div className="quote-extra-grid">
        <section className="panel settings-panel quote-send-history">
          <h2 className="panel-title">Send history</h2>
          <dl className="quote-send-meta">
            <div>
              <dt>Status</dt>
              <dd>{statusLabel(status)}</dd>
            </div>
            <div>
              <dt>Last channel</dt>
              <dd>{current.sentVia ? current.sentVia.toUpperCase() : "—"}</dd>
            </div>
            <div>
              <dt>First sent</dt>
              <dd>
                {current.sentAt ? formatActivityAt(current.sentAt) : "Not sent"}
              </dd>
            </div>
            <div>
              <dt>Deposit</dt>
              <dd>
                {current.depositCents > 0
                  ? formatMoney(current.depositCents)
                  : "None"}
              </dd>
            </div>
          </dl>
          {sendActivity.length === 0 && quoteNotifyEntries.length === 0 ? (
            <p className="field-hint">
              No sends yet. Email uses live Resend when configured; text uses
              Twilio when configured.
            </p>
          ) : (
            <ul className="quote-activity-list quote-send-list">
              {[...sendActivity].reverse().map((entry) => (
                <li key={entry.id}>
                  <strong>{entry.label}</strong>
                  <span>{formatActivityAt(entry.at)}</span>
                </li>
              ))}
              {quoteNotifyEntries.map((entry) => (
                <li key={entry.id}>
                  <strong>
                    {entry.ok
                      ? `Notify ${entry.kind.replace(/_/g, " ")} · ${entry.provider}`
                      : `Notify failed · ${entry.reason || "error"}`}
                  </strong>
                  <span>
                    {formatActivityAt(entry.at)}
                    {entry.to ? ` · ${entry.to}` : ""}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="panel settings-panel">
          <h2 className="panel-title">Activity</h2>
          <ul className="quote-activity-list">
            {[...current.activity].reverse().map((entry) => (
              <li key={entry.id}>
                <strong>{entry.label}</strong>
                <span>{formatActivityAt(entry.at)}</span>
              </li>
            ))}
          </ul>
          {!locked ? (
            <div className="panel-actions form-actions">
              <button
                type="button"
                className="btn btn-ghost"
                disabled={isPending}
                onClick={() => runStatus("void")}
              >
                {status === "draft" ? "Void draft" : "Void quote"}
              </button>
            </div>
          ) : null}
        </section>

        <InboundRepliesPanel
          entityType="quote"
          entityId={current.id}
          customerId={current.customerId}
        />
      </div>

      <PriceBookPicker
        open={bookOpen}
        onClose={() => setBookOpen(false)}
        onPick={addFromPriceBook}
        title="Add quote line from price book"
      />
      {approveOpen ? (
        <QuoteApproveDialog
          quote={current}
          customerName={customerApproveName}
          pending={approvePending || isPending}
          onClose={() => setApproveOpen(false)}
          onApprove={approveOnBehalf}
        />
      ) : null}
    </div>
  );
}
