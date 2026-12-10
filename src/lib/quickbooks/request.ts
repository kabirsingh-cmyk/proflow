import { NextResponse, type NextRequest } from "next/server";
import { QB_ORG_HEADER } from "@/lib/quickbooks/constants";
import {
  resolveQuickBooksScope,
  type ScopeResult,
} from "@/lib/quickbooks/connection";

/** Org hint from header (fetch) or `?org=` (navigations). Verified downstream. */
export function orgHintFrom(request: NextRequest): string | null {
  return (
    request.headers.get(QB_ORG_HEADER) ||
    request.nextUrl.searchParams.get("org") ||
    null
  );
}

export async function scopeForRequest(request: NextRequest): Promise<ScopeResult> {
  return resolveQuickBooksScope(orgHintFrom(request));
}

export function scopeErrorJson(result: Extract<ScopeResult, { ok: false }>) {
  return NextResponse.json(
    { ok: false, error: result.error, code: result.code },
    { status: result.status },
  );
}
