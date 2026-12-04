import { NextResponse } from "next/server";
import {
  ensureFreshTokens,
  pullQuickBooksData,
} from "@/lib/quickbooks/api";
import {
  readTokenBundle,
  writeTokenBundle,
} from "@/lib/quickbooks/connection";

export async function POST() {
  const existing = await readTokenBundle();
  if (!existing) {
    return NextResponse.json(
      { ok: false, error: "QuickBooks is not connected", code: "not_connected" },
      { status: 400 },
    );
  }

  try {
    const fresh = await ensureFreshTokens(existing);
    if (fresh !== existing) {
      await writeTokenBundle(fresh);
    }
    const payload = await pullQuickBooksData(fresh);
    return NextResponse.json({ ok: true, ...payload });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Sync failed",
        code: "sync_failed",
      },
      { status: 502 },
    );
  }
}
