import { createClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import {
  mergeFlowEventsFromRemote,
  patchFlowEvent,
} from "@/lib/flow/log";
import type {
  FlowEntityType,
  FlowEvent,
  FlowEventKind,
  FlowEventSource,
} from "@/lib/flow/types";
import { isFieldTech } from "@/lib/permissions";
import { getWorkspaceState } from "@/lib/workspace/store";

type FlowEventRow = {
  id: string;
  organization_id: string;
  at: string;
  kind: string;
  entity_type: string;
  entity_id: string;
  related: Record<string, unknown> | null;
  summary: string;
  payload: Record<string, unknown> | null;
  source: string;
  verified: boolean;
  verified_at: string | null;
  created_at: string;
};

function eventToRow(event: FlowEvent, orgId: string): FlowEventRow {
  return {
    id: event.id,
    organization_id: orgId,
    at: event.at,
    kind: event.kind,
    entity_type: event.entityType,
    entity_id: event.entityId,
    related: event.related as Record<string, unknown>,
    summary: event.summary,
    payload: event.payload,
    source: event.source,
    verified: event.verified,
    verified_at: event.verifiedAt,
    created_at: event.at,
  };
}

function eventFromRow(row: FlowEventRow): FlowEvent {
  const related = (row.related || {}) as FlowEvent["related"];
  return {
    id: row.id,
    at: row.at,
    kind: row.kind as FlowEventKind,
    entityType: row.entity_type as FlowEntityType,
    entityId: row.entity_id,
    related: {
      customerId:
        typeof related.customerId === "string" ? related.customerId : null,
      jobId: typeof related.jobId === "string" ? related.jobId : null,
      quoteId: typeof related.quoteId === "string" ? related.quoteId : null,
      invoiceId:
        typeof related.invoiceId === "string" ? related.invoiceId : null,
      assessmentId:
        typeof related.assessmentId === "string" ? related.assessmentId : null,
    },
    summary: row.summary || "",
    payload: (row.payload || {}) as Record<string, unknown>,
    source: (row.source as FlowEventSource) || "app",
    organizationId: row.organization_id,
    verified: Boolean(row.verified),
    verifiedAt: row.verified_at,
    remotePersisted: true,
  };
}

/**
 * Insert event into Postgres and read it back (verified-write).
 * Returns true when the row comes back with the same id.
 */
export async function persistFlowEventRemote(
  event: FlowEvent,
): Promise<boolean> {
  const ws = getWorkspaceState();
  if (!ws.orgId || !isSupabaseConfigured()) return false;
  try {
    const sb = createClient();
    const verifiedAt = event.verifiedAt || new Date().toISOString();
    // Insert-only (techs can INSERT but not UPDATE under RLS). Carry local
    // verified-write result into the durable row; select back by id.
    const row = eventToRow(
      {
        ...event,
        organizationId: ws.orgId,
        verified: true,
        verifiedAt,
      },
      ws.orgId,
    );
    if (isFieldTech(ws.membershipRole)) {
      // Events can hold prices, so a tech can add one but not read it back.
      const { error } = await sb.from("flow_events").insert(row);
      patchFlowEvent(event.id, { remotePersisted: !error });
      return !error;
    }
    const { data, error } = await sb
      .from("flow_events")
      .insert(row)
      .select("id, verified, verified_at")
      .single();
    if (error || !data || data.id !== event.id) {
      patchFlowEvent(event.id, { remotePersisted: false });
      return false;
    }
    patchFlowEvent(event.id, {
      remotePersisted: true,
      verified: true,
      verifiedAt: data.verified_at || verifiedAt,
    });
    return true;
  } catch {
    patchFlowEvent(event.id, { remotePersisted: false });
    return false;
  }
}

let hydratedFromRemote = false;
let hydratePromise: Promise<void> | null = null;

export async function ensureFlowEventsHydrated(): Promise<void> {
  if (typeof window === "undefined") return;
  const ws = getWorkspaceState();
  if (!ws.ready || !ws.orgId || !isSupabaseConfigured()) return;
  if (hydratedFromRemote) return;
  if (hydratePromise) return hydratePromise;

  hydratePromise = (async () => {
    try {
      const sb = createClient();
      const { data, error } = await sb
        .from("flow_events")
        .select("*")
        .eq("organization_id", ws.orgId!)
        .order("at", { ascending: false })
        .limit(500);
      if (!error && data?.length) {
        mergeFlowEventsFromRemote(
          data.map((row) => eventFromRow(row as FlowEventRow)),
        );
      }
      hydratedFromRemote = true;
    } catch {
      // Local log remains authoritative when remote is unavailable.
    } finally {
      hydratePromise = null;
    }
  })();

  return hydratePromise;
}
