import { timingSafeEqual } from "crypto";
import { NextResponse, type NextRequest } from "next/server";
import {
  runFullBackofficeSweep,
  runOrgSweeps,
  parseSweepNames,
} from "@/lib/backoffice/run-sweeps";
import { createAdminClient, getServiceRoleKey } from "@/lib/supabase/admin";

/**
 * Shared Exception rulebook cron — Render worker POSTs here with
 * `Authorization: Bearer <SUPABASE_SERVICE_ROLE_KEY>` (same pattern as QBO cron).
 *
 * Body:
 *  - `{ "mode": "full" }` — every sweep for every org
 *  - `{ "mode": "org", "organizationId", "sweeps"?: string[], "sourceFlowEventId"?: string }`
 *
 * Rules live in `ai-candidates.ts` only; this never calls OpenAI.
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

  let body: Record<string, unknown> = {};
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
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
