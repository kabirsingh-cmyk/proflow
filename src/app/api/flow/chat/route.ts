import { after, NextResponse } from "next/server";
import { isOpenAiConfigured } from "@/lib/ai/env";
import { createClient } from "@/lib/supabase/server";
import { requireFlowSession } from "@/lib/flow/session";
import {
  appendFlowAssistantMessage,
  buildFlowRequestContext,
  flowResourceId,
  getFlowAgent,
  getFlowMastra,
  takePendingQuote,
} from "@/lib/flow/runtime";
import { ensureFlowThread, listPendingApprovals } from "@/lib/flow/threads";
import { createDraftQuoteForJob } from "@/lib/flow/server/quotes";

export const maxDuration = 60;

export async function POST(request: Request) {
  const started = Date.now();
  const session = await requireFlowSession();
  if (!session.ok) {
    return NextResponse.json({ ok: false, error: session.error }, { status: session.status });
  }
  if (!isOpenAiConfigured()) {
    return NextResponse.json(
      { ok: false, error: "OpenAI is not configured" },
      { status: 503 },
    );
  }

  let body: { threadId?: unknown; message?: unknown } = {};
  try {
    body = (await request.json()) as { threadId?: unknown; message?: unknown };
  } catch {
    body = {};
  }
  const message = typeof body.message === "string" ? body.message.trim() : "";
  if (!message) {
    return NextResponse.json({ ok: false, error: "message required" }, { status: 400 });
  }

  getFlowMastra();
  const threadId = await ensureFlowThread(
    session.ctx,
    typeof body.threadId === "string" ? body.threadId : null,
  );
  const requestContext = buildFlowRequestContext({ ctx: session.ctx, threadId });
  const agent = getFlowAgent();
  const resourceId = flowResourceId(session.ctx);

  const output = await agent.generate(message, {
    memory: { thread: threadId, resource: resourceId },
    requestContext,
  });

  const pending = takePendingQuote(requestContext);
  if (pending) {
    const ctx = session.ctx;
    after(async () => {
      const jobStarted = Date.now();
      try {
        const sb = await createClient();
        const drafted = await createDraftQuoteForJob(sb, ctx, pending.jobId);
        const text = drafted.ok
          ? drafted.message
          : `Could not create the draft quote: ${drafted.reason}`;
        await appendFlowAssistantMessage({ threadId, resourceId, text });
        console.info("[flow] quote job", {
          ms: Date.now() - jobStarted,
          ok: drafted.ok,
        });
      } catch (err) {
        const reason = err instanceof Error ? err.message : "quote job failed";
        await appendFlowAssistantMessage({
          threadId,
          resourceId,
          text: `Could not create the draft quote: ${reason}`,
        });
        console.error("[flow] quote job failed", reason);
      }
    });
  }

  const suspended = output.finishReason === "suspended";
  const pendingApprovals = suspended
    ? await listPendingApprovals(threadId, resourceId)
    : [];
  const text =
    output.text?.trim() ||
    (pending
      ? "On it — I'll message you when it's ready."
      : suspended
        ? "This draft PO needs your approval before I write it."
        : "");

  console.info("[flow] chat", {
    ms: Date.now() - started,
    suspended,
    queuedQuote: Boolean(pending),
  });

  return NextResponse.json({
    ok: true,
    threadId,
    text,
    pendingApprovals,
  });
}
