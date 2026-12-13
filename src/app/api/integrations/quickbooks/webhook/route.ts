import { createHmac, timingSafeEqual } from "crypto";
import { after, NextResponse, type NextRequest } from "next/server";
import { getIntuitWebhookVerifierToken } from "@/lib/quickbooks/env";
import { requestOrgSync, syncOrgQuickBooks } from "@/lib/quickbooks/org-sync";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * QuickBooks webhooks: Intuit calls this when a customer, invoice or payment
 * changes in a connected company, so a payment made in QuickBooks reaches
 * JobsFlow in seconds rather than at the next 15-minute sync.
 *
 * Intuit signs the raw body (HMAC-SHA256 keyed by the app's verifier token,
 * base64, `intuit-signature` header) and wants a 200 within 3 seconds, so
 * this only records which orgs changed and runs their sync after replying
 * (`after`). The sync re-reads the whole company (Kabir, 2026-12-13); the
 * 15-minute cron stays as the backstop for missed webhooks.
 *
 * Payloads: Intuit's CloudEvents format (an array of events; the company is
 * `intuitaccountid`, the change `qbo.<entity>.<op>.v1`), and the older
 * `eventNotifications` format, which apps get until they're moved over.
 */

const ENTITIES = new Set(["customer", "invoice", "payment"]);

type CloudEvent = { type?: unknown; intuitaccountid?: unknown };
type LegacyPayload = {
  eventNotifications?: Array<{
    realmId?: unknown;
    dataChangeEvent?: { entities?: Array<{ name?: unknown }> };
  }>;
};

function signatureValid(body: string, header: string | null, token: string): boolean {
  if (!header) return false;
  const expected = Buffer.from(createHmac("sha256", token).update(body).digest("base64"));
  const given = Buffer.from(header.trim());
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** Company (realm) ids with a customer, invoice or payment change. */
function changedRealms(payload: unknown): Set<string> {
  const realms = new Set<string>();
  if (Array.isArray(payload)) {
    for (const event of payload as CloudEvent[]) {
      const entity = typeof event?.type === "string" ? event.type.split(".")[1] : "";
      if (ENTITIES.has(entity?.toLowerCase() ?? "") && typeof event.intuitaccountid === "string") {
        realms.add(event.intuitaccountid);
      }
    }
    return realms;
  }
  for (const note of (payload as LegacyPayload)?.eventNotifications ?? []) {
    const relevant = (note.dataChangeEvent?.entities ?? []).some(
      (entity) => typeof entity.name === "string" && ENTITIES.has(entity.name.toLowerCase()),
    );
    if (relevant && typeof note.realmId === "string") realms.add(note.realmId);
  }
  return realms;
}

/** One line per call, so failed deliveries are visible in Vercel's logs. */
function logCall(fields: Record<string, unknown>) {
  console.info(JSON.stringify({ message: "qbo_webhook", ...fields }));
}

/** Event types in a body, for the log (never the body itself). */
function eventTypes(body: string): unknown {
  try {
    const payload = JSON.parse(body) as unknown;
    if (Array.isArray(payload)) return payload.map((event: CloudEvent) => event?.type);
    return (payload as LegacyPayload)?.eventNotifications?.flatMap(
      (note) => note.dataChangeEvent?.entities?.map((entity) => entity.name) ?? [],
    );
  } catch {
    return "unparseable";
  }
}

export async function POST(request: NextRequest) {
  const token = getIntuitWebhookVerifierToken();
  if (!token) {
    logCall({ outcome: "no_token" });
    return NextResponse.json(
      { ok: false, error: "INTUIT_WEBHOOK_VERIFIER_TOKEN not set" },
      { status: 503 },
    );
  }
  const body = await request.text();
  const signature = request.headers.get("intuit-signature");
  if (!signatureValid(body, signature, token)) {
    logCall({
      outcome: "bad_signature",
      hasSignature: Boolean(signature),
      bytes: body.length,
      types: eventTypes(body),
    });
    return NextResponse.json({ ok: false, error: "Bad signature" }, { status: 401 });
  }

  let payload: unknown;
  try {
    payload = JSON.parse(body);
  } catch {
    // Signed by Intuit but unreadable: acknowledge so it isn't retried forever.
    logCall({ outcome: "unparseable", bytes: body.length });
    return NextResponse.json({ ok: true, orgs: 0 });
  }
  const realms = [...changedRealms(payload)];
  if (realms.length === 0) {
    logCall({ outcome: "ignored", types: eventTypes(body) });
    return NextResponse.json({ ok: true, orgs: 0 });
  }

  const sb = createAdminClient();
  if (!sb) {
    // Not acknowledged: Intuit retries once the server is configured.
    return NextResponse.json(
      { ok: false, error: "SUPABASE_SERVICE_ROLE_KEY not set" },
      { status: 500 },
    );
  }
  const { data: rows, error } = await sb
    .from("quickbooks_connections")
    .select("organization_id")
    .in("realm_id", realms);
  if (error) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  }
  const orgIds = [...new Set((rows ?? []).map((row) => String(row.organization_id)))];
  logCall({ outcome: "accepted", types: eventTypes(body), realms, orgs: orgIds.length });

  // Recorded before replying, so a sync already running for the org goes
  // round again even if the work below never runs.
  await Promise.all(orgIds.map((orgId) => requestOrgSync(sb, orgId)));
  after(async () => {
    for (const orgId of orgIds) {
      const result = await syncOrgQuickBooks(sb, orgId);
      console.info(JSON.stringify({ message: "qbo_webhook_sync", ...result }));
    }
  });

  return NextResponse.json({ ok: true, orgs: orgIds.length });
}
