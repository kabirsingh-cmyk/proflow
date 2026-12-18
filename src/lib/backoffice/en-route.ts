"use client";

/**
 * en_route.notify_propose — ETA slipped vs scheduled window.
 * Confirm emails an updated ETA (SMS waits Twilio); never invents coords UI.
 */

import {
  ensurePendingProposal,
  getBackofficeProposalById,
  listPendingProposals,
  patchBackofficeProposal,
  setProposalStatus,
} from "@/lib/backoffice/store";
import type {
  BackofficeProposal,
  EnRouteNotifyPayload,
} from "@/lib/backoffice/types";
import {
  buildEnRouteLateCandidate,
  draftEnRouteLateMessage,
  enRouteNotifyFingerprint,
} from "@/lib/backoffice/en-route-build";
export {
  buildEnRouteLateCandidate,
  draftEnRouteLateMessage,
  enRouteNotifyFingerprint,
  minutesLateVsWindow,
  stageForMinutesLate,
} from "@/lib/backoffice/en-route-build";
import { flowEmitBackofficeProposal } from "@/lib/flow/emitters";
import { getCustomersSnapshot } from "@/lib/customers";
import { emitNotify } from "@/lib/notify/bus";
import {
  endTime,
  getJob,
  getScheduleSnapshot,
  type Job,
} from "@/lib/schedule";
import { getSettingsSnapshot } from "@/lib/settings";

export type EnRouteConfirmResult =
  | { ok: true; proposal: BackofficeProposal; message: string }
  | { ok: false; reason: string };

function customerLabel(customerId: string | null): string {
  if (!customerId) return "Customer";
  const c = getCustomersSnapshot().customers.find((x) => x.id === customerId);
  if (!c) return "Customer";
  return (
    c.companyName?.trim() ||
    `${c.firstName} ${c.lastName}`.trim() ||
    "Customer"
  );
}

function customerFirst(customerId: string | null): string {
  if (!customerId) return "there";
  const c = getCustomersSnapshot().customers.find((x) => x.id === customerId);
  if (!c) return "there";
  return c.firstName?.trim() || c.companyName?.trim() || "there";
}

function formatStartLabel(hhmm: string): string {
  if (!/^\d{2}:\d{2}$/.test(hhmm)) return hhmm || "scheduled time";
  const [h, m] = hhmm.split(":").map(Number);
  const d = new Date(Date.UTC(2000, 0, 1, h, m));
  return new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
    timeZone: "UTC",
  }).format(d);
}

function asPayload(
  raw: Record<string, unknown>,
): EnRouteNotifyPayload | null {
  const jobId = typeof raw.jobId === "string" ? raw.jobId : "";
  const customerId = typeof raw.customerId === "string" ? raw.customerId : "";
  const scheduledDate =
    typeof raw.scheduledDate === "string" ? raw.scheduledDate : "";
  const scheduledStart =
    typeof raw.scheduledStart === "string" ? raw.scheduledStart : "";
  const messageDraft =
    typeof raw.messageDraft === "string" ? raw.messageDraft : "";
  const liveEtaUpdatedAtAtPropose =
    typeof raw.liveEtaUpdatedAtAtPropose === "string"
      ? raw.liveEtaUpdatedAtAtPropose
      : "";
  const etaMinutesSnapshot =
    typeof raw.etaMinutesSnapshot === "number" ? raw.etaMinutesSnapshot : NaN;
  const minutesLate =
    typeof raw.minutesLate === "number" ? raw.minutesLate : NaN;
  const lateStage = typeof raw.lateStage === "number" ? raw.lateStage : NaN;
  if (
    !jobId ||
    !customerId ||
    !scheduledDate ||
    !scheduledStart ||
    !messageDraft ||
    !liveEtaUpdatedAtAtPropose ||
    !Number.isFinite(etaMinutesSnapshot) ||
    !Number.isFinite(minutesLate) ||
    !Number.isFinite(lateStage)
  ) {
    return null;
  }
  return {
    title: typeof raw.title === "string" ? raw.title : "ETA update",
    jobId,
    jobTitle: typeof raw.jobTitle === "string" ? raw.jobTitle : "Visit",
    customerId,
    customerName:
      typeof raw.customerName === "string" ? raw.customerName : "Customer",
    scheduledDate,
    scheduledStart,
    scheduledEnd:
      typeof raw.scheduledEnd === "string" ? raw.scheduledEnd : "",
    etaMinutesSnapshot,
    minutesLate,
    lateStage,
    messageDraft,
    liveEtaUpdatedAtAtPropose,
  };
}

