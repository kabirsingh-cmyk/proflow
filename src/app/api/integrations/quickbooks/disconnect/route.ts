import { NextResponse } from "next/server";
import {
  clearTokenBundle,
  readTokenBundle,
} from "@/lib/quickbooks/connection";
import { revokeRefreshToken } from "@/lib/quickbooks/oauth";

export async function POST() {
  const bundle = await readTokenBundle();
  if (bundle?.mode === "live" && bundle.refreshToken) {
    await revokeRefreshToken(bundle.refreshToken);
  }
  await clearTokenBundle();
  return NextResponse.json({ ok: true });
}
