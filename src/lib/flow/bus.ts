import {
  appendFlowEvent,
  createFlowEventId,
  getFlowEventById,
  patchFlowEvent,
} from "@/lib/flow/log";
import { persistFlowEventRemote } from "@/lib/flow/persist";
import type {
  EmitFlowInput,
  EmitFlowResult,
  FlowEvent,
} from "@/lib/flow/types";
import { getWorkspaceState } from "@/lib/workspace/store";

/**
 * Emit a named Flow event into the durable log.
 *
 * Verified-write path (aligned with ServiceFlow vision):
 * 1. Append to local durable log
 * 2. Read back by id — mark verified when found
 * 3. Fire-and-forget Postgres upsert + select when org is online
 */
export function emitFlowEvent(input: EmitFlowInput): EmitFlowResult {
  const now = new Date().toISOString();
  const orgId =
    typeof window !== "undefined" ? getWorkspaceState().orgId : null;

  const event: FlowEvent = {
    id: createFlowEventId(),
    at: now,
    kind: input.kind,
    entityType: input.entityType,
    entityId: input.entityId,
    related: {
      customerId: input.related?.customerId ?? null,
      jobId: input.related?.jobId ?? null,
      quoteId: input.related?.quoteId ?? null,
      invoiceId: input.related?.invoiceId ?? null,
      assessmentId: input.related?.assessmentId ?? null,
    },
    summary: input.summary.trim() || input.kind,
    payload: input.payload ?? {},
    source: input.source ?? "app",
    organizationId: orgId,
    verified: false,
    verifiedAt: null,
    remotePersisted: null,
  };

  appendFlowEvent(event);

  const readBack = getFlowEventById(event.id);
  const verified = Boolean(readBack && readBack.id === event.id);
  if (verified) {
    patchFlowEvent(event.id, {
      verified: true,
      verifiedAt: now,
    });
  }

  const finalEvent = getFlowEventById(event.id) ?? {
    ...event,
    verified,
    verifiedAt: verified ? now : null,
  };

  if (typeof window !== "undefined" && orgId) {
    void persistFlowEventRemote(finalEvent).catch(() => undefined);
  } else if (typeof window !== "undefined") {
    patchFlowEvent(event.id, { remotePersisted: false });
  }

  if (typeof window !== "undefined" && process.env.NODE_ENV !== "production") {
    // eslint-disable-next-line no-console
    console.info("[flow]", {
      kind: finalEvent.kind,
      entityId: finalEvent.entityId,
      verified: finalEvent.verified,
      summary: finalEvent.summary,
    });
  }

  return { event: finalEvent, verified };
}

/** Fire-and-forget helper for call sites that should never block the UI. */
export function emitFlowEventAsync(input: EmitFlowInput): void {
  try {
    emitFlowEvent(input);
  } catch {
    // Bus must not break the job loop.
  }
}