function payloadFromJob(
  job: Job,
  late: { minutesLate: number; lateStage: number },
): EnRouteNotifyPayload | null {
  if (
    job.liveEtaStatus !== "ok" ||
    typeof job.liveEtaMinutes !== "number" ||
    !job.liveEtaUpdatedAt
  ) {
    return null;
  }
  const settings = getSettingsSnapshot();
  const name = customerLabel(job.customerId);
  const service = job.service || job.title || "your visit";
  const scheduledEnd = endTime(job.startTime, job.durationMinutes);
  const messageDraft = draftEnRouteLateMessage({
    customerFirst: customerFirst(job.customerId),
    businessName: settings.businessName?.trim() || "Our team",
    service,
    etaMinutes: job.liveEtaMinutes,
    scheduledStart: formatStartLabel(job.startTime),
    minutesLate: late.minutesLate,
  });

  return {
    title: `ETA update — ${name} (~${late.minutesLate}m late)`,
    jobId: job.id,
    jobTitle: job.title || service,
    customerId: job.customerId ?? "",
    customerName: name,
    scheduledDate: job.date,
    scheduledStart: job.startTime,
    scheduledEnd,
    etaMinutesSnapshot: Math.round(job.liveEtaMinutes),
    minutesLate: late.minutesLate,
    lateStage: late.lateStage,
    messageDraft,
    liveEtaUpdatedAtAtPropose: job.liveEtaUpdatedAt,
  };
}

/**
 * Browser sync — en_route jobs whose Routes ETA is past the scheduled window.
 */
export async function syncEnRouteNotifyProposals(): Promise<
  BackofficeProposal[]
> {
  const settings = getSettingsSnapshot();
  const timeZone = settings.timezone || "America/Los_Angeles";
  const out: BackofficeProposal[] = [];
  const jobs = getScheduleSnapshot().jobs.filter(
    (j) => j.kind !== "stop" && j.status === "en_route" && j.customerId,
  );

  for (const job of jobs) {
    const late = buildEnRouteLateCandidate(job, { timeZone });
    if (!late) continue;
    const payload = payloadFromJob(job, late);
    if (!payload) continue;

    const fingerprint = enRouteNotifyFingerprint(job.id, late.lateStage);

    for (const prior of listPendingProposals({
      type: "en_route.notify_propose",
    })) {
      const priorJob =
        typeof prior.payload.jobId === "string" ? prior.payload.jobId : "";
      if (priorJob === job.id && prior.fingerprint !== fingerprint) {
        await setProposalStatus(prior.id, "superseded", {
          decidedBy: "Backoffice Agent",
          note: "ETA lateness crossed a new stage — newer notify replaces this.",
        });
      }
    }

    const result = await ensurePendingProposal({
      skill: "en_route",
      type: "en_route.notify_propose",
      fingerprint,
      payload,
      reason:
        `${payload.jobTitle} for ${payload.customerName}: live ETA ~${payload.etaMinutesSnapshot} min puts arrival ~${payload.minutesLate} min past the ${formatStartLabel(payload.scheduledStart)} window start.`,
      confidence: late.lateStage >= 40 ? 0.85 : 0.7,
      entityType: "job",
      entityId: job.id,
    });
    if (!result) continue;
    const { proposal, created } = result;
    if (created) {
      flowEmitBackofficeProposal({
        kind: "backoffice.proposal.created",
        proposal,
        summary: `Proposed ETA update for job ${job.id}`,
      });
    }
    out.push(proposal);
  }

  return out;
}

/**
 * Confirm: email updated ETA to the customer. SMS waits Twilio — never claimed live.
 * Re-reads current live ETA for the message body (like price-book re-read).
 */
