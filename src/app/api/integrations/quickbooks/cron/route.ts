import { timingSafeEqual } from "crypto";
import { NextResponse, type NextRequest } from "next/server";
import { QuickBooksAuthError } from "@/lib/quickbooks/api";
import { orgIdKey } from "@/lib/quickbooks/connection";
import { pushPendingInvoices } from "@/lib/quickbooks/push";
import { runQuickBooksSync } from "@/lib/quickbooks/run-sync";
import { createAdminClient, getServiceRoleKey } from "@/lib/supabase/admin";

/**
 * Scheduled QuickBooks sync for every connected org. Called by the Render
 * worker (workers/index.js) every QUICKBOOKS_SYNC_MS with
 * `Authorization: Bearer <SUPABASE_SERVICE_ROLE_KEY>` — the key both sides
 * already hold, so there's no extra secret to keep in step. Runs the same
 * sync as "Sync now", as the service role, after pushing any JobsFlow
 * invoices still waiting to reach QuickBooks.
 */
function authorized(request: NextRequest): boolean {
  const key = getServiceRoleKey();
  const header = request.headers.get("authorization") ?? "";
  if (!key || !header.startsWith("Bearer ")) return false;
  const given = Buffer.from(header.slice("Bearer ".length).trim());
  const expected = Buffer.from(key);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export async function POST(request: NextRequest) {
  if (!authorized(request)) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  const sb = createAdminClient();
  if (!sb) {
    return NextResponse.json(
      { ok: false, error: "SUPABASE_SERVICE_ROLE_KEY not set" },
      { status: 500 },
    );
  }

  const { data: rows, error } = await sb
    .from("quickbooks_connections")
    .select("organization_id");
  if (error) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  }

  const orgs: Record<string, unknown>[] = [];
  for (const row of rows ?? []) {
    const orgId = String(row.organization_id);
    const started = Date.now();
    try {
      // Invoices edited since they went to QuickBooks (or whose push was
      // cut off) go first, so the pull below sees the current links.
      const pushes = await pushPendingInvoices(sb, orgId);
      const run = await runQuickBooksSync({
        kind: "org",
        orgId,
        userId: null,
        sb,
        idKey: orgIdKey(orgId),
      });
      orgs.push({
        orgId,
        ok: Boolean(run),
        ms: Date.now() - started,
        pushes,
        ...(run ? { imported: run.imported } : { error: "not_connected" }),
      });
    } catch (err) {
      // One org failing (e.g. needs to reconnect) must not stop the rest.
      orgs.push({
        orgId,
        ok: false,
        ms: Date.now() - started,
        code: err instanceof QuickBooksAuthError ? "reauth_required" : "sync_failed",
        error: err instanceof Error ? err.message : "Sync failed",
      });
    }
  }

  return NextResponse.json({ ok: true, orgs });
}
