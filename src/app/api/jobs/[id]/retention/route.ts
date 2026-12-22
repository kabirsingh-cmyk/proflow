import { NextResponse } from "next/server";
import { requireOfficeForOrg } from "@/lib/credit-memo-office";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { isJsonBodyTooLarge, jsonBodyTooLargePayload, readJsonBody, readJsonBodyOrEmpty } from "@/lib/json-body";

type Row = Record<string, unknown>;

function reply(status: number, body: Record<string, unknown>) {
  return NextResponse.json(body, { status });
}

async function loadJob(id: string) {
  if (!isSupabaseConfigured()) {
    return { error: reply(503, { ok: false, message: "Sign in to a workspace first" }) };
  }
  const sb = await createClient();
  const { data: userData } = await sb.auth.getUser();
  if (!userData?.user) {
    return { error: reply(401, { ok: false, message: "Sign in first" }) };
  }
  const { data, error } = await sb.from("jobs").select("id, organization_id, kind, retention_bps").eq("id", id).maybeSingle();
  if (error) return { error: reply(500, { ok: false, message: error.message }) };
  if (!data) return { error: reply(404, { ok: false, message: "Job not found" }) };
  return { sb, job: data as Row };
}

/** Held and the job retention rate. Any org member who can read the job. */
export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const loaded = await loadJob(id);
  if ("error" in loaded && loaded.error) return loaded.error;
  const { sb } = loaded as { sb: Awaited<ReturnType<typeof createClient>> };
  const { data, error } = await sb.rpc("job_retention_summary", { p_job_id: id });
  if (error) return reply(500, { ok: false, message: error.message });
  return reply(200, { ok: true, summary: data });
}

/** Set the job retention percent. Office, admin, and owner. Does not rewrite existing invoices. */
export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const loaded = await loadJob(id);
  if ("error" in loaded && loaded.error) return loaded.error;
  const job = (loaded as { job: Row }).job;
  const orgId = String(job.organization_id);
  const gate = await requireOfficeForOrg(
    orgId,
    "Sign in to set retention",
    "Only owners, admins, or office can set job retention",
  );
  if (!gate.ok) return gate.response;

  let retentionBps = Number.NaN;
  try {
    const body = (await readJsonBody(request)) as { retentionBps?: unknown };
    retentionBps = typeof body.retentionBps === "number" ? body.retentionBps : Number(body.retentionBps);
  } catch (error) {
    if (isJsonBodyTooLarge(error)) {
      return NextResponse.json(jsonBodyTooLargePayload(), { status: 413 });
    }
    return reply(400, { ok: false, message: "Retention percent is required" });
  }
  if (!Number.isInteger(retentionBps) || retentionBps < 0 || retentionBps > 10000) {
    return reply(400, { ok: false, message: "Retention must be between 0% and 100%" });
  }

  const { data, error } = await gate.sb.rpc("set_job_retention", {
    p_job_id: id,
    p_retention_bps: retentionBps,
  });
  if (error) {
    const status = error.code === "42501" ? 403 : error.code === "P0002" ? 404 : 400;
    return reply(status, { ok: false, message: error.message });
  }
  const summary = await gate.sb.rpc("job_retention_summary", { p_job_id: id });
  return reply(200, { ok: true, job: data, summary: summary.data ?? null });
}
