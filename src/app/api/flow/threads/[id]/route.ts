import { NextResponse } from "next/server";
import { requireFlowSession } from "@/lib/flow/session";
import { getFlowMastra } from "@/lib/flow/runtime";
import { readFlowThread } from "@/lib/flow/threads";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const session = await requireFlowSession();
  if (!session.ok) {
    return NextResponse.json({ ok: false, error: session.error }, { status: session.status });
  }
  const { id } = await context.params;
  getFlowMastra();
  const thread = await readFlowThread(session.ctx, id);
  if (!thread) {
    return NextResponse.json({ ok: false, error: "Thread not found" }, { status: 404 });
  }
  return NextResponse.json({ ok: true, ...thread });
}
