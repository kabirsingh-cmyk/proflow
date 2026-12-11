import { NextResponse, type NextRequest } from "next/server";
import {
  emptyConnectionMeta,
  metaFromConnection,
  readConnection,
} from "@/lib/quickbooks/connection";
import { scopeForRequest, scopeErrorJson } from "@/lib/quickbooks/request";

export async function GET(request: NextRequest) {
  const resolved = await scopeForRequest(request);
  if (!resolved.ok) {
    // Still report env truthfully so the UI can show missing keys.
    if (resolved.status === 403) {
      return NextResponse.json(
        { ok: false, ...emptyConnectionMeta(), error: resolved.error, code: resolved.code },
        { status: 403 },
      );
    }
    return scopeErrorJson(resolved);
  }
  try {
    const conn = await readConnection(resolved.scope);
    return NextResponse.json({ ok: true, ...metaFromConnection(conn, resolved.scope) });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        ...emptyConnectionMeta(),
        error: err instanceof Error ? err.message : "Status failed",
        code: "status_failed",
      },
      { status: 500 },
    );
  }
}
