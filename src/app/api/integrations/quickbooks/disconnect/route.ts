import { NextResponse, type NextRequest } from "next/server";
import { clearConnection, readConnection } from "@/lib/quickbooks/connection";
import { revokeRefreshToken } from "@/lib/quickbooks/oauth";
import { scopeErrorJson, scopeForRequest } from "@/lib/quickbooks/request";

export async function POST(request: NextRequest) {
  const resolved = await scopeForRequest(request);
  if (!resolved.ok) return scopeErrorJson(resolved);

  let revoked: boolean | null = null;
  try {
    const conn = await readConnection(resolved.scope);
    if (conn?.bundle.mode === "live" && conn.bundle.refreshToken) {
      revoked = await revokeRefreshToken(conn.bundle.refreshToken);
    }
    await clearConnection(resolved.scope);
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Disconnect failed" },
      { status: 500 },
    );
  }
  return NextResponse.json({ ok: true, revoked });
}
