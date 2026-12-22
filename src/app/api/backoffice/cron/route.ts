import { NextResponse, type NextRequest } from "next/server";
import {
  runFullBackofficeSweep,
  runOrgSweeps,
  parseSweepNames,
} from "@/lib/backoffice/run-sweeps";
import { cronBearerAuthorized, readCronSecret } from "@/lib/cron-auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { isJsonBodyTooLarge, jsonBodyTooLargePayload, readJsonBody, readJsonBodyOrEmpty } from "@/lib/json-body";

/**
 * Shared Exception rulebook cron — Render worker POSTs here with
 * `Authorization: Bearer <JOBSFLOW_CRON_SECRET>`.
 *
 * Body:
 *  - `{ "mode": "full" }` — every sweep for every org
 *  - `{ "mode": "org", "organizationId", "sweeps"?: string[], "sourceFlowEventId"?: string }`
 *
 * Rules live in `ai-candidates.ts` only; this never calls OpenAI.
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

  let body: Record<string, unknown> = {};
  try {
    body = (await readJsonBody(request)) as Record<string, unknown>;
  } catch (error) {
    if (isJsonBodyTooLarge(error)) {
      return NextResponse.json(jsonBodyTooLargePayload(), { status: 413 });
    }
    body = {};
  }

  const mode = typeof body.mode === "string" ? body.mode : "full";

  try {
    if (mode === "full") {
      const started = Date.now();
      const out = await runFullBackofficeSweep(sb);
      return NextResponse.json({
        ok: true,
        mode: "full",
        ms: Date.now() - started,
        orgs: out.orgs,
        results: out.results,
      });
    }

    if (mode === "org") {
      const organizationId =
        typeof body.organizationId === "string"
          ? body.organizationId.trim()
          : "";
      if (!organizationId) {
        return NextResponse.json(
          { ok: false, error: "organizationId required" },
          { status: 400 },
        );
      }
      const sweeps = parseSweepNames(body.sweeps);
      if (body.sweeps != null && sweeps === null) {
        return NextResponse.json(
          { ok: false, error: "invalid sweeps" },
          { status: 400 },
        );
      }
      const sourceFlowEventId =
        typeof body.sourceFlowEventId === "string"
          ? body.sourceFlowEventId
          : null;

      const { data: orgRow, error } = await sb
        .from("organizations")
        .select("id, settings")
        .eq("id", organizationId)
        .maybeSingle();
      if (error) throw error;
      if (!orgRow) {
        return NextResponse.json(
          { ok: false, error: "organization not found" },
          { status: 404 },
        );
      }
      const settings = orgRow.settings as { timezone?: unknown } | null;
      const timeZone =
        typeof settings?.timezone === "string" && settings.timezone
          ? settings.timezone
          : "America/Los_Angeles";

      const sweepResults = await runOrgSweeps(
        sb,
        { id: organizationId, timeZone },
        {
          sweeps: sweeps ?? undefined,
          sourceFlowEventId,
        },
      );
      return NextResponse.json({
        ok: true,
        mode: "org",
        organizationId,
        sweeps: sweepResults,
      });
    }

    return NextResponse.json(
      { ok: false, error: "mode must be full or org" },
      { status: 400 },
    );
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      },
      { status: 500 },
    );
  }
}
