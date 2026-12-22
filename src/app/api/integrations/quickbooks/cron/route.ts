import { NextResponse, type NextRequest } from "next/server";
import { cronBearerAuthorized, readCronSecret } from "@/lib/cron-auth";
import { syncOrgQuickBooks } from "@/lib/quickbooks/org-sync";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Scheduled QuickBooks sync for every connected org. Called by the Render
 * worker (workers/index.js) every QUICKBOOKS_SYNC_MS with
 * `Authorization: Bearer <JOBSFLOW_CRON_SECRET>`. The web app still uses the
 * service role for the sync itself. Runs the same sync as "Sync now", after
 * pushing any JobsFlow invoices still waiting to reach QuickBooks. Since
 * QuickBooks webhooks also trigger syncs, this is the backstop for any they
 * miss; both share the per-org lock in org-sync.ts.
 */
export async function POST(request: NextRequest) {
  if (!readCronSecret()) {
    return NextResponse.json(
      { ok: false, error: "JOBSFLOW_CRON_SECRET not set" },
      { status: 503 },
    );
  }
  if (!cronBearerAuthorized(request.headers.get("authorization"))) {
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
    // One org failing (e.g. needs to reconnect) must not stop the rest.
    orgs.push(await syncOrgQuickBooks(sb, String(row.organization_id)));
  }

  return NextResponse.json({ ok: true, orgs });
}
