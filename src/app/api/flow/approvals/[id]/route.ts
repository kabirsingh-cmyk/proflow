import { NextResponse } from "next/server";
import { requireFlowSession } from "@/lib/flow/session";
import {
  buildFlowRequestContext,
  flowResourceId,
  getFlowAgent,
  getFlowMastra,
} from "@/lib/flow/runtime";
import { parseApprovalId } from "@/lib/flow/threads";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const session = await requireFlowSession();
  if (!session.ok) {
    return NextResponse.json({ ok: false, error: session.error }, { status: session.status });
  }

  let body: { decision?: unknown; threadId?: unknown } = {};
  try {
    body = (await request.json()) as { decision?: unknown; threadId?: unknown };
  } catch {
    body = {};
  }
  const decision = body.decision === "reject" ? "reject" : body.decision === "approve" ? "approve" : null;
  if (!decision) {
    return NextResponse.json(
      { ok: false, error: "decision must be approve or reject" },
      { status: 400 },
    );
  }

  const { id } = await context.params;
  const parsed = parseApprovalId(decodeURIComponent(id));
  if (!parsed) {
    return NextResponse.json({ ok: false, error: "Unknown approval" }, { status: 400 });
  }

  getFlowMastra();
  const agent = getFlowAgent();
  const resourceId = flowResourceId(session.ctx);
  const threadId = typeof body.threadId === "string" ? body.threadId : "";
  const { runs } = await agent.listSuspendedRuns({
    threadId: threadId || undefined,
    resourceId,
  });
  const run = runs.find((item) => item.runId === parsed.runId);
  if (!run) {
    return NextResponse.json(
      { ok: false, error: "That approval is no longer waiting" },
      { status: 404 },
    );
  }
  if (run.resourceId && run.resourceId !== resourceId) {
    return NextResponse.json({ ok: false, error: "Thread not found" }, { status: 404 });
  }

  const requestContext = buildFlowRequestContext({
    ctx: session.ctx,
    threadId: run.threadId || threadId,
  });

  const result =
    decision === "approve"
      ? await agent.approveToolCallGenerate({
          runId: parsed.runId,
          toolCallId: parsed.toolCallId,
          requestContext,
          memory: run.threadId
            ? { thread: run.threadId, resource: resourceId }
            : undefined,
        })
      : await agent.declineToolCallGenerate({
          runId: parsed.runId,
          toolCallId: parsed.toolCallId,
          requestContext,
          reason: "The office rejected this draft PO.",
          memory: run.threadId
            ? { thread: run.threadId, resource: resourceId }
            : undefined,
        });

  const text =
    result.text?.trim() ||
    (decision === "approve"
      ? "Approved. The draft PO is saved."
      : "Rejected. Nothing was written.");

  return NextResponse.json({
    ok: true,
    decision,
    text,
    threadId: run.threadId || threadId,
  });
}