export async function confirmEnRouteNotifyProposal(
  proposalId: string,
  opts?: { decidedBy?: string },
): Promise<EnRouteConfirmResult> {
  const proposal = getBackofficeProposalById(proposalId);
  if (!proposal) return { ok: false, reason: "Proposal not found" };
  if (proposal.status !== "pending") {
    return { ok: false, reason: `Proposal is ${proposal.status}` };
  }
  if (proposal.type !== "en_route.notify_propose") {
    return { ok: false, reason: "Not an en_route.notify_propose" };
  }

  const payload = asPayload(proposal.payload);
  if (!payload) return { ok: false, reason: "Invalid en-route payload" };

  const job = getJob(payload.jobId);
  if (!job) return { ok: false, reason: "Job not found" };
  if (job.status !== "en_route") {
    return {
      ok: false,
      reason: `Job is ${job.status} — dismiss this instead`,
    };
  }

  const customer =
    getCustomersSnapshot().customers.find((c) => c.id === payload.customerId) ??
    null;
  const to = customer?.email.trim() ?? "";
  if (!to) {
    return {
      ok: false,
      reason:
        "Customer has no email — SMS ETA updates wait until Twilio is live",
    };
  }

  const settings = getSettingsSnapshot();
  const timeZone = settings.timezone || "America/Los_Angeles";
  const liveEta =
    job.liveEtaStatus === "ok" && typeof job.liveEtaMinutes === "number"
      ? Math.max(1, Math.round(job.liveEtaMinutes))
      : payload.etaMinutesSnapshot;
  const late = buildEnRouteLateCandidate(
    {
      id: job.id,
      date: job.date,
      startTime: job.startTime,
      durationMinutes: job.durationMinutes,
      liveEtaMinutes: liveEta,
      liveEtaStatus: "ok",
      status: job.status,
    },
    { timeZone },
  );
  const minutesLate = late?.minutesLate ?? payload.minutesLate;
  const service = job.service || job.title || "your visit";
  const businessName = settings.businessName?.trim() || "Our team";
  const scheduledStart = formatStartLabel(job.startTime);
  const fields = {
    variant: "late_update" as const,
    customerFirstName: customerFirst(job.customerId),
    businessName,
    service,
    etaMinutes: liveEta,
    scheduledStart,
    minutesLate,
  };
  const body = draftEnRouteLateMessage({
    customerFirst: fields.customerFirstName,
    businessName,
    service,
    etaMinutes: liveEta,
    scheduledStart,
    minutesLate,
  });
  const subject = `${businessName} — updated ETA`;

  const claimed = await setProposalStatus(proposalId, "confirmed", {
    decidedBy: opts?.decidedBy ?? "Office",
  });
  if (!claimed) return { ok: false, reason: "Already decided by someone else" };

  try {
    const result = await emitNotify({
      kind: "en_route",
      channel: "email",
      to,
      subject,
      body,
      fields,
      entityId: job.id,
      customerId: job.customerId,
      dedupeKey: proposal.fingerprint,
      meta: {
        proposalId: proposal.id,
        etaMinutes: liveEta,
        minutesLate,
        lateStage: payload.lateStage,
        // SMS deliberately not used until Twilio send ships.
        smsDeferred: true,
      },
      force: true,
    });
    if (!result.ok) {
      await patchBackofficeProposal(
        proposalId,
        { status: "pending", decidedAt: null, decidedBy: null },
        { expectStatus: "confirmed" },
      );
      return {
        ok: false,
        reason:
          result.reason === "messaging_not_approved" ||
          result.reason ===
            "Customer messages are turned off until your account is approved — contact support."
            ? "Customer messages are turned off until your account is approved — contact support."
            : result.reason || "Could not send ETA update email",
      };
    }

    const via =
      result.provider === "resend"
        ? "emailed"
        : result.skipped
          ? "queued (notify off or skipped)"
          : "logged";
    const message = `ETA update for ${payload.jobTitle} ${via} to ${to} (~${liveEta} min).`;

    flowEmitBackofficeProposal({
      kind: "backoffice.proposal.confirmed",
      proposal: claimed,
      summary: `Confirmed: ETA update for ${payload.jobTitle}`,
    });

    return { ok: true, proposal: claimed, message };
  } catch (error) {
    await patchBackofficeProposal(
      proposalId,
      { status: "pending", decidedAt: null, decidedBy: null },
      { expectStatus: "confirmed" },
    );
    return {
      ok: false,
      reason: error instanceof Error ? error.message : "Confirm failed",
    };
  }
}
