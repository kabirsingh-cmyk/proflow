import { NextResponse } from "next/server";
import { invoiceFromRow } from "@/lib/workspace/mappers";
import { requireOfficeForOrg } from "@/lib/credit-memo-office";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { invoiceSaveErrorMessage, parseRetentionIssueDate } from "@/lib/retention";
import {
  isJsonBodyTooLarge,
  jsonBodyTooLargePayload,
  readRequestTextCapped,
} from "@/lib/json-body";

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
  const { data, error } = await sb
    .from("jobs")
    .select("id, organization_id, kind")
    .eq("id", id)
    .maybeSingle();
  if (error) return { error: reply(500, { ok: false, message: error.message }) };
  if (!data) return { error: reply(404, { ok: false, message: "Job not found" }) };
  return { job: data as Row };
}

/** Open the job's draft retention release, or create one. Office and above. */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const loaded = await loadJob(id);
  if ("error" in loaded && loaded.error) return loaded.error;
  const job = (loaded as { job: Row }).job;
  const gate = await requireOfficeForOrg(
    String(job.organization_id),
    "Sign in to bill retention",
    "Only owners, admins, or office can bill retention",
  );
  if (!gate.ok) return gate.response;

  let issueDate: string | null = null;
  let raw = "";
  try {
    raw = await readRequestTextCapped(request);
  } catch (error) {
    if (isJsonBodyTooLarge(error)) {
      return NextResponse.json(jsonBodyTooLargePayload(), { status: 413 });
    }
    throw error;
  }
  if (raw.trim()) {
    try {
      const body = JSON.parse(raw) as { issueDate?: unknown };
      if (body.issueDate !== undefined && body.issueDate !== null && body.issueDate !== "") {
        issueDate = parseRetentionIssueDate(body.issueDate);
        if (!issueDate) {
          return reply(400, { ok: false, message: "Issue date must be a real date" });
        }
      }
    } catch {
      return reply(400, { ok: false, message: "Issue date must be a real date" });
    }
  }

  const { data, error } = await gate.sb.rpc("bill_job_retention", {
    p_job_id: id,
    p_issue_date: issueDate,
  });
  if (error) {
    const status = error.code === "42501" ? 403 : error.code === "P0002" ? 404 : 400;
    return reply(status, { ok: false, message: invoiceSaveErrorMessage(error.message) });
  }
  const payload = data as { invoice?: Row; created?: boolean } | null;
  if (!payload?.invoice) {
    return reply(500, { ok: false, message: "Retention release wasn't created" });
  }
  return reply(200, {
    ok: true,
    created: Boolean(payload.created),
    invoice: invoiceFromRow(payload.invoice),
  });
}
